// Ricochet Rift — pure game logic (no DOM). Rules, level generation, collisions, scoring.
export const W = 360;
export const H = 640;
export const BALL_R = 6;
export const TARGET_R = 13;
export const SPEED = 640;
export const MAX_SHOTS = 6;
export const START_SHOTS = 3;
export const MAX_FLIGHT = 8; // seconds, safety cap
export const MIN_ANGLE = 0.16;
export const MAX_ANGLE = Math.PI - 0.16;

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

export function clampAngle(a) {
  return a < MIN_ANGLE ? MIN_ANGLE : a > MAX_ANGLE ? MAX_ANGLE : a;
}

export function levelParams(level) {
  return {
    targets: Math.min(3 + Math.floor((level - 1) / 2), 10),
    walls: Math.min(Math.floor(level / 2), 6),
    bumpers: level >= 3 ? Math.min(1 + Math.floor((level - 3) / 3), 3) : 0,
    movers: level >= 5 ? Math.min(Math.floor((level - 3) / 2), 4) : 0,
    maxBounces: Math.max(3, 7 - Math.floor((level - 1) / 3)),
    previewBounces: level <= 2 ? 2 : level <= 6 ? 1 : 0,
  };
}

function rectCircleDist2(r, x, y) {
  const cx = x < r.x ? r.x : x > r.x + r.w ? r.x + r.w : x;
  const cy = y < r.y ? r.y : y > r.y + r.h ? r.y + r.h : y;
  const dx = x - cx, dy = y - cy;
  return dx * dx + dy * dy;
}

export function generateLevel(level, seed) {
  const rnd = mulberry32(seed);
  const p = levelParams(level);
  const shooter = { x: 60 + rnd() * (W - 120), y: H - 46 };
  const walls = [], bumpers = [], targets = [];
  const clearOf = (x, y, rad) => {
    for (const w of walls) if (rectCircleDist2(w, x, y) < rad * rad) return false;
    for (const b of bumpers) { const d = Math.hypot(b.x - x, b.y - y); if (d < b.r + rad) return false; }
    for (const t of targets) { const d = Math.hypot(t.bx - x, t.y - y); if (d < TARGET_R + rad + t.amp) return false; }
    return true;
  };
  for (let i = 0, tries = 0; i < p.walls && tries < 400; tries++) {
    const horiz = rnd() < 0.55;
    const len = 46 + rnd() * 70;
    const w = horiz ? len : 12, h = horiz ? 12 : len;
    const x = 14 + rnd() * (W - 28 - w);
    const y = 96 + rnd() * (H - 300 - h);
    const r = { x, y, w, h, flash: 0 };
    let ok = true;
    for (const o of walls) {
      if (x < o.x + o.w + 30 && x + w + 30 > o.x && y < o.y + o.h + 30 && y + h + 30 > o.y) { ok = false; break; }
    }
    if (ok) { walls.push(r); i++; }
  }
  for (let i = 0, tries = 0; i < p.bumpers && tries < 400; tries++) {
    const r = 15 + rnd() * 8;
    const x = 40 + rnd() * (W - 80), y = 110 + rnd() * (H - 330);
    if (clearOf(x, y, r + 26)) { bumpers.push({ x, y, r, flash: 0 }); i++; }
  }
  for (let i = 0, tries = 0; i < p.targets && tries < 2000; tries++) {
    const mover = i < p.movers && tries < 600;
    const amp = mover ? 20 + rnd() * 26 : 0;
    const x = 26 + amp + rnd() * (W - 52 - 2 * amp), y = 60 + rnd() * (H - 260);
    if (clearOf(x, y, TARGET_R + 14 + amp)) {
      targets.push({ x, y, bx: x, amp, freq: mover ? 0.8 + rnd() * 0.9 : 0, phase: rnd() * 6.283, alive: true });
      i++;
    }
  }
  return { level, shooter, walls, bumpers, targets, maxBounces: p.maxBounces, previewBounces: p.previewBounces };
}

export function updateTargets(lv, t) {
  for (const tg of lv.targets) if (tg.amp) tg.x = tg.bx + tg.amp * Math.sin(tg.freq * t + tg.phase);
}

export function aliveCount(lv) {
  let n = 0;
  for (const t of lv.targets) if (t.alive) n++;
  return n;
}

