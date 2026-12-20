// Pure prediction logic for Bold Prediction. No DOM access: testable with node.

// Rough cumulative share of people with clearly visible pattern hair loss by age.
// Men: the well-known "about your age in percent" rule of thumb (Norwood 3+).
// Women: visible female-pattern thinning (Ludwig II+), which rarely means fully bald.
export const BASE = {
  m: [[15, 0.0], [20, 0.05], [30, 0.25], [40, 0.4], [50, 0.5], [60, 0.6], [70, 0.75], [80, 0.82], [100, 0.85]],
  f: [[15, 0.0], [20, 0.02], [30, 0.06], [40, 0.12], [50, 0.25], [60, 0.33], [70, 0.4], [80, 0.45], [100, 0.5]],
};
BASE.x = BASE.m.map(([a, p], i) => [a, (p + BASE.f[i][1]) / 2]);

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const logit = (p) => Math.log(p / (1 - p));
const sigmoid = (x) => 1 / (1 + Math.exp(-x));

/** Linear interpolation in a [[age, p], ...] table. */
export function baseRate(sex, age) {
  const t = BASE[sex] || BASE.x;
  if (age <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) {
    const [a1, p1] = t[i];
    const [a0, p0] = t[i - 1];
    if (age <= a1) return p0 + ((p1 - p0) * (age - a0)) / (a1 - a0);
  }
  return t[t.length - 1][1];
}

const FAMILY_OR = { none: 0.6, unknown: 1, some: 1.6, bald: 2.5 };
const GRANDPA_OR = { none: 0.8, unknown: 1, some: 1.3, bald: 1.8 };
const SIBLING_OR = { no: 0.85, unknown: 1, yes: 2.0 };
const STAGE_OR = [1, 3, 7];

/**
 * Odds multipliers from the photo measurements.
 * templeDepth: how far the temple corners sit above the central hairline, as a share of face height.
 * foreheadRatio: forehead height / (brow-to-chin distance).
 */
export function photoFactors(m) {
  const out = [];
  if (!m) return out;
  if (Number.isFinite(m.templeDepth)) {
    const x = clamp((m.templeDepth - 0.03) * 25, -0.5, 1.5);
    out.push({ key: 'temples', label: templeLabel(m.templeDepth), or: Math.exp(x) });
  }
  if (Number.isFinite(m.foreheadRatio)) {
    const x = clamp((m.foreheadRatio - 0.55) * 4, -0.3, 1);
    out.push({ key: 'forehead', label: foreheadLabel(m.foreheadRatio), or: Math.exp(x) });
  }
  return out;
}

export function templeLabel(d) {
  if (d < 0.02) return 'Straight, juvenile hairline';
  if (d < 0.06) return 'Mild temple corners (a normal mature hairline)';
  if (d < 0.1) return 'Noticeable temple recession';
  return 'Deep temple recession';
}
export function foreheadLabel(r) {
  if (r < 0.45) return 'Low forehead';
  if (r < 0.62) return 'Average forehead height';
  if (r < 0.75) return 'High forehead';
  return 'Very high forehead';
}

/** Compute hairline measurements from four tapped points (image pixel coords). */
export function measure(points) {
  const { hairline, temple, brow, chin } = points || {};
  if (!hairline || !brow || !chin) return null;
  const face = chin.y - hairline.y;
  const lower = chin.y - brow.y;
  if (face <= 0 || lower <= 0 || brow.y <= hairline.y) return null;
  const m = { foreheadRatio: (brow.y - hairline.y) / lower };
  if (temple) m.templeDepth = (hairline.y - temple.y) / face;
  return m;
}

