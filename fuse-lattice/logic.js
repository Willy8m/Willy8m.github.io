// Fuse Lattice — pure game logic (no DOM). Importable from the browser and from node tests.
//
// Board: a w×h grid of cells. 0 = empty, 1..3 = a fuse node holding that much charge.
// Tapping a node adds one charge. At CRITICAL (4) a node bursts: it disappears and fires
// four sparks (up/down/left/right). Sparks fly one cell per tick across empty cells and are
// absorbed by the first node they hit, adding one charge — which may burst it in turn.
// Clear every node to finish the level. Taps are a run-wide budget: chains earn more.

export const CRITICAL = 4;
export const MAX_SPARKS = 512;
export const MAX_EVENTS = 256;
export const START_TAPS = 7;

export const EV_HIT = 1;   // spark absorbed by a node (did not burst it yet)
export const EV_BURST = 2; // node burst
export const EV_FIZZLE = 3; // spark left the board

const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];

/** Deterministic PRNG (mulberry32). */
export function createRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Board size and node mix for a level (1-based). */
export function levelParams(level) {
  const L = Math.max(1, level | 0);
  const size = L < 3 ? 5 : L < 6 ? 6 : L < 10 ? 7 : 8;
  const density = Math.min(0.72, 0.42 + 0.03 * (L - 1));
  // Fuller nodes (3) are easy to chain; later levels skew towards weak nodes.
  const p3 = Math.max(0.22, 0.6 - 0.035 * (L - 1));
  const p2 = 0.32;
  return { w: size, h: size, density, p3, p2 };
}

/** Generate the cell array for a level. Always at least 3 nodes. */
export function generateCells(level, rng) {
  const { w, h, density, p3, p2 } = levelParams(level);
  const cells = new Int8Array(w * h);
  let count = 0;
  for (let i = 0; i < cells.length; i++) {
    if (rng() < density) {
      const r = rng();
      cells[i] = r < p3 ? 3 : r < p3 + p2 ? 2 : 1;
      count++;
    }
  }
  while (count < 3) {
    const i = Math.floor(rng() * cells.length);
    if (cells[i] === 0) { cells[i] = 3; count++; }
  }
  return { w, h, cells };
}

/** Create a board state. Spark and event storage is preallocated (no per-tick allocation). */
export function createBoard(w, h, cells) {
  return {
    w, h,
    cells: Int8Array.from(cells),
    sx: new Int16Array(MAX_SPARKS), sy: new Int16Array(MAX_SPARKS), sd: new Int8Array(MAX_SPARKS),
    sparkCount: 0,
    // nodes that reached CRITICAL this tick, burst at the end of the tick
    pending: new Int16Array(w * h), pendingCount: 0,
    evType: new Int8Array(MAX_EVENTS), evCell: new Int16Array(MAX_EVENTS), evDir: new Int8Array(MAX_EVENTS),
    evCount: 0,
    chain: 0, // bursts in the current chain reaction
  };
}

function pushEvent(b, type, cell, dir) {
  if (b.evCount < MAX_EVENTS) {
    b.evType[b.evCount] = type; b.evCell[b.evCount] = cell; b.evDir[b.evCount] = dir;
    b.evCount++;
  }
}

function burst(b, cell) {
  b.cells[cell] = 0;
  b.chain++;
  pushEvent(b, EV_BURST, cell, -1);
  const x = cell % b.w, y = (cell / b.w) | 0;
  for (let d = 0; d < 4; d++) {
    if (b.sparkCount >= MAX_SPARKS) break;
    const k = b.sparkCount++;
    b.sx[k] = x; b.sy[k] = y; b.sd[k] = d;
  }
}

export function nodeCount(b) {
  let n = 0;
  for (let i = 0; i < b.cells.length; i++) if (b.cells[i] > 0) n++;
  return n;
}

export function isResolving(b) { return b.sparkCount > 0; }
export function isClear(b) { return nodeCount(b) === 0; }

/**
 * Tap a cell. Returns false (and does nothing) if the cell is empty or sparks are in flight.
 * Clears the event list, then records what happened in it.
 */