export function makeBall() {
  return { x: 0, y: 0, vx: 0, vy: 0, bounces: 0, hits: 0, age: 0, alive: false };
}

export function launch(b, lv, angle) {
  const a = clampAngle(angle);
  b.x = lv.shooter.x; b.y = lv.shooter.y;
  b.vx = Math.cos(a) * SPEED; b.vy = -Math.sin(a) * SPEED;
  b.bounces = 0; b.hits = 0; b.age = 0; b.alive = true;
}

function bounce(b, lv, cb, x, y, ghost) {
  b.bounces++;
  if (b.bounces > lv.maxBounces) {
    b.alive = false;
    if (cb) cb('spent', x, y, b.bounces);
  } else if (cb) cb('bounce', x, y, b.bounces);
}

function reflect(b, nx, ny) {
  const dot = b.vx * nx + b.vy * ny;
  if (dot < 0) { b.vx -= 2 * dot * nx; b.vy -= 2 * dot * ny; return true; }
  return false;
}

/** Advance a ball. cb(type, x, y, n, m) receives 'bounce' | 'spent' | 'out' | 'hit'.
 *  ghost=true: targets are ignored and nothing in the level is mutated (aim preview). */
export function stepBall(b, lv, dt, cb, ghost) {
  if (!b.alive) return;
  const R = BALL_R;
  const dist = Math.sqrt(b.vx * b.vx + b.vy * b.vy) * dt;
  const n = Math.max(1, Math.ceil(dist / 3));
  const h = dt / n;
  for (let s = 0; s < n; s++) {
    b.x += b.vx * h; b.y += b.vy * h; b.age += h;
    if (b.age > MAX_FLIGHT) { b.alive = false; if (cb) cb('spent', b.x, b.y, b.bounces); return; }
    if (b.x < R) { b.x = R; if (b.vx < 0) { b.vx = -b.vx; bounce(b, lv, cb, b.x, b.y, ghost); } }
    else if (b.x > W - R) { b.x = W - R; if (b.vx > 0) { b.vx = -b.vx; bounce(b, lv, cb, b.x, b.y, ghost); } }
    if (b.y < R) { b.y = R; if (b.vy < 0) { b.vy = -b.vy; bounce(b, lv, cb, b.x, b.y, ghost); } }
    if (b.y > H + R) { b.alive = false; if (cb) cb('out', b.x, H, b.bounces); return; }
    if (!b.alive) return;
    const walls = lv.walls;
    for (let i = 0; i < walls.length; i++) {
      const w = walls[i];
      const cx = b.x < w.x ? w.x : b.x > w.x + w.w ? w.x + w.w : b.x;
      const cy = b.y < w.y ? w.y : b.y > w.y + w.h ? w.y + w.h : b.y;
      let dx = b.x - cx, dy = b.y - cy;
      const d2 = dx * dx + dy * dy;
      if (d2 >= R * R) continue;
      let nx, ny;
      if (d2 > 1e-9) {
        const d = Math.sqrt(d2); nx = dx / d; ny = dy / d;
        b.x = cx + nx * R; b.y = cy + ny * R;
      } else {
        // centre inside the rect: push out along the shallowest side
        const l = b.x - w.x, r = w.x + w.w - b.x, t = b.y - w.y, bt = w.y + w.h - b.y;
        const m = Math.min(l, r, t, bt);
        if (m === l) { nx = -1; ny = 0; b.x = w.x - R; }
        else if (m === r) { nx = 1; ny = 0; b.x = w.x + w.w + R; }
        else if (m === t) { nx = 0; ny = -1; b.y = w.y - R; }
        else { nx = 0; ny = 1; b.y = w.y + w.h + R; }
      }
      if (reflect(b, nx, ny)) {
        if (!ghost) w.flash = 1;
        bounce(b, lv, cb, b.x - nx * R, b.y - ny * R, ghost);
        if (!b.alive) return;
      }
    }
    const bumpers = lv.bumpers;
    for (let i = 0; i < bumpers.length; i++) {
      const p = bumpers[i];
      const dx = b.x - p.x, dy = b.y - p.y;
      const rr = p.r + R, d2 = dx * dx + dy * dy;
      if (d2 >= rr * rr || d2 < 1e-9) continue;
      const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
      b.x = p.x + nx * rr; b.y = p.y + ny * rr;
      if (reflect(b, nx, ny)) {
        if (!ghost) p.flash = 1;
        bounce(b, lv, cb, p.x + nx * p.r, p.y + ny * p.r, ghost);
        if (!b.alive) return;
      }
    }
    if (!ghost) {
      const ts = lv.targets;
      for (let i = 0; i < ts.length; i++) {
        const t = ts[i];
        if (!t.alive) continue;
        const dx = b.x - t.x, dy = b.y - t.y, rr = TARGET_R + R;
        if (dx * dx + dy * dy < rr * rr) {
          t.alive = false;
          b.hits++;
          if (cb) cb('hit', t.x, t.y, b.hits, b.bounces);
        }
      }
    }
  }
}

