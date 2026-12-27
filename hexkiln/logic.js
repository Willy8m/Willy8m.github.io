// Hexkiln — pure game rules. No DOM, no globals: safe to import from node tests.
// Board: hexagon of radius R in axial coordinates (q, r). Cell value:
//   0 = empty, >0 = glass gem of that tier, <0 = slag block with hp = -value.

export const RADIUS = 2;

// Six slide directions, in screen order for pointy-top hexes (angle in degrees, y up).
export const DIRS = [
  { name: 'E', dq: 1, dr: 0, angle: 0 },
  { name: 'NE', dq: 1, dr: -1, angle: 60 },
  { name: 'NW', dq: 0, dr: -1, angle: 120 },
  { name: 'W', dq: -1, dr: 0, angle: 180 },
  { name: 'SW', dq: -1, dr: 1, angle: 240 },
  { name: 'SE', dq: 0, dr: 1, angle: 300 },
];

export const SLAG_HP = 2;

/** Mulberry32 seeded RNG returning floats in [0, 1). */
export function makeRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Build the static geometry: cells, index lookup, neighbours and slide lines per direction. */
export function makeGeometry(radius = RADIUS) {
  const cells = [];
  const key = (q, r) => q + ',' + r;
  const index = new Map();
  for (let r = -radius; r <= radius; r++) {
    for (let q = -radius; q <= radius; q++) {
      if (Math.abs(q + r) > radius) continue;
      index.set(key(q, r), cells.length);
      cells.push({ q, r });
    }
  }
  const at = (q, r) => { const i = index.get(key(q, r)); return i === undefined ? -1 : i; };
  const neighbours = cells.map(({ q, r }) => DIRS.map(d => at(q + d.dq, r + d.dr)).filter(i => i >= 0));
  // lines[d] = list of lines; each line is ordered from the leading edge (where gems pile up) backwards.
  const lines = DIRS.map(d => {
    const out = [];
    cells.forEach(({ q, r }, i) => {
      if (at(q + d.dq, r + d.dr) >= 0) return; // not a leading cell
      const line = [i];
      let cq = q - d.dq, cr = r - d.dr, j;
      while ((j = at(cq, cr)) >= 0) { line.push(j); cq -= d.dq; cr -= d.dr; }
      out.push(line);
    });
    return out;
  });
  return { radius, cells, at, neighbours, lines, size: cells.length };
}

/** Points for forging a gem of the given tier. */
export function mergePoints(tier) { return 2 ** tier; }
export const SLAG_POINTS = 25;

/** Moves between slag drops; tightens as the game goes on. */
export function slagInterval(moves) { return Math.max(3, 9 - Math.floor(moves / 20)); }

/** Slag hardens later in the game. */
export function slagHp(moves) { return moves < 120 ? SLAG_HP : SLAG_HP + 1; }

/** Chance that a freshly spawned gem is tier 2 rather than tier 1. */
export function tier2Chance(moves) { return Math.min(0.25, 0.08 + moves / 600); }

/**
 * Slide every gem toward direction d. Slag blocks never move and split lines into segments.
 * Pure: returns a new board plus animation records; does not spawn anything.
 */
export function slide(geo, board, d) {
  const next = board.slice();
  const slides = []; // { from, to, tier }  (tier before merging)
  const merges = []; // { at, tier }        (tier after merging)
  let points = 0;
  let moved = false;
  for (const line of geo.lines[d]) {
    let k = 0;
    while (k < line.length) {
      if (board[line[k]] < 0) { k++; continue; }
      // segment [k, end)
      let end = k;
      while (end < line.length && board[line[end]] >= 0) end++;
      let write = k;          // next free slot in the segment
      let pendingTier = 0;    // tier sitting at write-1 that may still merge
      for (let s = k; s < end; s++) next[line[s]] = 0;
      for (let s = k; s < end; s++) {
        const from = line[s];
        const t = board[from];
        if (t === 0) continue;
        if (pendingTier === t) {
          const to = line[write - 1];
          next[to] = t + 1;
          slides.push({ from, to, tier: t });
          merges.push({ at: to, tier: t + 1 });
          points += mergePoints(t + 1);
          pendingTier = 0; // a forged gem cannot merge again this move
          moved = true;
        } else {
          const to = line[write];
          next[to] = t;
          slides.push({ from, to, tier: t });
          if (to !== from) moved = true;
          pendingTier = t;
          write++;
        }
      }
      k = end;
    }
  }
  // Each forge cracks neighbouring slag; broken slag pays out.
  const cracks = []; // { at, broken }
  if (merges.length) {
    for (const m of merges) {
      for (const n of geo.neighbours[m.at]) {
        if (next[n] < 0) {
          next[n] += 1;
          const broken = next[n] === 0;
          if (broken) points += SLAG_POINTS;
          cracks.push({ at: n, broken });
        }
      }
    }
  }
  return { board: next, moved, slides, merges, cracks, points };
}

export function canMove(geo, board) {
  for (let d = 0; d < DIRS.length; d++) if (slide(geo, board, d).moved) return true;
  return false;
}

export function emptyCells(board) {
  const out = [];
  for (let i = 0; i < board.length; i++) if (board[i] === 0) out.push(i);
  return out;
}

/** Create a fresh game state. */
export function newGame(geo, seed) {
  const state = {
    board: new Array(geo.size).fill(0),
    score: 0, moves: 0, bestTier: 1, over: false,
    rng: makeRng(seed), seed,
  };
  spawnGem(state, 1); spawnGem(state, 1);
  return state;
}

function spawnGem(state, forceTier) {
  const empty = emptyCells(state.board);
  if (!empty.length) return -1;
  const at = empty[Math.floor(state.rng() * empty.length)];
  const tier = forceTier || (state.rng() < tier2Chance(state.moves) ? 2 : 1);
  state.board[at] = tier;
  return at;
}

function spawnSlag(state) {
  const empty = emptyCells(state.board);
  if (empty.length < 3) return -1; // never seal the last few holes with slag
  const at = empty[Math.floor(state.rng() * empty.length)];
  state.board[at] = -slagHp(state.moves);
  return at;
}

/**
 * Play one move. Mutates state; returns the event record for rendering, or null if the move did nothing.
 */
export function play(geo, state, d) {
  if (state.over) return null;
  const res = slide(geo, state.board, d);
  if (!res.moved) return null;
  state.board = res.board;
  state.score += res.points;
  state.moves++;
  for (const m of res.merges) if (m.tier > state.bestTier) state.bestTier = m.tier;
  const spawned = spawnGem(state, 0);
  let slagAt = -1;
  if (state.moves % slagInterval(state.moves) === 0) slagAt = spawnSlag(state);
  state.over = !canMove(geo, state.board);
  return { ...res, spawned, slagAt, over: state.over };
}

/** Snap a swipe vector (screen coords, y down) to the nearest direction index, or -1 if too short. */
export function swipeToDir(dx, dy, minDist = 24) {
  if (Math.hypot(dx, dy) < minDist) return -1;
  let a = Math.atan2(-dy, dx) * 180 / Math.PI;
  if (a < 0) a += 360;
  return (Math.round(a / 60) + 6) % 6;
}

export const TIER_NAMES = ['', 'Ember', 'Bead', 'Drop', 'Marble', 'Prism', 'Lens', 'Orb', 'Star', 'Sun', 'Nova', 'Heart'];
export function tierName(t) { return TIER_NAMES[t] || 'Tier ' + t; }
