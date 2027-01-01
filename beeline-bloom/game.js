// Beeline Bloom — pure game logic (no DOM). Import in the browser or in node tests.

export const BEE_R = 14;
export const FLOWER_R = 36;
export const MAX_BEES = 24;
export const PATH_CAP = 400;
export const FLOWER_COUNT = 4;
export const START_LIVES = 3;
export const MAX_COMBO = 5;
export const SPAWN_WARN = 1.3;
const MIN_PT_GAP = 7;
const EV_CAP = 64;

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

// Difficulty curve, driven by the number of bees landed so far.
export function spawnInterval(landed) { return Math.max(1.25, 4.0 - landed * 0.075); }
export function beeSpeed(landed) { return 40 + Math.min(42, landed * 0.9); }
export function colorsFor(landed) { return landed >= 22 ? 4 : landed >= 8 ? 3 : 2; }
export function pointsFor(combo) { return 10 * combo; }

function makeBee(id) {
  return {
    id, active: false, x: 0, y: 0, vx: 1, vy: 0, speed: 40, color: 0,
    path: new Float32Array(PATH_CAP * 2), pathLen: 0, pathHead: 0,
    warn: false, age: 0,
  };
}

export function placeFlowers(w, h, rand) {
  const margin = Math.min(110, Math.min(w, h) * 0.18);
  const minGap = Math.min(w, h) * 0.34;
  const out = [];
  for (let attempt = 0; attempt < 400 && out.length < FLOWER_COUNT; attempt++) {
    const x = margin + rand() * (w - 2 * margin);
    const y = margin + rand() * (h - 2 * margin);
    let ok = true;
    for (const f of out) if (Math.hypot(f.x - x, f.y - y) < minGap) { ok = false; break; }
    if (ok) out.push({ x, y });
  }
  if (out.length < FLOWER_COUNT) {
    // Fallback: a 2x2 grid, always valid.
    out.length = 0;
    for (let i = 0; i < FLOWER_COUNT; i++) {
      out.push({ x: w * (i % 2 ? 0.72 : 0.28), y: h * (i < 2 ? 0.3 : 0.7) });
    }
  }
  return out.map((p, i) => ({ x: p.x, y: p.y, color: i, pulse: 0 }));
}

export function createGame({ w = 800, h = 600, seed = 1 } = {}) {
  const rand = mulberry32(seed);
  const g = {
    w, h, rand, time: 0, score: 0, lives: START_LIVES, combo: 0, comboTimer: 0,
    landed: 0, colorsActive: 2, over: false, spawnTimer: 0.6,
    pending: { active: false, x: 0, y: 0, vx: 0, vy: 0, color: 0, t: 0 },
    bees: [], flowers: placeFlowers(w, h, rand),
    events: [], evCount: 0,
  };
  for (let i = 0; i < MAX_BEES; i++) g.bees.push(makeBee(i));
  for (let i = 0; i < EV_CAP; i++) g.events.push({ type: '', x: 0, y: 0, a: 0 });
  return g;
}

export function emit(g, type, x, y, a = 0) {
  if (g.evCount >= EV_CAP) return;
  const e = g.events[g.evCount++];
  e.type = type; e.x = x; e.y = y; e.a = a;
}

export function activeBees(g) {
  let n = 0;
  for (const b of g.bees) if (b.active) n++;
  return n;
}

function planSpawn(g) {
  const r = g.rand, p = g.pending, m = BEE_R + 2;
  const edge = Math.floor(r() * 4);
  if (edge === 0) { p.x = m + r() * (g.w - 2 * m); p.y = m; }
  else if (edge === 1) { p.x = g.w - m; p.y = m + r() * (g.h - 2 * m); }
  else if (edge === 2) { p.x = m + r() * (g.w - 2 * m); p.y = g.h - m; }
  else { p.x = m; p.y = m + r() * (g.h - 2 * m); }
  const tx = g.w * (0.3 + r() * 0.4), ty = g.h * (0.3 + r() * 0.4);
  const d = Math.hypot(tx - p.x, ty - p.y) || 1;
  p.vx = (tx - p.x) / d; p.vy = (ty - p.y) / d;
  p.color = Math.floor(r() * g.colorsActive);
  p.t = SPAWN_WARN;
  p.active = true;
  emit(g, 'warn', p.x, p.y, p.color);
}

