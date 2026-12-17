// Rime Run — pure game logic (no DOM). Tested in tests/logic.test.mjs.
export const ICE = 0, ROCK = 1, SNOW = 2, GOAL = 3, WATER = 4;
// up, right, down, left
export const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];

export const START_TIME = 90;
export const FALL_PENALTY = 4;
export const SKIP_PENALTY = 10;

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Difficulty knobs for level index n (0-based). */
export function difficulty(n) {
  const w = Math.min(9, 6 + Math.floor(n / 3));
  const h = Math.min(11, 7 + Math.floor(n / 2));
  const minPar = Math.min(9, 2 + Math.floor(n * 0.6));
  return {
    w, h,
    minPar,
    maxPar: minPar + 3,
    rockDensity: 0.11 + Math.min(0.07, n * 0.006),
    snow: n >= 3 ? Math.min(4, 1 + Math.floor((n - 3) / 3)) : 0,
    water: n >= 5 ? Math.min(5, 1 + Math.floor((n - 5) / 2)) : 0,
  };
}

/**
 * Slide from (x,y) in direction d until something stops the sprite.
 * result: 'none' (blocked immediately), 'stop', 'goal' or 'fall' (open water / off the floe).
 */
export function slide(lv, x, y, d) {
  const dx = DIRS[d][0], dy = DIRS[d][1];
  let steps = 0;
  for (;;) {
    const nx = x + dx, ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= lv.w || ny >= lv.h) return { x: nx, y: ny, steps: steps + 1, result: 'fall' };
    const c = lv.cells[ny * lv.w + nx];
    if (c === ROCK) return { x, y, steps, result: steps ? 'stop' : 'none' };
    x = nx; y = ny; steps++;
    if (c === WATER) return { x, y, steps, result: 'fall' };
    if (c === GOAL) return { x, y, steps, result: 'goal' };
    if (c === SNOW) return { x, y, steps, result: 'stop' };
  }
}

/** Breadth-first search for the shortest solution. Returns {par, path} or {par:-1, path:null}. */
export function solve(lv, sx, sy) {
  const n = lv.w * lv.h;
  const prev = new Int32Array(n).fill(-2);
  const prevDir = new Int8Array(n);
  const dist = new Int16Array(n).fill(-1);
  const queue = new Int32Array(n);
  let qh = 0, qt = 0;
  const s = sy * lv.w + sx;
  dist[s] = 0; prev[s] = -1; queue[qt++] = s;
  while (qh < qt) {
    const cur = queue[qh++];
    const cx = cur % lv.w, cy = (cur / lv.w) | 0;
    for (let d = 0; d < 4; d++) {
      const r = slide(lv, cx, cy, d);
      if (r.result === 'goal') {
        const path = [d];
        let p = cur;
        while (prev[p] !== -1) { path.push(prevDir[p]); p = prev[p]; }
        path.reverse();
        return { par: dist[cur] + 1, path };
      }
      if (r.result !== 'stop') continue;
      const k = r.y * lv.w + r.x;
      if (dist[k] !== -1) continue;
      dist[k] = dist[cur] + 1; prev[k] = cur; prevDir[k] = d; queue[qt++] = k;
    }
  }
  return { par: -1, path: null };
}

/** Procedurally grow a solvable floe for level n whose optimal solution lies in the difficulty range. */
export function generate(n, rng) {
  const D = difficulty(n);
  const { w, h } = D;
  let best = null;
  for (let attempt = 0; attempt < 300; attempt++) {
    const cells = new Uint8Array(w * h);
    for (let i = 0; i < cells.length; i++) if (rng() < D.rockDensity) cells[i] = ROCK;
    const place = (type, count) => {
      for (let k = 0, guard = 0; k < count && guard < 200; guard++) {
        const i = (rng() * cells.length) | 0;
        if (cells[i] === ICE) { cells[i] = type; k++; }
      }
    };
    place(SNOW, D.snow);
    place(WATER, D.water);
    const lv = { w, h, cells, start: null, goal: null, par: 0 };
    // start
    let si = -1;
    for (let g = 0; g < 50; g++) { const i = (rng() * cells.length) | 0; if (cells[i] === ICE) { si = i; break; } }
    if (si < 0) continue;
    const sx = si % w, sy = (si / w) | 0;
    for (let tries = 0; tries < 25; tries++) {
      const gi = (rng() * cells.length) | 0;
      if (gi === si || cells[gi] !== ICE) continue;
      cells[gi] = GOAL;
      const { par, path } = solve(lv, sx, sy);
      if (par > 0) {
        const cand = { w, h, cells: cells.slice(), start: { x: sx, y: sy }, goal: { x: gi % w, y: (gi / w) | 0 }, par, path };
        if (par >= D.minPar && par <= D.maxPar) return cand;
        if (par <= D.maxPar && (!best || par > best.par)) best = cand;
      }
      cells[gi] = ICE;
    }
  }
  return best; // closest we found (always non-null in practice)
}

/** Points and seconds earned for reaching the goal. */
export function solveReward(par, moves, n) {
  const perfect = moves <= par;
  return {
    perfect,
    points: 100 * par + (perfect ? 50 * par : 0) + 10 * n,
    time: 5 + par + (perfect ? 4 : 0),
  };
}

/** Seed for level n of a run: deterministic per run seed. */
export function levelSeed(runSeed, n) {
  return (Math.imul(runSeed ^ 0x9E3779B9, 2654435761) + n * 40503) >>> 0;
}
