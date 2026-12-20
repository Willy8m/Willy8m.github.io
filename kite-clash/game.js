// Kite Clash — pure game logic (no DOM). Coordinates: y grows downward.
export const W = 1000;
export const H = 700;
export const GROUND = 640;
export const WALL = 22;
export const KITE_R = 16;
export const ORB_R = 30;
export const SAFE_TIP = 30;          // string length near the kite that cannot be cut
export const SHRINK_AFTER = 16;      // seconds before strings start reeling in
export const SHRINK_RATE = 14;       // units per second
export const MIN_LEN = 250;
export const BOOST_TIME = 3;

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

export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** Segment p1-p2 vs q1-q2. Returns t along p (0..1) or -1. Writes hit point into out if given. */
export function segIntersect(p1x, p1y, p2x, p2y, q1x, q1y, q2x, q2y, out) {
  const rx = p2x - p1x, ry = p2y - p1y;
  const sx = q2x - q1x, sy = q2y - q1y;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return -1;
  const qpx = q1x - p1x, qpy = q1y - p1y;
  const t = (qpx * sy - qpy * sx) / den;
  const u = (qpx * ry - qpy * rx) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return -1;
  if (out) { out.x = p1x + rx * t; out.y = p1y + ry * t; }
  return t;
}

/** Difficulty of the computer rival for a given ladder level (0-based). */
export function aiStats(level) {
  return {
    speed: Math.min(215, 152 + level * 7),
    turn: Math.min(3.3, 2.3 + level * 0.12),
    skill: Math.min(0.95, 0.45 + level * 0.06),
  };
}

export function makeKite(ax, startX) {
  return {
    ax, ay: GROUND, x: startX, y: 400, px: startX, py: 400,
    a: -Math.PI / 2, speed: 175, turnRate: 3.0, len: 620,
    alive: true, fallen: false, boost: 0, vx: 0, vy: 0, spin: 0,
  };
}

export function createState(seed = 1) {
  return {
    kites: [makeKite(250, 330), makeKite(750, 670)],
    t: 0,
    maxLen: 620,
    over: false,
    winner: -1,          // -1 none yet, 2 = draw
    reason: '',
    hit: { x: 0, y: 0 },
    orb: { x: 500, y: 200, active: false, timer: 3.5 },
    ev: { cut: -1, crash: -1, clash: false, orb: -1, bounce: -1, taut: -1 },
    rng: mulberry32(seed),
  };
}

/** Reset positions for a new round, keeping per-kite speed/turn settings. */
export function resetRound(s, seed) {
  const fresh = [makeKite(250, 330), makeKite(750, 670)];
  for (let i = 0; i < 2; i++) {
    const k = s.kites[i], f = fresh[i];
    k.x = f.x; k.y = f.y; k.px = f.x; k.py = f.y; k.a = f.a;
    k.alive = true; k.fallen = false; k.boost = 0; k.vx = 0; k.vy = 0; k.spin = 0;
    k.len = s.maxLen = 620;
  }
  s.t = 0; s.over = false; s.winner = -1; s.reason = '';
  s.orb.active = false; s.orb.timer = 3.5;
  if (seed !== undefined) s.rng = mulberry32(seed);
}

function clearEvents(ev) {
  ev.cut = -1; ev.crash = -1; ev.clash = false; ev.orb = -1; ev.bounce = -1; ev.taut = -1;
}

function moveKite(k, turn, dt, ev, i) {
  k.a = wrapAngle(k.a + turn * k.turnRate * dt);
  if (k.boost > 0) k.boost = Math.max(0, k.boost - dt);
  const sp = k.speed * (k.boost > 0 ? 1.45 : 1);
  k.px = k.x; k.py = k.y;
  k.x += Math.cos(k.a) * sp * dt;
  k.y += Math.sin(k.a) * sp * dt;
  // walls
  if (k.x < WALL) { k.x = WALL; k.a = wrapAngle(Math.PI - k.a); ev.bounce = i; }
  else if (k.x > W - WALL) { k.x = W - WALL; k.a = wrapAngle(Math.PI - k.a); ev.bounce = i; }
  if (k.y < WALL) { k.y = WALL; k.a = wrapAngle(-k.a); ev.bounce = i; }
  // tether
  const dx = k.x - k.ax, dy = k.y - k.ay;
  const d = Math.hypot(dx, dy);
  if (d > k.len) {
    const rx = dx / d, ry = dy / d;
    k.x = k.ax + rx * k.len; k.y = k.ay + ry * k.len;
    let vx = Math.cos(k.a), vy = Math.sin(k.a);
    const dot = vx * rx + vy * ry;
    if (dot > 0) {
      vx -= rx * dot; vy -= ry * dot;
      const m = Math.hypot(vx, vy);
      if (m < 0.05) { vx = ry > 0 ? -ry : ry; vy = ry > 0 ? rx : -rx; } // pick a tangent
      k.a = Math.atan2(vy, vx);
      ev.taut = i;
    }
  }
}

