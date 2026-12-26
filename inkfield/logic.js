// Inkfield — pure game logic (no DOM). Grid territory duel.
// Tile values: ROCK = -1, EMPTY = 0, 1 = player one ink, 2 = player two ink.

export const ROCK = -1;
export const EMPTY = 0;
export const DIRS = [
  [0, -1], // 0 up
  [1, 0], // 1 right
  [0, 1], // 2 down
  [-1, 0], // 3 left
];
export const PICKUP_SPLASH = 1;
export const PICKUP_BOLT = 2;
export const ROUND_SECONDS = 45;
export const SPLASH_RADIUS = 2;
export const BOLT_SECONDS = 3;
export const BOLT_FACTOR = 1.6;
export const PICKUP_EVERY = 4.5;
export const MAX_PICKUPS = 2;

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

/** Number of non-rock tiles reachable from (sx, sy). */
export function reachableCount(grid, cols, rows, sx, sy, queue) {
  const n = cols * rows;
  const q = queue || new Int16Array(n);
  const seen = new Uint8Array(n);
  let head = 0;
  let tail = 0;
  const s = sy * cols + sx;
  if (grid[s] === ROCK) return 0;
  q[tail++] = s;
  seen[s] = 1;
  while (head < tail) {
    const i = q[head++];
    const x = i % cols;
    const y = (i - x) / cols;
    for (let d = 0; d < 4; d++) {
      const nx = x + DIRS[d][0];
      const ny = y + DIRS[d][1];
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const j = ny * cols + nx;
      if (seen[j] || grid[j] === ROCK) continue;
      seen[j] = 1;
      q[tail++] = j;
    }
  }
  return tail;
}

/**
 * Build a point-symmetric board with rocks; every open tile stays connected.
 */
export function makeBoard(seed, cols = 13, rows = 13, rockRatio = 0.12) {
  const rng = mulberry32(seed);
  const n = cols * rows;
  const grid = new Int8Array(n);
  const start1 = { x: 1, y: 1 };
  const start2 = { x: cols - 2, y: rows - 2 };
  const protectedTile = (x, y) =>
    (Math.abs(x - start1.x) + Math.abs(y - start1.y) <= 2) ||
    (Math.abs(x - start2.x) + Math.abs(y - start2.y) <= 2);
  const target = Math.floor(n * rockRatio);
  let rocks = 0;
  let open = n;
  const q = new Int16Array(n);
  for (let tries = 0; tries < n * 4 && rocks < target; tries++) {
    const x = Math.floor(rng() * cols);
    const y = Math.floor(rng() * rows);
    const mx = cols - 1 - x;
    const my = rows - 1 - y;
    const i = y * cols + x;
    const j = my * cols + mx;
    if (grid[i] === ROCK || protectedTile(x, y) || protectedTile(mx, my)) continue;
    grid[i] = ROCK;
    grid[j] = ROCK;
    const added = i === j ? 1 : 2;
    if (reachableCount(grid, cols, rows, start1.x, start1.y, q) !== open - added) {
      grid[i] = EMPTY;
      grid[j] = EMPTY;
      continue;
    }
    open -= added;
    rocks += added;
  }
  return { grid, cols, rows, start1, start2, open };
}

function makePlayer(id, x, y, speed, cpu) {
  return {
    id, x, y, tx: x, ty: y, t: 0,
    dir: -1, want: -1, moving: false,
    speed, boost: 0, cpu: !!cpu,
    streak: 0, painted: 0,
  };
}

/** CPU tuning for a ladder level (1-based). */
export function cpuProfile(level) {
  const l = Math.max(1, level | 0);
  return {
    speed: Math.min(6.1, 3.9 + 0.3 * (l - 1)),
    noise: Math.max(0.04, 0.32 - 0.05 * (l - 1)),
    pickupLove: Math.min(6, 1 + l),
  };
}

/**
 * opts: { seed, cols, rows, level, twoPlayer, duration, playerSpeed }
 */
