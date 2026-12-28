import { contrast, rating, formatRatio, normalizeHex, extractColors, suggestFix, apca, apcaUse, buildReport, simulate, VISION_TYPES } from './color.js';

const STORE = 'contrast-grid:v1';
const VISION_STORE = 'contrast-grid:vision';
const VISION_LABELS = { normal: 'Normal vision', protanopia: 'Protanopia (no red cones)', deuteranopia: 'Deuteranopia (no green cones)', tritanopia: 'Tritanopia (no blue cones)', achromatopsia: 'Achromatopsia (no color)' };
const SAMPLE = ['#111827', '#f8fafc', '#2563eb', '#f59e0b', '#64748b', '#e11d48'];
const MAX = 16;

const $ = (id) => document.getElementById(id);
const state = { colors: [], filter: 'all', sel: null, vision: 'normal' };
/** Color as drawn on screen under the current vision simulation. */
const view = (hex) => (state.vision === 'normal' ? hex : simulate(hex, state.vision));

function load() {
  const hash = new URLSearchParams(location.hash.slice(1)).get('c');
  if (hash) {
    const cols = hash.split(',').map((h) => normalizeHex(h)).filter(Boolean);
    if (cols.length) return cols.slice(0, MAX);
  }
  try {
    const saved = JSON.parse(localStorage.getItem(STORE));
    if (Array.isArray(saved)) return saved.map(normalizeHex).filter(Boolean).slice(0, MAX);
  } catch { /* ignore */ }
  return [...SAMPLE];
}

function save() {
  try { localStorage.setItem(STORE, JSON.stringify(state.colors)); } catch { /* ignore */ }
  const hash = state.colors.length ? '#c=' + state.colors.map((c) => c.slice(1)).join(',') : ' ';
  history.replaceState(null, '', hash === ' ' ? location.pathname + location.search : hash);
}

let toastTimer;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 1800);
}

/* ---------- palette ---------- */
function renderSwatches() {
  const ul = $('swatches');
  ul.textContent = '';
  $('count').textContent = state.colors.length ? `· ${state.colors.length}` : '';
  $('add').disabled = state.colors.length >= MAX;
  if (!state.colors.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.style.gridColumn = '1 / -1';
    li.textContent = 'No colors yet. Add one, paste some CSS below, or load the sample palette.';
    ul.append(li);
    return;
  }
  state.colors.forEach((hex, i) => {
    const li = document.createElement('li');
    li.className = 'swatch';
    li.innerHTML = `
      <label class="chip" style="background:${hex}">
        <input type="color" value="${hex}" aria-label="Pick color ${i + 1}" />
      </label>
      <div class="row">
        <input type="text" value="${hex}" spellcheck="false" aria-label="Hex value of color ${i + 1}" />
        <button type="button" class="icon-btn" aria-label="Remove color ${hex}" title="Remove">×</button>
      </div>`;
    const picker = li.querySelector('input[type=color]');
    const text = li.querySelector('input[type=text]');
    const chip = li.querySelector('.chip');
    const apply = (val, fromPicker) => {
      const n = normalizeHex(val);
      text.setAttribute('aria-invalid', n ? 'false' : 'true');
      if (!n) return;
      state.colors[i] = n;
      chip.style.background = n;
      if (fromPicker) text.value = n; else picker.value = n;
      li.querySelector('.icon-btn').setAttribute('aria-label', `Remove color ${n}`);
      save();
      renderGrid();
      renderDetail();
    };
    picker.addEventListener('input', () => apply(picker.value, true));
    text.addEventListener('input', () => apply(text.value, false));
    text.addEventListener('blur', () => { text.value = state.colors[i]; text.setAttribute('aria-invalid', 'false'); });
    li.querySelector('.icon-btn').addEventListener('click', () => removeColor(i));
    ul.append(li);
  });
}

function removeColor(i) {
  state.colors.splice(i, 1);
  if (state.sel) {
    const { fg, bg } = state.sel;
    if (fg === i || bg === i) state.sel = null;
    else state.sel = { fg: fg > i ? fg - 1 : fg, bg: bg > i ? bg - 1 : bg };
  }
  commit();
}

