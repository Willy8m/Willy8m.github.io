// Snarlvine — pure game logic (no DOM). Tested with node: tests/logic.test.mjs

/** Small seeded PRNG (mulberry32). Returns floats in [0, 1). */
export function makeRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function orient(ax, ay, bx, by, cx, cy) {
  const v = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  return v > 1e-12 ? 1 : v < -1e-12 ? -1 : 0;
}

/** True when segments AB and CD properly cross (touching/collinear does not count). */
export function segmentsCross(ax, ay, bx, by, cx, cy, dx, dy) {
  const o1 = orient(ax, ay, bx, by, cx, cy);
  const o2 = orient(ax, ay, bx, by, dx, dy);
  const o3 = orient(cx, cy, dx, dy, ax, ay);
  const o4 = orient(cx, cy, dx, dy, bx, by);
  return o1 * o2 < 0 && o3 * o4 < 0;
}

/**
 * Count crossings between edges.
 * pos: Float64Array/array [x0,y0,x1,y1,...]; edges: Int array [a0,b0,a1,b1,...]
 * flags (optional): Uint8Array, one per edge, set to 1 when that edge crosses another.
 * points (optional): Float32Array that receives crossing points x,y (up to its capacity).
 * Returns the number of crossing pairs. Allocation free.
 */
export function countCrossings(pos, edges, flags, points) {
  const m = edges.length >> 1;
  if (flags) flags.fill(0);
  let count = 0;
  const cap = points ? points.length >> 1 : 0;
  for (let i = 0; i < m; i++) {
    const a = edges[2 * i], b = edges[2 * i + 1];
    const ax = pos[2 * a], ay = pos[2 * a + 1], bx = pos[2 * b], by = pos[2 * b + 1];
    for (let j = i + 1; j < m; j++) {
      const c = edges[2 * j], d = edges[2 * j + 1];
      if (c === a || c === b || d === a || d === b) continue;
      const cx = pos[2 * c], cy = pos[2 * c + 1], dx = pos[2 * d], dy = pos[2 * d + 1];
      if (segmentsCross(ax, ay, bx, by, cx, cy, dx, dy)) {
        if (flags) { flags[i] = 1; flags[j] = 1; }
        if (count < cap) {
          const den = (ax - bx) * (cy - dy) - (ay - by) * (cx - dx);
          const t = ((ax - cx) * (cy - dy) - (ay - cy) * (cx - dx)) / den;
          points[2 * count] = ax + t * (bx - ax);
          points[2 * count + 1] = ay + t * (by - ay);
        }
        count++;
      }
    }
  }
  return count;
}

/** Difficulty curve: number of generating lines for a level (1-based). */
export function linesForLevel(level) {
  return Math.min(7, 4 + Math.floor(level / 2));
}

/** Nodes produced by L lines in general position. */
export function nodesForLines(L) { return (L * (L - 1)) / 2; }

/**
 * Generate a planar graph from L random lines in general position: nodes are the
 * pairwise intersections, edges join consecutive intersections along each line.
 * Returns { n, edges:Int16Array, solution:Float64Array } with solution coords in [0,1].
 */
export function generateGraph(L, rng) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const lines = [];
    let ok = true;
    const base = rng() * Math.PI;
    for (let i = 0; i < L && ok; i++) {
      const ang = base + ((i + 0.3 + rng() * 0.4) / L) * Math.PI;
      const px = 0.25 + rng() * 0.5, py = 0.25 + rng() * 0.5;
      const dx = Math.cos(ang), dy = Math.sin(ang);
      for (const l of lines) {
        const s = Math.abs(l.dx * dy - l.dy * dx);
        if (s < 0.08) { ok = false; break; }
      }
      lines.push({ px, py, dx, dy });
    }
    if (!ok) continue;
    const pts = [];
    const onLine = lines.map(() => []);
    for (let i = 0; i < L; i++) {
      for (let j = i + 1; j < L; j++) {
        const a = lines[i], b = lines[j];
        const den = a.dx * b.dy - a.dy * b.dx;
        const t = ((b.px - a.px) * b.dy - (b.py - a.py) * b.dx) / den;
        const u = ((b.px - a.px) * a.dy - (b.py - a.py) * a.dx) / den;
        const id = pts.length;
        pts.push([a.px + t * a.dx, a.py + t * a.dy]);
        onLine[i].push([t, id]);
        onLine[j].push([u, id]);
      }
    }
    // reject near-coincident intersections (keeps the solved drawing readable)
    let minD = Infinity;
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
      minD = Math.min(minD, Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]));
    }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of pts) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    const span = Math.max(maxX - minX, maxY - minY);
    if (!(span > 0) || minD / span < 0.004) continue;
    const edges = [];
    for (const list of onLine) {
      list.sort((p, q) => p[0] - q[0]);
      for (let k = 0; k + 1 < list.length; k++) edges.push(list[k][1], list[k + 1][1]);
    }
    const solution = new Float64Array(pts.length * 2);
    pts.forEach(([x, y], i) => {
      solution[2 * i] = 0.1 + 0.8 * (x - minX) / span;
      solution[2 * i + 1] = 0.1 + 0.8 * (y - minY) / span;
    });
    return { n: pts.length, edges: Int16Array.from(edges), solution };
  }
  throw new Error('could not generate graph');
}

/**
 * Build a full level: graph + scrambled start positions on a ring (in [0,1]),
 * guaranteed to start with at least `minCross` crossings.
 */
export function makeLevel(level, seed) {
  const rng = makeRng(seed);
  const L = linesForLevel(level);
  const g = generateGraph(L, rng);
  const pos = new Float64Array(g.n * 2);
  const order = Array.from({ length: g.n }, (_, i) => i);
  const minCross = Math.max(2, Math.floor(g.n / 2));
  let crossings = 0;
  for (let tries = 0; tries < 60; tries++) {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = order[i]; order[i] = order[j]; order[j] = t;
    }
    const off = rng() * Math.PI * 2;
    for (let k = 0; k < g.n; k++) {
      const ang = off + (k / g.n) * Math.PI * 2;
      pos[2 * order[k]] = 0.5 + 0.4 * Math.cos(ang);
      pos[2 * order[k] + 1] = 0.5 + 0.4 * Math.sin(ang);
    }
    crossings = countCrossings(pos, g.edges);
    if (crossings >= minCross) break;
  }
  return { level, lines: L, n: g.n, edges: g.edges, solution: g.solution, pos, startCrossings: crossings };
}

/** Seconds added to the clock for solving a level with n nodes. */
export function timeBonus(n) { return Math.round(8 + n * 1.2); }

/** Points for solving: base per node plus a speed bonus for quick solves. */
export function levelScore(n, secondsTaken) {
  const par = n * 2.5;
  const speed = Math.max(0, Math.round((par - secondsTaken) * 4));
  return n * 10 + speed;
}

export const START_TIME = 60;

/** Clamp a normalized coordinate to the playable board. */
export function clampUnit(v) { return v < 0.03 ? 0.03 : v > 0.97 ? 0.97 : v; }

/** Index of the nearest node within radius r (normalized units in a square metric), or -1. */
export function pickNode(pos, n, x, y, r, aspect = 1) {
  let best = -1, bd = r * r;
  for (let i = 0; i < n; i++) {
    const dx = (pos[2 * i] - x) * aspect, dy = pos[2 * i + 1] - y;
    const d = dx * dx + dy * dy;
    if (d <= bd) { bd = d; best = i; }
  }
  return best;
}
