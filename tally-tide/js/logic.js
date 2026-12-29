// Pure game logic for Tally Tide — no DOM, testable with node.
export const COLS = 6;
export const ROWS = 7;
export const N = COLS * ROWS;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const TARGETS = [10, 12, 13, 15, 17, 19, 21, 24];
export function targetForLevel(level) {
  const l = Math.max(1, Math.min(level, TARGETS.length));
  return TARGETS[l - 1];
}
/** Clears needed to finish a level. */
export function clearsForLevel(level) { return 5 + level; }
/** Tide rise in board-heights per second. */
export function tideRate(level) { return Math.min(0.016 + 0.004 * (level - 1), 0.05); }
/** How much a clear of `len` tiles lowers the tide. */
export function tideRelief(len) { return 0.05 + 0.025 * Math.max(0, len - 2); }
export function scoreFor(len, combo, level) {
  return Math.round(len * len * 10 * (1 + 0.25 * combo) * (1 + 0.1 * (level - 1)));
}

export const colOf = (i) => i % COLS;
export const rowOf = (i) => (i / COLS) | 0;
export const idx = (c, r) => r * COLS + c;

export function isAdjacent(a, b) {
  if (a === b || a < 0 || b < 0 || a >= N || b >= N) return false;
  return Math.abs(colOf(a) - colOf(b)) <= 1 && Math.abs(rowOf(a) - rowOf(b)) <= 1;
}

export function rollValue(rng) { return 1 + Math.floor(rng() * 9); }

export function pathSum(grid, path) {
  let s = 0;
  for (let k = 0; k < path.length; k++) s += grid[path[k]];
  return s;
}

/** What happens if the player moves onto cell i: 'start' | 'extend' | 'undo' | 'same' | 'invalid'. */
export function stepKind(path, i) {
  const n = path.length;
  if (n === 0) return 'start';
  if (path[n - 1] === i) return 'same';
  if (n >= 2 && path[n - 2] === i) return 'undo';
  if (path.indexOf(i) !== -1) return 'invalid';
  return isAdjacent(path[n - 1], i) ? 'extend' : 'invalid';
}

/** -1 under, 0 exact, 1 over */
export function judge(sum, target) { return sum === target ? 0 : sum < target ? -1 : 1; }

export function isValidClear(grid, path, target) {
  if (path.length < 2) return false;
  for (let k = 0; k < path.length; k++) {
    if (path.indexOf(path[k]) !== k) return false;
    if (k > 0 && !isAdjacent(path[k - 1], path[k])) return false;
  }
  return pathSum(grid, path) === target;
}

/** Depth-first search for any valid path; returns array of indices or null. */
export function findPath(grid, target, limit = 60000) {
  const used = new Uint8Array(N);
  const stack = [];
  let nodes = 0;
  function dfs(i, sum) {
    if (++nodes > limit) return false;
    if (sum === target && stack.length >= 2) return true;
    const c = colOf(i), r = rowOf(i);
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const nc = c + dc, nr = r + dr;
        if (nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS) continue;
        const j = idx(nc, nr);
        if (used[j]) continue;
        const s = sum + grid[j];
        if (s > target) continue;
        used[j] = 1; stack.push(j);
        if (dfs(j, s)) return true;
        used[j] = 0; stack.pop();
      }
    }
    return false;
  }
  for (let i = 0; i < N; i++) {
    if (grid[i] >= target) continue;
    used[i] = 1; stack.push(i);
    if (dfs(i, grid[i])) return stack.slice();
    used[i] = 0; stack.pop();
    if (nodes > limit) break;
  }
  return null;
}

/** Make sure the grid has at least one solution. Rerolls `fresh` cells first, then all. Mutates grid. */
export function ensureSolvable(grid, rng, target, fresh = null) {
  for (let attempt = 0; attempt < 24; attempt++) {
    if (findPath(grid, target)) return true;
    const all = !fresh || attempt >= 8;
    for (let i = 0; i < N; i++) if (all || fresh[i]) grid[i] = rollValue(rng);
  }
  // Guaranteed fallback: write a straight path along the bottom row.
  // Targets are always >= 10, so greedy 9s give a path of length >= 2.
  let left = target;
  for (let c = 0; c < COLS && left > 0; c++) {
    const v = Math.min(9, left);
    grid[idx(c, ROWS - 1)] = v; left -= v;
  }
  return true;
}

export function createGrid(rng, target) {
  const g = new Uint8Array(N);
  for (let i = 0; i < N; i++) g[i] = rollValue(rng);
  ensureSolvable(g, rng, target);
  return g;
}

/**
 * Remove the `removed` indices, let tiles fall and fill from the top.
 * Returns { grid, from, fresh } where from[i] is the row the tile came from
 * (negative = spawned above the board) and fresh[i] = 1 for new tiles.
 */
export function collapse(grid, removed, rng) {
  const gone = new Uint8Array(N);
  for (const i of removed) gone[i] = 1;
  const out = new Uint8Array(N);
  const from = new Int8Array(N);
  const fresh = new Uint8Array(N);
  for (let c = 0; c < COLS; c++) {
    let w = ROWS - 1;
    for (let r = ROWS - 1; r >= 0; r--) {
      const i = idx(c, r);
      if (gone[i]) continue;
      out[idx(c, w)] = grid[i];
      from[idx(c, w)] = r;
      w--;
    }
    for (let k = w; k >= 0; k--) {
      const i = idx(c, k);
      out[i] = rollValue(rng);
      from[i] = k - (w + 1);
      fresh[i] = 1;
    }
  }
  return { grid: out, from, fresh };
}

/** Local calendar date as YYYY-MM-DD. */
export function dateKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
/** Stable 32-bit seed from a string (FNV-1a), so everyone gets the same daily board. */
export function seedFrom(str) {
  let h = 0x811c9dc5;
  for (let k = 0; k < str.length; k++) { h ^= str.charCodeAt(k); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
/** Combo window in seconds: clear again within this time to keep the multiplier. */
export const COMBO_WINDOW = 3.5;
/** Plain-text result line for sharing. */
export function shareText({ daily, date, score, level }) {
  const waves = '🌊'.repeat(Math.max(1, Math.min(level, 8)));
  return `Tally Tide${daily ? ` daily ${date}` : ''}: ${score} points, level ${level} ${waves}`;
}
