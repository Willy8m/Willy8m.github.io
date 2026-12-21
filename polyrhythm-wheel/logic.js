// Pure, DOM-free logic for Polyrhythm Wheel (testable in node).
export const MIN_STEPS = 1;
export const MAX_STEPS = 16;
export const MAX_RINGS = 4;
export const MIN_CYCLE = 1;
export const MAX_CYCLE = 8;
/** Sound voices a ring can use (index is stored in the share code). */
export const VOICES = ['Click', 'Wood', 'Bell', 'Drum', 'Shaker'];

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function gcd(a, b) {
  a = Math.abs(a); b = Math.abs(b);
  while (b) [a, b] = [b, a % b];
  return a;
}
export const lcm = (a, b) => (a / gcd(a, b)) * b;

export function makeRing(steps, pattern) {
  const n = clamp(Math.round(steps) || 1, MIN_STEPS, MAX_STEPS);
  const p = Array.from({ length: n }, (_, i) => (pattern ? !!pattern[i] : true));
  return { steps: n, pattern: p, muted: false, voice: 0 };
}

export function resizeRing(ring, steps) {
  const n = clamp(Math.round(steps) || 1, MIN_STEPS, MAX_STEPS);
  const p = Array.from({ length: n }, (_, i) => (i < ring.pattern.length ? ring.pattern[i] : true));
  return { ...ring, steps: n, pattern: p };
}

/** All active hits with time in [t0, t1). Times are absolute (same clock as cycleStart). */
export function eventsInWindow(rings, cycleStart, cycleDur, t0, t1) {
  const out = [];
  if (!(cycleDur > 0) || t1 <= t0) return out;
  const kStart = Math.floor((t0 - cycleStart) / cycleDur);
  const kEnd = Math.floor((t1 - cycleStart) / cycleDur);
  for (let k = kStart; k <= kEnd; k++) {
    rings.forEach((ring, r) => {
      if (ring.muted) return;
      for (let i = 0; i < ring.steps; i++) {
        if (!ring.pattern[i]) continue;
        const t = cycleStart + (k + i / ring.steps) * cycleDur;
        if (t >= t0 && t < t1) out.push({ t, ring: r, step: i });
      }
    });
  }
  return out.sort((a, b) => a.t - b.t || a.ring - b.ring);
}

/** Length of the combined repeating pattern, in common subdivisions. */
export function combinedGrid(rings) {
  return rings.reduce((acc, r) => lcm(acc, r.steps), 1);
}

export function ratioLabel(rings) {
  return rings.map((r) => r.steps).join(' : ');
}

export function encode(state) {
  const rings = state.rings.map((r) => {
    let mask = 0;
    r.pattern.forEach((on, i) => { if (on) mask |= 1 << i; });
    return `${r.steps}.${mask.toString(36)}${r.muted ? '_' : ''}${r.voice ? '!' + r.voice : ''}`;
  });
  return `${Number(state.cycle).toFixed(2).replace(/\.?0+$/, '')}~${rings.join('-')}`;
}

export function decode(str) {
  if (typeof str !== 'string') return null;
  const m = str.trim().replace(/^#/, '').match(/^(\d+(?:\.\d+)?)~(.+)$/);
  if (!m) return null;
  const cycle = clamp(parseFloat(m[1]), MIN_CYCLE, MAX_CYCLE);
  const parts = m[2].split('-');
  if (!parts.length || parts.length > MAX_RINGS) return null;
  const rings = [];
  for (const part of parts) {
    const pm = part.match(/^(\d{1,2})\.([0-9a-z]+)(_?)(?:!(\d))?$/);
    if (!pm) return null;
    const steps = parseInt(pm[1], 10);
    if (steps < MIN_STEPS || steps > MAX_STEPS) return null;
    const mask = parseInt(pm[2], 36);
    if (!Number.isFinite(mask)) return null;
    const ring = makeRing(steps, Array.from({ length: steps }, (_, i) => (mask >> i) & 1));
    ring.muted = pm[3] === '_';
    const v = pm[4] ? parseInt(pm[4], 10) : 0;
    ring.voice = v < VOICES.length ? v : 0;
    rings.push(ring);
  }
  return { cycle, rings };
}

/** Ring radius as a fraction of the max radius; ring 0 is outermost. */
export function ringRadius(index, count) {
  if (count <= 1) return 0.82;
  return 0.88 - (index * 0.56) / (count - 1);
}

/** Angle (radians, 0 = top, clockwise) of a step. */
export const stepAngle = (i, steps) => (i / steps) * Math.PI * 2;

/** Find the dot nearest to (dx,dy) (relative to center, in units of max radius). */
export function hitTest(rings, dx, dy, tolerance = 0.09) {
  let best = null;
  rings.forEach((ring, r) => {
    const rad = ringRadius(r, rings.length);
    for (let i = 0; i < ring.steps; i++) {
      const a = stepAngle(i, ring.steps);
      const x = Math.sin(a) * rad, y = -Math.cos(a) * rad;
      const d = Math.hypot(dx - x, dy - y);
      if (d <= tolerance && (!best || d < best.d)) best = { ring: r, step: i, d };
    }
  });
  return best && { ring: best.ring, step: best.step };
}

// Each ring: steps, or [steps, [active step indices], voice?].
const preset = (name, cycle, ...rings) => ({
  name,
  code: encode({
    cycle,
    rings: rings.map((r) => {
      if (typeof r === 'number') return makeRing(r);
      const [n, on, voice = 0] = r;
      const ring = makeRing(n, Array.from({ length: n }, (_, i) => on.includes(i)));
      ring.voice = voice;
      return ring;
    }),
  }),
});

export const PRESETS = [
  preset('3 against 2', 2, 3, 2),
  preset('4 against 3', 2.4, 4, 3),
  preset('5 against 4', 3, 5, 4),
  preset('Son clave (3-2)', 3, [16, [0, 3, 6, 10, 12], 1], [4, [0, 1, 2, 3], 3]),
  preset('Tresillo + pulse', 2, [8, [0, 3, 6]], 4),
  preset('Bembé bell', 3, [12, [0, 2, 4, 5, 7, 9, 11], 2], [4, [0, 1, 2, 3], 3], [3, [0, 1, 2], 4]),
  preset('7 : 5 : 3', 4, 7, 5, 3),
  preset('Four-way', 4, 2, 3, 5, 7),
];

/** Euclidean rhythm: spread `hits` onsets as evenly as possible over `steps`, first hit on step 0. */
export function euclid(hits, steps) {
  const n = clamp(Math.round(steps) || 1, MIN_STEPS, MAX_STEPS);
  const k = clamp(Math.round(hits) || 0, 0, n);
  return Array.from({ length: n }, (_, i) => (i * k) % n < k);
}

/** Rotate a pattern by `by` steps (positive = later in the cycle / clockwise). */
export function rotatePattern(pattern, by) {
  const n = pattern.length;
  if (!n) return [];
  const s = ((Math.round(by) % n) + n) % n;
  return pattern.map((_, i) => pattern[(i - s + n) % n]);
}

export const hitCount = (ring) => ring.pattern.filter(Boolean).length;
