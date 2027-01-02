// Tilt Bloom — pure game rules. No DOM access: runs in the browser and in node tests.
//
// The board is a 6×6 tray of seeds. Each turn the player tilts the tray in one of
// four directions: every seed slides as far as it can. Orthogonally connected groups
// of 3+ seeds of one colour bloom (are cleared), cracking any stones next to them, and
// the survivors slide again (cascades multiply the score). Then new seeds drop in on
// the high edge of the tray. The game ends when the tray is full.

export const SIZE = 6;
export const CELLS = SIZE * SIZE;
export const STONE = 9;
export const MAX_COLORS = 5;
// Directions: 0 up, 1 right, 2 down, 3 left.
export const DIRS = ['up', 'right', 'down', 'left'];

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const idx = (x, y) => y * SIZE + x;

// Cell index of the k-th cell (k = 0 touches the wall) of line l when gravity points `dir`.
export function lineCell(dir, l, k) {
  switch (dir) {
    case 0: return idx(l, k);                 // up: wall is row 0
    case 1: return idx(SIZE - 1 - k, l);      // right: wall is last column
    case 2: return idx(l, SIZE - 1 - k);      // down: wall is last row
    default: return idx(k, l);                // left: wall is column 0
  }
}

/** Slide every piece toward the wall. Mutates board; returns [{from, to}] moves. */
export function slide(board, dir) {
  const moves = [];
  for (let l = 0; l < SIZE; l++) {
    let w = 0;
    for (let k = 0; k < SIZE; k++) {
      const c = lineCell(dir, l, k);
      const v = board[c];
      if (!v) continue;
      const t = lineCell(dir, l, w);
      if (t !== c) {
        board[t] = v;
        board[c] = 0;
        moves.push({ from: c, to: t });
      }
      w++;
    }
  }
  return moves;
}

/** Groups of ≥3 orthogonally connected seeds of the same colour (stones never group). */
export function findGroups(board) {
  const seen = new Uint8Array(CELLS);
  const groups = [];
  const stack = [];
  for (let s = 0; s < CELLS; s++) {
    const v = board[s];
    if (!v || v === STONE || seen[s]) continue;
    const g = [];
    stack.length = 0;
    stack.push(s);
    seen[s] = 1;
    while (stack.length) {
      const c = stack.pop();
      g.push(c);
      const x = c % SIZE, y = (c / SIZE) | 0;
      if (x > 0) visit(c - 1);
      if (x < SIZE - 1) visit(c + 1);
      if (y > 0) visit(c - SIZE);
      if (y < SIZE - 1) visit(c + SIZE);
    }
    if (g.length >= 3) groups.push({ color: v, cells: g.sort((a, b) => a - b) });
    function visit(n) {
      if (!seen[n] && board[n] === v) { seen[n] = 1; stack.push(n); }
    }
  }
  return groups;
}

/** Stones orthogonally adjacent to any of the given cells. */
export function adjacentStones(board, cells) {
  const out = new Set();
  for (const c of cells) {
    const x = c % SIZE, y = (c / SIZE) | 0;
    if (x > 0 && board[c - 1] === STONE) out.add(c - 1);
    if (x < SIZE - 1 && board[c + 1] === STONE) out.add(c + 1);
    if (y > 0 && board[c - SIZE] === STONE) out.add(c - SIZE);
    if (y < SIZE - 1 && board[c + SIZE] === STONE) out.add(c + SIZE);
  }
  return [...out].sort((a, b) => a - b);
}

/** Points for one bloom wave. chain is 1 for the first wave after a tilt. */
export function scoreWave(groups, stones, chain) {
  let pts = 0;
  for (const g of groups) pts += g.cells.length * 10 + Math.max(0, g.cells.length - 3) * 15;
  pts += stones * 25;
  if (groups.length > 1) pts += (groups.length - 1) * 30;
  return pts * chain;
}

/** Clear groups + cracked stones, re-slide, repeat. Returns steps for the renderer. */
export function resolve(board, dir) {
  const steps = [];
  let chain = 0, total = 0;
  for (;;) {
    const groups = findGroups(board);
    if (!groups.length) break;
    chain++;
    const all = [];
    for (const g of groups) for (const c of g.cells) all.push(c);
    const stones = adjacentStones(board, all);
    for (const c of all) board[c] = 0;
    for (const c of stones) board[c] = 0;
    const pts = scoreWave(groups, stones.length, chain);
    total += pts;
    steps.push({ type: 'bloom', groups, stones, chain, points: pts });
    const moves = slide(board, dir);
    if (moves.length) steps.push({ type: 'slide', moves });
  }
  return { steps, chain, points: total };
}

