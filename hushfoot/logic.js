// Hushfoot — pure game logic (no DOM). Coordinates are in tile units; tile (x,y) spans [x,x+1)×[y,y+1).
export const FLOOR = 0, WALL = 1, GRASS = 2;
export const COLS = 15, ROWS = 11;

export function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function tileAt(level, x, y) {
  const tx = Math.floor(x), ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= level.w || ty >= level.h) return WALL;
  return level.tiles[ty * level.w + tx];
}
export function isWall(level, x, y) { return tileAt(level, x, y) === WALL; }

/** Breadth-first distances (in steps) from tile (sx,sy); -1 = unreachable. */
export function bfs(level, sx, sy) {
  const { w, h, tiles } = level;
  const dist = new Int16Array(w * h).fill(-1);
  const q = new Int16Array(w * h);
  let head = 0, tail = 0;
  const s = sy * w + sx;
  if (tiles[s] === WALL) return dist;
  dist[s] = 0; q[tail++] = s;
  while (head < tail) {
    const c = q[head++], cx = c % w, cy = (c / w) | 0;
    const nb = [c - 1, c + 1, c - w, c + w];
    const ok = [cx > 0, cx < w - 1, cy > 0, cy < h - 1];
    for (let i = 0; i < 4; i++) {
      if (!ok[i]) continue;
      const n = nb[i];
      if (tiles[n] !== WALL && dist[n] < 0) { dist[n] = dist[c] + 1; q[tail++] = n; }
    }
  }
  return dist;
}

export function floorParams(floor) {
  const f = Math.max(1, floor);
  return {
    guards: Math.min(5, 1 + Math.floor(f / 2)),
    gems: Math.min(8, 3 + Math.floor((f + 1) / 2)),
    guardSpeed: Math.min(2.6, 1.35 + 0.12 * (f - 1)),
    range: Math.min(5.2, 3.6 + 0.2 * (f - 1)),
    fov: Math.min(1.35, 1.0 + 0.05 * (f - 1)), // full cone angle in radians
    pebbles: 2,
    blocks: Math.min(22, 13 + f),
  };
}

function connectedAll(level, sx, sy) {
  const d = bfs(level, sx, sy);
  for (let i = 0; i < d.length; i++) if (level.tiles[i] !== WALL && d[i] < 0) return false;
  return true;
}

/** Shortest tile path from a to b (inclusive), as [{x,y}] tile coords. */
export function tilePath(level, ax, ay, bx, by) {
  const d = bfs(level, bx, by);
  const w = level.w;
  if (d[ay * w + ax] < 0) return null;
  const out = [{ x: ax, y: ay }];
  let x = ax, y = ay;
  while (x !== bx || y !== by) {
    const cur = d[y * w + x];
    const cand = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]];
    let moved = false;
    for (const [nx, ny] of cand) {
      if (nx < 0 || ny < 0 || nx >= w || ny >= level.h) continue;
      if (d[ny * w + nx] === cur - 1) { x = nx; y = ny; moved = true; break; }
    }
    if (!moved) return null;
    out.push({ x, y });
  }
  return out;
}

/** Keep only the corners of a tile path; returns waypoints at tile centres. */
export function compressPath(path) {
  const out = [];
  for (let i = 0; i < path.length; i++) {
    const p = path[i], a = path[i - 1], b = path[i + 1];
    if (!a || !b || (p.x - a.x !== b.x - p.x) || (p.y - a.y !== b.y - p.y)) out.push({ x: p.x + 0.5, y: p.y + 0.5 });
  }
  return out;
}

export function makeGuard(wps, p) {
  const a = wps[0], b = wps[1];
  return {
    x: a.x, y: a.y, angle: Math.atan2(b.y - a.y, b.x - a.x),
    wps, wi: 1, dir: 1, wait: 0.6, scanT: 0, baseAngle: 0,
    lookT: 0, lookAngle: 0, speed: p.guardSpeed, range: p.range, fov: p.fov, alert: 0,
  };
}