export function tap(b, cell) {
  b.evCount = 0;
  if (b.sparkCount > 0 || cell < 0 || cell >= b.cells.length || b.cells[cell] <= 0) return false;
  b.chain = 0;
  b.cells[cell]++;
  if (b.cells[cell] >= CRITICAL) burst(b, cell);
  else pushEvent(b, EV_HIT, cell, -1);
  return true;
}

/**
 * Advance every spark by one cell. Clears and refills the event list.
 * Returns the number of nodes that burst this tick.
 */
export function step(b) {
  b.evCount = 0;
  b.pendingCount = 0;
  const { w, h, cells, sx, sy, sd } = b;
  let k = 0;
  while (k < b.sparkCount) {
    const d = sd[k];
    const nx = sx[k] + DX[d], ny = sy[k] + DY[d];
    let remove = false;
    if (nx < 0 || ny < 0 || nx >= w || ny >= h) {
      pushEvent(b, EV_FIZZLE, sy[k] * w + sx[k], d);
      remove = true;
    } else {
      const c = ny * w + nx;
      if (cells[c] > 0) {
        if (cells[c] < CRITICAL) {
          cells[c]++;
          if (cells[c] >= CRITICAL) b.pending[b.pendingCount++] = c;
          else pushEvent(b, EV_HIT, c, d);
        }
        remove = true;
      } else {
        sx[k] = nx; sy[k] = ny;
      }
    }
    if (remove) {
      const last = --b.sparkCount;
      sx[k] = sx[last]; sy[k] = sy[last]; sd[k] = sd[last];
    } else k++;
  }
  const n = b.pendingCount;
  for (let i = 0; i < n; i++) burst(b, b.pending[i]);
  return n;
}

/** Run a whole chain to completion (used by tests and the solver). Returns bursts. */
export function resolve(b) {
  let guard = 10000;
  while (b.sparkCount > 0 && guard-- > 0) step(b);
  return b.chain;
}

// ---- Run-level rules: taps budget and scoring ----

/** Points for a finished chain of n bursts: each burst is worth more than the last. */
export function chainScore(n) { return 10 * n * (n + 1) / 2; }

/** Taps refunded for a finished chain of n bursts. */
export function chainRefund(n) { return n >= 10 ? 1 : 0; }

/** Taps awarded for clearing a level. */
export function clearBonus(level) { return level <= 4 ? 3 : level <= 9 ? 2 : 1; }

export function createRun(seed) {
  return { seed: seed >>> 0, level: 1, taps: START_TAPS, score: 0, bestChain: 0, over: false };
}

export function levelSeed(run) { return (run.seed + Math.imul(run.level, 0x9e3779b1)) >>> 0; }

/** Apply the result of a finished chain. Returns {points, refund}. */
export function settleChain(run, n) {
  const points = chainScore(n);
  const refund = chainRefund(n);
  run.score += points;
  run.taps += refund;
  if (n > run.bestChain) run.bestChain = n;
  return { points, refund };
}

/** Advance to the next level after a clear. Returns the bonus taps. */
export function completeLevel(run) {
  const bonus = clearBonus(run.level);
  run.score += 100 * run.level;
  run.taps += bonus;
  run.level++;
  return bonus;
}

/** A run is over when the board is not clear, nothing is in flight and no taps are left. */
export function checkOver(run, b) {
  run.over = run.taps <= 0 && !isResolving(b) && !isClear(b);
  return run.over;
}

/** Greedy one-move lookahead: the tap that bursts the most nodes (ties: fullest node). */
export function bestTap(b) {
  const probe = createBoard(b.w, b.h, b.cells);
  let best = -1, bestScore = -1;
  for (let i = 0; i < b.cells.length; i++) {
    if (b.cells[i] <= 0) continue;
    probe.cells.set(b.cells); probe.sparkCount = 0;
    tap(probe, i);
    const n = resolve(probe);
    const s = n * 10 + b.cells[i];
    if (s > bestScore) { bestScore = s; best = i; }
  }
  return best;
}

// ---- Daily lattice: everyone gets the same run on the same calendar day ----

/** Local calendar date as YYYY-MM-DD. */
export function dateKey(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Stable 32-bit seed for a date key (FNV-1a). */
export function dailySeed(key) {
  let h = 0x811c9dc5;
  const s = 'fuse-lattice/' + key;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
