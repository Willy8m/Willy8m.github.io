// Lockstep Lanterns — pure game logic (no DOM). Shared by the game and node tests.
export const FLOOR = 0, WALL = 1, POND = 2;
export const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // up, right, down, left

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

export function hashString(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}

export function levelSeed(base, level) { return (Math.imul(base >>> 0, 2654435761) ^ Math.imul(level + 1, 40503)) >>> 0; }

export function tileAt(lv, x, y) {
  if (x < 0 || y < 0 || x >= lv.w || y >= lv.h) return WALL;
  return lv.cells[y * lv.w + x];
}

/**
 * Move both twins one step in the same direction.
 * a, b are cell indices. Returns a reusable-shape result object.
 * Rules: a twin facing a wall (or the edge) stays put and "bumps".
 * Twins can never share a cell or swap through each other: such moves are cancelled.
 * Stepping onto a pond makes that twin fall.
 */
export function step(lv, a, b, dir, out) {
  const r = out || { a: 0, b: 0, bumpA: false, bumpB: false, fellA: false, fellB: false };
  const [dx, dy] = DIRS[dir];
  const w = lv.w;
  const ax = a % w, ay = (a / w) | 0, bx = b % w, by = (b / w) | 0;
  let na = a, nb = b, bumpA = false, bumpB = false;
  if (tileAt(lv, ax + dx, ay + dy) === WALL) bumpA = true; else na = (ay + dy) * w + ax + dx;
  if (tileAt(lv, bx + dx, by + dy) === WALL) bumpB = true; else nb = (by + dy) * w + bx + dx;
  if (na === nb) { // would collide: whoever moved is blocked
    if (na !== a) { na = a; bumpA = true; }
    if (nb !== b) { nb = b; bumpB = true; }
  }
  if (na === b && nb === a && na !== a) { na = a; nb = b; bumpA = bumpB = true; }
  r.a = na; r.b = nb; r.bumpA = bumpA; r.bumpB = bumpB;
  r.fellA = lv.cells[na] === POND; r.fellB = lv.cells[nb] === POND;
  return r;
}

/** BFS over pair states. Returns Int16Array dist (index a*N+b), -1 unreachable; fall states are not expanded. */
export function explore(lv, a0, b0) {
  const N = lv.w * lv.h, dist = new Int16Array(N * N).fill(-1);
  const q = new Int32Array(N * N);
  let head = 0, tail = 0;
  dist[a0 * N + b0] = 0; q[tail++] = a0 * N + b0;
  const tmp = { a: 0, b: 0, bumpA: false, bumpB: false, fellA: false, fellB: false };
  while (head < tail) {
    const s = q[head++], a = (s / N) | 0, b = s % N, d = dist[s];
    for (let dir = 0; dir < 4; dir++) {
      step(lv, a, b, dir, tmp);
      if (tmp.fellA || tmp.fellB) continue;
      const ns = tmp.a * N + tmp.b;
      if (dist[ns] === -1) { dist[ns] = d + 1; q[tail++] = ns; }
    }
  }
  return dist;
}

export function solve(lv) {
  const N = lv.w * lv.h;
  return explore(lv, lv.a, lv.b)[lv.ga * N + lv.gb];
}

export function isSolved(lv, a, b) { return a === lv.ga && b === lv.gb; }

export function difficulty(level) {
  const size = Math.min(5 + Math.floor(level / 3), 9);
  return {
    w: size, h: size,
    wall: 0.16 + Math.min(level, 12) * 0.008,
    pond: level < 2 ? 0 : Math.min(0.04 + level * 0.008, 0.12),
    minPar: Math.min(4 + Math.floor(level * 1.2), 18),
    maxPar: Math.min(8 + level * 2, 26),
  };
}

/** Generate a solvable level whose par (shortest solution) lies in the difficulty band. */
export function generate(level, rng) {
  const d = difficulty(level);
  let best = null;
  for (let attempt = 0; attempt < 400; attempt++) {
    const w = d.w, h = d.h, N = w * h, cells = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      const r = rng();
      cells[i] = r < d.wall ? WALL : r < d.wall + d.pond ? POND : FLOOR;
    }
    const floors = [];
    for (let i = 0; i < N; i++) if (cells[i] === FLOOR) floors.push(i);
    if (floors.length < N * 0.5) continue;
    const a = floors[(rng() * floors.length) | 0];
    let b = floors[(rng() * floors.length) | 0];
    if (a === b) continue;
    const lv = { w, h, cells, a, b, ga: -1, gb: -1, par: 0 };
    const dist = explore(lv, a, b);
    // candidate goals: reachable pair states inside the par band, with goals off the start cells
    let pick = -1, pickD = -1, count = 0, deepest = -1, deepestD = -1;
    for (let s = 0; s < dist.length; s++) {
      const ds = dist[s];
      if (ds < 3) continue;
      const ga = (s / N) | 0, gb = s % N;
      if (ga === a || gb === b || ga === b || gb === a) continue;
      if (ds > deepestD) { deepestD = ds; deepest = s; }
      if (ds >= d.minPar && ds <= d.maxPar) {
        count++;
        if (rng() * count < 1) { pick = s; pickD = ds; } // reservoir sample
      }
    }
    if (pick >= 0) {
      lv.ga = (pick / N) | 0; lv.gb = pick % N; lv.par = pickD;
      return lv;
    }
    if (deepest >= 0 && (!best || deepestD > best.par)) {
      best = { ...lv, ga: (deepest / N) | 0, gb: deepest % N, par: deepestD };
    }
  }
  return best || fallbackLevel();
}

function fallbackLevel() {
  const w = 5, h = 5, cells = new Uint8Array(25);
  cells[12] = WALL;
  return { w, h, cells, a: 0, b: 4, ga: 20, gb: 24, par: 4 };
}

/** Oil refunded for solving a level. Solving at par always nets a gain. */
export function oilReward(par, moves) { return par + 5 + (moves <= par ? 3 : 0); }
export function solveScore(level, moves, par) { return 100 + 10 * level + (moves <= par ? 50 : 0); }
export const START_OIL = 30;
