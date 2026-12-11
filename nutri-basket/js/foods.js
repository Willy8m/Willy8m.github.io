// Common products from Spanish supermarkets. Values per 100 g (approximate,
// compiled from public food-composition tables such as BEDCA and USDA).
// n = [kcal, protein, carbs, sugars, fat, satfat, fiber, sodium mg, potassium mg,
//      calcium mg, iron mg, magnesium mg, zinc mg, vitA µg, vitC mg, vitD µg,
//      vitE mg, B12 µg, folate µg]   pack = typical pack size in grams
export const CATEGORIES = [
  { key: 'veg', label: 'Verduras', en: 'Vegetables', emoji: '🥬' },
  { key: 'fruit', label: 'Fruta', en: 'Fruit', emoji: '🍊' },
  { key: 'grain', label: 'Pan y cereales', en: 'Bread & grains', emoji: '🌾' },
  { key: 'legume', label: 'Legumbres', en: 'Pulses', emoji: '🫘' },
  { key: 'dairy', label: 'Lácteos y huevos', en: 'Dairy & eggs', emoji: '🧀' },
  { key: 'meat', label: 'Carne', en: 'Meat', emoji: '🍗' },
  { key: 'fish', label: 'Pescado', en: 'Fish & seafood', emoji: '🐟' },
  { key: 'pantry', label: 'Despensa', en: 'Pantry', emoji: '🫒' },
];

const F = (id, cat, name, en, emoji, pack, packLabel, n) => ({ id, cat, name, en, emoji, pack, packLabel, n });