export function generateLevel(floor, seed, cols = COLS, rows = ROWS) {
  const r = rng(seed);
  const w = cols, h = rows;
  const p = floorParams(floor);
  const tiles = new Uint8Array(w * h);
  for (let x = 0; x < w; x++) { tiles[x] = WALL; tiles[(h - 1) * w + x] = WALL; }
  for (let y = 0; y < h; y++) { tiles[y * w] = WALL; tiles[y * w + w - 1] = WALL; }
  const start = { x: 1, y: h - 2 }, exit = { x: w - 2, y: 1 };
  const level = { w, h, tiles, start, exit, floor, seed, gems: [], guards: [] };
  const near = (x, y, q, d) => Math.abs(x - q.x) <= d && Math.abs(y - q.y) <= d;

  let placed = 0;
  for (let att = 0; att < 600 && placed < p.blocks; att++) {
    const bw = 1 + Math.floor(r() * 3), bh = 1 + Math.floor(r() * 3);
    if (bw * bh > 6) continue;
    const bx = 1 + Math.floor(r() * (w - 1 - bw)), by = 1 + Math.floor(r() * (h - 1 - bh));
    const cells = [];
    let bad = false;
    for (let y = by; y < by + bh && !bad; y++) for (let x = bx; x < bx + bw; x++) {
      if (near(x, y, start, 1) || near(x, y, exit, 1)) { bad = true; break; }
      if (tiles[y * w + x] === FLOOR) cells.push(y * w + x);
    }
    if (bad || !cells.length) continue;
    for (const c of cells) tiles[c] = WALL;
    if (connectedAll(level, start.x, start.y)) placed++;
    else for (const c of cells) tiles[c] = FLOOR;
  }

  // grass patches: hiding spots
  const patches = 3 + Math.floor(r() * 3);
  for (let i = 0; i < patches; i++) {
    let x = 1 + Math.floor(r() * (w - 2)), y = 1 + Math.floor(r() * (h - 2));
    const n = 2 + Math.floor(r() * 4);
    for (let k = 0; k < n * 2 && k < 12; k++) {
      if (tiles[y * w + x] === FLOOR && !near(x, y, start, 0) && !near(x, y, exit, 0)) tiles[y * w + x] = GRASS;
      const dir = Math.floor(r() * 4);
      const nx = x + [1, -1, 0, 0][dir], ny = y + [0, 0, 1, -1][dir];
      if (tiles[ny * w + nx] !== WALL) { x = nx; y = ny; }
    }
  }

  const fromStart = bfs(level, start.x, start.y);
  // gems
  const free = [];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (tiles[i] !== WALL && fromStart[i] >= 3 && !(x === exit.x && y === exit.y)) free.push(i);
  }
  for (let k = 0; k < p.gems && free.length; k++) {
    let pick = -1;
    for (let tries = 0; tries < 30; tries++) {
      const j = Math.floor(r() * free.length), c = free[j];
      const cx = c % w, cy = (c / w) | 0;
      if (tries < 25 && level.gems.some(g => Math.abs(g.x - 0.5 - cx) + Math.abs(g.y - 0.5 - cy) < 3)) continue;
      pick = j; break;
    }
    if (pick < 0) pick = 0;
    const c = free.splice(pick, 1)[0];
    level.gems.push({ x: (c % w) + 0.5, y: ((c / w) | 0) + 0.5, taken: false });
  }

  // guards with ping-pong patrol routes
  for (let g = 0; g < p.guards; g++) {
    let best = null;
    for (let tries = 0; tries < 80 && !best; tries++) {
      const minStart = tries < 60 ? 6 : 4;
      const ax = 1 + Math.floor(r() * (w - 2)), ay = 1 + Math.floor(r() * (h - 2));
      const ai = ay * w + ax;
      if (tiles[ai] === WALL || fromStart[ai] < minStart) continue;
      const da = bfs(level, ax, ay);
      const cands = [];
      for (let i = 0; i < da.length; i++) if (da[i] >= 4 && da[i] <= 11 && fromStart[i] >= 4) cands.push(i);
      if (!cands.length) continue;
      const b = cands[Math.floor(r() * cands.length)];
      const path = tilePath(level, ax, ay, b % w, (b / w) | 0);
      if (!path || path.some(t => fromStart[t.y * w + t.x] < (tries < 60 ? 4 : 3))) continue;
      best = compressPath(path);
    }
    if (best && best.length >= 2) level.guards.push(makeGuard(best, p));
  }
  return level;
}

export function angleDiff(a, b) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
function turnToward(a, target, maxStep) {
  const d = angleDiff(a, target);
  return Math.abs(d) <= maxStep ? target : a + Math.sign(d) * maxStep;
}

/** True when the straight line between two points crosses no wall. */
export function lineOfSight(level, x0, y0, x1, y1) {
  const dx = x1 - x0, dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  const steps = Math.ceil(len / 0.2);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (isWall(level, x0 + dx * t, y0 + dy * t)) return false;
  }
  return true;
}

/** Ray length from (x,y) along angle, stopped by walls, up to max. */
export function rayLength(level, x, y, angle, max) {
  const cx = Math.cos(angle), cy = Math.sin(angle);
  let t = 0;
  while (t < max) {
    const nt = t + 0.1;
    if (isWall(level, x + cx * nt, y + cy * nt)) return t;
    t = nt;
  }
  return max;
}

