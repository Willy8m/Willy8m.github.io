import { NUTRIENTS, GROUPS, ACTIVITY, DEFAULT_PROFILE, sanitizeProfile, computeNeeds, effectiveNeeds } from './nutrients.js';
import { FOODS, FOODS_BY_ID, CATEGORIES, SAMPLE_BASKET, portionOf } from './foods.js';
import { matchRecipes } from './recipes.js';
import { itemNutrients, basketTotals, daysCovered, assess, fmtAmount, fmtDays, suggestComplements, scaleTotals, listToText } from './basket.js';

const KEY = 'nutri-basket:v1';
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const NBY = Object.fromEntries(NUTRIENTS.map(n => [n.key, n]));
const SHORT = { kcal: 'kcal', protein: 'Prot', carbs: 'Carb', sugars: 'Sug', fat: 'Fat', satfat: 'Sat', fiber: 'Fib', sodium: 'Na', potassium: 'K', calcium: 'Ca', iron: 'Fe', magnesium: 'Mg', zinc: 'Zn', vitA: 'A', vitC: 'C', vitD: 'D', vitE: 'E', b12: 'B12', folate: 'B9' };

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && Array.isArray(s.list)) {
      return {
        profile: sanitizeProfile(s.profile), overrides: s.overrides || {},
        planDays: clampPlan(s.planDays),
        list: s.list.filter(i => FOODS_BY_ID[i.id]).map(i => ({ id: i.id, grams: Math.max(0, +i.grams || 0), done: !!i.done })),
        cat: s.cat || 'all', sugMode: s.sugMode === 'plan' ? 'plan' : 'day', compact: !!s.compact, recMode: s.recMode === 'near' ? 'near' : 'ready', fresh: false,
      };
    }
  } catch { /* ignore */ }
  return { profile: { ...DEFAULT_PROFILE }, overrides: {}, planDays: 7, list: [], cat: 'all', sugMode: 'day', compact: false, recMode: 'ready', fresh: true };
}
function clampPlan(v) { const n = Math.round(+v); return n >= 1 && n <= 60 ? n : 7; }
let state = load();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ ...state, fresh: undefined })); } catch { /* quota */ } };

let toastT;
let toastUndo = null;
// toast(msg) — or toast(msg, undoFn) to offer an Undo button for a few seconds.
function toast(msg, undo) {
  const t = $('#toast'), act = $('#toastAct');
  $('#toastMsg').textContent = msg;
  toastUndo = undo || null;
  act.hidden = !undo;
  t.classList.toggle('has-act', !!undo);
  t.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => { t.classList.remove('show'); toastUndo = null; act.hidden = true; }, undo ? 6000 : 1800);
}
$('#toastAct').addEventListener('click', () => {
  const fn = toastUndo; if (!fn) return;
  toastUndo = null; fn();
});
// Snapshot the list so a destructive action can be undone.
function undoable(msg) {
  const snap = state.list.map(i => ({ ...i })), plan = state.planDays;
  return () => toast(msg, () => {
    state.list = snap; state.planDays = plan; $('#planDays').value = plan;
    save(); render(); toast('Restored');
  });
}

/* ---------- catalogue ---------- */
let query = '';
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
function renderCats() {
  const all = [{ key: 'all', label: 'Todo', en: 'All', emoji: '🛒' }, ...CATEGORIES];
  $('#cats').innerHTML = all.map(c => `<button type="button" class="chip" data-cat="${c.key}" aria-pressed="${state.cat === c.key}" title="${esc(c.en)}">${c.emoji} ${esc(c.label)}</button>`).join('');
}
function renderCatalog() {
  const q = norm(query.trim());
  const inList = Object.fromEntries(state.list.map(i => [i.id, i]));
  const foods = FOODS.filter(f => (q ? norm(f.name + ' ' + f.en + ' ' + f.id).includes(q) : state.cat === 'all' || f.cat === state.cat));
  $('#catalog').innerHTML = foods.length ? foods.map(f => {
    const it = inList[f.id];
    const packs = it ? Math.round(it.grams / f.pack * 10) / 10 : 0;
    return `<button type="button" class="prod" data-add="${f.id}" aria-label="Add ${esc(f.name)} (${esc(f.en)}), ${esc(f.packLabel)}${it ? `, ${packs} in list` : ''}">
      <span class="em" aria-hidden="true">${f.emoji}</span><span class="nm">${esc(f.name)}</span><span class="sub">${esc(f.packLabel)}</span>
      ${it ? `<span class="badge" aria-hidden="true">${packs}</span>` : ''}</button>`;
  }).join('') : `<p class="noresults">No product matches “${esc(query)}”.</p>`;
}

