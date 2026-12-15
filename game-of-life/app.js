import * as L from './life.js';
import { PATTERNS } from './patterns.js';

const $ = (id) => document.getElementById(id);
const canvas = $('canvas');
const ctx = canvas.getContext('2d');
const stage = $('stage');
const STORE_KEY = 'game-of-life:v1';

// ---------- state ----------
const state = {
  world: L.createWorld(120, 80),
  spare: null,
  heat: new Float32Array(120 * 80),
  gen: 0,
  rule: L.CONWAY,
  ruleText: 'B3/S23',
  wrap: true,
  trails: true,
  gridLines: true,
  speed: 12,
  density: 0.3,
  running: false,
  tool: 'draw',
  stamp: null, // parsed pattern currently being placed
  stampId: null,
  history: [], // recent hashes for cycle detection
  start: null, // snapshot { cells, gen } taken just before the first generation after an edit
  startPending: true,
  status: 'Paused',
};
const view = { scale: 8, ox: 0, oy: 0, dpr: 1, cw: 0, ch: 0 };
let colors = {};
let dirty = true;
let hover = null; // world coords under pointer

// offscreen canvas at world resolution
const off = document.createElement('canvas');
const offCtx = off.getContext('2d');
let img = null;

// ---------- helpers ----------
function readColors() {
  const cs = getComputedStyle(document.documentElement);
  const hex = (name) => parseColor(cs.getPropertyValue(name).trim());
  colors = {
    cell: hex('--cell'),
    trail: hex('--trail'),
    board: hex('--board'),
    bg: cs.getPropertyValue('--bg').trim(),
    grid: cs.getPropertyValue('--grid').trim(),
    ghost: cs.getPropertyValue('--ghost').trim(),
    border: cs.getPropertyValue('--border').trim(),
  };
  dirty = true;
}
function parseColor(str) {
  const probe = document.createElement('canvas').getContext('2d');
  probe.fillStyle = str || '#000';
  probe.fillRect(0, 0, 1, 1);
  const d = probe.getImageData(0, 0, 1, 1).data;
  return [d[0], d[1], d[2]];
}

function setupOffscreen() {
  off.width = state.world.w;
  off.height = state.world.h;
  img = offCtx.createImageData(state.world.w, state.world.h);
}

function resizeCanvas() {
  const r = stage.getBoundingClientRect();
  view.dpr = window.devicePixelRatio || 1;
  const keepCenter = view.cw > 0;
  const cx = (view.cw / 2 - view.ox) / view.scale;
  const cy = (view.ch / 2 - view.oy) / view.scale;
  view.cw = r.width;
  view.ch = r.height;
  canvas.width = Math.round(r.width * view.dpr);
  canvas.height = Math.round(r.height * view.dpr);
  if (keepCenter) {
    view.ox = view.cw / 2 - cx * view.scale;
    view.oy = view.ch / 2 - cy * view.scale;
  }
  dirty = true;
}

function fit() {
  const pad = 16;
  const s = Math.min((view.cw - pad * 2) / state.world.w, (view.ch - pad * 2) / state.world.h);
  view.scale = Math.max(1, s);
  view.ox = (view.cw - state.world.w * view.scale) / 2;
  view.oy = (view.ch - state.world.h * view.scale) / 2;
  dirty = true;
}

function zoomAt(factor, sx, sy) {
  const ns = Math.min(64, Math.max(1, view.scale * factor));
  const wx = (sx - view.ox) / view.scale;
  const wy = (sy - view.oy) / view.scale;
  view.scale = ns;
  view.ox = sx - wx * ns;
  view.oy = sy - wy * ns;
  dirty = true;
}

function toWorld(sx, sy) {
  return [Math.floor((sx - view.ox) / view.scale), Math.floor((sy - view.oy) / view.scale)];
}

function resetHistory() {
  state.history = [];
}

function markEdited() {
  resetHistory();
  state.startPending = true;
  updateResetBtn();
  dirty = true;
  updateStats();
  scheduleSave();
}