export function levelFor(turn) { return 1 + Math.floor(turn / 14); }
export function colorsFor(level) { return Math.min(MAX_COLORS, 3 + Math.floor((level - 1) / 2)); }
export function spawnsFor(level) { return level >= 10 ? 4 : level >= 5 ? 3 : 2; }
export function stoneChance(level) { return level < 2 ? 0 : Math.min(0.16, 0.04 + level * 0.015); }

export function emptyCount(board) {
  let n = 0;
  for (let i = 0; i < CELLS; i++) if (!board[i]) n++;
  return n;
}

function rollPiece(state) {
  const lvl = levelFor(state.turn);
  if (state.rng() < stoneChance(lvl)) return STONE;
  return 1 + Math.floor(state.rng() * colorsFor(lvl));
}

function refillNext(state) {
  const n = spawnsFor(levelFor(state.turn));
  while (state.next.length < n) state.next.push(rollPiece(state));
}

/**
 * Where new seeds land: random empty cells on the high edge (opposite the wall),
 * falling back to the next line inwards when that edge is full.
 */
export function spawnCells(board, dir, count, rng) {
  const out = [];
  for (let k = SIZE - 1; k >= 0 && out.length < count; k--) {
    const cand = [];
    for (let l = 0; l < SIZE; l++) {
      const c = lineCell(dir, l, k);
      if (!board[c]) cand.push(c);
    }
    while (cand.length && out.length < count) {
      const j = Math.floor(rng() * cand.length);
      out.push(cand[j]);
      cand.splice(j, 1);
    }
  }
  return out;
}

export function newGame(seed = (Math.random() * 2 ** 32) >>> 0) {
  const state = {
    board: new Int8Array(CELLS),
    rng: mulberry32(seed),
    score: 0,
    turn: 0,
    bestChain: 0,
    blooms: 0,
    over: false,
    next: [],
  };
  // A few starting seeds, never already in a group.
  let placed = 0;
  while (placed < 7) {
    const c = Math.floor(state.rng() * CELLS);
    if (state.board[c]) continue;
    state.board[c] = 1 + Math.floor(state.rng() * 3);
    if (findGroups(state.board).length) { state.board[c] = 0; continue; }
    placed++;
  }
  refillNext(state);
  return state;
}

/**
 * Tilt the tray. Returns null if nothing would change (not a turn).
 * Otherwise returns { steps, points, chain, levelUp, over }.
 */
export function tilt(state, dir) {
  if (state.over) return null;
  const board = state.board;
  const steps = [];
  const moves = slide(board, dir);
  if (!moves.length && !findGroups(board).length) return null;
  if (moves.length) steps.push({ type: 'slide', moves });
  const res = resolve(board, dir);
  steps.push(...res.steps);
  let points = res.points;
  let chain = res.chain;

  const prevLevel = levelFor(state.turn);
  state.turn++;
  // Drop in the queued seeds.
  const cells = spawnCells(board, dir, state.next.length, state.rng);
  const pieces = state.next.splice(0, cells.length);
  state.next.length = 0;
  for (let i = 0; i < cells.length; i++) board[cells[i]] = pieces[i];
  if (cells.length) steps.push({ type: 'spawn', cells, pieces });
  // A drop can complete a group: it blooms at once (but without slide-cascade bonus).
  const res2 = resolve(board, dir);
  if (res2.steps.length) {
    steps.push(...res2.steps);
    points += res2.points;
    chain = Math.max(chain, res2.chain);
  }
  state.score += points;
  state.bestChain = Math.max(state.bestChain, chain);
  for (const s of steps) if (s.type === 'bloom') state.blooms += s.groups.length;
  refillNext(state);
  const level = levelFor(state.turn);
  state.over = emptyCount(board) === 0;
  return { steps, points, chain, level, levelUp: level > prevLevel, over: state.over };
}

/** Local calendar date as YYYY-MM-DD (for the daily challenge). */
export function dateKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Stable 32-bit seed for a date key (FNV-1a), so everyone gets the same daily tray. */
export function seedForDate(key) {
  let h = 0x811c9dc5;
  const s = `tilt-bloom:${key}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}