/* ---------- list ---------- */
let newIds = new Set(); // ids to animate on the next list render
function addFood(id, grams) {
  const f = FOODS_BY_ID[id]; if (!f) return;
  const it = state.list.find(i => i.id === id);
  if (it) { it.grams += grams ?? f.pack; it.done = false; } else { state.list.unshift({ id, grams: grams ?? f.pack, done: false }); newIds.add(id); }
  save(); render();
  toast(`${f.emoji} ${f.name} added`);
}

function minibars(nut, needsDay) {
  const CAP = 3; // bar height scale: 3 days of needs
  let bars = '', labels = '', prevGroup = null;
  for (const n of NUTRIENTS) {
    const days = needsDay[n.key] > 0 ? nut[n.key] / needsDay[n.key] : 0;
    const h = Math.min(days, CAP) / CAP * 100;
    const gap = prevGroup && prevGroup !== n.group ? ' gap' : '';
    prevGroup = n.group;
    const tip = `${n.label}: ${fmtAmount(nut[n.key], n.unit)} · ${fmtDays(days)} of ${n.kind === 'limit' ? 'daily limit' : 'daily need'}`;
    bars += `<span class="mb${days > CAP ? ' cap' : ''}${n.kind === 'limit' ? ' lim' : ''}${gap}" style="--c:${n.color};--h:${h.toFixed(1)}" title="${esc(tip)}"><i></i></span>`;
    labels += `<span class="${gap.trim()}" aria-hidden="true">${SHORT[n.key]}</span>`;
  }
  return `<div class="minibars" style="--one:${(100 / CAP).toFixed(2)}" role="img" aria-label="Nutrient bars, dashed line marks one day of needs">${bars}</div><div class="mblabels">${labels}</div>`;
}

function richIn(nut, needsDay) {
  const ranked = NUTRIENTS.filter(n => n.kind === 'target' && n.key !== 'kcal')
    .map(n => ({ n, d: needsDay[n.key] > 0 ? nut[n.key] / needsDay[n.key] : 0 }))
    .sort((a, b) => b.d - a.d).slice(0, 3).filter(x => x.d >= 0.1);
  const e = needsDay.kcal > 0 ? nut.kcal / needsDay.kcal : 0;
  const lim = NUTRIENTS.filter(n => n.kind === 'limit').map(n => ({ n, d: nut[n.key] / needsDay[n.key] })).filter(x => x.d >= 1).sort((a, b) => b.d - a.d)[0];
  let s = `<span><b>${fmtDays(e)}</b> energy</span>`;
  if (ranked.length) s += `<span>· rich in ${ranked.map(x => `<span><i class="dot" style="background:${x.n.color}"></i><b>${x.n.label}</b> ${fmtDays(x.d)}</span>`).join(', ')}</span>`;
  if (lim) s += `<span>· ⚠ ${lim.n.label} ${fmtDays(lim.d)} of limit</span>`;
  return s;
}