// ---------- simulation ----------
function tick() {
  if (!state.spare || state.spare.w !== state.world.w || state.spare.h !== state.world.h) {
    state.spare = L.createWorld(state.world.w, state.world.h);
  }
  const prev = state.world;
  if (state.startPending) {
    state.start = { cells: prev.cells.slice(), gen: state.gen };
    state.startPending = false;
    updateResetBtn();
  }
  const { world } = L.step(prev, state.rule, state.wrap, state.spare);
  state.spare = prev;
  state.world = world;
  state.gen++;
  // trails: decay, and heat up cells that just died
  const heat = state.heat, a = prev.cells, b = world.cells;
  for (let i = 0; i < b.length; i++) {
    if (a[i] && !b[i]) heat[i] = 1;
    else if (heat[i] > 0) heat[i] = heat[i] < 0.04 ? 0 : heat[i] * 0.82;
  }
  dirty = true;
  detectStatus();
}

function detectStatus() {
  const pop = L.population(state.world);
  if (pop === 0) {
    state.status = 'Extinct';
    if (state.running) setRunning(false, 'Extinct');
    return;
  }
  const h = L.hashWorld(state.world);
  const at = state.history.lastIndexOf(h);
  state.history.push(h);
  if (state.history.length > 64) state.history.shift();
  if (at === -1) { state.status = state.running ? 'Evolving' : 'Paused'; return; }
  const period = state.history.length - 1 - at;
  if (period === 1) {
    state.status = 'Still life';
    if (state.running) setRunning(false, 'Still life');
  } else {
    state.status = `Oscillating · p${period}`;
  }
}

function setRunning(on, statusText) {
  state.running = on;
  $('playLabel').textContent = on ? 'Pause' : 'Play';
  $('play').setAttribute('aria-pressed', String(on));
  if (statusText) state.status = statusText;
  else state.status = on ? 'Evolving' : 'Paused';
  if (on) hideHint();
  updateStats();
  if (!on) scheduleSave();
}

// ---------- rendering ----------
function render() {
  const { world } = state;
  const d = img.data, c = world.cells, heat = state.heat;
  const [cr, cg, cb] = colors.cell, [tr, tg, tb] = colors.trail, [br, bg, bb] = colors.board;
  const trails = state.trails;
  for (let i = 0, p = 0; i < c.length; i++, p += 4) {
    if (c[i]) { d[p] = cr; d[p + 1] = cg; d[p + 2] = cb; }
    else if (trails && heat[i] > 0) {
      const t = heat[i];
      d[p] = br + (tr - br) * t; d[p + 1] = bg + (tg - bg) * t; d[p + 2] = bb + (tb - bb) * t;
    } else { d[p] = br; d[p + 1] = bg; d[p + 2] = bb; }
    d[p + 3] = 255;
  }
  offCtx.putImageData(img, 0, 0);

  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  ctx.fillStyle = colors.bg;
  ctx.fillRect(0, 0, view.cw, view.ch);
  ctx.imageSmoothingEnabled = false;
  const W = world.w * view.scale, H = world.h * view.scale;
  ctx.drawImage(off, view.ox, view.oy, W, H);

  // grid lines
  if (state.gridLines && view.scale >= 6) {
    ctx.strokeStyle = colors.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const x0 = Math.max(0, Math.floor(-view.ox / view.scale));
    const x1 = Math.min(world.w, Math.ceil((view.cw - view.ox) / view.scale));
    const y0 = Math.max(0, Math.floor(-view.oy / view.scale));
    const y1 = Math.min(world.h, Math.ceil((view.ch - view.oy) / view.scale));
    for (let x = x0; x <= x1; x++) {
      const px = Math.round(view.ox + x * view.scale) + 0.5;
      ctx.moveTo(px, view.oy + y0 * view.scale); ctx.lineTo(px, view.oy + y1 * view.scale);
    }
    for (let y = y0; y <= y1; y++) {
      const py = Math.round(view.oy + y * view.scale) + 0.5;
      ctx.moveTo(view.ox + x0 * view.scale, py); ctx.lineTo(view.ox + x1 * view.scale, py);
    }
    ctx.stroke();
  }
  // world border
  ctx.strokeStyle = colors.border;
  ctx.lineWidth = 1;
  ctx.strokeRect(Math.round(view.ox) - 0.5, Math.round(view.oy) - 0.5, Math.round(W) + 1, Math.round(H) + 1);

  // stamp ghost
  if (state.tool === 'stamp' && state.stamp && hover) {
    const [ox, oy] = stampOrigin(hover);
    ctx.fillStyle = colors.ghost;
    const s = view.scale;
    for (const [x, y] of state.stamp.cells) {
      let px = x + ox, py = y + oy;
      if (state.wrap) { px = ((px % world.w) + world.w) % world.w; py = ((py % world.h) + world.h) % world.h; }
      else if (px < 0 || py < 0 || px >= world.w || py >= world.h) continue;
      ctx.fillRect(view.ox + px * s, view.oy + py * s, Math.max(1, s), Math.max(1, s));
    }
  } else if (hover && view.scale >= 6 && (state.tool === 'draw' || state.tool === 'erase')) {
    const [x, y] = hover;
    if (x >= 0 && y >= 0 && x < world.w && y < world.h) {
      ctx.strokeStyle = colors.ghost;
      ctx.lineWidth = 2;
      ctx.strokeRect(view.ox + x * view.scale + 1, view.oy + y * view.scale + 1, view.scale - 2, view.scale - 2);
    }
  }
}

