// Spore Hop — pure game logic (no DOM). World units: x in [0, W], y grows upward.

export const W = 400;
export const R = 14;               // player radius
export const GRAVITY = 1900;
export const BOUNCE = 960;          // normal bounce speed
export const PUFF_MULT = 1.5;       // puffball bounce multiplier
export const SLAM_MULT = 1.32;      // slam landing multiplier
export const SLAM_SPEED = 1350;
export const MAX_VX = 380;
export const ACCEL = 2800;
export const FRICTION = 2200;
export const MAX_JUMP = (BOUNCE * BOUNCE) / (2 * GRAVITY); // ~242
export const DEW_POINTS = 25;
export const STOMP_POINTS = 50;

export const CAP_NORMAL = 0, CAP_MOVING = 1, CAP_BRITTLE = 2, CAP_PUFF = 3;
export const EV_BOUNCE = 1, EV_PUFF = 2, EV_SLAM_LAND = 3, EV_CRACK = 4, EV_DEW = 5,
  EV_STOMP = 6, EV_DIE = 7, EV_SLAM = 8;

const MAX_CAPS = 72, MAX_DEW = 48, MAX_WASPS = 12, MAX_EVENTS = 48;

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

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** Difficulty 0..1 by height. */
export function difficulty(y) {
  return clamp(y / 14000, 0, 1);
}

/** Fog rise speed (units/s) at a given best height. */
export function fogSpeed(maxY) {
  return Math.min(45 + maxY * 0.011, 200);
}

export function createGame(seed = 1) {
  const g = {
    rng: mulberry32(seed),
    seed,
    t: 0,
    over: false,
    player: { x: W / 2, y: 40, vx: 0, vy: BOUNCE * 0.9, slam: false, slamUsed: false, face: 1, land: 0 },
    caps: [], dew: [], wasps: [],
    topGen: 0,
    lastPathX: W / 2,
    maxY: 0,
    fogY: -320,
    dewCount: 0,
    stomps: 0,
    bounces: 0,
    events: [],
    evN: 0,
  };
  for (let i = 0; i < MAX_CAPS; i++)
    g.caps.push({ active: false, x: 0, y: 0, w: 0, type: 0, vx: 0, minX: 0, maxX: 0, path: false, hit: 0 });
  for (let i = 0; i < MAX_DEW; i++) g.dew.push({ active: false, x: 0, y: 0, phase: 0 });
  for (let i = 0; i < MAX_WASPS; i++) g.wasps.push({ active: false, x: 0, y: 0, vx: 0, baseY: 0, phase: 0 });
  for (let i = 0; i < MAX_EVENTS; i++) g.events.push({ type: 0, x: 0, y: 0, v: 0 });

  // starting ledge
  addCap(g, W / 2, 0, 160, CAP_NORMAL, true);
  g.topGen = 0;
  generate(g, 1400);
  return g;
}

function emit(g, type, x, y, v = 0) {
  if (g.evN >= MAX_EVENTS) return;
  const e = g.events[g.evN++];
  e.type = type; e.x = x; e.y = y; e.v = v;
}

export function clearEvents(g) { g.evN = 0; }

function slot(arr) {
  for (let i = 0; i < arr.length; i++) if (!arr[i].active) return arr[i];
  return null;
}

export function addCap(g, x, y, w, type, path) {
  const c = slot(g.caps);
  if (!c) return null;
  c.active = true; c.x = x; c.y = y; c.w = w; c.type = type; c.path = path; c.hit = 0;
  c.vx = 0; c.minX = w / 2 + 6; c.maxX = W - w / 2 - 6;
  if (type === CAP_MOVING) c.vx = (g.rng() < 0.5 ? -1 : 1) * (50 + 90 * difficulty(y) + g.rng() * 30);
  return c;
}

/** Generate path caps (and extras) until topGen >= y. */
export function generate(g, upTo) {
  const rng = g.rng;
  while (g.topGen < upTo) {
    const d = difficulty(g.topGen);
    const gapLo = 55 + 55 * d, gapHi = 105 + 95 * d; // <= 200 < MAX_JUMP
    const y = g.topGen + gapLo + rng() * (gapHi - gapLo);
    const w = Math.max(48, 92 - 38 * d + (rng() - 0.5) * 20);
    // horizontal drift from previous path cap, limited so it is reachable
    const maxShift = 110 + 70 * d;
    let x = g.lastPathX + (rng() * 2 - 1) * maxShift;
    x = clamp(x, w / 2 + 6, W - w / 2 - 6);
    let type = CAP_NORMAL;
    const r = rng();
    if (y > 600 && r < 0.05 + 0.03 * d) type = CAP_PUFF;
    else if (y > 900 && r < 0.12 + 0.35 * d) type = CAP_MOVING;
    addCap(g, x, y, w, type, true);
    g.lastPathX = x;
    g.topGen = y;

    // decoy brittle cap
    if (y > 700 && rng() < 0.12 + 0.3 * d) {
      const bx = clamp(W - x + (rng() - 0.5) * 80, 40, W - 40);
      if (Math.abs(bx - x) > 90) addCap(g, bx, y + (rng() - 0.5) * 30, 70, CAP_BRITTLE, false);
    }
    // dew
    if (rng() < 0.38) {
      const dw = slot(g.dew);
      if (dw) { dw.active = true; dw.x = clamp(x + (rng() - 0.5) * 140, 20, W - 20); dw.y = y + 50 + rng() * 60; dw.phase = rng() * 6.28; }
    }
    // thistle wasp between caps
    if (y > 1500 && rng() < 0.04 + 0.14 * d) {
      const ws = slot(g.wasps);
      if (ws) {
        ws.active = true; ws.x = rng() * W; ws.baseY = ws.y = y + gapLo * 0.5;
        ws.vx = (rng() < 0.5 ? -1 : 1) * (60 + 80 * d); ws.phase = rng() * 6.28;
      }
    }
  }
}