function addColors(list) {
  let added = 0;
  for (const c of list) {
    if (state.colors.length >= MAX) break;
    if (!state.colors.includes(c)) { state.colors.push(c); added++; }
  }
  commit();
  return added;
}

function randomColor() {
  const h = Math.floor(Math.random() * 360);
  const s = 45 + Math.floor(Math.random() * 40);
  const l = 25 + Math.floor(Math.random() * 50);
  return normalizeHex(`hsl(${h}, ${s}%, ${l}%)`);
}

function commit() {
  save();
  renderSwatches();
  renderGrid();
  renderDetail();
}

/* ---------- grid ---------- */
function renderGrid() {
  const wrap = $('grid-wrap');
  wrap.textContent = '';
  const cols = state.colors;
  const note = $('sim-note');
  note.hidden = state.vision === 'normal';
  if (!note.hidden) note.textContent = `Colors are drawn as seen with ${VISION_LABELS[state.vision].toLowerCase()}. Ratios and badges still score the real colors (that's what WCAG checks).`;
  if (cols.length < 2) {
    const p = document.createElement('p');
    p.className = 'empty';
    p.textContent = 'Add at least two colors to compare pairs.';
    wrap.append(p);
    $('stats').textContent = '';
    return;
  }
  const table = document.createElement('table');
  table.className = 'grid';
  const cap = document.createElement('caption');
  cap.className = 'sr-only';
  cap.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)';
  cap.textContent = 'Contrast ratio of each text color (rows) on each background color (columns)';
  table.append(cap);
  const thead = table.createTHead().insertRow();
  thead.append(Object.assign(document.createElement('th'), { innerHTML: '<span class="muted">text ↓ / bg →</span>' }));
  cols.forEach((c) => {
    const th = document.createElement('th');
    th.scope = 'col';
    th.innerHTML = `${c}<span class="hchip" style="background:${view(c)}"></span>`;
    thead.append(th);
  });
  const tbody = table.createTBody();
  const counts = { AAA: 0, AA: 0, AA18: 0, FAIL: 0 };
  cols.forEach((fg, r) => {
    const tr = tbody.insertRow();
    const th = document.createElement('th');
    th.scope = 'row';
    th.innerHTML = `${fg}<span class="hchip" style="background:${view(fg)}"></span>`;
    tr.append(th);
    cols.forEach((bg, c) => {
      const td = tr.insertCell();
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cell';
      btn.style.background = view(bg);
      btn.style.color = view(fg);
      if (r === c || fg === bg) {
        btn.classList.add('same');
        btn.disabled = true;
        btn.setAttribute('aria-label', `${fg} on itself`);
        btn.innerHTML = '<span class="aa">—</span>';
        td.append(btn);
        return;
      }
      const ratio = contrast(fg, bg);
      const rt = rating(ratio);
      counts[rt.level]++;
      const visible = state.filter === 'all' || (state.filter === 'aa' && rt.pass) || (state.filter === 'aaa' && rt.level === 'AAA');
      if (!visible) { btn.classList.add('hidden-pair'); btn.tabIndex = -1; btn.setAttribute('aria-hidden', 'true'); }
      if (state.sel && state.sel.fg === r && state.sel.bg === c) btn.classList.add('selected');
      btn.dataset.fg = r; btn.dataset.bg = c;
      btn.setAttribute('aria-label', `${fg} text on ${bg}: ${formatRatio(ratio)} to 1, ${rt.label}`);
      btn.title = `${fg} on ${bg} · ${formatRatio(ratio)}:1 · ${rt.label}`;
      btn.innerHTML = `<span class="aa">Aa</span><span class="meta"><span>${formatRatio(ratio)}</span><span class="tag ${rt.level}">${rt.short}</span></span>`;
      btn.addEventListener('click', () => select(r, c));
      td.append(btn);
    });
  });
  wrap.append(table);
  const total = counts.AAA + counts.AA + counts.AA18 + counts.FAIL;
  $('stats').innerHTML = `
    <span class="stat">${total} pairs</span>
    <span class="stat"><b class="tag AAA">AAA</b> ${counts.AAA}</span>
    <span class="stat"><b class="tag AA">AA</b> ${counts.AA}</span>
    <span class="stat"><b class="tag AA18">Large only</b> ${counts.AA18}</span>
    <span class="stat"><b class="tag FAIL">Fail</b> ${counts.FAIL}</span>`;
}