function stampOrigin([hx, hy]) {
  return [hx - Math.floor(state.stamp.w / 2), hy - Math.floor(state.stamp.h / 2)];
}

// ---------- stats / UI ----------
const fmt = new Intl.NumberFormat();
function updateStats() {
  $('gen').textContent = fmt.format(state.gen);
  $('pop').textContent = fmt.format(L.population(state.world));
  $('status').textContent = state.status;
  $('status').dataset.state = state.status.split(' ')[0].toLowerCase();
  updateResetBtn();
}

let hintHidden = false;
function hideHint() {
  if (hintHidden) return;
  hintHidden = true;
  $('hint').classList.add('hide');
}

function setTool(tool) {
  if (tool === 'stamp' && !state.stamp) tool = 'draw';
  state.tool = tool;
  const radio = document.querySelector(`input[name="tool"][value="${tool}"]`);
  if (radio) radio.checked = true;
  canvas.classList.toggle('pan', tool === 'pan');
  if (tool !== 'stamp') selectPattern(null, false);
  dirty = true;
}

function selectPattern(id, switchTool = true) {
  state.stampId = id;
  const p = id && PATTERNS.find((q) => q.id === id);
  state.stamp = p ? L.parsePattern(p.rle) : null;
  $('stampTool').disabled = !state.stamp;
  for (const b of $('patternList').children) b.setAttribute('aria-pressed', String(b.dataset.id === id));
  if (state.stamp && switchTool) setTool('stamp');
  dirty = true;
}

function buildPatternList() {
  const list = $('patternList');
  for (const p of PATTERNS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.id = p.id;
    b.title = p.note;
    b.setAttribute('aria-pressed', 'false');
    b.innerHTML = `<span class="k">${p.kind}</span><span class="n">${p.name}</span>`;
    b.addEventListener('click', () => {
      if (state.stampId === p.id) setTool('draw');
      else selectPattern(p.id);
    });
    list.appendChild(b);
  }
}

function setWorld(world, { keepHeat = false } = {}) {
  state.world = world;
  state.start = null;
  state.startPending = true;
  updateResetBtn();
  state.spare = null;
  if (!keepHeat || state.heat.length !== world.cells.length) state.heat = new Float32Array(world.cells.length);
  setupOffscreen();
}

function applyRule(text) {
  const r = L.parseRule(text);
  if (!r) return false;
  state.rule = r;
  state.ruleText = L.ruleToString(r);
  const sel = $('ruleSelect');
  const match = [...sel.options].find((o) => o.value === state.ruleText);
  sel.value = match ? state.ruleText : 'custom';
  $('customRuleWrap').hidden = !!match;
  $('customRule').value = state.ruleText;
  resetHistory();
  scheduleSave();
  return true;
}

