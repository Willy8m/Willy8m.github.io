// Loom Rise — pure game logic (no DOM). World is 100 units wide.
export const WORLD_W = 100;
export const START_W = 60;
export const MAX_W = 60;
export const PERFECT_TOL = 1.6;
export const MIN_OVERLAP = 0.6;
export const GROW = 4;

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

export function speedFor(level) { return Math.min(130, 36 + level * 2.4); }
export function colorPeriod(level) { return Math.max(0.42, 1.05 - level * 0.018); }
export function colorsFor(level) { return level < 12 ? 3 : 4; }

function startShuttle(g) {
  const fromLeft = g.rows.length % 2 === 1;
  g.dir = fromLeft ? 1 : -1;
  g.x = fromLeft ? -g.w * 0.6 : WORLD_W - g.w * 0.4;
  g.colorT = 0;
  g.color = Math.floor(g.rng() * g.colors);
}

export function createGame(seed = 1) {
  const g = {
    rng: mulberry32(seed),
    rows: [{ x: (WORLD_W - START_W) / 2, w: START_W, color: -1 }],
    w: START_W, x: 0, dir: 1, color: 0, colorT: 0, colors: 3,
    target: 0, score: 0, combo: 0, streak: 0, over: false,
    last: { kind: '', match: false, perfect: false, x: 0, w: 0, cutX: 0, cutW: 0, gained: 0, grew: false },
  };
  g.target = Math.floor(g.rng() * g.colors);
  startShuttle(g);
  return g;
}

export function level(g) { return g.rows.length - 1; }
export function top(g) { return g.rows[g.rows.length - 1]; }

export function step(g, dt) {
  if (g.over) return;
  const lv = level(g);
  g.x += g.dir * speedFor(lv) * dt;
  const min = -g.w * 0.6, max = WORLD_W - g.w * 0.4;
  if (g.x < min) { g.x = min + (min - g.x); g.dir = 1; }
  if (g.x > max) { g.x = max - (g.x - max); g.dir = -1; }
  const p = colorPeriod(lv);
  g.colorT += dt;
  while (g.colorT >= p) { g.colorT -= p; g.color = (g.color + 1) % g.colors; }
}

/** Score for one placed row. */
export function scoreFor(perfect, match, streak) {
  return (1 + (perfect ? 2 : 0)) * (match ? 1 + Math.min(streak, 4) : 1);
}

/** Lay the current thread band. Returns g.last (reused object). */
export function drop(g) {
  const r = g.last;
  r.grew = false; r.cutW = 0; r.gained = 0;
  if (g.over) { r.kind = 'over'; return r; }
  const t = top(g);
  const a0 = Math.max(g.x, t.x), a1 = Math.min(g.x + g.w, t.x + t.w);
  const overlap = a1 - a0;
  r.match = g.color === g.target;
  if (overlap < MIN_OVERLAP) {
    g.over = true; r.kind = 'miss'; r.perfect = false;
    r.x = g.x; r.w = g.w; r.cutX = g.x; r.cutW = g.w;
    return r;
  }
  let nx, nw;
  r.perfect = Math.abs(g.x - t.x) <= PERFECT_TOL && g.w <= t.w + 1e-9;
  if (r.perfect) {
    nx = t.x; nw = g.w;
    g.combo++;
    if (g.combo >= 3 && nw < MAX_W) {
      nw = Math.min(MAX_W, nw + GROW);
      nx = Math.max(0, Math.min(WORLD_W - nw, nx - GROW / 2));
      r.grew = true;
    }
    r.kind = 'perfect';
  } else {
    nx = a0; nw = overlap;
    g.combo = 0;
    if (g.x < t.x) { r.cutX = g.x; r.cutW = t.x - g.x; }
    else { r.cutX = a1; r.cutW = g.x + g.w - a1; }
    r.kind = 'cut';
  }
  g.streak = r.match ? g.streak + 1 : 0;
  r.gained = scoreFor(r.perfect, r.match, g.streak - 1 < 0 ? 0 : g.streak - 1);
  g.score += r.gained;
  r.x = nx; r.w = nw;
  g.rows.push({ x: nx, w: nw, color: g.color });
  g.w = nw;
  g.colors = colorsFor(level(g));
  g.target = Math.floor(g.rng() * g.colors);
  startShuttle(g);
  return r;
}