/** Fill out[0..n-1] with ray lengths across the guard's cone (no allocation). */
export function castCone(level, g, out, n) {
  const a0 = g.angle - g.fov / 2;
  for (let i = 0; i < n; i++) out[i] = rayLength(level, g.x, g.y, a0 + (g.fov * i) / (n - 1), g.range);
}

/** How clearly guard g sees a point: 0 (not at all) to 1 (right in front). */
export function visibility(level, g, px, py) {
  const dx = px - g.x, dy = py - g.y;
  const d = Math.hypot(dx, dy);
  const hidden = tileAt(level, px, py) === GRASS;
  const range = hidden ? g.range * 0.4 : g.range;
  if (d > range) return 0;
  if (d > 0.35 && Math.abs(angleDiff(g.angle, Math.atan2(dy, dx))) > g.fov / 2) return 0;
  if (!lineOfSight(level, g.x, g.y, px, py)) return 0;
  return Math.max(0.15, 1 - d / range);
}

/** Advance one guard's patrol. */
export function updateGuard(level, g, dt) {
  if (g.lookT > 0) {
    g.lookT -= dt;
    g.angle = turnToward(g.angle, g.lookAngle, 6 * dt);
    return;
  }
  if (g.wait > 0) {
    g.wait -= dt;
    g.scanT += dt * 2.2;
    g.angle = turnToward(g.angle, g.baseAngle + Math.sin(g.scanT) * 0.75, 3 * dt);
    return;
  }
  const t = g.wps[g.wi];
  const dx = t.x - g.x, dy = t.y - g.y;
  const d = Math.hypot(dx, dy);
  const want = Math.atan2(dy, dx);
  g.angle = turnToward(g.angle, want, 5 * dt);
  const step = g.speed * dt * (Math.abs(angleDiff(g.angle, want)) > 0.5 ? 0.3 : 1);
  if (d <= step) {
    g.x = t.x; g.y = t.y;
    const last = g.wi + g.dir < 0 || g.wi + g.dir >= g.wps.length;
    if (last) { g.dir = -g.dir; g.wait = 1.3; } else g.wait = 0.25;
    g.wi += g.dir;
    g.baseAngle = g.angle; g.scanT = 0;
  } else {
    g.x += (dx / d) * step; g.y += (dy / d) * step;
  }
}

/** Make guards within earshot turn to look at a noise. Returns how many reacted. */
export function hearNoise(level, guards, nx, ny, radius) {
  let n = 0;
  for (const g of guards) {
    if (Math.hypot(nx - g.x, ny - g.y) > radius) continue;
    g.lookAngle = Math.atan2(ny - g.y, nx - g.x);
    g.lookT = 2.4; n++;
  }
  return n;
}

/** Move a circle of radius rad by (dx,dy), sliding along walls. Mutates pos. */
export function moveCircle(level, pos, dx, dy, rad) {
  pos.x += dx;
  if (dx > 0 && (isWall(level, pos.x + rad, pos.y - rad * 0.9) || isWall(level, pos.x + rad, pos.y + rad * 0.9))) pos.x = Math.floor(pos.x + rad) - rad - 1e-4;
  else if (dx < 0 && (isWall(level, pos.x - rad, pos.y - rad * 0.9) || isWall(level, pos.x - rad, pos.y + rad * 0.9))) pos.x = Math.floor(pos.x - rad) + 1 + rad + 1e-4;
  pos.y += dy;
  if (dy > 0 && (isWall(level, pos.x - rad * 0.9, pos.y + rad) || isWall(level, pos.x + rad * 0.9, pos.y + rad))) pos.y = Math.floor(pos.y + rad) - rad - 1e-4;
  else if (dy < 0 && (isWall(level, pos.x - rad * 0.9, pos.y - rad) || isWall(level, pos.x + rad * 0.9, pos.y - rad))) pos.y = Math.floor(pos.y - rad) + 1 + rad + 1e-4;
  return pos;
}

/** Where a thrown pebble lands: travels up to max tiles, stops short of walls. */
export function pebbleLanding(level, x, y, angle, max) {
  const d = Math.max(0, rayLength(level, x, y, angle, max) - 0.25);
  return { x: x + Math.cos(angle) * d, y: y + Math.sin(angle) * d };
}

export function suspicionStep(sus, vis, dt, floor) {
  if (vis > 0) return Math.min(1, sus + dt * (0.9 + 2.6 * vis) * (1 + 0.04 * (floor - 1)));
  return Math.max(0, sus - dt * 0.45);
}

export const GEM_POINTS = 50;
export function floorScore({ floor, seconds, unseen, pebblesLeft }) {
  const clear = 150 + 50 * floor;
  const time = Math.max(0, Math.round(200 - 6 * seconds));
  const ghost = unseen ? 150 : 0;
  const stash = 25 * (pebblesLeft || 0);
  return { clear, time, ghost, stash, total: clear + time + ghost + stash };
}