function setSize(w, h) {
  const sel = $('sizeSelect');
  const val = `${w}x${h}`;
  if (![...sel.options].some((o) => o.value === val)) {
    const o = document.createElement('option');
    o.value = val;
    o.textContent = `Custom — ${w} × ${h}`;
    sel.appendChild(o);
  }
  sel.value = val;
  setWorld(L.resize(state.world, w, h));
  fit();
  markEdited();
}

// ---------- pointer input ----------
let drag = null;
const touches = new Map(); // pointerId -> [sx, sy] for active touch pointers
let pinch = null;
function pinchInfo() {
  const [a, b] = [...touches.values()];
  return { cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2, dist: Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1])) };
}
function startPinch() {
  // A second finger landed: undo whatever the first finger just painted and switch to pinch-zoom/pan.
  if (drag && drag.type === 'paint' && drag.changed) {
    for (let i = drag.changed.length - 1; i >= 0; i--) { const [x, y, v] = drag.changed[i]; L.set(state.world, x, y, v); }
    markEdited();
  }
  drag = null;
  canvas.classList.remove('panning');
  const p = pinchInfo();
  pinch = { ...p, scale: view.scale, wx: (p.cx - view.ox) / view.scale, wy: (p.cy - view.oy) / view.scale };
}
function paintCell(x, y) {
  if (drag.changed && drag.changed.length < 256) {
    const prev = L.get(state.world, x, y);
    if (prev !== drag.value) drag.changed.push([x, y, prev]);
  }
  L.set(state.world, x, y, drag.value);
}
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  canvas.focus({ preventScroll: true });
  const r = canvas.getBoundingClientRect();
  const sx = e.clientX - r.left, sy = e.clientY - r.top;
  canvas.setPointerCapture(e.pointerId);
  if (e.pointerType === 'touch') {
    touches.set(e.pointerId, [sx, sy]);
    if (touches.size >= 2) { if (touches.size === 2) startPinch(); return; }
  }
  if (e.button === 1 || e.button === 2 || state.tool === 'pan') {
    drag = { type: 'pan', sx, sy, ox: view.ox, oy: view.oy };
    canvas.classList.add('panning');
    return;
  }
  if (e.button !== 0) return;
  const [x, y] = toWorld(sx, sy);
  hideHint();
  if (state.tool === 'stamp' && state.stamp) {
    const [ox, oy] = stampOrigin([x, y]);
    L.stamp(state.world, state.stamp, ox, oy, state.wrap);
    markEdited();
    return;
  }
  const value = state.tool === 'erase' ? 0 : (L.get(state.world, x, y) ? 0 : 1);
  drag = { type: 'paint', value, x, y, changed: e.pointerType === 'touch' ? [] : null };
  paintCell(x, y);
  markEdited();
});
canvas.addEventListener('pointermove', (e) => {
  const r = canvas.getBoundingClientRect();
  const sx = e.clientX - r.left, sy = e.clientY - r.top;
  if (touches.has(e.pointerId)) {
    touches.set(e.pointerId, [sx, sy]);
    if (pinch && touches.size >= 2) {
      const p = pinchInfo();
      view.scale = Math.min(64, Math.max(1, pinch.scale * (p.dist / pinch.dist)));
      view.ox = p.cx - pinch.wx * view.scale;
      view.oy = p.cy - pinch.wy * view.scale;
      dirty = true;
      return;
    }
    if (pinch) return; // one finger left after a pinch: ignore until all are lifted
  }
  const w = toWorld(sx, sy);
  if (!hover || hover[0] !== w[0] || hover[1] !== w[1]) { hover = w; dirty = true; }
  if (!drag) return;
  if (drag.type === 'pan') {
    view.ox = drag.ox + (sx - drag.sx);
    view.oy = drag.oy + (sy - drag.sy);
    dirty = true;
  } else if (drag.type === 'paint') {
    line(drag.x, drag.y, w[0], w[1], paintCell);
    drag.x = w[0]; drag.y = w[1];
    markEdited();
  }
});
function endDrag(e) {
  if (e && touches.delete(e.pointerId)) {
    if (touches.size === 0) pinch = null;
    else if (touches.size === 1 && pinch) return; // keep ignoring until the last finger lifts
  }
  drag = null;
  canvas.classList.remove('panning');
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('pointerleave', () => { if (!drag) { hover = null; dirty = true; } });
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const r = canvas.getBoundingClientRect();
  zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
}, { passive: false });