export const FOODS = [
  F('tomate', 'veg', 'Tomates', 'Tomatoes', '🍅', 1000, '1 kg', [18,0.9,3.9,2.6,0.2,0,1.2,5,237,10,0.3,11,0.2,42,14,0,0.5,0,15]),
  F('cebolla', 'veg', 'Cebollas', 'Onions', '🧅', 1000, '1 kg mesh', [40,1.1,9.3,4.2,0.1,0,1.7,4,146,23,0.2,10,0.2,0,7.4,0,0,0,19]),
  F('ajo', 'veg', 'Ajos', 'Garlic', '🧄', 250, '250 g', [149,6.4,33,1,0.5,0.1,2.1,17,401,181,1.7,25,1.2,0,31,0,0.1,0,3]),
  F('patata', 'veg', 'Patatas', 'Potatoes', '🥔', 3000, '3 kg bag', [77,2,17,0.8,0.1,0,2.2,6,425,12,0.8,23,0.3,0,20,0,0,0,15]),
  F('pimiento', 'veg', 'Pimiento rojo', 'Red pepper', '🫑', 500, '500 g', [31,1,6,4.2,0.3,0,2.1,4,211,7,0.4,12,0.3,157,128,0,1.6,0,46]),
  F('espinacas', 'veg', 'Espinacas frescas', 'Fresh spinach', '🥬', 300, '300 g bag', [23,2.9,3.6,0.4,0.4,0.1,2.2,79,558,99,2.7,79,0.5,469,28,0,2,0,194]),
  F('lechuga', 'veg', 'Lechuga romana', 'Romaine lettuce', '🥬', 400, '1 head', [17,1.2,3.3,1.2,0.3,0,2.1,8,247,33,1,14,0.2,436,4,0,0.1,0,136]),
  F('zanahoria', 'veg', 'Zanahorias', 'Carrots', '🥕', 1000, '1 kg', [41,0.9,9.6,4.7,0.2,0,2.8,69,320,33,0.3,12,0.2,835,6,0,0.7,0,19]),
  F('brocoli', 'veg', 'Brócoli', 'Broccoli', '🥦', 500, '1 head', [34,2.8,6.6,1.7,0.4,0,2.6,33,316,47,0.7,21,0.4,31,89,0,0.8,0,63]),
  F('calabacin', 'veg', 'Calabacín', 'Courgette', '🥒', 500, '2 units', [17,1.2,3.1,2.5,0.3,0.1,1,8,261,16,0.4,18,0.3,10,18,0,0.1,0,24]),
  F('champinon', 'veg', 'Champiñones', 'Mushrooms', '🍄', 250, '250 g tray', [22,3.1,3.3,2,0.3,0,1,5,318,3,0.5,9,0.5,0,2,0.2,0,0.04,17]),
  F('naranja', 'fruit', 'Naranjas de Valencia', 'Oranges', '🍊', 2000, '2 kg mesh', [47,0.9,12,9.4,0.1,0,2.4,0,181,40,0.1,10,0.1,11,53,0,0.2,0,30]),
  F('platano', 'fruit', 'Plátano de Canarias', 'Canary bananas', '🍌', 1000, '1 kg', [89,1.1,23,12,0.3,0.1,2.6,1,358,5,0.3,27,0.2,3,8.7,0,0.1,0,20]),
  F('manzana', 'fruit', 'Manzanas', 'Apples', '🍎', 1000, '1 kg', [52,0.3,14,10,0.2,0,2.4,1,107,6,0.1,5,0,3,4.6,0,0.2,0,3]),
  F('fresa', 'fruit', 'Fresas de Huelva', 'Strawberries', '🍓', 500, '500 g tray', [32,0.7,7.7,4.9,0.3,0,2,1,153,16,0.4,13,0.1,1,59,0,0.3,0,24]),
  F('kiwi', 'fruit', 'Kiwis', 'Kiwis', '🥝', 1000, '1 kg', [61,1.1,15,9,0.5,0,3,3,312,34,0.3,17,0.1,4,93,0,1.5,0,25]),
  F('aguacate', 'fruit', 'Aguacates', 'Avocados', '🥑', 500, '2 units', [160,2,8.5,0.7,15,2.1,6.7,7,485,12,0.6,29,0.6,7,10,0,2.1,0,81]),
  F('melon', 'fruit', 'Melón piel de sapo', 'Piel de sapo melon', '🍈', 2000, '1 melon', [34,0.8,8,7.9,0.2,0,0.9,16,267,9,0.2,12,0.2,30,37,0,0,0,21]),
  F('zumo', 'fruit', 'Zumo de naranja', 'Orange juice', '🧃', 1000, '1 L', [45,0.7,10,8.4,0.2,0,0.2,1,200,11,0.2,11,0.1,10,50,0,0.04,0,30]),
  F('barra', 'grain', 'Pan de barra', 'White baguette', '🥖', 250, '1 barra', [275,9,56,3,1.2,0.3,2.7,600,115,20,1.5,25,0.8,0,0,0,0.2,0,40]),
  F('integral', 'grain', 'Pan integral', 'Wholemeal bread', '🍞', 500, '1 loaf', [247,13,41,6,3.4,0.7,7,450,250,107,2.5,75,1.8,0,0,0,0.3,0,42]),
  F('arroz', 'grain', 'Arroz redondo', 'Short-grain rice (raw)', '🍚', 1000, '1 kg', [360,7,79,0.1,0.6,0.2,1.3,5,115,28,0.8,25,1.1,0,0,0,0.1,0,8]),
  F('macarrones', 'grain', 'Macarrones', 'Macaroni (dry)', '🍝', 500, '500 g', [371,13,75,2.7,1.5,0.3,3.2,6,223,21,1.3,53,1.4,0,0,0,0.1,0,18]),
  F('avena', 'grain', 'Copos de avena', 'Rolled oats', '🥣', 500, '500 g', [379,13,68,1,6.5,1.1,10,6,362,52,4.3,138,3.6,0,0,0,0.4,0,32]),
  F('galletas', 'grain', 'Galletas María', 'Rich tea biscuits', '🍪', 800, '800 g', [436,7,74,22,12,5.5,2.5,350,140,50,2,20,0.6,0,0,0,1,0,10]),
  F('garbanzos', 'legume', 'Garbanzos cocidos', 'Cooked chickpeas (jar)', '🫘', 400, '400 g jar', [139,7,18,0.5,2.6,0.3,6,240,130,45,2.1,30,1.2,1,0.5,0,0.3,0,100]),
  F('lentejas', 'legume', 'Lentejas pardinas', 'Brown lentils (dry)', '🫘', 1000, '1 kg', [352,25,52,2,1,0.2,11,6,677,35,6.5,47,3.3,2,4.5,0,0.5,0,479]),
  F('alubias', 'legume', 'Alubias blancas', 'White beans (dry)', '🫘', 500, '500 g', [333,23,47,2.2,0.9,0.2,15,16,1795,240,10.4,190,3.7,0,0,0,0.2,0,388]),
  F('leche', 'dairy', 'Leche entera', 'Whole milk', '🥛', 1000, '1 L brick', [61,3.2,4.8,4.8,3.3,1.9,0,43,132,113,0,10,0.4,46,0,0.1,0.1,0.45,5]),
  F('semi', 'dairy', 'Leche semidesnatada', 'Semi-skimmed milk', '🥛', 1000, '1 L brick', [47,3.3,4.8,4.8,1.6,1,0,44,150,120,0,11,0.4,25,0,0.03,0,0.45,5]),
  F('yogur', 'dairy', 'Yogur natural', 'Plain yogurt', '🥄', 500, '4 × 125 g', [61,3.5,4.7,4.7,3.3,2.1,0,46,155,121,0.1,12,0.6,27,0.5,0.1,0.1,0.37,7]),
  F('manchego', 'dairy', 'Queso manchego curado', 'Aged Manchego cheese', '🧀', 250, '250 g wedge', [430,29,0.5,0.5,35,22,0,700,90,800,0.5,40,3.5,300,0,0.3,0.6,1.5,10]),
  F('burgos', 'dairy', 'Queso fresco de Burgos', 'Fresh Burgos cheese', '🧀', 250, '250 g', [174,12,3,3,13,8.5,0,300,120,400,0.2,12,1.5,190,0,0.2,0.3,0.6,15]),
  F('huevos', 'dairy', 'Huevos L', 'Large eggs', '🥚', 720, '12 eggs', [143,12.6,0.7,0.4,9.5,3.1,0,142,138,56,1.8,12,1.3,160,0,2,1.1,0.9,47]),
  F('pollo', 'meat', 'Pechuga de pollo', 'Chicken breast', '🍗', 500, '500 g tray', [120,22.5,0,0,2.6,0.6,0,45,370,5,0.4,28,0.7,9,0,0.1,0.2,0.2,4]),
  F('lomo', 'meat', 'Lomo de cerdo', 'Pork loin', '🥩', 500, '500 g tray', [143,21,0,0,6,2,0,55,400,10,0.8,25,2,2,0.6,0.5,0.2,0.6,1]),
  F('picada', 'meat', 'Carne picada de ternera', 'Minced beef', '🥩', 400, '400 g tray', [215,18,0,0,15,6,0,66,290,15,2,18,4.5,0,0,0.1,0.2,2.3,7]),
  F('jamon', 'meat', 'Jamón serrano', 'Serrano ham', '🍖', 100, '100 g pack', [241,31,0.5,0.3,13,4.5,0,2340,330,10,2.2,22,2.9,0,0,0.6,0.1,0.8,3]),
  F('chorizo', 'meat', 'Chorizo', 'Chorizo', '🌭', 200, '200 g', [455,24,2,1,38,14,0,1240,400,10,1.9,20,3.4,0,0,0.5,0.2,1,2]),
  F('merluza', 'fish', 'Merluza', 'Hake', '🐟', 500, '500 g', [89,17,0,0,2.3,0.4,0,100,300,25,0.4,30,0.4,20,0,1,0.9,1,15]),
  F('salmon', 'fish', 'Salmón', 'Salmon', '🍣', 400, '2 fillets', [208,20,0,0,13,3,0,59,363,9,0.3,27,0.4,12,0,11,3.6,3.2,26]),
  F('sardinas', 'fish', 'Sardinas en aceite', 'Sardines in oil (tin)', '🐟', 120, '1 tin', [208,24.6,0,0,11.5,1.5,0,307,397,382,2.9,39,1.3,32,0,4.8,2,8.9,10]),
  F('atun', 'fish', 'Atún en aceite', 'Tuna in oil (tins)', '🥫', 240, '3 × 80 g', [198,29,0,0,8.2,1.5,0,354,207,13,1.4,31,0.9,23,0,6.7,0.9,2.2,5]),
  F('mejillones', 'fish', 'Mejillones', 'Mussels', '🦪', 1000, '1 kg net', [86,12,3.7,0,2.2,0.4,0,286,320,26,4,34,1.6,48,8,0,0.6,12,42]),
  F('aceite', 'pantry', 'Aceite de oliva virgen extra', 'Extra virgin olive oil', '🫒', 920, '1 L bottle', [884,0,0,0,100,14,0,2,1,1,0.6,0,0,0,0,0,14,0,0]),
  F('aceitunas', 'pantry', 'Aceitunas verdes', 'Green olives', '🫒', 350, '350 g jar', [145,1,3.8,0.5,15,2,3.3,1556,42,52,0.5,11,0,20,0,0,3.8,0,3]),
  F('almendras', 'pantry', 'Almendras', 'Almonds', '🌰', 200, '200 g', [579,21,22,4.4,50,3.8,12.5,1,733,269,3.7,270,3.1,0,0,0,25.6,0,44]),
  F('nueces', 'pantry', 'Nueces', 'Walnuts', '🌰', 200, '200 g', [654,15,14,2.6,65,6.1,6.7,2,441,98,2.9,158,3.1,1,1.3,0,0.7,0,98]),
  F('gazpacho', 'pantry', 'Gazpacho', 'Gazpacho (brick)', '🥤', 1000, '1 L brick', [40,0.8,4,3,2.5,0.4,1,400,200,12,0.4,9,0.1,30,10,0,1,0,10]),
  F('chocolate', 'pantry', 'Chocolate negro 70%', 'Dark chocolate 70%', '🍫', 100, '100 g bar', [598,7.8,46,24,43,24,11,20,715,73,12,228,3.3,2,0,0,0.6,0.3,0]),
];