export function createGame(opts = {}) {
  const seed = (opts.seed ?? 1) >>> 0;
  const cols = opts.cols ?? 13;
  const rows = opts.rows ?? 13;
  const level = opts.level ?? 1;
  const board = makeBoard(seed, cols, rows, opts.rockRatio ?? 0.12);
  const prof = cpuProfile(level);
  const pSpeed = opts.playerSpeed ?? 5;
  const p1 = makePlayer(1, board.start1.x, board.start1.y, pSpeed, false);
  const p2 = opts.twoPlayer
    ? makePlayer(2, board.start2.x, board.start2.y, pSpeed, false)
    : makePlayer(2, board.start2.x, board.start2.y, prof.speed, true);
  const n = cols * rows;
  const g = {
    cols, rows, n,
    grid: board.grid,
    open: board.open,
    counts: [0, 0, 0],
    players: [p1, p2],
    pickups: [],
    time: 0,
    duration: opts.duration ?? ROUND_SECONDS,
    spawnTimer: 2,
    over: false,
    winner: 0,
    level,
    prof,
    rng: mulberry32(seed ^ 0x9e3779b9),
    events: [],
    // scratch buffers for BFS (no allocation per decision)
    bfsQueue: new Int16Array(n),
    bfsFrom: new Int8Array(n),
    bfsSeen: new Uint8Array(n),
  };
  paintTile(g, p1, p1.x, p1.y);
  paintTile(g, p2, p2.x, p2.y);
  g.events.length = 0;
  return g;
}

export function passable(g, x, y) {
  return x >= 0 && y >= 0 && x < g.cols && y < g.rows && g.grid[y * g.cols + x] !== ROCK;
}

function occupiedByOther(g, p, x, y) {
  const o = g.players[p.id === 1 ? 1 : 0];
  if (o.x === x && o.y === y) return true;
  if (o.moving && o.tx === x && o.ty === y) return true;
  return false;
}

/** Paint a tile for player p. Returns true if it changed owner. */
export function paintTile(g, p, x, y) {
  const i = y * g.cols + x;
  const prev = g.grid[i];
  if (prev === ROCK || prev === p.id) return false;
  if (prev > 0) g.counts[prev]--;
  g.grid[i] = p.id;
  g.counts[p.id]++;
  p.painted++;
  g.events.push({ type: prev > 0 ? 'steal' : 'paint', id: p.id, x, y });
  return true;
}

export function splash(g, p, cx, cy, r = SPLASH_RADIUS) {
  let changed = 0;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (Math.abs(dx) + Math.abs(dy) > r) continue;
      const x = cx + dx;
      const y = cy + dy;
      if (x < 0 || y < 0 || x >= g.cols || y >= g.rows) continue;
      if (paintTile(g, p, x, y)) changed++;
    }
  }
  return changed;
}

/** Queue a turn for player index (0/1). */
export function steer(g, index, dir) {
  const p = g.players[index];
  if (!p || dir < 0 || dir > 3) return;
  p.want = dir;
}

function tryStart(g, p) {
  const order0 = p.want;
  const order1 = p.dir;
  for (let k = 0; k < 2; k++) {
    const d = k === 0 ? order0 : order1;
    if (d < 0) continue;
    const nx = p.x + DIRS[d][0];
    const ny = p.y + DIRS[d][1];
    if (!passable(g, nx, ny) || occupiedByOther(g, p, nx, ny)) continue;
    p.dir = d;
    if (k === 0) p.want = -1;
    p.tx = nx;
    p.ty = ny;
    p.moving = true;
    return true;
  }
  return false;
}

function arrive(g, p) {
  p.x = p.tx;
  p.y = p.ty;
  p.moving = false;
  if (paintTile(g, p, p.x, p.y)) p.streak++;
  else p.streak = 0;
  for (let i = g.pickups.length - 1; i >= 0; i--) {
    const k = g.pickups[i];
    if (k.x !== p.x || k.y !== p.y) continue;
    g.pickups.splice(i, 1);
    if (k.type === PICKUP_SPLASH) {
      const c = splash(g, p, p.x, p.y);
      g.events.push({ type: 'splash', id: p.id, x: p.x, y: p.y, count: c });
    } else {
      p.boost = BOLT_SECONDS;
      g.events.push({ type: 'bolt', id: p.id, x: p.x, y: p.y });
    }
  }
}

