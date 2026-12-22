// Glyph Gate — pure game logic (no DOM). Tested with node: tests/logic.test.mjs

export const COLS = 7;
export const ROWS = 7;
export const MAX_SHIELDS = 3;
export const SHIELD_EVERY = 8; // regain a shield every N gates in a row

/** Small deterministic PRNG (mulberry32). */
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

/** Shift cells so the min x / y are 0 and sort them (row-major). */
export function normalize(cells) {
  let mx = Infinity, my = Infinity;
  for (const [x, y] of cells) { if (x < mx) mx = x; if (y < my) my = y; }
  return cells.map(([x, y]) => [x - mx, y - my]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}

export function bounds(cells) {
  let w = 0, h = 0;
  for (const [x, y] of cells) { if (x + 1 > w) w = x + 1; if (y + 1 > h) h = y + 1; }
  return { w, h };
}

/** Rotate 90° clockwise on screen (y grows downward). */
export function rotateCW(cells) {
  return normalize(cells.map(([x, y]) => [-y, x]));
}

export function rotateTimes(cells, k) {
  let c = normalize(cells);
  for (let i = 0; i < ((k % 4) + 4) % 4; i++) c = rotateCW(c);
  return c;
}

export function keyOf(cells) {
  return normalize(cells).map(([x, y]) => x + ',' + y).join(';');
}

/** Same key for every rotation of a shape (mirror images stay different). */
export function canonical(cells) {
  let c = normalize(cells), best = keyOf(c);
  for (let i = 0; i < 3; i++) { c = rotateCW(c); const k = keyOf(c); if (k < best) best = k; }
  return best;
}

export function sameShape(a, b) {
  return a.length === b.length && canonical(a) === canonical(b);
}

/** Random connected polyomino of n cells whose bounding box fits maxW x maxH. */
export function generatePolyomino(rng, n, maxW = 4, maxH = 4) {
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let attempt = 0; attempt < 200; attempt++) {
    const cells = [[0, 0]];
    const seen = new Set(['0,0']);
    let guard = 0;
    while (cells.length < n && guard++ < 200) {
      const [cx, cy] = cells[Math.floor(rng() * cells.length)];
      const [dx, dy] = dirs[Math.floor(rng() * 4)];
      const k = (cx + dx) + ',' + (cy + dy);
      if (seen.has(k)) continue;
      seen.add(k);
      cells.push([cx + dx, cy + dy]);
    }
    if (cells.length < n) continue;
    const c = normalize(cells);
    const b = bounds(c);
    if (b.w <= maxW && b.h <= maxH) return c;
    const r = rotateCW(c), rb = bounds(r);
    if (rb.w <= maxW && rb.h <= maxH) return r;
  }
  // Fallback: a straight-ish line wrapped into maxW columns.
  const c = [];
  for (let i = 0; i < n; i++) c.push([i % maxW, Math.floor(i / maxW)]);
  return normalize(c);
}

export function inBounds(cells, x, y, cols = COLS, rows = ROWS) {
  for (const [cx, cy] of cells) {
    const px = cx + x, py = cy + y;
    if (px < 0 || py < 0 || px >= cols || py >= rows) return false;
  }
  return true;
}

/** Returns a moved piece, or null when it would leave the frame. */
export function movePiece(p, dx, dy) {
  if (!inBounds(p.cells, p.x + dx, p.y + dy)) return null;
  return { cells: p.cells, x: p.x + dx, y: p.y + dy };
}

/** Rotate clockwise around the piece's centre, nudging it back inside the frame. */
export function rotatePiece(p) {
  const nc = rotateCW(p.cells);
  const ob = bounds(p.cells), nb = bounds(nc);
  let x = p.x + Math.floor((ob.w - nb.w) / 2);
  let y = p.y + Math.floor((ob.h - nb.h) / 2);
  x = Math.max(0, Math.min(COLS - nb.w, x));
  y = Math.max(0, Math.min(ROWS - nb.h, y));
  return { cells: nc, x, y };
}

export function levelParams(level) {
  const size = level < 4 ? 3 : level < 10 ? 4 : level < 18 ? 5 : 6;
  const decoys = level < 5 ? 0 : level < 12 ? 1 : 2;
  const time = Math.max(2.1, 6 - level * 0.16);
  return { size, decoys, time };
}

