// Simple home recipes built only from catalogue products, plus pure matching logic.
// Ingredient: [ids, gramsPerServing, optional?]. `ids` is a food id or an array of
// interchangeable ids (any one of them will do). Grams are raw/as-bought per serving.
import { NUTRIENTS } from './nutrients.js';

// Cheap kitchen basics: owning only these never makes a recipe "match".
export const STAPLES = new Set(['aceite', 'ajo', 'cebolla']);

const R = (id, name, en, emoji, mins, ing, steps) => ({
  id, name, en, emoji, mins,
  ing: ing.map(([ids, g, opt]) => ({ ids: [].concat(ids), g, opt: !!opt })),
  steps,
});
const BREAD = ['integral', 'barra'];
const MILK = ['semi', 'leche'];

export const RECIPES = [
  R('tortilla', 'Tortilla de patatas', 'Potato omelette', '🍳', 40,
    [['huevos', 100], ['patata', 200], ['cebolla', 50, true], ['aceite', 20]],
    ['Slice the potatoes (and onion) thinly and poach them in the oil on low heat until soft, about 20 min.', 'Drain, then mix into the beaten eggs with a pinch of salt and rest 5 min.', 'Cook in a hot non-stick pan 3–4 min a side, flipping with a plate.']),
  R('lentejas', 'Lentejas estofadas', 'Lentil stew', '🫘', 50,
    [['lentejas', 80], ['zanahoria', 50], ['patata', 100], ['cebolla', 40], ['pimiento', 30, true], ['ajo', 5], ['aceite', 10], ['chorizo', 25, true]],
    ['Sauté chopped onion, garlic, pepper and carrot in the oil for 5 min.', 'Add rinsed lentils, diced potato (and chorizo) and cover with water by 3 cm.', 'Simmer 35–40 min until tender, season and serve.']),
  R('garbanzos-espinacas', 'Garbanzos con espinacas', 'Chickpeas with spinach', '🥬', 20,
    [['garbanzos', 200], ['espinacas', 100], ['ajo', 5], ['aceite', 10], ['tomate', 50, true], ['huevos', 60, true]],
    ['Fry sliced garlic in the oil until golden; add grated tomate if using.', 'Add the spinach and stir until wilted.', 'Add the drained chickpeas with a splash of water, heat 5 min. Top with a boiled egg if you like.']),
  R('pisto', 'Pisto manchego con huevo', 'Ratatouille-style pisto with egg', '🫑', 45,
    [['calabacin', 150], ['pimiento', 80], ['tomate', 150], ['cebolla', 60], ['aceite', 15], ['huevos', 60, true]],
    ['Soften diced onion and pepper in the oil, 10 min.', 'Add the courgette, cook 10 min, then the chopped tomato; simmer 15 min.', 'Make hollows, crack in the eggs and cover until set.']),
  R('merluza-verde', 'Merluza en salsa verde', 'Hake in green sauce', '🐟', 25,
    [['merluza', 180], ['ajo', 5], ['aceite', 15], ['patata', 150, true], ['mejillones', 80, true]],
    ['Boil sliced potatoes (if using) until just tender.', 'Fry chopped garlic gently in the oil, add a splash of water and the hake.', 'Shake the pan 6–8 min so the sauce thickens; add mussels for the last 3 min.']),
  R('salmon-brocoli', 'Salmón al horno con brócoli', 'Baked salmon with broccoli', '🍣', 25,
    [['salmon', 150], ['brocoli', 200], ['aceite', 10], ['ajo', 3, true], ['patata', 150, true]],
    ['Heat the oven to 200 °C.', 'Toss the broccoli florets (and potato wedges) with oil, garlic and salt on a tray, roast 10 min.', 'Add the salmon, roast 12 min more.']),
  R('arroz-pollo', 'Arroz con pollo', 'Chicken and rice', '🍚', 40,
    [['arroz', 80], ['pollo', 150], ['pimiento', 60], ['tomate', 80], ['cebolla', 40], ['aceite', 15], ['ajo', 5, true]],
    ['Brown the diced chicken in the oil and set aside.', 'Sofrito: onion, pepper, garlic, then grated tomato, 10 min.', 'Add the rice, the chicken and 2.5× its volume of water; cook 18 min and rest 5.']),
  R('macarrones-atun', 'Macarrones con tomate y atún', 'Macaroni with tomato and tuna', '🍝', 25,
    [['macarrones', 90], ['tomate', 150], ['atun', 80], ['cebolla', 40, true], ['aceite', 10], ['manchego', 15, true]],
    ['Cook the pasta in salted water.', 'Meanwhile soften the onion in the oil, add chopped tomato and simmer 10 min.', 'Stir in the drained tuna and pasta; grate cheese on top.']),
  R('bolonesa', 'Macarrones a la boloñesa', 'Macaroni bolognese', '🍝', 35,
    [['macarrones', 90], ['picada', 100], ['tomate', 150], ['cebolla', 40], ['zanahoria', 40, true], ['aceite', 10]],
    ['Soften chopped onion and carrot in the oil.', 'Brown the mince, add chopped tomato and simmer 20 min.', 'Toss with the cooked pasta.']),
  R('ensalada-mixta', 'Ensalada mixta', 'Mixed salad', '🥗', 10,
    [['lechuga', 100], ['tomate', 120], ['atun', 80], ['aceite', 15], ['cebolla', 20, true], ['huevos', 50, true], ['aceitunas', 20, true], ['zanahoria', 40, true]],
    ['Chop lettuce, tomato and onion; grate the carrot.', 'Add tuna, olives and a boiled egg.', 'Dress with olive oil and salt.']),
  R('pan-tomate', 'Pan con tomate y jamón', 'Tomato bread with Serrano ham', '🥖', 5,
    [[BREAD, 80], ['tomate', 80], ['aceite', 10], ['jamon', 40, true], ['ajo', 3, true]],
    ['Toast the bread and rub with garlic.', 'Grate the tomato over it, add oil and salt.', 'Top with ham.']),
  R('gachas', 'Gachas de avena con plátano', 'Banana oat porridge', '🥣', 10,
    [['avena', 50], [MILK, 200], ['platano', 100], ['nueces', 15, true]],
    ['Simmer the oats in the milk for 4–5 min, stirring.', 'Top with sliced banana and chopped walnuts.']),
  R('yogur-fruta', 'Yogur con fruta y nueces', 'Yogurt with fruit and nuts', '🥄', 5,
    [['yogur', 125], [['fresa', 'kiwi', 'platano', 'manzana'], 120], [['nueces', 'almendras'], 15], ['avena', 30, true]],
    ['Chop the fruit.', 'Layer with the yogurt, oats and nuts.']),
  R('macedonia', 'Macedonia de fruta', 'Fresh fruit salad', '🍓', 10,
    [['naranja', 150], [['manzana', 'melon'], 100], [['kiwi', 'fresa'], 80], ['platano', 80, true]],
    ['Peel and dice all the fruit.', 'Squeeze one orange over it and chill 10 min.']),
  R('alubias', 'Alubias con verduras', 'White beans with vegetables', '🫘', 90,
    [['alubias', 80], ['zanahoria', 50], ['pimiento', 40], ['cebolla', 40], ['ajo', 5], ['aceite', 10], ['espinacas', 50, true]],
    ['Soak the beans overnight.', 'Cover with cold water with the whole vegetables; simmer 75 min, adding cold water twice.', 'Blend the vegetables back into the broth; stir in spinach at the end.']),
  R('lomo-pimientos', 'Lomo con pimientos y patatas', 'Pork loin with peppers and potatoes', '🥩', 35,
    [['lomo', 150], ['pimiento', 100], ['patata', 200], ['aceite', 15], ['ajo', 5, true]],
    ['Fry the potato slices in part of the oil until golden, 15 min.', 'Fry the pepper strips with garlic until soft.', 'Grill the seasoned loin steaks 2–3 min a side.']),
  R('champis-ajillo', 'Champiñones al ajillo con huevo', 'Garlic mushrooms with egg', '🍄', 15,
    [['champinon', 150], ['huevos', 100], ['ajo', 8], ['aceite', 15], ['jamon', 20, true], [BREAD, 60, true]],
    ['Fry sliced garlic (and ham) in the oil.', 'Add quartered mushrooms, cook on high heat 6 min.', 'Scramble in the eggs; serve with bread.']),
  R('sardinas-tosta', 'Tosta de sardinas y tomate', 'Sardine and tomato toast', '🐟', 5,
    [['sardinas', 120], ['tomate', 120], [BREAD, 60], ['cebolla', 20, true]],
    ['Toast the bread and cover with sliced tomato.', 'Lay the sardines on top with thin onion rings and a drizzle of their oil.']),
  R('mejillones-marinera', 'Mejillones a la marinera', 'Mussels in tomato sauce', '🦪', 25,
    [['mejillones', 300], ['tomate', 100], ['cebolla', 50], ['ajo', 5], ['aceite', 10], [BREAD, 40, true]],
    ['Steam the cleaned mussels with a splash of water until open; keep the liquid.', 'Make a sofrito with onion, garlic and grated tomato; add the strained liquid.', 'Return the mussels, simmer 3 min; mop up with bread.']),
  R('crema-calabacin', 'Crema de calabacín', 'Courgette soup', '🥒', 30,
    [['calabacin', 250], ['patata', 100], ['cebolla', 50], ['aceite', 10], ['burgos', 40, true]],
    ['Soften the onion in the oil, add chopped courgette and potato.', 'Just cover with water, simmer 20 min.', 'Blend (with the fresh cheese) until smooth.']),
  R('tosta-aguacate', 'Tostada de aguacate y huevo', 'Avocado and egg toast', '🥑', 10,
    [[BREAD, 80], ['aguacate', 80], ['huevos', 60], ['tomate', 50, true]],
    ['Toast the bread and mash the avocado on top with salt.', 'Add a fried or poached egg and sliced tomato.']),
  R('pollo-ajillo', 'Pollo al ajillo con patatas', 'Garlic chicken with potatoes', '🍗', 35,
    [['pollo', 150], ['patata', 200], ['ajo', 10], ['aceite', 15]],
    ['Roast or fry the potato chunks until golden.', 'Brown the chicken pieces in the oil with whole crushed garlic cloves, 12–15 min.', 'Combine and season.']),
  R('salteado-pollo', 'Salteado de pollo, brócoli y arroz', 'Chicken, broccoli and rice stir-fry', '🥦', 25,
    [['pollo', 120], ['brocoli', 150], ['arroz', 70], ['aceite', 10], ['ajo', 5, true], ['zanahoria', 40, true]],
    ['Boil the rice.', 'Stir-fry chicken strips in the oil on high heat, then add broccoli, carrot and garlic, 5 min.', 'Toss in the rice and serve.']),
  R('ensalada-burgos', 'Ensalada de espinacas, burgos y nueces', 'Spinach, fresh cheese and walnut salad', '🥗', 10,
    [['espinacas', 80], ['burgos', 60], [['nueces', 'almendras'], 20], ['aceite', 10], [['manzana', 'fresa'], 80, true]],
    ['Wash the spinach and slice the fruit.', 'Add cubes of cheese and the nuts.', 'Dress with olive oil and salt.']),
  R('riojana', 'Patatas a la riojana', 'Potato and chorizo stew', '🥔', 45,
    [['patata', 250], ['chorizo', 40], ['pimiento', 40], ['cebolla', 40], ['ajo', 5], ['aceite', 10]],
    ['Sauté onion, pepper and garlic in the oil; add sliced chorizo.', 'Add the potatoes, "cracked" into chunks, and cover with water.', 'Simmer 25 min until the broth thickens.']),
  R('huevos-espinacas', 'Revuelto de espinacas y champiñones', 'Spinach and mushroom scramble', '🍳', 10,
    [['huevos', 120], ['espinacas', 80], ['champinon', 80, true], ['aceite', 10], ['ajo', 3, true]],
    ['Sauté the mushrooms and garlic in the oil, then wilt the spinach.', 'Add the beaten eggs and stir gently until just set.']),
];