function line(x0, y0, x1, y1, fn) {
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (let guard = 0; guard < 10000; guard++) {
    fn(x0, y0);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}

// ---------- controls ----------
function stepOnce() {
  if (state.running) setRunning(false);
  tick();
  if (state.status === 'Evolving') state.status = 'Paused';
  updateStats();
  hideHint();
  scheduleSave();
}
function updateResetBtn() {
  const b = $('reset');
  if (b) b.disabled = !state.start || (!state.startPending && state.gen === state.start.gen);
}
function resetToStart() {
  const s = state.start;
  if (!s || s.cells.length !== state.world.cells.length) return;
  if (state.running) setRunning(false);
  state.world.cells.set(s.cells);
  state.heat.fill(0);
  state.gen = s.gen;
  state.startPending = false;
  state.status = 'Paused';
  resetHistory();
  dirty = true;
  updateStats();
  updateResetBtn();
  scheduleSave();
}
function randomize() {
  L.randomize(state.world, state.density);
  state.heat.fill(0);
  state.gen = 0;
  state.status = state.running ? 'Evolving' : 'Paused';
  hideHint();
  markEdited();
}
function clearAll() {
  if (state.running) setRunning(false);
  state.world.cells.fill(0);
  state.heat.fill(0);
  state.gen = 0;
  state.status = 'Paused';
  markEdited();
}
function changeSpeed(delta) {
  state.speed = Math.min(60, Math.max(1, state.speed + delta));
  $('speed').value = state.speed;
  $('speedOut').textContent = state.speed;
  scheduleSave();
}

$('play').addEventListener('click', () => {
  if (!state.running && L.population(state.world) === 0) randomize();
  setRunning(!state.running);
});
$('step').addEventListener('click', stepOnce);
$('random').addEventListener('click', randomize);
$('reset').addEventListener('click', resetToStart);
$('clear').addEventListener('click', clearAll);
$('speed').addEventListener('input', (e) => { state.speed = +e.target.value; $('speedOut').textContent = state.speed; scheduleSave(); });
$('density').addEventListener('input', (e) => { state.density = e.target.value / 100; $('densityOut').textContent = e.target.value; scheduleSave(); });
$('wrap').addEventListener('change', (e) => { state.wrap = e.target.checked; resetHistory(); dirty = true; scheduleSave(); });
$('trails').addEventListener('change', (e) => { state.trails = e.target.checked; dirty = true; scheduleSave(); });
$('gridLines').addEventListener('change', (e) => { state.gridLines = e.target.checked; dirty = true; scheduleSave(); });
$('zoomIn').addEventListener('click', () => zoomAt(1.4, view.cw / 2, view.ch / 2));
$('zoomOut').addEventListener('click', () => zoomAt(1 / 1.4, view.cw / 2, view.ch / 2));
$('zoomFit').addEventListener('click', fit);
for (const r of document.querySelectorAll('input[name="tool"]')) {
  r.addEventListener('change', () => { if (r.checked) setTool(r.value); });
}
$('ruleSelect').addEventListener('change', (e) => {
  if (e.target.value === 'custom') {
    $('customRuleWrap').hidden = false;
    $('customRule').focus();
  } else {
    applyRule(e.target.value);
  }
});
$('customRule').addEventListener('change', (e) => {
  const ok = applyRule(e.target.value);
  e.target.setCustomValidity(ok ? '' : 'Use the form B3/S23');
  if (!ok) e.target.reportValidity();
  else { $('ruleSelect').value = [...$('ruleSelect').options].some((o) => o.value === state.ruleText) ? state.ruleText : 'custom'; $('customRuleWrap').hidden = false; }
});
$('sizeSelect').addEventListener('change', (e) => {
  const [w, h] = e.target.value.split('x').map(Number);
  setSize(w, h);
});

// import / export
const dlg = $('ioDialog');
$('importBtn').addEventListener('click', () => {
  $('ioTitle').textContent = 'Import pattern';
  $('ioHelp').textContent = 'Paste RLE or plaintext (.O.) pattern text. It replaces the grid and is centred.';
  $('ioText').value = '';
  $('ioText').readOnly = false;
  $('ioError').textContent = '';
  $('ioLoad').hidden = false;
  $('ioCopy').hidden = true;
  dlg.showModal();
  $('ioText').focus();
});
$('exportBtn').addEventListener('click', () => {
  $('ioTitle').textContent = 'Export pattern';
  $('ioHelp').textContent = 'The live cells as RLE — paste it into most Life programs, or back in here later.';
  $('ioText').value = `#N Exported from Game of Life (generation ${state.gen})\n` + L.toRle(state.world, state.ruleText);
  $('ioText').readOnly = true;
  $('ioError').textContent = '';
  $('ioLoad').hidden = true;
  $('ioCopy').hidden = false;
  dlg.showModal();
  $('ioText').select();
});
$('ioCopy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('ioText').value);
    $('ioCopy').textContent = 'Copied!';
  } catch {
    $('ioText').select();
    $('ioCopy').textContent = 'Press Ctrl+C';
  }
  setTimeout(() => { $('ioCopy').textContent = 'Copy'; }, 1500);
});
$('ioLoad').addEventListener('click', () => {
  const p = L.parsePattern($('ioText').value);
  if (!p.cells.length) { $('ioError').textContent = 'No live cells found in that text.'; return; }
  if (p.rule && !applyRule(p.rule)) { $('ioError').textContent = `Unsupported rule “${p.rule}”.`; return; }
  if (state.running) setRunning(false);
  let { w, h } = state.world;
  if (p.w + 8 > w || p.h + 8 > h) {
    w = Math.max(w, p.w + 20); h = Math.max(h, p.h + 20);
    setSize(w, h);
  }
  state.world.cells.fill(0);
  state.heat.fill(0);
  L.stamp(state.world, p, Math.floor((w - p.w) / 2), Math.floor((h - p.h) / 2), false);
  state.gen = 0;
  state.status = 'Paused';
  hideHint();
  markEdited();
  dlg.close();
});