function renderList(needsDay) {
  const ul = $('#items');
  $('#empty').hidden = state.list.length > 0;
  $('#clearBtn').hidden = !state.list.length;
  $('#copyBtn').hidden = !state.list.length;
  $('#jumpTotals').hidden = !state.list.length;
  $('#viewBtn').setAttribute('aria-pressed', String(state.compact));
  ul.classList.toggle('compact', state.compact);
  $('#listCount').textContent = state.list.length ? String(state.list.length) : '';
  ul.innerHTML = state.list.map((it, idx) => {
    const f = FOODS_BY_ID[it.id];
    const nut = itemNutrients(f, it.grams);
    const packs = Math.round(it.grams / f.pack * 100) / 100;
    return `<li class="item${it.done ? ' done' : ''}${newIds.has(it.id) ? ' new' : ''}" data-idx="${idx}">
      <div class="irow">
        <input type="checkbox" class="check" data-act="done" ${it.done ? 'checked' : ''} aria-label="Got ${esc(f.name)}">
        <span class="iem" aria-hidden="true">${f.emoji}</span>
        <div class="ititle"><div class="iname">${esc(f.name)}</div><div class="ien">${esc(f.en)} · ${esc(f.packLabel)}</div></div>
        <div class="qty">
          <button type="button" data-act="dec" aria-label="One pack less">−</button>
          <input type="number" min="0" step="any" inputmode="decimal" value="${Math.round(it.grams)}" data-act="grams" aria-label="Grams of ${esc(f.name)}"><em>g</em>
          <button type="button" data-act="inc" aria-label="One pack more">+</button>
        </div>
        <span class="packs">${packs} × pack</span>
        <button type="button" class="icon-btn" data-act="del" aria-label="Remove ${esc(f.name)}">✕</button>
      </div>
      ${state.compact ? '' : `<div class="rich">${richIn(nut, needsDay)}</div>
      ${minibars(nut, needsDay)}`}
    </li>`;
  }).join('');
  newIds.clear();
}

/* ---------- totals ---------- */
function renderTotals(needsDay) {
  const { totals, grams } = basketTotals(state.list, FOODS_BY_ID);
  const days = daysCovered(totals, needsDay);
  const plan = state.planDays;
  const { gaps, over } = assess(days, plan);
  const empty = !state.list.length;
  const pill = (k, extra = '') => `<span class="pill" style="--c:${NBY[k].color}">${NBY[k].label} ${extra}</span>`;
  $('#summary').innerHTML = `
    <div class="stat"><div class="k">Energy covers</div><div class="v">${fmtDays(days.kcal).replace(' d', '')} <small>days</small></div></div>
    <div class="stat"><div class="k">Basket</div><div class="v">${(grams / 1000).toFixed(1)} <small>kg · ${state.list.length} items</small></div></div>
    <div class="stat wide"><div class="k">Short of ${plan} day${plan > 1 ? 's' : ''}</div><div class="pills">${empty ? '<span class="muted">Add products to see gaps.</span>' : gaps.length ? gaps.map(k => pill(k, fmtDays(days[k]))).join('') : '<span class="pill none">Every target covered 🎉</span>'}</div></div>
    ${over.length ? `<div class="stat wide"><div class="k">Over the ${plan}-day limit</div><div class="pills">${over.map(k => pill(k, fmtDays(days[k]))).join('')}</div></div>` : ''}`;

  const axisMax = Math.max(Math.ceil(plan * 1.5), plan + 2);
  const step = axisMax <= 16 ? 1 : axisMax <= 40 ? 5 : 10;
  const labelEvery = axisMax <= 12 ? (axisMax <= 8 ? 1 : 2) : step * (axisMax / step > 8 ? 2 : 1);
  let scale = '';
  for (let d = 0; d <= axisMax; d += labelEvery) scale += `<span style="left:${d / axisMax * 100}%">${d}${d === 0 ? '' : 'd'}</span>`;
  const axis = `<div class="axis" aria-hidden="true"><span></span><div class="scale">${scale}</div><span></span></div>`;

  let html = '', group = null;
  for (const n of NUTRIENTS) {
    if (n.group !== group) { group = n.group; html += `<div class="group-title">${GROUPS[group]}</div>${axis}`; }
    const d = days[n.key];
    const w = Math.min(d / axisMax, 1) * 100;
    const isOver = n.kind === 'limit' && d > plan;
    const isShort = n.kind === 'target' && d < plan && !empty;
    const label = `${n.label}: ${fmtAmount(totals[n.key], n.unit)}, ${fmtDays(d).replace(' d', ' days')} of ${n.kind === 'limit' ? 'daily limit' : 'daily need'} (${fmtAmount(needsDay[n.key], n.unit)} per day)`;
    html += `<div class="trow" role="img" aria-label="${esc(label)}">
      <div class="tlabel" title="${esc(n.label)}"><i style="--c:${n.color}"></i>${esc(n.label)}${n.kind === 'limit' ? '<small>limit</small>' : ''}</div>
      <div class="track${n.kind === 'limit' ? ' lim' : ''}${isOver ? ' over' : ''}" style="--c:${n.color};--step:${(100 / axisMax * step).toFixed(4)}%">
        <div class="fill" style="width:${w.toFixed(2)}%"></div>
        <div class="ticks"></div>
        <div class="target" style="left:${(plan / axisMax * 100).toFixed(2)}%"></div>
        ${d > axisMax ? '<span class="more">▸</span>' : ''}
      </div>
      <div class="tval"><b class="${isOver ? 'over' : isShort ? 'short' : ''}">${fmtDays(d)}</b><small>${fmtAmount(totals[n.key], n.unit)}</small></div>
    </div>`;
  }
  $('#totals').innerHTML = html;
}