/** All the odds multipliers that apply to an answer set. */
export function factors(a, m) {
  const f = [];
  const push = (key, label, or) => { if (or !== 1) f.push({ key, label, or }); };
  push('father', `Father: ${a.father}`, FAMILY_OR[a.father] ?? 1);
  push('grandpa', `Mother's father: ${a.grandpa}`, GRANDPA_OR[a.grandpa] ?? 1);
  push('siblings', `Brother or sister thinning: ${a.siblings}`, SIBLING_OR[a.siblings] ?? 1);
  if (a.smoker) push('smoker', 'Smoker', 1.5);
  if (a.stress) push('stress', 'Long-term stress or poor sleep', 1.15);
  const st = clamp(a.stage | 0, 0, 3);
  if (st > 0 && st < 3) push('stage', st === 1 ? 'Some early thinning already' : 'Clear thinning already', STAGE_OR[st]);
  for (const p of photoFactors(m)) push(p.key, p.label, p.or);
  return f;
}

/**
 * Probability of visible pattern hair loss by targetAge, given the answers.
 * a = { sex, age, father, grandpa, siblings, smoker, stress, stage }
 */
export function probabilityBy(targetAge, a, m) {
  const age = clamp(Number(a.age) || 30, 15, 99);
  if ((a.stage | 0) >= 3) return 0.98;
  if (targetAge <= age) {
    // Already decided by now: the answer is basically the current stage.
    return [0.03, 0.4, 0.85][clamp(a.stage | 0, 0, 2)];
  }
  const pNow = baseRate(a.sex, age);
  const pT = baseRate(a.sex, targetAge);
  // Hair still intact today lowers the future risk: condition on "not yet".
  let p = clamp((pT - pNow) / (1 - pNow), 0.005, 0.995);
  const lo = factors(a, m).reduce((s, x) => s + Math.log(x.or), 0);
  return clamp(sigmoid(logit(p) + lo), 0.01, 0.99);
}

/** Ages to show on the timeline: next decades after the current age, up to 4. */
export function timelineAges(age) {
  const start = Math.max(30, Math.floor((Number(age) || 30) / 10) * 10 + 10);
  const out = [];
  for (let a = start; a <= 80 && out.length < 4; a += 10) out.push(a);
  if (!out.length) out.push(90);
  return out;
}

export const VERDICTS = [
  { max: 0.2, title: 'Hair for keeps', emoji: '🦁', blurb: 'The odds are strongly on your side. Enjoy the flow.' },
  { max: 0.4, title: 'Probably staying put', emoji: '💇', blurb: 'More likely than not, your hairline holds the fort.' },
  { max: 0.6, title: 'Coin toss', emoji: '🪙', blurb: 'Genuinely 50/50. Keep an eye on those temples.' },
  { max: 0.8, title: 'Bold is coming', emoji: '🌅', blurb: 'The signs lean toward a shinier future. Start shopping for hats — or don’t.' },
  { max: 1.01, title: 'Embrace the bold', emoji: '✨', blurb: 'Bold is beautiful, and it is very likely in your future (or already here).' },
];

export function verdict(p) {
  return VERDICTS.find((v) => p < v.max) || VERDICTS[VERDICTS.length - 1];
}

/** Main entry: the full prediction. */
export function predict(a, m) {
  const age = clamp(Number(a.age) || 30, 15, 99);
  const keyAge = Math.max(60, Math.min(90, age + 15));
  const p = probabilityBy(keyAge, a, m);
  const timeline = timelineAges(age).map((t) => ({ age: t, p: probabilityBy(t, a, m) }));
  return { keyAge, p, verdict: verdict(p), timeline, factors: factors(a, m) };
}

/**
 * How much to recede the hairline in the preview at a given age (0 = none, 1 = fully bald on top).
 * Women's pattern loss is diffuse thinning, so the preview is softened.
 */
export function severityAt(age, a, m) {
  const p = probabilityBy(age, a, m);
  const now = [0, 0.25, 0.5, 0.85][clamp(a.stage | 0, 0, 3)];
  const ageNow = clamp(Number(a.age) || 30, 15, 99);
  const ramp = clamp((age - ageNow) / 30, 0, 1);
  let s = Math.max(now, now + (p * p) * ramp * (1 - now) * 1.2);
  if (a.sex === 'f') s *= 0.55;
  return clamp(s, 0, 1);
}
