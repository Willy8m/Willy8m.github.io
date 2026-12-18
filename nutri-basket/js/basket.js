// Pure basket maths: nutrient totals and days covered.
import { NUTRIENTS } from './nutrients.js';

export function itemNutrients(food, grams) {
  const out = {};
  NUTRIENTS.forEach((n, i) => { out[n.key] = (food.n[i] || 0) * grams / 100; });
  return out;
}

export function basketTotals(list, foodsById) {
  const t = Object.fromEntries(NUTRIENTS.map(n => [n.key, 0]));
  let grams = 0;
  for (const it of list) {
    const f = foodsById[it.id];
    if (!f || !(it.grams > 0)) continue;
    grams += it.grams;
    NUTRIENTS.forEach((n, i) => { t[n.key] += (f.n[i] || 0) * it.grams / 100; });
  }
  return { totals: t, grams };
}

export function daysCovered(totals, needs) {
  const d = {};
  for (const n of NUTRIENTS) d[n.key] = needs[n.key] > 0 ? totals[n.key] / needs[n.key] : 0;
  return d;
}

// Classify every nutrient against a planning horizon (in days).
export function assess(days, planDays) {
  const gaps = [], over = [];
  for (const n of NUTRIENTS) {
    const v = days[n.key];
    if (n.kind === 'limit' && v > planDays) over.push(n.key);
    if (n.kind === 'target' && v < planDays) gaps.push(n.key);
  }
  gaps.sort((a, b) => days[a] - days[b]);
  return { gaps, over };
}

export function fmtAmount(v, unit) {
  let num;
  if (unit === 'g' && v >= 1000) return (v / 1000).toFixed(v >= 10000 ? 0 : 1) + ' kg';
  if (unit === 'mg' && v >= 1000) return (v / 1000).toFixed(v >= 10000 ? 0 : 1) + ' g';
  if (unit === 'µg' && v >= 1000) return (v / 1000).toFixed(v >= 10000 ? 0 : 1) + ' mg';
  if (unit === 'kcal' && v >= 10000) return Math.round(v / 1000) + 'k kcal';
  num = v >= 100 ? Math.round(v).toLocaleString('en') : v >= 10 ? v.toFixed(0) : v >= 1 ? v.toFixed(1) : v > 0 ? v.toFixed(2) : '0';
  return num + ' ' + unit;
}

export function fmtDays(d) {
  if (d >= 100) return Math.round(d) + ' d';
  if (d >= 10) return d.toFixed(0) + ' d';
  return d.toFixed(1) + ' d';
}

// Greedy complement suggester.
// totals: nutrient amounts already available for the horizon; needs: per-day needs;
// horizon: days to balance (1 = one average day); amountOf(food) -> grams, or an array of
// candidate gram amounts (the best-scoring one wins; ties favour the smaller amount).
// Each step picks the food that closes the most target gaps (each capped at the
// horizon, energy excluded) minus penalties for pushing limits or energy over budget.
export function suggestComplements({ totals, needs, horizon, foods, amountOf, max = 4, exclude = [] }) {
  const H = horizon > 0 ? horizon : 1;
  const cur = { ...totals };
  const days = (k, t) => (needs[k] > 0 ? t[k] / needs[k] : 0);
  const idx = Object.fromEntries(NUTRIENTS.map((n, i) => [n.key, i]));
  const targets = NUTRIENTS.filter(n => n.kind === 'target' && n.key !== 'kcal');
  const limits = NUTRIENTS.filter(n => n.kind === 'limit');
  const used = new Set(exclude);
  const picks = [];

  function evaluate(f, g) {
    const after = (k) => (needs[k] > 0 ? (cur[k] + (f.n[idx[k]] || 0) * g / 100) / needs[k] : 0);
    let gain = 0; const fills = [];
    for (const n of targets) {
      const d = (Math.min(after(n.key), H) - Math.min(days(n.key, cur), H)) / H;
      if (d > 0) { gain += d; fills.push({ key: n.key, d }); }
    }
    let pen = 0;
    for (const n of limits) pen += 1.5 * (Math.max(0, after(n.key) - H) - Math.max(0, days(n.key, cur) - H)) / H;
    pen += 2 * (Math.max(0, after('kcal') - H * 1.1) - Math.max(0, days('kcal', cur) - H * 1.1)) / H;
    fills.sort((a, b) => b.d - a.d);
    return { score: gain - pen, fills: fills.filter(x => x.d >= 0.02).slice(0, 3).map(x => x.key) };
  }

  for (let step = 0; step < max; step++) {
    let best = null;
    for (const f of foods) {
      if (used.has(f.id)) continue;
      // Best amount for this food: a larger amount must beat a smaller one by 8%.
      let fb = null;
      for (const g of [].concat(amountOf(f)).filter(g => g > 0).sort((a, b) => a - b)) {
        const e = evaluate(f, g);
        if (!fb || e.score > fb.score * 1.08) fb = { food: f, grams: g, ...e };
      }
      if (fb && fb.score > 0.05 && (!best || fb.score > best.score)) best = fb;
    }
    if (!best) break;
    used.add(best.food.id);
    NUTRIENTS.forEach((n, i) => { cur[n.key] += (best.food.n[i] || 0) * best.grams / 100; });
    picks.push({ id: best.food.id, grams: best.grams, score: best.score, fills: best.fills });
  }
  const covered = (t) => targets.filter(n => days(n.key, t) >= H - 1e-9).map(n => n.key);
  return { picks, before: covered(totals), after: covered(cur), of: targets.length, projected: cur };
}

export function scaleTotals(totals, factor) {
  const out = {};
  for (const k in totals) out[k] = totals[k] * factor;
  return out;
}

// Plain-text shopping list grouped by category (aisle order of `categories`).
// Bought items are skipped unless includeDone; quantities rounded to whole grams / packs.
export function listToText(list, foodsById, categories, { includeDone = false } = {}) {
  const groups = categories.map(c => ({ c, rows: [] }));
  const byKey = Object.fromEntries(groups.map(g => [g.c.key, g]));
  for (const it of list) {
    const f = foodsById[it.id];
    if (!f || !(it.grams > 0) || (it.done && !includeDone)) continue;
    const g = byKey[f.cat]; if (!g) continue;
    const packs = it.grams / f.pack;
    const amt = Math.abs(packs - Math.round(packs)) < 0.05 && packs >= 0.95
      ? `${Math.round(packs)} × ${f.packLabel}`
      : fmtAmount(it.grams, 'g');
    g.rows.push(`${it.done ? '☑' : '☐'} ${f.name} — ${amt}`);
  }
  return groups.filter(g => g.rows.length)
    .map(g => `${g.c.emoji} ${g.c.label}\n${g.rows.join('\n')}`).join('\n\n');
}