/* ---------- complementary suggestions ---------- */
const skipped = new Set(); // dismissed for this session only
let lastSug = [];
const roundG = (g) => (g >= 200 ? Math.round(g / 10) * 10 : Math.round(g));

// Build suggestions for the current mode.
//  day : balance an average day (basket ÷ plan days) with one portion a day.
//  plan: balance the whole plan with 1…~4 portions a week per product.
function buildSuggestions(needsDay) {
  const plan = state.planDays;
  const people = state.profile.people;
  const { totals } = basketTotals(state.list, FOODS_BY_ID);
  if (state.sugMode === 'day') {
    const res = suggestComplements({
      totals: scaleTotals(totals, 1 / plan), needs: needsDay, horizon: 1, foods: FOODS,
      amountOf: (f) => portionOf(f) * people, max: 4, exclude: [...skipped],
    });
    res.picks = res.picks.map(p => ({ ...p, perDay: p.grams, grams: roundG(p.grams * plan) }));
    return res;
  }
  const maxPortions = Math.max(1, Math.ceil(plan * 4 / 7));
  const res = suggestComplements({
    totals, needs: needsDay, horizon: plan, foods: FOODS, max: 5, exclude: [...skipped],
    amountOf: (f) => Array.from({ length: maxPortions }, (_, i) => (i + 1) * portionOf(f) * people),
  });
  res.picks = res.picks.map(p => ({ ...p, grams: roundG(p.grams) }));
  return res;
}

function renderSuggestions(needsDay) {
  const plan = state.planDays;
  document.querySelectorAll('[name="sugMode"]').forEach(r => { r.checked = r.value === state.sugMode; });
  $('#sugPlanLabel').textContent = plan === 7 ? 'Whole week' : `Whole ${plan} day${plan > 1 ? 's' : ''}`;
  const list = $('#sugList'), note = $('#sugNote'), foot = $('#sugFoot');
  lastSug = [];
  if (!state.list.length) {
    note.innerHTML = 'Add a few products and you will get suggestions that fill the gaps of your basket — for a balanced day and a balanced week.';
    list.innerHTML = ''; foot.innerHTML = ''; return;
  }
  const res = buildSuggestions(needsDay);
  lastSug = res.picks;
  const day = state.sugMode === 'day';
  const scope = day ? 'an average day' : `the whole ${plan}-day plan`;
  const missing = res.of - res.before.length;
  if (!missing) note.innerHTML = `Your basket already covers every target for <b>${scope}</b>. 🎉`;
  else if (!res.picks.length) note.innerHTML = `<b>${res.before.length}/${res.of}</b> targets covered for ${scope}. Nothing in the catalogue fills the rest without pushing sugar, salt or saturated fat over budget${skipped.size ? ' (some suggestions are hidden)' : ''}.`;
  else note.innerHTML = `For ${scope} your basket covers <b>${res.before.length}/${res.of}</b> nutrient targets. Adding these brings it to <b>${res.after.length}/${res.of}</b>${day ? ' — one portion a day each' : ''}:`;
  list.innerHTML = res.picks.map((p, i) => {
    const f = FOODS_BY_ID[p.id];
    const packs = Math.round(p.grams / f.pack * 10) / 10;
    const amt = day
      ? `${fmtAmount(p.perDay, 'g')} a day · ${fmtAmount(p.grams, 'g')} for ${plan} day${plan > 1 ? 's' : ''}`
      : `${fmtAmount(p.grams, 'g')} · ≈ ${packs} × ${f.packLabel}`;
    const fills = p.fills.map(k => `<span class="pill" style="--c:${NBY[k].color}">${NBY[k].label}</span>`).join('');
    return `<li class="sug">
      <span class="em" aria-hidden="true">${f.emoji}</span>
      <div><div class="nm">${esc(f.name)} <span class="en">${esc(f.en)}</span></div>
        <div class="amt">${amt}</div><div class="pills" aria-label="Fills">${fills}</div></div>
      <div class="sug-act"><button type="button" class="btn primary small add" data-sug="${i}" aria-label="Add ${fmtAmount(p.grams, 'g')} of ${esc(f.name)} to the list">+ Add</button>
      <button type="button" class="icon-btn" data-skip="${p.id}" aria-label="Not ${esc(f.name)}, suggest something else" title="Suggest something else">✕</button></div>
    </li>`;
  }).join('');
  foot.innerHTML = (res.picks.length > 1 ? `<button type="button" class="btn ghost small" id="sugAll">Add all ${res.picks.length}</button>` : '<span></span>')
    + (skipped.size ? `<button type="button" class="linkish" id="sugReset">Show ${skipped.size} hidden</button>` : '');
}