/** Advance one fixed step. turn0/turn1 in {-1,0,1}. */
export function step(s, turn0, turn1, dt) {
  clearEvents(s.ev);
  s.t += dt;
  const ks = s.kites;
  if (s.over) { fallStep(s, dt); return s; }
  // strings reel in during long rounds
  if (s.t > SHRINK_AFTER) s.maxLen = Math.max(MIN_LEN, 620 - (s.t - SHRINK_AFTER) * SHRINK_RATE);
  ks[0].len = ks[1].len = s.maxLen;
  moveKite(ks[0], turn0, dt, s.ev, 0);
  moveKite(ks[1], turn1, dt, s.ev, 1);

  // crashes into the ground
  const c0 = ks[0].y > GROUND - 8, c1 = ks[1].y > GROUND - 8;
  // cuts: kite i's motion sweeps across the string of kite j
  const cut1 = cutsString(ks[0], ks[1], s.hit);   // 0 cuts 1
  let hx = s.hit.x, hy = s.hit.y;
  const cut0 = cutsString(ks[1], ks[0], s.hit);   // 1 cuts 0
  if (cut1 && !cut0) { s.hit.x = hx; s.hit.y = hy; }

  if (cut0 && cut1) {
    // both blades crossed at once: they clash and bounce apart
    s.ev.clash = true;
    ks[0].a = wrapAngle(ks[0].a + Math.PI); ks[1].a = wrapAngle(ks[1].a + Math.PI);
    ks[0].x = ks[0].px; ks[0].y = ks[0].py; ks[1].x = ks[1].px; ks[1].y = ks[1].py;
  } else if (cut1) {
    endRound(s, 0, 'cut'); s.ev.cut = 1; detach(ks[1], ks[0]);
  } else if (cut0) {
    endRound(s, 1, 'cut'); s.ev.cut = 0; detach(ks[0], ks[1]);
  }
  if (!s.over && (c0 || c1)) {
    if (c0 && c1) endRound(s, 2, 'crash');
    else endRound(s, c0 ? 1 : 0, 'crash');
    if (c0) { s.ev.crash = 0; ks[0].alive = false; ks[0].fallen = true; ks[0].y = GROUND - 8; }
    if (c1) { s.ev.crash = c0 ? 2 : 1; ks[1].alive = false; ks[1].fallen = true; ks[1].y = GROUND - 8; }
  }
  orbStep(s, dt);
  return s;
}

function cutsString(blade, victim, out) {
  const dx = victim.x - victim.ax, dy = victim.y - victim.ay;
  const d = Math.hypot(dx, dy);
  if (d <= SAFE_TIP + 1) return false;
  const f = 1 - SAFE_TIP / d;
  return segIntersect(blade.px, blade.py, blade.x, blade.y,
    victim.ax, victim.ay, victim.ax + dx * f, victim.ay + dy * f, out) >= 0;
}

function endRound(s, winner, reason) {
  s.over = true; s.winner = winner; s.reason = reason;
}

function detach(k, cutter) {
  k.alive = false;
  k.vx = Math.cos(k.a) * 60 + Math.cos(cutter.a) * 40;
  k.vy = -40;
  k.spin = (Math.sign(k.vx) || 1) * 3;
}

function fallStep(s, dt) {
  for (let i = 0; i < 2; i++) {
    const k = s.kites[i];
    if (k.alive || k.fallen) continue;
    k.vy = Math.min(140, k.vy + 70 * dt);
    k.vx *= 1 - 0.6 * dt;
    k.x += (k.vx + Math.sin(s.t * 3 + i) * 50) * dt;
    k.y += k.vy * dt;
    k.a += k.spin * dt;
    if (k.y > GROUND - 6) { k.y = GROUND - 6; k.fallen = true; }
  }
}

