// Run: node tests/recipes.test.mjs
import assert from 'node:assert/strict';
import { FOODS_BY_ID, SAMPLE_BASKET } from '../js/foods.js';
import { computeNeeds } from '../js/nutrients.js';
import { RECIPES, matchRecipes, servingNutrients } from '../js/recipes.js';

assert.equal(new Set(RECIPES.map(r => r.id)).size, RECIPES.length, 'unique ids');
for (const r of RECIPES) {
  assert.ok(r.steps.length && r.mins > 0 && r.ing.some(i => !i.opt), r.id);
  for (const i of r.ing) {
    assert.ok(i.g > 0, r.id);
    i.ids.forEach(id => assert.ok(FOODS_BY_ID[id], `${r.id}: unknown ${id}`));
  }
  const kcal = servingNutrients(r, FOODS_BY_ID).kcal;
  assert.ok(kcal > 80 && kcal < 1200, `${r.id} kcal ${kcal}`);
}
const per = computeNeeds({ sex: 'f', age: 35, weight: 65, height: 168, pal: 1.6 });

assert.equal(matchRecipes({ list: [], foodsById: FOODS_BY_ID }).length, 0);
// only staples → nothing
assert.equal(matchRecipes({ list: [{ id: 'aceite', grams: 1000 }, { id: 'ajo', grams: 250 }], foodsById: FOODS_BY_ID }).length, 0);

const list = [{ id: 'huevos', grams: 720 }, { id: 'patata', grams: 3000 }, { id: 'aceite', grams: 1000 }, { id: 'pollo', grams: 500 }];
const m = matchRecipes({ list, foodsById: FOODS_BY_ID, perPerson: per });
const tort = m.find(x => x.id === 'tortilla');
assert.ok(tort && !tort.missing.length, 'tortilla ready');
assert.equal(tort.servings, 7); // 720/100
assert.equal(m[0].missing.length, 0, 'ready ones first');
const aj = m.find(x => x.id === 'pollo-ajillo');
assert.deepEqual(aj.missing, ['ajo']);
assert.ok(m.every(x => x.missing.length <= 2));
for (let i = 1; i < m.length; i++) assert.ok(m[i - 1].missing.length <= m[i].missing.length, 'sorted');
// alternatives: wholemeal OR baguette
const pt = matchRecipes({ list: [{ id: 'barra', grams: 250 }, { id: 'tomate', grams: 1000 }, { id: 'aceite', grams: 500 }], foodsById: FOODS_BY_ID });
assert.ok(pt.find(x => x.id === 'pan-tomate' && !x.missing.length && x.servings === 3));

const sample = matchRecipes({ list: SAMPLE_BASKET.map(([id, grams]) => ({ id, grams })), foodsById: FOODS_BY_ID, perPerson: per, gaps: ['vitD'] });
assert.ok(sample.filter(x => !x.missing.length).length >= 8, 'sample week cooks many recipes: ' + sample.filter(x => !x.missing.length).length);
assert.ok(sample.every(x => x.rich.every(k => per[k] > 0)));
console.log('recipe tests passed', sample.filter(x => !x.missing.length).map(x => x.id).join(','));