$('.suggest').addEventListener('change', (e) => {
  if (e.target.name !== 'sugMode') return;
  state.sugMode = e.target.value === 'plan' ? 'plan' : 'day'; save();
  renderSuggestions(effectiveNeeds(state.profile, state.overrides));
});
$('.suggest').addEventListener('click', (e) => {
  const add = e.target.closest('[data-sug]'), skip = e.target.closest('[data-skip]');
  if (add) {
    const p = lastSug[+add.dataset.sug]; if (!p) return;
    addFood(p.id, p.grams);
    const next = $('#sugList [data-sug]'); (next || $('#sugTitle')).focus?.();
  } else if (skip) {
    skipped.add(skip.dataset.skip);
    renderSuggestions(effectiveNeeds(state.profile, state.overrides));
    const next = $('#sugList [data-skip]'); if (next) next.focus();
  } else if (e.target.id === 'sugAll') {
    const n = lastSug.length;
    for (const p of lastSug) {
      const it = state.list.find(i => i.id === p.id);
      if (it) { it.grams += p.grams; it.done = false; } else { state.list.unshift({ id: p.id, grams: p.grams, done: false }); newIds.add(p.id); }
    }
    save(); render(); toast(`${n} complementary products added`);
  } else if (e.target.id === 'sugReset') {
    skipped.clear(); renderSuggestions(effectiveNeeds(state.profile, state.overrides));
  }
});

