// Nutrient definitions and daily-need estimation (pure, no DOM).
// kind: 'target' = aim to reach it; 'limit' = stay under it.
export const NUTRIENTS = [
  { key: 'kcal',      label: 'Energy',        unit: 'kcal', group: 'macro',   kind: 'target', color: '#f59e0b' },
  { key: 'protein',   label: 'Protein',       unit: 'g',    group: 'macro',   kind: 'target', color: '#e5484d' },
  { key: 'carbs',     label: 'Carbohydrates', unit: 'g',    group: 'macro',   kind: 'target', color: '#d4a20b' },
  { key: 'sugars',    label: 'Sugars',        unit: 'g',    group: 'macro',   kind: 'limit',  color: '#f76b15' },
  { key: 'fat',       label: 'Fat',           unit: 'g',    group: 'macro',   kind: 'target', color: '#c2850c' },
  { key: 'satfat',    label: 'Saturated fat', unit: 'g',    group: 'macro',   kind: 'limit',  color: '#a35829' },
  { key: 'fiber',     label: 'Fibre',         unit: 'g',    group: 'macro',   kind: 'target', color: '#8d7b3a' },
  { key: 'sodium',    label: 'Sodium',        unit: 'mg',   group: 'mineral', kind: 'limit',  color: '#6e7a8a' },
  { key: 'potassium', label: 'Potassium',     unit: 'mg',   group: 'mineral', kind: 'target', color: '#12a594' },
  { key: 'calcium',   label: 'Calcium',       unit: 'mg',   group: 'mineral', kind: 'target', color: '#0d9488' },
  { key: 'iron',      label: 'Iron',          unit: 'mg',   group: 'mineral', kind: 'target', color: '#2b9a66' },
  { key: 'magnesium', label: 'Magnesium',     unit: 'mg',   group: 'mineral', kind: 'target', color: '#30a46c' },
  { key: 'zinc',      label: 'Zinc',          unit: 'mg',   group: 'mineral', kind: 'target', color: '#46a758' },
  { key: 'vitA',      label: 'Vitamin A',     unit: 'µg',   group: 'vitamin', kind: 'target', color: '#8e4ec6' },
  { key: 'vitC',      label: 'Vitamin C',     unit: 'mg',   group: 'vitamin', kind: 'target', color: '#6e56cf' },
  { key: 'vitD',      label: 'Vitamin D',     unit: 'µg',   group: 'vitamin', kind: 'target', color: '#3e63dd' },
  { key: 'vitE',      label: 'Vitamin E',     unit: 'mg',   group: 'vitamin', kind: 'target', color: '#0090ff' },
  { key: 'b12',       label: 'Vitamin B12',   unit: 'µg',   group: 'vitamin', kind: 'target', color: '#ab4aba' },
  { key: 'folate',    label: 'Folate',        unit: 'µg',   group: 'vitamin', kind: 'target', color: '#d6409f' },
];

export const GROUPS = { macro: 'Macronutrients', mineral: 'Minerals', vitamin: 'Vitamins' };

export const ACTIVITY = [
  { pal: 1.4, label: 'Sedentary (desk job, little exercise)' },
  { pal: 1.6, label: 'Lightly active (walks, 1–3 workouts/week)' },
  { pal: 1.8, label: 'Active (on your feet, 3–5 workouts/week)' },
  { pal: 2.0, label: 'Very active (physical job or daily training)' },
];

export const DEFAULT_PROFILE = { sex: 'f', age: 35, weight: 65, height: 168, pal: 1.6, people: 1 };

const clamp = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

export function sanitizeProfile(p = {}) {
  const d = DEFAULT_PROFILE;
  return {
    sex: p.sex === 'm' ? 'm' : 'f',
    age: Math.round(clamp(p.age, 14, 100, d.age)),
    weight: clamp(p.weight, 30, 250, d.weight),
    height: clamp(p.height, 120, 230, d.height),
    pal: clamp(p.pal, 1.2, 2.4, d.pal),
    people: Math.round(clamp(p.people, 1, 12, d.people)),
  };
}

// Approximate daily needs for ONE person, based on Mifflin–St Jeor energy and
// EFSA / WHO reference values for adults. Not medical advice.
export function computeNeeds(profile) {
  const p = sanitizeProfile(profile);
  const male = p.sex === 'm';
  const bmr = 10 * p.weight + 6.25 * p.height - 5 * p.age + (male ? 5 : -161);
  const kcal = Math.round(bmr * p.pal / 10) * 10;
  const teen = p.age < 18;
  return {
    kcal,
    protein: Math.round(p.weight * (p.age >= 65 ? 1.0 : 0.83)),
    carbs: Math.round(kcal * 0.5 / 4),
    sugars: Math.round(kcal * 0.1 / 4),
    fat: Math.round(kcal * 0.3 / 9),
    satfat: Math.round(kcal * 0.1 / 9),
    fiber: Math.max(25, Math.round(kcal * 14 / 1000)),
    sodium: 2000,
    potassium: 3500,
    calcium: teen ? 1150 : (p.age >= 70 || (!male && p.age > 50)) ? 1200 : 1000,
    iron: male ? 11 : (p.age <= 50 ? 16 : 11),
    magnesium: male ? 350 : 300,
    zinc: male ? 11 : 8,
    vitA: male ? 750 : 650,
    vitC: male ? 110 : 95,
    vitD: p.age > 70 ? 20 : 15,
    vitE: male ? 13 : 11,
    b12: 4,
    folate: 330,
  };
}

// Household needs per day: (override ?? computed) × people.
export function effectiveNeeds(profile, overrides = {}) {
  const p = sanitizeProfile(profile);
  const base = computeNeeds(p);
  const out = {};
  for (const n of NUTRIENTS) {
    const o = Number(overrides[n.key]);
    out[n.key] = (overrides[n.key] !== '' && overrides[n.key] != null && Number.isFinite(o) && o > 0 ? o : base[n.key]) * p.people;
  }
  return out;
}