export const RECIPES_BY_ID = Object.fromEntries(RECIPES.map(r => [r.id, r]));

// Nutrients of one serving (all required ingredients plus the optional ones you have).
export function servingNutrients(recipe, foodsById, haveIds = new Set()) {
  const out = Object.fromEntries(NUTRIENTS.map(n => [n.key, 0]));
  for (const ing of recipe.ing) {
    const id = ing.ids.find(i => haveIds.has(i)) ?? ing.ids[0];
    if (ing.opt && !haveIds.has(id)) continue;
    const f = foodsById[id]; if (!f) continue;
    NUTRIENTS.forEach((n, i) => { out[n.key] += (f.n[i] || 0) * ing.g / 100; });
  }
  return out;
}

// Rank recipes against the shopping list.
// list: [{id, grams}]; perPerson: daily needs for one person; gaps: nutrient keys the
// basket is short of. Returns matches with what you have, what's missing and how many
// servings the basket can make. Recipes missing more than maxMissing required items,
// or matching only staples, are dropped.
export function matchRecipes({ list, foodsById, recipes = RECIPES, perPerson = null, gaps = [], maxMissing = 2 }) {
  const grams = {};
  for (const it of list) if (it.grams > 0 && foodsById[it.id]) grams[it.id] = (grams[it.id] || 0) + it.grams;
  const haveIds = new Set(Object.keys(grams));
  const gapSet = new Set(gaps);
  const out = [];
  for (const r of recipes) {
    const req = r.ing.filter(i => !i.opt);
    const missing = [], have = [];
    let servings = Infinity, keyOwned = 0;
    for (const ing of req) {
      const best = ing.ids.reduce((a, id) => ((grams[id] || 0) > (grams[a] || 0) ? id : a), ing.ids[0]);
      const g = grams[best] || 0;
      if (g > 0) {
        have.push(best);
        if (!STAPLES.has(best)) { keyOwned++; servings = Math.min(servings, g / ing.g); }
      } else missing.push(ing.ids[0]);
    }
    if (!keyOwned || missing.length > maxMissing) continue;
    const optHave = r.ing.filter(i => i.opt).map(i => i.ids.find(id => haveIds.has(id))).filter(Boolean);
    const nut = servingNutrients(r, foodsById, haveIds);
    let rich = [];
    if (perPerson) {
      rich = NUTRIENTS.filter(n => n.kind === 'target' && n.key !== 'kcal' && perPerson[n.key] > 0)
        .map(n => ({ key: n.key, d: nut[n.key] / perPerson[n.key] }))
        .filter(x => x.d >= 0.2).sort((a, b) => b.d - a.d);
    }
    const gapHits = rich.filter(x => gapSet.has(x.key)).length;
    out.push({
      id: r.id, recipe: r, missing, have, optHave,
      coverage: have.length / req.length,
      servings: missing.length ? 0 : Math.floor(servings + 1e-9),
      kcal: nut.kcal, rich: rich.slice(0, 4).map(x => x.key), gapHits,
    });
  }
  out.sort((a, b) => a.missing.length - b.missing.length || b.gapHits - a.gapHits
    || b.coverage - a.coverage || b.optHave.length - a.optHave.length || b.servings - a.servings);
  return out;
}