/* ---------- recipes from the basket ---------- */
let recShowAll = false;
let lastRec = [];
const REC_LIMIT = 6;
function renderRecipes(needsDay) {
  const people = state.profile.people;
  document.querySelectorAll('[name="recMode"]').forEach(r => { r.checked = r.value === state.recMode; });
  const note = $('#recNote'), ul = $('#recList'), foot = $('#recFoot');
  lastRec = [];
  if (!state.list.length) {
    $('#recCount').textContent = '';
    note.textContent = 'Add products and you will see home recipes you can cook with them — and which ones need just one or two more items.';
    ul.innerHTML = ''; foot.innerHTML = ''; return;
  }
  const perPerson = Object.fromEntries(Object.entries(needsDay).map(([k, v]) => [k, v / people]));
  const { totals } = basketTotals(state.list, FOODS_BY_ID);
  const { gaps } = assess(daysCovered(totals, needsDay), state.planDays);
  const all = matchRecipes({ list: state.list, foodsById: FOODS_BY_ID, perPerson, gaps });
  const ready = all.filter(m => !m.missing.length), near = all.filter(m => m.missing.length);
  $('#recCount').textContent = ready.length ? String(ready.length) : '';
  let shown;
  if (state.recMode === 'ready') {
    shown = ready.length ? ready : near;
    note.innerHTML = ready.length
      ? `You can cook <b>${ready.length}</b> recipe${ready.length > 1 ? 's' : ''} with what is in your list${near.length ? ` — ${near.length} more need just one or two items (<b>Almost there</b>)` : ''}.`
      : near.length ? 'Nothing is complete yet. These recipes need just one or two more items:' : '';
  } else {
    shown = near;
    note.innerHTML = near.length ? 'Add the missing one or two items and you can also cook these:' : '';
  }
  if (!shown.length) {
    note.innerHTML = ready.length
      ? 'Every recipe that matches your basket is already complete — see <b>Ready to cook</b>.'
      : 'No recipe matches yet — try adding a main ingredient like eggs, pulses, chicken, fish or pasta.';
    ul.innerHTML = ''; foot.innerHTML = ''; return;
  }
  lastRec = shown;
  const list = recShowAll ? shown : shown.slice(0, REC_LIMIT);
  const name = (id) => FOODS_BY_ID[id].name;
  const gapSet = new Set(gaps);
  ul.innerHTML = list.map((m, i) => {
    const r = m.recipe;
    const ok = !m.missing.length;
    const status = ok
      ? `✓ You have everything · makes ≈ ${m.servings > 30 ? '30+' : m.servings} serving${m.servings === 1 ? '' : 's'}`
      : `Missing: ${m.missing.map(name).join(', ')}`;
    const pills = m.rich.map(k => `<span class="pill${gapSet.has(k) ? ' gap' : ''}" style="--c:${NBY[k].color}" title="${gapSet.has(k) ? 'Helps a gap in your basket' : 'Good source'}">${NBY[k].label}</span>`).join('');
    const ingRows = r.ing.map(ing => {
      const id = ing.ids.find(x => m.have.includes(x) || m.optHave.includes(x)) ?? ing.ids[0];
      const missing = !ing.opt && m.missing.includes(ing.ids[0]);
      const alt = ing.ids.length > 1 ? ` <span class="ing-opt">(or ${ing.ids.filter(x => x !== id).map(name).join(' / ')})</span>` : '';
      const cls = missing ? 'ing-miss' : ing.opt ? 'ing-opt' : '';
      return `<li class="${cls}">${FOODS_BY_ID[id].emoji} ${esc(name(id))} — ${fmtAmount(ing.g * people, 'g')}${alt}${ing.opt ? ' · optional' : ''}${missing ? ' · not in list' : ''}</li>`;
    }).join('');
    return `<li class="rec${ok ? ' ready' : ''}">
      <div class="rec-top"><span class="em" aria-hidden="true">${r.emoji}</span><div class="nm">${esc(r.name)}</div><div class="en">${esc(r.en)}</div></div>
      <div class="rec-meta"><span>⏱ <b>${r.mins} min</b></span><span><b>${Math.round(m.kcal)}</b> kcal / serving</span></div>
      <div class="rec-status${ok ? '' : ' miss'}">${esc(status)}</div>
      ${pills ? `<div class="pills" aria-label="Rich in">${pills}</div>` : ''}
      <details><summary>Ingredients &amp; method${people > 1 ? ` · for ${people}` : ''}</summary>
        <ul>${ingRows}</ul><ol>${r.steps.map(st => `<li>${esc(st)}</li>`).join('')}</ol></details>
      ${ok ? '' : `<div class="rec-act"><button type="button" class="btn primary small" data-rec="${i}" aria-label="Add ${esc(m.missing.map(name).join(' and '))} for ${esc(r.name)}">+ Add missing</button></div>`}
    </li>`;
  }).join('');
  foot.innerHTML = shown.length > REC_LIMIT
    ? `<button type="button" class="linkish" id="recMore">${recShowAll ? 'Show fewer' : `Show all ${shown.length}`}</button>` : '';
}
$('.recipes').addEventListener('change', (e) => {
  if (e.target.name !== 'recMode') return;
  state.recMode = e.target.value === 'near' ? 'near' : 'ready'; recShowAll = false; save();
  renderRecipes(effectiveNeeds(state.profile, state.overrides));
});
$('.recipes').addEventListener('click', (e) => {
  const b = e.target.closest('[data-rec]');
  if (b) {
    const m = lastRec[+b.dataset.rec]; if (!m) return;
    const undo = undoable(`Added ${m.missing.map(id => FOODS_BY_ID[id].name).join(', ')} for ${m.recipe.name}`);
    for (const id of m.missing) {
      const f = FOODS_BY_ID[id];
      if (!state.list.some(i => i.id === id)) { state.list.unshift({ id, grams: f.pack, done: false }); newIds.add(id); }
    }
    save(); render(); undo();
    const next = $('#recList [data-rec]'); (next || $('#recTitle')).focus();
  } else if (e.target.id === 'recMore') {
    recShowAll = !recShowAll; renderRecipes(effectiveNeeds(state.profile, state.overrides));
    $('#recMore')?.focus();
  }
});