/** Choose a direction for a CPU player: nearest tile it doesn't own (BFS). */
export function cpuThink(g, p) {
  const { cols, rows, grid, bfsQueue: q, bfsFrom: from, bfsSeen: seen } = g;
  if (g.rng() < g.prof.noise) {
    const start = Math.floor(g.rng() * 4);
    for (let k = 0; k < 4; k++) {
      const d = (start + k) & 3;
      const nx = p.x + DIRS[d][0];
      const ny = p.y + DIRS[d][1];
      if (passable(g, nx, ny) && !occupiedByOther(g, p, nx, ny)) {
        p.want = d;
        return d;
      }
    }
  }
  seen.fill(0);
  let head = 0;
  let tail = 0;
  const s = p.y * cols + p.x;
  seen[s] = 1;
  from[s] = -1;
  q[tail++] = s;
  // first-step direction stored for every node in `from`
  let best = -1;
  let bestScore = 1e9;
  const love = g.prof.pickupLove;
  while (head < tail) {
    const i = q[head++];
    const x = i % cols;
    const y = (i - x) / cols;
    const dist = Math.abs(x - p.x) + Math.abs(y - p.y); // lower bound only for tie-break
    if (i !== s) {
      let score = -1;
      if (grid[i] !== p.id) score = head; // BFS order ~ distance
      for (let k = 0; k < g.pickups.length; k++) {
        if (g.pickups[k].x === x && g.pickups[k].y === y) score = Math.max(1, head - love * 8);
      }
      if (grid[i] > 0 && grid[i] !== p.id && score > 0) score -= 2; // prefers stealing a little
      if (score > 0 && score + dist * 0.01 < bestScore) {
        bestScore = score + dist * 0.01;
        best = from[i];
      }
    }
    for (let d = 0; d < 4; d++) {
      const nx = x + DIRS[d][0];
      const ny = y + DIRS[d][1];
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const j = ny * cols + nx;
      if (seen[j] || grid[j] === ROCK) continue;
      if (occupiedByOther(g, p, nx, ny)) continue;
      seen[j] = 1;
      from[j] = i === s ? d : from[i];
      q[tail++] = j;
    }
  }
  if (best >= 0) p.want = best;
  return best;
}

function spawnPickup(g) {
  if (g.pickups.length >= MAX_PICKUPS) return;
  for (let tries = 0; tries < 40; tries++) {
    const x = Math.floor(g.rng() * g.cols);
    const y = Math.floor(g.rng() * g.rows);
    if (!passable(g, x, y)) continue;
    let bad = false;
    for (const p of g.players) {
      if (Math.abs(p.x - x) + Math.abs(p.y - y) < 3) bad = true;
    }
    for (const k of g.pickups) if (k.x === x && k.y === y) bad = true;
    if (bad) continue;
    const type = g.rng() < 0.55 ? PICKUP_SPLASH : PICKUP_BOLT;
    g.pickups.push({ x, y, type });
    g.events.push({ type: 'spawn', x, y, kind: type });
    return;
  }
}

/** Advance the simulation by dt seconds. */
export function update(g, dt) {
  if (g.over) return;
  g.time += dt;
  g.spawnTimer -= dt;
  if (g.spawnTimer <= 0) {
    g.spawnTimer += PICKUP_EVERY;
    spawnPickup(g);
  }
  for (let k = 0; k < 2; k++) {
    const p = g.players[k];
    if (p.boost > 0) p.boost = Math.max(0, p.boost - dt);
    const spd = p.speed * (p.boost > 0 ? BOLT_FACTOR : 1);
    if (!p.moving) {
      if (p.cpu) cpuThink(g, p);
      tryStart(g, p);
    }
    if (p.moving) {
      p.t += spd * dt;
      if (p.t >= 1) {
        const left = Math.min(0.99, p.t - 1);
        p.t = 0;
        arrive(g, p);
        if (p.cpu) cpuThink(g, p);
        if (tryStart(g, p)) p.t = left;
      }
    }
  }
  if (g.time >= g.duration) {
    g.time = g.duration;
    g.over = true;
    g.winner = g.counts[1] > g.counts[2] ? 1 : g.counts[2] > g.counts[1] ? 2 : 0;
    g.events.push({ type: 'over', winner: g.winner });
  }
}

/** Share of open tiles owned by player id, 0..1 */
export function share(g, id) {
  return g.open ? g.counts[id] / g.open : 0;
}
