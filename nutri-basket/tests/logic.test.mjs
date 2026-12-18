// Run: node tests/logic.test.mjs
import assert from 'node:assert/strict';
import { NUTRIENTS, computeNeeds, effectiveNeeds, sanitizeProfile } from '../js/nutrients.js';
import { FOODS, FOODS_BY_ID, SAMPLE_BASKET, portionOf } from '../js/foods.js';
import { basketTotals, daysCovered, assess, itemNutrients, fmtAmount, suggestComplements, scaleTotals } from '../js/basket.js';

for (const f of FOODS) {
  assert.equal(f.n.length, NUTRIENTS.length, f.id);
  assert.ok(f.n.every(v => Number.isFinite(v) && v >= 0), f.id);
  // energy roughly consistent with macros (Atwater, ±35% or ±25 kcal)
  const est = f.n[1] * 4 + f.n[2] * 4 + f.n[4] * 9 + f.n[6] * 2;
  assert.ok(Math.abs(est - f.n[0]) <= Math.max(25, f.n[0] * 0.35), `${f.id}: ${est} vs ${f.n[0]}`);
  assert.ok(f.n[3] <= f.n[2] + 0.01 && f.n[5] <= f.n[4] + 0.01, f.id + ' sub-macros');
}
assert.equal(new Set(FOODS.map(f => f.id)).size, FOODS.length);
SAMPLE_BASKET.forEach(([id]) => assert.ok(FOODS_BY_ID[id], id));

const m = computeNeeds({ sex: 'm', age: 30, weight: 80, height: 180, pal: 1.6 });
assert.equal(m.kcal, 2850); // (800+1125-150+5)*1.6 = 2848 → 2850
assert.equal(m.protein, 66);
const f = computeNeeds({ sex: 'f', age: 35, weight: 65, height: 168, pal: 1.6 });
assert.ok(f.kcal > 1900 && f.kcal < 2200 && f.iron === 16);

assert.deepEqual(sanitizeProfile({ age: 'x', weight: 9999, people: 0 }).weight, 250);
const e2 = effectiveNeeds({ ...f, sex: 'f', age: 35, weight: 65, height: 168, pal: 1.6, people: 2 }, { vitD: 25, iron: '' });
assert.equal(e2.vitD, 50); assert.equal(e2.iron, 32);

const it = itemNutrients(FOODS_BY_ID.lentejas, 500);
assert.equal(it.iron, 32.5);
const { totals, grams } = basketTotals([{ id: 'lentejas', grams: 500 }, { id: 'nope', grams: 10 }, { id: 'naranja', grams: 0 }], FOODS_BY_ID);
assert.equal(grams, 500); assert.equal(totals.kcal, 1760);
const days = daysCovered(totals, computeNeeds(f));
assert.ok(Math.abs(days.iron - 32.5 / 16) < 1e-9);
const a = assess(days, 7);
assert.ok(a.gaps.includes('vitD') && !a.over.length);
assert.equal(fmtAmount(1500, 'mg'), '1.5 g');
assert.equal(fmtAmount(0, 'g'), '0 g');

// complementary suggestions
FOODS.forEach(f => assert.ok(portionOf(f) > 0 && portionOf(f) <= 300, f.id + " portion"));
const needsF = computeNeeds(f);
const poor = basketTotals([{ id: "pollo", grams: 500 }, { id: "arroz", grams: 1000 }, { id: "barra", grams: 750 }], FOODS_BY_ID).totals;
const wk = suggestComplements({ totals: poor, needs: needsF, horizon: 7, foods: FOODS, amountOf: fd => [1, 2, 3, 4].map(k => k * portionOf(fd)), max: 5 });
assert.ok(wk.picks.length >= 3, "weekly picks");
assert.ok(wk.after.length > wk.before.length, "suggestions improve coverage");
assert.equal(new Set(wk.picks.map(p => p.id)).size, wk.picks.length, "no duplicates");
assert.ok(wk.picks.every(p => p.fills.length && FOODS_BY_ID[p.id]));
assert.ok(!wk.picks.some(p => ["chorizo", "galletas", "chocolate"].includes(p.id)), "no limit-heavy picks");
const dy = suggestComplements({ totals: scaleTotals(poor, 1 / 7), needs: needsF, horizon: 1, foods: FOODS, amountOf: portionOf, max: 4, exclude: ["espinacas"] });
assert.ok(dy.picks.length && !dy.picks.some(p => p.id === "espinacas"), "exclude respected");
assert.ok(dy.picks.every(p => p.grams === portionOf(FOODS_BY_ID[p.id])));
// a basket that covers everything yields nothing to add
const rich = scaleTotals(Object.fromEntries(Object.entries(needsF)), 10);
const none = suggestComplements({ totals: rich, needs: needsF, horizon: 7, foods: FOODS, amountOf: portionOf });
assert.equal(none.picks.length, 0); assert.equal(none.before.length, none.of);
assert.equal(scaleTotals({ a: 2 }, 0.5).a, 1);
console.log("all logic tests passed");

// listToText
{
  const { listToText } = await import('../js/basket.js');
  const { CATEGORIES } = await import('../js/foods.js');
  const list = [
    { id: 'manzana', grams: 1000, done: false },
    { id: 'tomate', grams: 2000, done: false },
    { id: 'pimiento', grams: 333, done: true },
    { id: 'kiwi', grams: 0, done: false },
  ];
  const t = listToText(list, FOODS_BY_ID, CATEGORIES);
  assert.ok(t.indexOf('Tomates') < t.indexOf('Manzanas'), 'veg before fruit');
  assert.ok(t.includes('☐ Tomates — 2 × 1 kg'), t);
  assert.ok(!t.includes('Pimiento') && !t.includes('Kiwi'), t);
  const all = listToText(list, FOODS_BY_ID, CATEGORIES, { includeDone: true });
  assert.ok(all.includes('☑ Pimiento rojo — 333 g'), all);
  assert.equal(listToText([], FOODS_BY_ID, CATEGORIES), '');
  console.log('listToText ok');
}