function renderProfileSummary() {
  const p = state.profile;
  const kcal = effectiveNeeds(p, state.overrides).kcal;
  $('#profileSummary').textContent = `${p.people > 1 ? p.people + ' people · ' : ''}${Math.round(kcal).toLocaleString('en')} kcal/day`;
}

function render() {
  const needsDay = effectiveNeeds(state.profile, state.overrides);
  renderProfileSummary();
  renderCatalog();
  renderList(needsDay);
  renderTotals(needsDay);
  renderSuggestions(needsDay);
  renderRecipes(needsDay);
}

/* ---------- profile dialog ---------- */
const dlg = $('#profileDlg');
const form = $('#profileForm');
$('#palSel').innerHTML = ACTIVITY.map(a => `<option value="${a.pal}">${esc(a.label)}</option>`).join('');

function draftProfile() {
  const fd = new FormData(form);
  return sanitizeProfile({ sex: fd.get('sex'), age: fd.get('age'), weight: fd.get('weight'), height: fd.get('height'), pal: fd.get('pal'), people: fd.get('people') });
}
function renderNeedsTable(keepValues) {
  const base = computeNeeds(draftProfile());
  const prev = keepValues ? Object.fromEntries([...form.querySelectorAll('[data-need]')].map(i => [i.dataset.need, i.value])) : state.overrides;
  $('#needsTable').innerHTML = NUTRIENTS.map(n => {
    const v = prev[n.key] ?? '';
    return `<label class="nrow"><span class="nl"><i style="--c:${n.color}"></i>${esc(n.label)}<small>${n.kind === 'limit' ? 'max' : 'estimate'} ${fmtAmount(base[n.key], n.unit)}</small></span>
      <span class="in${v !== '' ? ' custom' : ''}"><input type="number" min="0" step="any" inputmode="decimal" data-need="${n.key}" placeholder="${base[n.key]}" value="${esc(v)}" aria-label="${esc(n.label)} per day in ${n.unit}"><em>${n.unit}</em></span></label>`;
  }).join('');
}
function openProfile() {
  const p = state.profile;
  form.sex.value = p.sex; form.age.value = p.age; form.weight.value = p.weight; form.height.value = p.height; form.people.value = p.people;
  const pal = ACTIVITY.reduce((a, b) => Math.abs(b.pal - p.pal) < Math.abs(a.pal - p.pal) ? b : a);
  form.pal.value = String(pal.pal);
  renderNeedsTable(false);
  dlg.showModal();
}
form.addEventListener('input', (e) => {
  if (e.target.dataset.need) { e.target.parentElement.classList.toggle('custom', e.target.value !== ''); return; }
  const focused = document.activeElement;
  renderNeedsTable(true);
  if (focused && focused.isConnected) focused.focus();
});
form.addEventListener('change', (e) => { if (e.target.name) renderNeedsTable(true); });
$('#resetOverrides').addEventListener('click', () => { form.querySelectorAll('[data-need]').forEach(i => { i.value = ''; i.parentElement.classList.remove('custom'); }); });
dlg.addEventListener('close', () => {
  if (dlg.returnValue !== 'save') return;
  state.profile = draftProfile();
  const ov = {};
  form.querySelectorAll('[data-need]').forEach(i => { const v = parseFloat(i.value); if (v > 0) ov[i.dataset.need] = v; });
  state.overrides = ov;
  save(); render(); toast('Needs updated');
});
$('#saveProfile').addEventListener('click', (e) => {
  if (!form.reportValidity()) { e.preventDefault(); return; }
});

