// Deepvein Drill — pure game logic (no DOM). Shared by the game and the node tests.

export const COLS = 7;
export const RING = 32;          // rows kept in the ring buffer
export const KEEP_ABOVE = 4;     // rows above the drill that stay valid for drawing
export const MAX_FUEL = 100;
export const BREAK_TICKS = 4;    // ticks of grinding needed to break bedrock

export const T = { EMPTY: 0, DIRT: 1, ROCK: 2, GEM: 3, FUEL: 4, LAVA: 5, BED: 6 };
export const EV = { DIG: 1, ROCK: 2, GEM: 3, FUEL: 4, LAVA: 5, BUMP: 6, GRIND: 7, BREAK: 8, MOVE: 9, DEAD: 10, LAYER: 11 };

export const LAYER_DEPTH = 100;  // a new stratum every 100 rows
export const MAX_EVENTS = 32;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 0 at the surface, 1 from row 500 on. */
export function difficulty(row) {
  return Math.min(1, row / 500);
}

/** Milliseconds between descents. Dashing (holding down) is much faster. */
export function tickInterval(depth, dash) {
  const base = Math.max(95, 300 - depth * 0.4);
  return dash ? Math.max(60, base * 0.45) : base;
}

/** Fuel burnt per row descended. */
export function drainPerRow(depth) {
  return 1 + difficulty(depth) * 0.9;
}

export function multiplierFor(chain) {
  return Math.min(5, 1 + Math.floor(chain / 3));
}

export function layerOf(row) {
  return Math.floor(Math.max(0, row) / LAYER_DEPTH);
}

export function cellIndex(row, col) {
  return (((row % RING) + RING) % RING) * COLS + col;
}

export function getCell(s, row, col) {
  if (col < 0 || col >= COLS) return T.BED;
  return s.grid[cellIndex(row, col)];
}

export function setCell(s, row, col, t) {
  s.grid[cellIndex(row, col)] = t;
}

/** Generates one row into the ring buffer. A random-walking "safe" column never holds bedrock or lava. */
export function fillRow(s, row) {
  const rng = s.rng;
  const d = difficulty(row);
  if (row > 0) {
    const r = rng();
    if (r < 0.3) s.safe = Math.max(0, s.safe - 1);
    else if (r < 0.6) s.safe = Math.min(COLS - 1, s.safe + 1);
  }
  const base = cellIndex(row, 0);
  for (let c = 0; c < COLS; c++) {
    let t;
    if (row === 0) t = T.EMPTY;
    else if (row < 4) t = T.DIRT;
    else {
      const p = rng();
      let acc = 0.03 + 0.13 * d;
      if (p < acc) t = T.BED;
      else if (p < (acc += 0.015 + 0.07 * d)) t = T.LAVA;
      else if (p < (acc += 0.14 + 0.14 * d)) t = T.ROCK;
      else if (p < (acc += 0.075)) t = T.GEM;
      else if (p < (acc += 0.03 - 0.012 * d)) t = T.FUEL;
      else if (p < (acc += 0.05)) t = T.EMPTY;
      else t = T.DIRT;
    }
    if (c === s.safe && (t === T.BED || t === T.LAVA)) t = T.DIRT;
    s.grid[base + c] = t;
  }
  s.generated = row;
}

export function createState(seed = 1) {
  const s = {
    seed,
    rng: mulberry32(seed),
    grid: new Uint8Array(RING * COLS),
    safe: (COLS / 2) | 0,
    col: (COLS / 2) | 0,
    depth: 0,
    fuel: MAX_FUEL,
    score: 0,
    chain: 0,
    mult: 1,
    gems: 0,
    stall: 0,
    alive: true,
    generated: -1,
    // event queue (fixed size, no allocations)
    evCount: 0,
    evType: new Uint8Array(MAX_EVENTS),
    evCol: new Int16Array(MAX_EVENTS),
    evRow: new Int32Array(MAX_EVENTS),
    evVal: new Int16Array(MAX_EVENTS),
  };
  for (let r = 0; r <= RING - KEEP_ABOVE; r++) fillRow(s, r);
  return s;
}

function push(s, type, row, col, val) {
  if (s.evCount >= MAX_EVENTS) return;
  const i = s.evCount++;
  s.evType[i] = type;
  s.evRow[i] = row;
  s.evCol[i] = col;
  s.evVal[i] = val;
}

export function clearEvents(s) {
  s.evCount = 0;
}

function breakChain(s) {
  s.chain = 0;
  s.mult = 1;
}

/** The drill enters a cell; returns false when bedrock blocks it. */
function enter(s, row, col) {
  const i = cellIndex(row, col);
  const t = s.grid[i];
  switch (t) {
    case T.BED:
      return false;
    case T.ROCK:
      s.fuel -= 3;
      push(s, EV.ROCK, row, col, 3);
      break;
    case T.GEM: {
      s.chain++;
      s.mult = multiplierFor(s.chain);
      const pts = 10 * s.mult;
      s.score += pts;
      s.fuel = Math.min(MAX_FUEL, s.fuel + 4);
      s.gems++;
      push(s, EV.GEM, row, col, pts);
      break;
    }
    case T.FUEL:
      s.fuel = Math.min(MAX_FUEL, s.fuel + 30);
      push(s, EV.FUEL, row, col, 30);
      break;
    case T.LAVA:
      s.fuel -= 25;
      breakChain(s);
      push(s, EV.LAVA, row, col, 25);
      break;
    case T.DIRT:
      push(s, EV.DIG, row, col, 0);
      break;
    default:
      break;
  }
  s.grid[i] = T.EMPTY;
  return true;
}

function checkDeath(s) {
  if (s.fuel <= 0) {
    s.fuel = 0;
    s.alive = false;
    push(s, EV.DEAD, s.depth, s.col, 0);
  }
}

/** Sideways move within the current row. dir is -1 or +1. Returns true if the drill moved. */
export function move(s, dir) {
  if (!s.alive) return false;
  const nc = s.col + dir;
  if (nc < 0 || nc >= COLS || !enter(s, s.depth, nc)) {
    push(s, EV.BUMP, s.depth, Math.max(0, Math.min(COLS - 1, nc)), dir);
    return false;
  }
  s.col = nc;
  s.stall = 0;
  push(s, EV.MOVE, s.depth, nc, dir);
  checkDeath(s);
  return true;
}

/** One descent step. Returns true if the drill went down a row. */
export function tick(s, dash) {
  if (!s.alive) return false;
  const below = s.depth + 1;
  if (getCell(s, below, s.col) === T.BED) {
    s.stall++;
    s.fuel -= 2;
    breakChain(s);
    if (s.stall >= BREAK_TICKS) {
      setCell(s, below, s.col, T.ROCK);
      s.stall = 0;
      push(s, EV.BREAK, below, s.col, 0);
    } else {
      push(s, EV.GRIND, below, s.col, s.stall);
    }
    checkDeath(s);
    return false;
  }
  s.stall = 0;
  const layerBefore = layerOf(s.depth);
  s.fuel -= drainPerRow(s.depth);
  enter(s, below, s.col);
  s.depth = below;
  s.score += dash ? 2 : 1;
  if (layerOf(s.depth) !== layerBefore) push(s, EV.LAYER, s.depth, s.col, layerOf(s.depth));
  while (s.generated < s.depth + RING - KEEP_ABOVE) fillRow(s, s.generated + 1);
  checkDeath(s);
  return true;
}
