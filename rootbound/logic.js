// Rootbound — pure game logic (no DOM). Tested in tests/logic.test.mjs.
// A board is a size×size grid of channel tiles. Each tile is a 4-bit mask of
// open sides: N=1, E=2, S=4, W=8. The spring sits in the centre tile.

export const N = 1, E = 2, S = 4, W = 8;
export const DIRS = [N, E, S, W];
export const DX = [0, 1, 0, -1];
export const DY = [-1, 0, 1, 0];

/** Small seeded PRNG (mulberry32). Returns a function giving floats in [0,1). */
export function makeRng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Rotate a mask clockwise k quarter turns (k may be negative). */
export function rotateMask(mask, k) {
  k = ((k % 4) + 4) % 4;
  return ((mask << k) | (mask >> (4 - k))) & 15;
}

export function opposite(dirIndex) { return (dirIndex + 2) & 3; }

export function popcount(m) {
  let c = 0;
  while (m) { c += m & 1; m >>= 1; }
  return c;
}

/** Minimum quarter turns (either way) to bring `from` to `to`, or -1 if impossible. */
export function minTurns(from, to) {
  let best = -1;
  for (let k = 0; k < 4; k++) {
    if (rotateMask(from, k) === to) {
      const cost = k === 3 ? 1 : k; // one turn anticlockwise beats three clockwise
      if (best < 0 || cost < best) best = cost;
    }
  }
  return best;
}

/** Difficulty settings for a 1-based level. */
export function levelConfig(level) {
  const size = Math.min(8, 4 + Math.floor(level / 2)); // 4,5,5,6,6,7,7,8…
  const tiles = size * size;
  // Seconds of water in the spring: generous early, tighter later.
  const per = Math.max(0.95, 2.1 - (level - 1) * 0.12);
  const time = Math.round(tiles * per + 6);
  return { size, time, branchy: Math.min(0.85, 0.35 + level * 0.06) };
}

/**
 * Generate a solvable board: a random spanning tree grown from the centre,
 * then every tile spun to a random orientation.
 * Returns { size, spring, solution:Uint8Array, tiles:Uint8Array, par }.
 */
export function generateBoard(size, rng, branchy = 0.5) {
  const n = size * size;
  const solution = new Uint8Array(n);
  const inTree = new Uint8Array(n);
  const spring = Math.floor(size / 2) * size + Math.floor(size / 2);
  // Growing-tree algorithm: pick newest cell (long corridors) or a random one
  // (bushy branches) depending on `branchy`.
  inTree[spring] = 1;
  const cand = [0, 0, 0, 0];
  for (let pass = 0; pass < 2; pass++) {
  // Pass 0 avoids crossroads; pass 1 attaches any cells left stranded.
  const active = [];
  for (let i = 0; i < n; i++) if (inTree[i]) active.push(i);
  if (active.length === n) break;
  while (active.length) {
    const ai = rng() < branchy ? Math.floor(rng() * active.length) : active.length - 1;
    const c = active[ai];
    const cx = c % size, cy = (c / size) | 0;
    let nc = 0;
    for (let d = 0; d < 4; d++) {
      const x = cx + DX[d], y = cy + DY[d];
      if (x < 0 || y < 0 || x >= size || y >= size) continue;
      if (!inTree[y * size + x]) cand[nc++] = d;
    }
    // Avoid fully open crossroads: they cannot be rotated and feel dull.
    if (nc === 0 || (pass === 0 && popcount(solution[c]) >= 3)) { active.splice(ai, 1); continue; }
    const d = cand[Math.floor(rng() * nc)];
    const ni = (cy + DY[d]) * size + (cx + DX[d]);
    solution[c] |= DIRS[d];
    solution[ni] |= DIRS[opposite(d)];
    inTree[ni] = 1;
    active.push(ni);
  }
  }
  const tiles = new Uint8Array(n);
  let par = 0;
  for (let i = 0; i < n; i++) {
    tiles[i] = rotateMask(solution[i], Math.floor(rng() * 4));
    par += minTurns(tiles[i], solution[i]);
  }
  // Never hand out an already-solved board.
  if (isSolved(tiles, size, spring)) {
    for (let i = 0; i < n; i++) {
      if (rotateMask(tiles[i], 1) !== tiles[i]) {
        tiles[i] = rotateMask(tiles[i], 1);
        par = 0;
        for (let j = 0; j < n; j++) par += minTurns(tiles[j], solution[j]);
        break;
      }
    }
  }
  return { size, spring, solution, tiles, par };
}

/**
 * Flood water from the spring along mutually-open sides.
 * Fills `dist` (Int16Array, -1 = dry) with step distance from the spring and
 * returns the number of watered tiles. Allocation-free when buffers are given.
 */
export function flood(tiles, size, spring, dist, queue) {
  const n = size * size;
  dist = dist || new Int16Array(n);
  queue = queue || new Int16Array(n);
  dist.fill(-1);
  let head = 0, tail = 0;
  queue[tail++] = spring;
  dist[spring] = 0;
  while (head < tail) {
    const c = queue[head++];
    const m = tiles[c];
    const cx = c % size, cy = (c / size) | 0;
    for (let d = 0; d < 4; d++) {
      if (!(m & DIRS[d])) continue;
      const x = cx + DX[d], y = cy + DY[d];
      if (x < 0 || y < 0 || x >= size || y >= size) continue;
      const ni = y * size + x;
      if (dist[ni] >= 0) continue;
      if (!(tiles[ni] & DIRS[opposite(d)])) continue;
      dist[ni] = dist[c] + 1;
      queue[tail++] = ni;
    }
  }
  return tail;
}

/** Solved when water reaches every tile (a tree has no spare edges, so no leaks remain). */
export function isSolved(tiles, size, spring) {
  return flood(tiles, size, spring) === size * size;
}

/** Sprouts are dead-end tiles (one open side). */
export function isSprout(mask) { return popcount(mask) === 1; }

export function countSprouts(tiles) {
  let c = 0;
  for (let i = 0; i < tiles.length; i++) if (isSprout(tiles[i])) c++;
  return c;
}

/**
 * Score for clearing a level.
 * base: 10 per tile; time: 5 per whole second left; tidy bonus if turns <= par.
 */
export function scoreLevel({ size, timeLeft, turns, par, level }) {
  const base = size * size * 10;
  const time = Math.max(0, Math.floor(timeLeft)) * 5;
  const tidy = turns <= par ? 50 + level * 10 : 0;
  return { base, time, tidy, total: base + time + tidy };
}

/** Seconds of water returned on a level clear when the next level starts. */
export function carryOver(timeLeft) {
  return Math.min(20, Math.max(0, Math.floor(timeLeft / 3)));
}