function orbStep(s, dt) {
  const o = s.orb;
  if (!o.active) {
    o.timer -= dt;
    if (o.timer <= 0) {
      o.active = true;
      o.x = 140 + s.rng() * (W - 280);
      o.y = 90 + s.rng() * 280;
    }
    return;
  }
  for (let i = 0; i < 2; i++) {
    const k = s.kites[i];
    if (!k.alive) continue;
    const dx = k.x - o.x, dy = k.y - o.y;
    if (dx * dx + dy * dy < (ORB_R + KITE_R) * (ORB_R + KITE_R)) {
      k.boost = BOOST_TIME; o.active = false; o.timer = 5 + s.rng() * 3; s.ev.orb = i;
      return;
    }
  }
}

/** Computer steering. mem is a reusable object {tx, ty, f, wait}. Returns -1, 0 or 1. */
export function aiTurn(s, i, skill, mem, dt) {
  const k = s.kites[i], o = s.kites[1 - i];
  if (!k.alive) return 0;
  mem.wait -= dt;
  if (mem.wait <= 0) {
    mem.wait = 0.35 + (1 - skill) * 0.6;
    mem.f = 0.2 + s.rng() * 0.45;
    mem.wander = s.rng() > skill;
    mem.defend = s.rng() < skill;
    mem.wx = 150 + s.rng() * (W - 300);
    mem.wy = 80 + s.rng() * 300;
  }
  let tx, ty;
  // threat: is the rival kite about to sweep across our string?
  const sx = k.x - k.ax, sy0 = k.y - k.ay, sl = sx * sx + sy0 * sy0 || 1;
  let u = ((o.x - k.ax) * sx + (o.y - k.ay) * sy0) / sl;
  u = u < 0 ? 0 : u > 1 ? 1 : u;
  const cx = k.ax + sx * u - o.x, cy = k.ay + sy0 * u - o.y;
  const cd = Math.hypot(cx, cy) || 1;
  const toward = (Math.cos(o.a) * cx + Math.sin(o.a) * cy) / cd;
  if (o.alive && mem.defend && cd < 130 && toward > 0.2) {
    // swing our kite away so the string slides out of the rival's path
    const nx = -sy0, ny = sx;                 // normal of our string
    const side = (nx * -cx + ny * -cy) > 0 ? -1 : 1; // move away from the side the rival is on
    tx = k.x + nx * side; ty = k.y + ny * side;
  } else if (s.orb.active && Math.hypot(s.orb.x - k.x, s.orb.y - k.y) < 220 && k.boost === 0) {
    tx = s.orb.x; ty = s.orb.y;
  } else if (mem.wander) {
    tx = mem.wx; ty = mem.wy;
  } else {
    // aim at the rival string, low enough to stay clear of the rival kite
    const sy = o.ay - o.y;
    const fMin = sy > 80 ? Math.min(0.9, 75 / sy) : 0.9;
    let f = Math.max(fMin, mem.f);
    tx = o.ax + (o.x - o.ax) * f; ty = o.ay + (o.y - o.ay) * f;
    while (f > fMin + 0.01 && (tx - o.x) * (tx - o.x) + (ty - o.y) * (ty - o.y) < 150 * 150) {
      f = Math.max(fMin, f - 0.08);
      tx = o.ax + (o.x - o.ax) * f; ty = o.ay + (o.y - o.ay) * f;
    }
  }
  mem.tx = tx; mem.ty = ty;
  // stay away from the ground
  const look = k.y + Math.sin(k.a) * 110;
  if (look > GROUND - 40 && Math.sin(k.a) > 0) {
    return Math.cos(k.a) >= 0 ? -1 : 1; // turn toward up
  }
  const want = Math.atan2(ty - k.y, tx - k.x);
  const diff = wrapAngle(want - k.a);
  const dz = 0.08 + (1 - skill) * 0.25;
  return diff > dz ? 1 : diff < -dz ? -1 : 0;
}

export function makeAiMem() {
  return { tx: 0, ty: 0, f: 0.5, wait: 0, wander: false, defend: false, wx: 500, wy: 200 };
}

/** Solo ladder bookkeeping. Returns updated {score, lives, level}. */
export function applySoloResult(run, winner) {
  if (winner === 0) { run.score += 1; run.level += 1; }
  else if (winner === 1) { run.lives -= 1; }
  return run;
}

/** Two-player match: first to target round wins. Returns match winner index or -1. */
export function matchWinner(wins, target = 3) {
  if (wins[0] >= target) return 0;
  if (wins[1] >= target) return 1;
  return -1;
}
