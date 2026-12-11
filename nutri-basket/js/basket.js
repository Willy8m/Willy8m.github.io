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