/**
 * Advance the game by dt seconds.
 * input: { dir: -1|0|1, slam: boolean (edge, consumed by caller) }
 */
export function step(g, dt, input) {
  if (g.over) return;
  const p = g.player;
  g.t += dt;

  // horizontal control
  const dir = input.dir;
  if (dir !== 0) {
    p.vx += dir * ACCEL * dt;
    p.face = dir;
  } else {
    const f = FRICTION * dt;
    p.vx = Math.abs(p.vx) <= f ? 0 : p.vx - Math.sign(p.vx) * f;
  }
  p.vx = clamp(p.vx, -MAX_VX, MAX_VX);

  // slam
  if (input.slam && !p.slamUsed) {
    p.slam = true; p.slamUsed = true;
    if (p.vy > -SLAM_SPEED) p.vy = -SLAM_SPEED;
    emit(g, EV_SLAM, p.x, p.y);
  }

  const prevBottom = p.y - R;
  p.vy -= GRAVITY * dt;
  if (p.slam && p.vy > -SLAM_SPEED) p.vy = -SLAM_SPEED;
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  if (p.x < 0) p.x += W; else if (p.x >= W) p.x -= W;
  if (p.land > 0) p.land = Math.max(0, p.land - dt * 4);

  // caps
  for (let i = 0; i < g.caps.length; i++) {
    const c = g.caps[i];
    if (!c.active) continue;
    if (c.type === CAP_MOVING) {
      c.x += c.vx * dt;
      if (c.x < c.minX) { c.x = c.minX; c.vx = -c.vx; }
      else if (c.x > c.maxX) { c.x = c.maxX; c.vx = -c.vx; }
    }
    if (c.hit > 0) c.hit = Math.max(0, c.hit - dt * 3);
    if (p.vy < 0 && prevBottom >= c.y && p.y - R <= c.y &&
        Math.abs(p.x - c.x) <= c.w / 2 + R * 0.6) {
      landOn(g, c);
      if (g.over) return;
    }
    if (c.y < g.fogY - 200) c.active = false;
  }

  // dew
  for (let i = 0; i < g.dew.length; i++) {
    const d = g.dew[i];
    if (!d.active) continue;
    const dx = d.x - p.x, dy = d.y - p.y;
    if (dx * dx + dy * dy < (R + 12) * (R + 12)) {
      d.active = false; g.dewCount++;
      emit(g, EV_DEW, d.x, d.y, g.dewCount);
    } else if (d.y < g.fogY - 200) d.active = false;
  }

  // wasps
  for (let i = 0; i < g.wasps.length; i++) {
    const w = g.wasps[i];
    if (!w.active) continue;
    w.phase += dt * 3;
    w.x += w.vx * dt;
    if (w.x < 16) { w.x = 16; w.vx = -w.vx; } else if (w.x > W - 16) { w.x = W - 16; w.vx = -w.vx; }
    w.y = w.baseY + Math.sin(w.phase) * 18;
    const dx = w.x - p.x, dy = w.y - p.y;
    if (dx * dx + dy * dy < (R + 12) * (R + 12)) {
      if (p.slam || (p.vy < 0 && p.y > w.y + 4)) {
        w.active = false; g.stomps++;
        p.vy = BOUNCE; p.slam = false; p.slamUsed = false; p.land = 1;
        emit(g, EV_STOMP, w.x, w.y, g.stomps);
      } else {
        die(g);
        return;
      }
    } else if (w.y < g.fogY - 200) w.active = false;
  }

  if (p.y > g.maxY) g.maxY = p.y;

  // fog: rises steadily and never lags too far behind the best height
  g.fogY = Math.max(g.fogY + fogSpeed(g.maxY) * dt, g.maxY - 760);
  if (p.y - R < g.fogY) { die(g); return; }

  generate(g, g.maxY + 1200);
}

function landOn(g, c) {
  const p = g.player;
  if (c.type === CAP_BRITTLE) {
    c.active = false;
    emit(g, EV_CRACK, c.x, c.y);
    return;
  }
  let v = BOUNCE, ev = EV_BOUNCE;
  if (c.type === CAP_PUFF) { v *= PUFF_MULT; ev = EV_PUFF; }
  if (p.slam) { v *= SLAM_MULT; ev = c.type === CAP_PUFF ? EV_PUFF : EV_SLAM_LAND; }
  p.y = c.y + R;
  p.vy = v;
  p.slam = false; p.slamUsed = false;
  p.land = 1;
  c.hit = 1;
  g.bounces++;
  emit(g, ev, p.x, c.y, v);
}

function die(g) {
  g.over = true;
  emit(g, EV_DIE, g.player.x, g.player.y);
}

export function height(g) { return Math.floor(Math.max(0, g.maxY) / 10); }

export function score(g) {
  return height(g) + g.dewCount * DEW_POINTS + g.stomps * STOMP_POINTS;
}