// keyboard
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target;
  if (dlg.open) return;
  if (t.matches('input[type="text"], textarea, select')) return;
  const k = e.key;
  if (k === ' ') {
    if (t.matches('button, input[type="checkbox"], input[type="radio"], summary')) return;
    e.preventDefault();
    $('play').click();
  } else if (k === 'n' || k === 'N' || (k === 'ArrowRight' && !t.matches('input[type="range"], input[type="radio"]'))) {
    e.preventDefault(); stepOnce();
  } else if (k === 'Backspace' || (k === 'Home' && !t.matches('input[type="range"]'))) { e.preventDefault(); resetToStart(); }
  else if (k === 'r' || k === 'R') randomize();
  else if (k === 'c' || k === 'C') clearAll();
  else if (k === 'd' || k === 'D') setTool('draw');
  else if (k === 'e' || k === 'E') setTool('erase');
  else if (k === 'p' || k === 'P') setTool('pan');
  else if (k === 'f' || k === 'F') fit();
  else if (k === '+' || k === '=') zoomAt(1.4, view.cw / 2, view.ch / 2);
  else if (k === '-' || k === '_') zoomAt(1 / 1.4, view.cw / 2, view.ch / 2);
  else if (k === '[') changeSpeed(-2);
  else if (k === ']') changeSpeed(2);
  else if ((k === 'q' || k === 'Q') && state.stamp) { state.stamp = L.rotatePattern(state.stamp); dirty = true; }
  else if (k === 'Escape' && state.tool === 'stamp') setTool('draw');
});