function select(fg, bg, keepFocus = document.activeElement?.closest?.('#grid-wrap')) {
  state.sel = { fg, bg };
  renderGrid();
  if (keepFocus) document.querySelector(`.cell[data-fg="${fg}"][data-bg="${bg}"]`)?.focus({ preventScroll: true });
  renderDetail();
  const d = $('detail');
  d.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest' });
}

/* ---------- detail ---------- */
function renderDetail() {
  const d = $('detail');
  const sel = state.sel;
  if (!sel || sel.fg >= state.colors.length || sel.bg >= state.colors.length || sel.fg === sel.bg) {
    d.hidden = true;
    return;
  }
  d.hidden = false;
  const fg = state.colors[sel.fg];
  const bg = state.colors[sel.bg];
  const ratio = contrast(fg, bg);
  const pv = $('preview');
  pv.style.background = view(bg);
  pv.style.color = view(fg);
  const sim = $('d-sim');
  if (state.vision === 'normal') { sim.hidden = true; } else {
    const sr = contrast(view(fg), view(bg));
    sim.hidden = false;
    sim.innerHTML = `Preview simulates <b>${VISION_LABELS[state.vision].split(' (')[0].toLowerCase()}</b>: <code>${view(fg)}</code> on <code>${view(bg)}</code> ≈ ${formatRatio(sr)}:1${sr < 3 && ratio >= 3 ? ' <span class="no">— much weaker for these readers</span>' : ''}`;
  }
  $('d-ratio').textContent = formatRatio(ratio);
  $('d-pair').innerHTML = `<code>${fg}</code> text on <code>${bg}</code>`;
  const lc = apca(fg, bg);
  $('d-apca').innerHTML = `<span><abbr title="Accessible Perceptual Contrast Algorithm, proposed for WCAG 3">APCA</abbr> Lc <b>${lc.toFixed(1)}</b></span><span class="muted">${apcaUse(lc)}</span>`;
  const checks = [
    ['Body text AA', 4.5], ['Body text AAA', 7], ['Large text AA (≥24px / 18.66px bold)', 3],
    ['Large text AAA', 4.5], ['UI components & icons', 3],
  ];
  $('d-checks').innerHTML = checks.map(([label, t]) =>
    `<li><span>${label} <span class="muted">${t}:1</span></span><span class="res ${ratio >= t ? 'ok' : 'no'}">${ratio >= t ? '✓ Pass' : '✗ Fail'}</span></li>`).join('');

  const fixes = $('d-fixes');
  fixes.textContent = '';
  if (ratio >= 7) {
    fixes.innerHTML = '<p class="ok">Excellent — this pair passes every text check.</p>';
    return;
  }
  const h = document.createElement('h3');
  h.textContent = 'Closest fixes (same hue, adjusted lightness)';
  fixes.append(h);
  const targets = ratio < 4.5 ? [4.5, 7] : [7];
  let any = false;
  for (const t of targets) {
    for (const which of ['fg', 'bg']) {
      const s = which === 'fg' ? suggestFix(fg, bg, t) : suggestFix(bg, fg, t);
      if (!s) continue;
      any = true;
      const row = document.createElement('div');
      row.className = 'fix';
      row.innerHTML = `<span class="dot" style="background:${s.hex}"></span>
        <span class="fix-text">${which === 'fg' ? 'Text' : 'Background'} → <code>${s.hex}</code> <span class="muted">(${formatRatio(s.ratio)}:1, ${t === 7 ? 'AAA' : 'AA'})</span></span>`;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn ghost';
      b.textContent = 'Apply';
      b.setAttribute('aria-label', `Replace ${which === 'fg' ? fg : bg} with ${s.hex}`);
      b.addEventListener('click', () => {
        const idx = which === 'fg' ? sel.fg : sel.bg;
        const old = state.colors[idx];
        if (state.colors.includes(s.hex)) { toast(`${s.hex} is already in the palette`); return; }
        state.colors[idx] = s.hex;
        commit();
        $('swap').focus();
        toast(`Replaced ${old} with ${s.hex}`);
      });
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.className = 'btn ghost';
      copy.textContent = 'Copy';
      copy.setAttribute('aria-label', `Copy ${s.hex}`);
      copy.addEventListener('click', () => copyText(s.hex));
      const btns = document.createElement('span');
      btns.className = 'fix-btns';
      btns.append(b, copy);
      row.append(btns);
      fixes.append(row);
    }
  }
  if (!any) fixes.append(Object.assign(document.createElement('p'), { className: 'muted', textContent: 'No same-hue fix reaches the target — try a very dark or very light partner.' }));
}

