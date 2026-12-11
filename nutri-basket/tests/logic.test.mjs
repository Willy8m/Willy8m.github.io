// Run: node tests/logic.test.mjs
import assert from 'node:assert/strict';
import { NUTRIENTS, computeNeeds, effectiveNeeds, sanitizeProfile } from '../js/nutrients.js';
import { FOODS, FOODS_BY_ID, SAMPLE_BASKET } from '../js/foods.js';
import { basketTotals, daysCovered, assess, itemNutrients, fmtAmount } from '../js/basket.js';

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
console.log('all logic tests passed');