// ---------- persistence ----------
let saveTimer = 0;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 400);
}
function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({
      w: state.world.w, h: state.world.h,
      rle: L.toRle(state.world, state.ruleText),
      at: bboxOrigin(state.world),
      gen: state.gen,
      rule: state.ruleText, wrap: state.wrap, trails: state.trails, gridLines: state.gridLines,
      speed: state.speed, density: state.density,
    }));
  } catch { /* storage unavailable — fine */ }
}
function bboxOrigin(world) {
  let mx = Infinity, my = Infinity;
  for (let y = 0; y < world.h; y++) for (let x = 0; x < world.w; x++) {
    if (world.cells[y * world.w + x]) { if (x < mx) mx = x; if (y < my) my = y; }
  }
  return mx === Infinity ? [0, 0] : [mx, my];
}
window.addEventListener("pagehide", save);
document.addEventListener("visibilitychange", () => { if (document.hidden) save(); });
function load() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch { s = null; }
  return s && typeof s === 'object' ? s : null;
}

// ---------- boot ----------
function boot() {
  buildPatternList();
  readColors();
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', readColors);

  const saved = load();
  let w = 120, h = 80;
  if (saved && Number.isInteger(saved.w) && Number.isInteger(saved.h) && saved.w >= 8 && saved.h >= 8 && saved.w <= 1000 && saved.h <= 1000) {
    w = saved.w; h = saved.h;
  }
  setWorld(L.createWorld(w, h));
  const sel = $('sizeSelect');
  if (![...sel.options].some((o) => o.value === `${w}x${h}`)) {
    const o = document.createElement('option'); o.value = `${w}x${h}`; o.textContent = `Custom — ${w} × ${h}`; sel.appendChild(o);
  }
  sel.value = `${w}x${h}`;

  if (saved) {
    applyRule(saved.rule || 'B3/S23');
    state.wrap = saved.wrap !== false;
    state.trails = saved.trails !== false;
    state.gridLines = saved.gridLines !== false;
    state.speed = Math.min(60, Math.max(1, +saved.speed || 12));
    state.density = Math.min(0.8, Math.max(0.05, +saved.density || 0.3));
    state.gen = Number.isFinite(saved.gen) ? saved.gen : 0;
    const p = L.parsePattern(saved.rle || '');
    const at = Array.isArray(saved.at) && saved.at.every(Number.isInteger) ? saved.at
      : [Math.floor((w - p.w) / 2), Math.floor((h - p.h) / 2)];
    L.stamp(state.world, p, at[0], at[1], false);
  } else {
    const gun = L.parsePattern(PATTERNS.find((p) => p.id === 'gun').rle);
    L.stamp(state.world, gun, 4, 4, false);
    $('hint').innerHTML = 'Press <kbd>Space</kbd> to fire the glider gun — or click and drag to draw your own cells.';
  }
  $('wrap').checked = state.wrap;
  $('trails').checked = state.trails;
  $('gridLines').checked = state.gridLines;
  $('speed').value = state.speed; $('speedOut').textContent = state.speed;
  $('density').value = Math.round(state.density * 100); $('densityOut').textContent = Math.round(state.density * 100);

  resizeCanvas();
  fit();
  new ResizeObserver(() => { resizeCanvas(); }).observe(stage);
  updateStats();
  requestAnimationFrame(frame);
}

let last = performance.now(), acc = 0;
function frame(now) {
  const dt = Math.min(250, now - last);
  last = now;
  if (state.running) {
    acc += dt;
    const interval = 1000 / state.speed;
    let steps = 0;
    while (acc >= interval && steps < 4 && state.running) { tick(); acc -= interval; steps++; }
    if (steps === 4) acc = 0;
    if (steps) updateStats();
  } else acc = 0;
  if (dirty) { render(); dirty = false; }
  requestAnimationFrame(frame);
}

boot();