export const FOODS_BY_ID = Object.fromEntries(FOODS.map(f => [f.id, f]));

// A balanced one-week basket for one adult, used as a starting example.
export const SAMPLE_BASKET = [
  ['tomate', 1000], ['cebolla', 500], ['pimiento', 500], ['espinacas', 300], ['zanahoria', 500], ['brocoli', 500],
  ['patata', 1500], ['naranja', 2000], ['platano', 1000], ['manzana', 1000], ['kiwi', 500],
  ['integral', 500], ['arroz', 500], ['macarrones', 500], ['avena', 500],
  ['lentejas', 250], ['garbanzos', 400], ['semi', 2000], ['yogur', 500], ['huevos', 720], ['manchego', 250],
  ['pollo', 500], ['merluza', 500], ['sardinas', 120], ['aceite', 250], ['almendras', 200],
];

// Typical single-serving size in grams, used for "per day" suggestions.
const PORTION_BY_CAT = { veg: 200, fruit: 150, grain: 80, legume: 70, dairy: 200, meat: 125, fish: 125, pantry: 25 };
const PORTION_BY_ID = {
  ajo: 10, garbanzos: 150, manchego: 40, burgos: 60, huevos: 120, yogur: 125, jamon: 40, chorizo: 30,
  sardinas: 120, atun: 80, mejillones: 150, aceite: 20, aceitunas: 30, almendras: 30, nueces: 30,
  gazpacho: 250, chocolate: 20, zumo: 200, galletas: 30, barra: 80, integral: 80, avena: 50, aguacate: 100,
};
export function portionOf(food) {
  return PORTION_BY_ID[food.id] ?? PORTION_BY_CAT[food.cat] ?? 100;
}