async function copyText(text, done) {
  try { await navigator.clipboard.writeText(text); toast(done || `Copied ${text.length > 40 ? 'link' : text}`); }
  catch { toast('Copy failed — select and copy manually'); }
}

/* ---------- wiring ---------- */
$('add').addEventListener('click', () => {
  if (state.colors.length >= MAX) return;
  let c = randomColor();
  while (state.colors.includes(c)) c = randomColor();
  addColors([c]);
  const inputs = document.querySelectorAll('.swatch input[type=text]');
  inputs[inputs.length - 1]?.focus();
});
$('reset').addEventListener('click', () => { state.colors = [...SAMPLE]; state.sel = null; commit(); toast('Loaded sample palette'); });
$('clear').addEventListener('click', () => {
  if (state.colors.length && !confirm('Remove all colors from the palette?')) return;
  state.colors = []; state.sel = null; commit();
});
$('report').addEventListener('click', () => {
  if (state.colors.length < 2) { toast('Add at least two colors first'); return; }
  copyText(buildReport(state.colors, state.filter), 'Copied Markdown report');
});
$('share').addEventListener('click', () => { save(); copyText(location.href, 'Copied link'); });
$('swap').addEventListener('click', () => {
  if (!state.sel) return;
  select(state.sel.bg, state.sel.fg);
});
$('paste-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const found = extractColors($('paste').value);
  if (!found.length) { toast('No colors found in that text'); return; }
  const n = addColors(found);
  $('paste').value = '';
  toast(n ? `Imported ${n} color${n === 1 ? '' : 's'}` : (state.colors.length >= MAX ? `Palette is full (${MAX} max)` : 'Those colors are already in the palette'));
});
const visionSel = $('vision');
visionSel.innerHTML = VISION_TYPES.map((t) => `<option value="${t}">${VISION_LABELS[t]}</option>`).join('');
try { const v = localStorage.getItem(VISION_STORE); if (VISION_TYPES.includes(v)) state.vision = v; } catch { /* ignore */ }
visionSel.value = state.vision;
visionSel.addEventListener('change', () => {
  state.vision = visionSel.value;
  try { localStorage.setItem(VISION_STORE, state.vision); } catch { /* ignore */ }
  renderGrid();
  renderDetail();
});
document.querySelectorAll('input[name=filter]').forEach((r) => r.addEventListener('change', () => { state.filter = r.value; renderGrid(); }));
window.addEventListener('hashchange', () => { state.colors = load(); state.sel = null; renderSwatches(); renderGrid(); renderDetail(); });

// keyboard: arrow keys move between grid cells
$('grid-wrap').addEventListener('keydown', (e) => {
  const t = e.target.closest('.cell');
  if (!t || !t.dataset.fg) return;
  const moves = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
  const m = moves[e.key];
  if (!m) return;
  e.preventDefault();
  const n = state.colors.length;
  let r = +t.dataset.fg, c = +t.dataset.bg;
  for (let step = 0; step < n; step++) {
    r = (r + m[0] + n) % n; c = (c + m[1] + n) % n;
    const next = document.querySelector(`.cell[data-fg="${r}"][data-bg="${c}"]:not(.hidden-pair)`);
    if (next) { next.focus(); return; }
  }
});

state.colors = load();
commit();