function spawnPending(g) {
  const p = g.pending;
  p.active = false;
  for (const b of g.bees) {
    if (b.active) continue;
    b.active = true; b.x = p.x; b.y = p.y; b.vx = p.vx; b.vy = p.vy;
    b.color = p.color; b.speed = beeSpeed(g.landed);
    b.pathLen = 0; b.pathHead = 0; b.warn = false; b.age = 0;
    emit(g, 'spawn', b.x, b.y, b.color);
    return b;
  }
  return null;
}

function land(g, b, f) {
  b.active = false;
  g.landed++;
  g.combo = g.comboTimer > 0 ? Math.min(MAX_COMBO, g.combo + 1) : 1;
  g.comboTimer = 4;
  const pts = pointsFor(g.combo);
  g.score += pts;
  f.pulse = 1;
  emit(g, 'land', f.x, f.y, g.combo);
  const c = colorsFor(g.landed);
  if (c > g.colorsActive) {
    g.colorsActive = c;
    const nf = g.flowers[c - 1];
    emit(g, 'newcolor', nf.x, nf.y, c - 1);
  }
}

function crash(g, a, b) {
  a.active = false; b.active = false;
  g.lives--;
  g.combo = 0; g.comboTimer = 0;
  emit(g, 'crash', (a.x + b.x) / 2, (a.y + b.y) / 2, a.color);
  if (g.lives <= 0) { g.lives = 0; g.over = true; emit(g, 'over', 0, 0, g.score); }
}

export function step(g, dt) {
  if (g.over) return;
  if (dt > 0.05) dt = 0.05;
  g.time += dt;
  if (g.comboTimer > 0) { g.comboTimer -= dt; if (g.comboTimer <= 0) g.combo = 0; }
  for (const f of g.flowers) if (f.pulse > 0) f.pulse = Math.max(0, f.pulse - dt * 2.5);

  const p = g.pending;
  if (p.active) {
    p.t -= dt;
    if (p.t <= 0) spawnPending(g);
  } else if (activeBees(g) < MAX_BEES) {
    g.spawnTimer -= dt;
    if (g.spawnTimer <= 0) {
      planSpawn(g);
      g.spawnTimer = spawnInterval(g.landed);
    }
  }

  const bees = g.bees;
  for (let i = 0; i < bees.length; i++) {
    const b = bees[i];
    if (!b.active) continue;
    b.age += dt;
    b.warn = false;
    let move = b.speed * dt;
    // Follow path points, possibly passing several in one step.
    while (move > 0 && b.pathHead < b.pathLen) {
      const tx = b.path[b.pathHead * 2], ty = b.path[b.pathHead * 2 + 1];
      const dx = tx - b.x, dy = ty - b.y;
      const d = Math.hypot(dx, dy);
      if (d <= move) {
        b.x = tx; b.y = ty; move -= d; b.pathHead++;
        if (d > 1e-4) { b.vx = dx / d; b.vy = dy / d; }
      } else {
        b.vx = dx / d; b.vy = dy / d;
        b.x += b.vx * move; b.y += b.vy * move; move = 0;
      }
    }
    if (b.pathHead >= b.pathLen) { b.pathLen = 0; b.pathHead = 0; }
    if (move > 0) { b.x += b.vx * move; b.y += b.vy * move; }
    // Bounce off the field edges.
    if (b.x < BEE_R) { b.x = BEE_R; b.vx = Math.abs(b.vx); b.pathLen = b.pathHead = 0; }
    else if (b.x > g.w - BEE_R) { b.x = g.w - BEE_R; b.vx = -Math.abs(b.vx); b.pathLen = b.pathHead = 0; }
    if (b.y < BEE_R) { b.y = BEE_R; b.vy = Math.abs(b.vy); b.pathLen = b.pathHead = 0; }
    else if (b.y > g.h - BEE_R) { b.y = g.h - BEE_R; b.vy = -Math.abs(b.vy); b.pathLen = b.pathHead = 0; }
    // Land on a matching flower.
    const f = g.flowers[b.color];
    if (Math.hypot(f.x - b.x, f.y - b.y) < FLOWER_R * 0.75) land(g, b, f);
  }

  // Collisions and near-miss warnings.
  const hit = BEE_R * 1.7, near = BEE_R * 5;
  for (let i = 0; i < bees.length; i++) {
    const a = bees[i];
    if (!a.active) continue;
    for (let j = i + 1; j < bees.length; j++) {
      const b = bees[j];
      if (!b.active) continue;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d < hit) { crash(g, a, b); if (g.over) return; break; }
      if (d < near) { a.warn = true; b.warn = true; }
    }
  }
}