function occupiedWithMargin(occ, cells, x, y) {
  for (const [cx, cy] of cells) {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (occ.has((cx + x + dx) + ',' + (cy + y + dy))) return true;
    }
  }
  return false;
}

function tryPlace(rng, occ, cells) {
  const b = bounds(cells);
  for (let i = 0; i < 60; i++) {
    const x = Math.floor(rng() * (COLS - b.w + 1));
    const y = Math.floor(rng() * (ROWS - b.h + 1));
    if (!occupiedWithMargin(occ, cells, x, y)) {
      for (const [cx, cy] of cells) occ.add((cx + x) + ',' + (cy + y));
      return { x, y };
    }
  }
  return null;
}

/**
 * A gate: a wall with holes. Exactly one hole (real: true) is a rotation of the
 * player's glyph; decoys are different shapes (possibly mirror images).
 */
export function generateGate(rng, level) {
  const prm = levelParams(level);
  const base = generatePolyomino(rng, prm.size);
  const holeCells = rotateTimes(base, Math.floor(rng() * 4));
  const occ = new Set();
  const holes = [];
  const pos = tryPlace(rng, occ, holeCells);
  holes.push({ cells: holeCells, x: pos.x, y: pos.y, real: true });
  for (let d = 0; d < prm.decoys; d++) {
    let shape = null;
    for (let i = 0; i < 30; i++) {
      const s = generatePolyomino(rng, prm.size, 4, 3);
      if (!sameShape(s, base)) { shape = rotateTimes(s, Math.floor(rng() * 4)); break; }
    }
    if (!shape) continue;
    const p = tryPlace(rng, occ, shape);
    if (p) holes.push({ cells: shape, x: p.x, y: p.y, real: false });
  }
  // Shuffle so the real hole is not always first.
  for (let i = holes.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = holes[i]; holes[i] = holes[j]; holes[j] = t;
  }
  // Starting glyph: a different orientation from the hole when the shape allows it.
  const holeKey = keyOf(holeCells);
  let start = rotateTimes(base, Math.floor(rng() * 4));
  for (let i = 0; i < 4 && keyOf(start) === holeKey; i++) start = rotateCW(start);
  const sb = bounds(start);
  let sx = Math.floor((COLS - sb.w) / 2), sy = Math.floor((ROWS - sb.h) / 2);
  const piece = { cells: start, x: sx, y: sy };
  if (checkFit(piece, { holes }) >= 0) {
    // Never start already aligned: shift away from the hole.
    piece.x = sx > 0 ? sx - 1 : sx + 1;
    if (!inBounds(piece.cells, piece.x, piece.y)) { piece.x = sx; piece.y = sy > 0 ? sy - 1 : sy + 1; }
  }
  return { holes, piece, time: prm.time, size: prm.size };
}

/** Index of the hole the piece exactly fills, or -1. */
export function checkFit(piece, gate) {
  for (let h = 0; h < gate.holes.length; h++) {
    const hole = gate.holes[h];
    if (hole.cells.length !== piece.cells.length) continue;
    const set = new Set();
    for (const [x, y] of hole.cells) set.add((x + hole.x) + ',' + (y + hole.y));
    let ok = true;
    for (const [x, y] of piece.cells) {
      if (!set.has((x + piece.x) + ',' + (y + piece.y))) { ok = false; break; }
    }
    if (ok) return h;
  }
  return -1;
}

/** Points for passing a gate. dashFrac = share of the approach time skipped by dashing (0..1). */
export function scoreFor(level, streak, dashFrac) {
  const base = 100 + level * 10;
  const bonus = Math.round(Math.max(0, Math.min(1, dashFrac)) * 200);
  const mult = 1 + Math.min(streak, 10) * 0.1;
  return Math.round((base + bonus) * mult);
}

/** Shields after a pass with the given new streak. */
export function shieldsAfterPass(shields, streak) {
  return streak > 0 && streak % SHIELD_EVERY === 0 ? Math.min(MAX_SHIELDS, shields + 1) : shields;
}

/** Perspective scale of the wall for approach progress p (0 far .. 1 at the frame). */
export function wallScale(p) {
  const q = Math.max(0, Math.min(1, p));
  return 1 / (1 + (1 - q) * 5);
}