export function scoreHit(hitsInShot, bounces) {
  return 50 * hitsInShot + 25 * bounces;
}

export function clearBonus(level, shotsUsed) {
  return 100 * level + (shotsUsed === 1 ? 250 : 0);
}

/** Shots awarded for clearing a level: +1, +1 more for a one-shot sweep. */
export function clearShots(shotsUsed) {
  return shotsUsed === 1 ? 2 : 1;
}

// ---------------------------------------------------------------- game state machine

export function createGame(seed) {
  const g = {
    seed: seed >>> 0, level: 1, score: 0, shots: START_SHOTS, shotsUsed: 0,
    phase: 'aim', t: 0, lv: null, ball: makeBall(), lastGain: 0,
  };
  g.lv = generateLevel(1, levelSeed(g.seed, 1));
  return g;
}

export function levelSeed(seed, level) {
  return (Math.imul(seed ^ 0x9e3779b9, 2654435761) + level * 7919) >>> 0;
}

export function nextLevel(g) {
  g.level++;
  g.shotsUsed = 0;
  g.lv = generateLevel(g.level, levelSeed(g.seed, g.level));
  g.phase = 'aim';
}

export function fire(g, angle) {
  if (g.phase !== 'aim' || g.shots <= 0) return false;
  g.shots--;
  g.shotsUsed++;
  launch(g.ball, g.lv, angle);
  g.phase = 'flying';
  return true;
}

let curGame = null, curCb = null;
function relay(type, x, y, n, m) {
  if (type === 'hit') curGame.score += scoreHit(n, m);
  if (curCb) curCb(type, x, y, n, m);
}

/** Advance the game. cb receives ball events plus 'clear' and 'over' and 'ready'. */
export function update(g, dt, cb) {
  g.t += dt;
  updateTargets(g.lv, g.t);
  if (g.phase !== 'flying') return;
  const b = g.ball;
  curGame = g; curCb = cb;
  stepBall(b, g.lv, dt, relay, false);
  curGame = null; curCb = null;
  if (g.phase === 'flying' && aliveCount(g.lv) === 0) {
    b.alive = false;
    g.score += clearBonus(g.level, g.shotsUsed);
    const gain = clearShots(g.shotsUsed);
    const before = g.shots;
    g.shots = Math.min(MAX_SHOTS, g.shots + gain);
    g.lastGain = g.shots - before;
    g.phase = 'clear';
    if (cb) cb('clear', b.x, b.y, g.shotsUsed, g.lastGain);
    return;
  }
  if (!b.alive) {
    if (g.shots <= 0) { g.phase = 'over'; if (cb) cb('over', b.x, b.y, 0, 0); }
    else { g.phase = 'aim'; if (cb) cb('ready', b.x, b.y, 0, 0); }
  }
}

// ---------------------------------------------------------------- aim preview

const ghost = makeBall();
/** Fill out (Float32Array of x,y pairs) with the predicted path; returns point count. */
export function previewPath(lv, angle, out) {
  launch(ghost, lv, angle);
  const max = out.length >> 1;
  let count = 0;
  const limit = lv.previewBounces;
  out[0] = ghost.x; out[1] = ghost.y; count = 1;
  for (let i = 0; i < 2000 && count < max; i++) {
    stepBall(ghost, lv, 1 / 240, null, true);
    out[count * 2] = ghost.x; out[count * 2 + 1] = ghost.y; count++;
    if (!ghost.alive || ghost.bounces > limit) break;
  }
  return count;
}