/* ---------- events ---------- */
$('#profileBtn').addEventListener('click', openProfile);
$('#search').addEventListener('input', (e) => { query = e.target.value; renderCatalog(); });
$('#search').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { const first = $('#catalog [data-add]'); if (first) { addFood(first.dataset.add); } }
  if (e.key === 'Escape') { e.target.value = ''; query = ''; renderCatalog(); }
});
$('#cats').addEventListener('click', (e) => {
  const b = e.target.closest('[data-cat]'); if (!b) return;
  state.cat = b.dataset.cat; query = ''; $('#search').value = ''; save(); renderCats(); renderCatalog();
});
$('#catalog').addEventListener('click', (e) => {
  const b = e.target.closest('[data-add]'); if (!b) return;
  const id = b.dataset.add; addFood(id);
  const again = $(`#catalog [data-add="${id}"]`); if (again) again.focus();
});
function loadSample() {
  const undo = state.list.length ? undoable('Sample week replaced your list') : null;
  const people = state.profile.people;
  state.list = SAMPLE_BASKET.map(([id, g]) => ({ id, grams: g * people, done: false }));
  state.planDays = 7; $('#planDays').value = 7;
  save(); render();
  if (undo) undo(); else toast('Sample week loaded — tweak it to fill the gaps');
}
$('#sampleBtn').addEventListener('click', loadSample);
$('#sampleBtn2').addEventListener('click', loadSample);
$('#clearBtn').addEventListener('click', () => {
  const undo = undoable(`${state.list.length} items removed`);
  state.list = []; save(); render(); undo(); $('#search').focus();
});
$('#viewBtn').addEventListener('click', () => { state.compact = !state.compact; save(); render(); });
$('#jumpTotals').addEventListener('click', (e) => {
  e.preventDefault();
  const h = $('#totTitle'); h.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); h.focus({ preventScroll: true });
});
$('#copyBtn').addEventListener('click', async () => {
  const left = listToText(state.list, FOODS_BY_ID, CATEGORIES);
  const text = 'Nutri Basket — shopping list\n\n' + (left || listToText(state.list, FOODS_BY_ID, CATEGORIES, { includeDone: true }));
  try { await navigator.clipboard.writeText(text); toast(left ? 'List copied, grouped by aisle' : 'Everything is ticked — copied the full list'); }
  catch {
    const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.append(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch { /* ignore */ }
    ta.remove(); toast(ok ? 'List copied, grouped by aisle' : 'Copy failed — your browser blocked the clipboard');
  }
});
$('#planDays').addEventListener('change', (e) => { state.planDays = clampPlan(e.target.value); e.target.value = state.planDays; save(); render(); });

const itemsEl = $('#items');
itemsEl.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-act]'); if (!btn) return;
  const li = btn.closest('.item'); const idx = +li.dataset.idx; const it = state.list[idx]; if (!it) return;
  const f = FOODS_BY_ID[it.id];
  const act = btn.dataset.act;
  const undo = act === 'del' || (act === 'dec' && it.grams <= f.pack) ? undoable(`${f.emoji} ${f.name} removed`) : null;
  if (act === 'inc') it.grams += f.pack;
  else if (act === 'dec') it.grams = Math.max(0, it.grams - f.pack);
  else if (act !== 'del') return;
  if (act === 'del') state.list.splice(idx, 1);
  if (act === 'dec' && it.grams === 0) state.list.splice(idx, 1);
  save(); render(); if (undo) undo();
  const again = itemsEl.querySelector(`.item[data-idx="${idx}"] [data-act="${act}"]`);
  if (again) again.focus(); else if (act !== 'inc') $('#search').focus();
});
itemsEl.addEventListener('change', (e) => {
  const el = e.target; const li = el.closest('.item'); if (!li) return;
  const it = state.list[+li.dataset.idx]; if (!it) return;
  if (el.dataset.act === 'done') { it.done = el.checked; li.classList.toggle('done', it.done); save(); return; }
  if (el.dataset.act === 'grams') {
    const g = Math.max(0, parseFloat(el.value) || 0);
    it.grams = Math.min(g, 100000);
    save(); render();
    const again = itemsEl.querySelector(`.item[data-idx="${li.dataset.idx}"] [data-act="grams"]`); if (again) again.focus();
  }
});

/* ---------- boot ---------- */
$('#planDays').value = state.planDays;
renderCats();
render();
if (state.fresh) { save(); setTimeout(openProfile, 400); }
