// Facet Fall — pure game logic (no DOM). Polygons are flat arrays [x0,y0,x1,y1,...].

export const W = 420;          // world width
export const H = 760;          // world height
export const GROUND = H - 40;  // a large shard touching this line cracks the ground
export const DISSOLVE_AREA = 1150; // pieces smaller than this dissolve and score
export const START_LIVES = 3;

/** Small seeded PRNG so level generation is testable. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Absolute polygon area (shoelace), n = vertex count. */
export function polygonArea(p, n = p.length >> 1) {
  let s = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    s += p[2 * i] * p[2 * j + 1] - p[2 * j] * p[2 * i + 1];
  }
  return Math.abs(s) / 2;
}

/** Area-weighted centroid; returns {x, y, area}. */
export function centroid(p, n = p.length >> 1) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const x0 = p[2 * i], y0 = p[2 * i + 1], x1 = p[2 * j], y1 = p[2 * j + 1];
    const c = x0 * y1 - x1 * y0;
    a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c;
  }
  if (Math.abs(a) < 1e-9) {
    let sx = 0, sy = 0;
    for (let i = 0; i < n; i++) { sx += p[2 * i]; sy += p[2 * i + 1]; }
    return { x: sx / n, y: sy / n, area: 0 };
  }
  a *= 0.5;
  return { x: cx / (6 * a), y: cy / (6 * a), area: Math.abs(a) };
}

/** Point in convex polygon of either winding. */
export function pointInConvex(p, n, px, py) {
  let sign = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = p[2 * i], ay = p[2 * i + 1];
    const c = (p[2 * j] - ax) * (py - ay) - (p[2 * j + 1] - ay) * (px - ax);
    if (c !== 0) {
      const s = c > 0 ? 1 : -1;
      if (sign === 0) sign = s; else if (s !== sign) return false;
    }
  }
  return true;
}

/** How many polygon edges the segment a-b crosses. */
export function segmentCrossCount(p, n, ax, ay, bx, by) {
  let count = 0;
  const rx = bx - ax, ry = by - ay;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const cx = p[2 * i], cy = p[2 * i + 1];
    const sx = p[2 * j] - cx, sy = p[2 * j + 1] - cy;
    const den = rx * sy - ry * sx;
    if (den === 0) continue;
    const qx = cx - ax, qy = cy - ay;
    const t = (qx * sy - qy * sx) / den;
    const u = (qx * ry - qy * rx) / den;
    if (t >= 0 && t <= 1 && u >= 0 && u < 1) count++;
  }
  return count;
}

/**
 * Split a convex polygon by the infinite line through a and b.
 * Returns [left, right] flat arrays, or null if the line misses / makes a sliver.
 */
export function splitConvex(p, n, ax, ay, bx, by, minArea = 4) {
  const dx = bx - ax, dy = by - ay;
  if (dx === 0 && dy === 0) return null;
  const A = [], B = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const xi = p[2 * i], yi = p[2 * i + 1], xj = p[2 * j], yj = p[2 * j + 1];
    const si = dx * (yi - ay) - dy * (xi - ax);
    const sj = dx * (yj - ay) - dy * (xj - ax);
    if (si >= 0) A.push(xi, yi);
    if (si <= 0) B.push(xi, yi);
    if ((si > 0 && sj < 0) || (si < 0 && sj > 0)) {
      const t = si / (si - sj);
      const x = xi + (xj - xi) * t, y = yi + (yj - yi) * t;
      A.push(x, y); B.push(x, y);
    }
  }
  if (A.length < 6 || B.length < 6) return null;
  if (polygonArea(A) < minArea || polygonArea(B) < minArea) return null;
  return [A, B];
}

/** A convex crystal outline: points on a rotated ellipse, centred on the origin. */
export function makeShape(rng, radius) {
  const n = 5 + Math.floor(rng() * 4); // 5..8 facets
  const rx = radius * (0.85 + rng() * 0.3);
  const ry = radius * (0.7 + rng() * 0.35);
  const rot = rng() * Math.PI;
  const angles = [];
  for (let i = 0; i < n; i++) angles.push((i + 0.15 + rng() * 0.7) / n * Math.PI * 2);
  const out = [];
  const c = Math.cos(rot), s = Math.sin(rot);
  for (const a of angles) {
    const x = Math.cos(a) * rx, y = Math.sin(a) * ry;
    out.push(x * c - y * s, x * s + y * c);
  }
  const cen = centroid(out);
  for (let i = 0; i < out.length; i += 2) { out[i] -= cen.x; out[i + 1] -= cen.y; }
  return out;
}

/** Difficulty curve by elapsed seconds. */
export function difficulty(t) {
  const k = Math.min(1, t / 150);
  return {
    spawnEvery: 2.3 - 1.45 * k,             // seconds between drops
    speed: 42 + 70 * k,                      // fall speed (units/s)
    radius: 46 + 22 * k,                     // crystal size: bigger = more cuts
    cinderChance: t < 12 ? 0 : Math.min(0.24, 0.06 + 0.18 * k),
    goldChance: 0.07,
    multi: t > 45 && k > 0.3 ? Math.min(0.45, k * 0.5) : 0, // chance of a pair drop
  };
}

/** Points for a dissolved piece in a stroke combo (combo starts at 1). */
export function dissolveScore(combo, gold) {
  return 10 * Math.min(combo, 12) * (gold ? 3 : 1);
}

/** Describe one spawn; pure so it can be tested. */
export function rollSpawn(rng, t) {
  const d = difficulty(t);
  const r = rng();
  const kind = r < d.cinderChance ? 'cinder' : r < d.cinderChance + d.goldChance ? 'gold' : 'glass';
  const radius = kind === 'cinder' ? 26 + rng() * 8 : d.radius * (0.8 + rng() * 0.4);
  const x = radius + 20 + rng() * (W - 2 * radius - 40);
  return {
    kind, radius, x, y: -radius - 10,
    vx: (rng() - 0.5) * 40,
    vy: d.speed * (0.85 + rng() * 0.3),
    spin: (rng() - 0.5) * 1.6,
    hue: Math.floor(rng() * 4),
    shape: makeShape(rng, radius),
  };
}

/** Lowest world-y of a flat polygon. */
export function maxY(p, n) {
  let m = -Infinity;
  for (let i = 0; i < n; i++) if (p[2 * i + 1] > m) m = p[2 * i + 1];
  return m;
}