// ---- Input helpers ----

export function pickBee(g, x, y, reach = BEE_R * 2.6) {
  let best = -1, bd = reach;
  for (let i = 0; i < g.bees.length; i++) {
    const b = g.bees[i];
    if (!b.active) continue;
    const d = Math.hypot(b.x - x, b.y - y);
    if (d < bd) { bd = d; best = i; }
  }
  if (best >= 0) {
    const b = g.bees[best];
    b.pathLen = 0; b.pathHead = 0;
    emit(g, 'grab', b.x, b.y, b.color);
  }
  return best;
}

// Append a point to a bee's path. Returns true once the path reaches the bee's flower.
export function addPathPoint(g, i, x, y) {
  const b = g.bees[i];
  if (!b || !b.active) return false;
  x = Math.min(g.w - BEE_R, Math.max(BEE_R, x));
  y = Math.min(g.h - BEE_R, Math.max(BEE_R, y));
  if (b.pathLen >= PATH_CAP) return false;
  let lx = b.x, ly = b.y;
  if (b.pathLen > b.pathHead) { lx = b.path[(b.pathLen - 1) * 2]; ly = b.path[(b.pathLen - 1) * 2 + 1]; }
  if (Math.hypot(x - lx, y - ly) < MIN_PT_GAP) return false;
  b.path[b.pathLen * 2] = x; b.path[b.pathLen * 2 + 1] = y; b.pathLen++;
  const f = g.flowers[b.color];
  if (Math.hypot(f.x - x, f.y - y) < FLOWER_R && b.pathLen < PATH_CAP) {
    b.path[b.pathLen * 2] = f.x; b.path[b.pathLen * 2 + 1] = f.y; b.pathLen++;
    emit(g, 'lock', f.x, f.y, b.color);
    return true;
  }
  return false;
}

// Keyboard routing: send bee i straight to its own flower.
export function routeHome(g, i) {
  const b = g.bees[i];
  if (!b || !b.active) return false;
  const f = g.flowers[b.color];
  b.path[0] = f.x; b.path[1] = f.y; b.pathLen = 1; b.pathHead = 0;
  emit(g, 'lock', f.x, f.y, b.color);
  return true;
}

// Keyboard routing: nudge bee i's heading (radians) and clear its path.
export function steerBee(g, i, angle) {
  const b = g.bees[i];
  if (!b || !b.active) return false;
  const c = Math.cos(angle), s = Math.sin(angle);
  const vx = b.vx * c - b.vy * s, vy = b.vx * s + b.vy * c;
  b.vx = vx; b.vy = vy; b.pathLen = 0; b.pathHead = 0;
  return true;
}

// Next active bee after `cur` (wraps). -1 when none.
export function nextBee(g, cur, dir = 1) {
  const n = g.bees.length;
  for (let k = 1; k <= n; k++) {
    const i = ((cur + dir * k) % n + n) % n;
    if (g.bees[i].active) return i;
  }
  return -1;
}

export function resize(g, w, h) {
  const sx = w / g.w, sy = h / g.h;
  if (!isFinite(sx) || !isFinite(sy) || (sx === 1 && sy === 1)) return;
  for (const f of g.flowers) { f.x *= sx; f.y *= sy; }
  for (const b of g.bees) {
    b.x *= sx; b.y *= sy;
    for (let k = 0; k < b.pathLen; k++) { b.path[k * 2] *= sx; b.path[k * 2 + 1] *= sy; }
  }
  g.pending.x *= sx; g.pending.y *= sy;
  g.w = w; g.h = h;
}
