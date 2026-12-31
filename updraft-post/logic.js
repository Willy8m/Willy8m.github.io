// Updraft Post — pure game logic (no DOM). Tested with node.
// A hot-air balloon can only rise or sink; horizontal travel comes from the wind
// layers at each altitude. Pick up floating parcels, deliver them to the lit house.

export const W = 400;
export const H = 640;
export const TOP = 40;
export const GROUND = 590;
export const LAYERS = 5;
export const LAYER_H = (GROUND - TOP) / LAYERS;
export const BALLOON_R = 22;
export const BASKET_DY = 40; // balloon centre -> basket bottom
export const FUEL_MAX = 100;
export const MAX_BIRDS = 8;
export const MAX_SPARKS = 4;
export const HOUSE_COUNT = 5;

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

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const wrapX = (x) => ((x % W) + W) % W;
/** Shortest signed horizontal distance from a to b on the wrapped strip. */
export function wrapDx(a, b) {
  let d = b - a;
  if (d > W / 2) d -= W;
  else if (d < -W / 2) d += W;
  return d;
}

export function layerOf(y) {
  return clamp(Math.floor((y - TOP) / LAYER_H), 0, LAYERS - 1);
}

/** Wind speeds for a level: at least one layer each way, alternating-ish. */
export function genWinds(rng, level, out) {
  const max = Math.min(40 + level * 6, 110);
  let sign = rng() < 0.5 ? 1 : -1;
  let pos = 0, neg = 0;
  for (let i = 0; i < LAYERS; i++) {
    if (rng() < 0.7) sign = -sign;
    const mag = max * (0.45 + rng() * 0.55);
    out[i] = sign * mag;
    if (sign > 0) pos++; else neg++;
  }
  if (pos === 0) out[Math.floor(rng() * LAYERS)] *= -1;
  else if (neg === 0) out[Math.floor(rng() * LAYERS)] *= -1;
  return out;
}

/** Wind at altitude y, linearly blended between layer centres. */
export function windAt(winds, y) {
  const f = (y - TOP) / LAYER_H - 0.5;
  if (f <= 0) return winds[0];
  if (f >= LAYERS - 1) return winds[LAYERS - 1];
  const i = Math.floor(f);
  const t = f - i;
  return winds[i] * (1 - t) + winds[i + 1] * t;
}

export function levelFor(deliveries) {
  return 1 + Math.floor(deliveries / 3);
}

function makeHouses(rng) {
  const hs = [];
  const span = W / HOUSE_COUNT;
  for (let i = 0; i < HOUSE_COUNT; i++) {
    hs.push({
      x: span * i + span / 2 + (rng() - 0.5) * span * 0.3,
      h: 34 + Math.floor(rng() * 26),
      hue: Math.floor(rng() * 360),
    });
  }
  return hs;
}

export function createGame(seed = 1) {
  const rng = mulberry32(seed);
  const s = {
    rng,
    t: 0,
    score: 0,
    deliveries: 0,
    level: 1,
    streak: 0,
    fuel: FUEL_MAX,
    over: false,
    b: { x: W / 2, y: GROUND - BASKET_DY - 120, vx: 0, vy: 0, burning: false, invuln: 0 },
    winds: new Array(LAYERS).fill(0),
    windTarget: new Array(LAYERS).fill(0),
    windTimer: 0,
    houses: makeHouses(rng),
    target: -1,
    carrying: false,
    carryTime: 0,
    parcel: { x: 0, y: 0, active: false },
    birds: [],
    birdTimer: 3,
    sparks: [],
    // per-step event flags (reset each step; read by the renderer)
    ev: { pickup: false, deliver: 0, hit: false, spark: false, bump: false, gust: false, over: false },
  };
  for (let i = 0; i < MAX_BIRDS; i++) s.birds.push({ alive: false, x: 0, y: 0, vx: 0, phase: 0 });
  for (let i = 0; i < MAX_SPARKS; i++) s.sparks.push({ alive: false, x: 0, y: 0, phase: 0 });
  genWinds(rng, 1, s.winds);
  for (let i = 0; i < LAYERS; i++) s.windTarget[i] = s.winds[i];
  s.windTimer = windPeriod(1);
  spawnParcel(s);
  for (let i = 0; i < 2; i++) spawnSpark(s);
  return s;
}

export function windPeriod(level) {
  return Math.max(9, 22 - level * 1.5);
}

export function spawnParcel(s, x, y) {
  const p = s.parcel;
  if (x === undefined) {
    // somewhere away from the balloon
    for (let k = 0; k < 20; k++) {
      x = s.rng() * W;
      y = TOP + 50 + s.rng() * (GROUND - TOP - 190);
      if (Math.abs(wrapDx(s.b.x, x)) > 90 || Math.abs(y - s.b.y) > 120) break;
    }
  }
  p.x = wrapX(x);
  p.y = clamp(y, TOP + 30, GROUND - 120);
  p.active = true;
}

export function pickTarget(s) {
  let best = -1, bestD = -1;
  for (let k = 0; k < 6; k++) {
    const i = Math.floor(s.rng() * HOUSE_COUNT);
    const d = Math.abs(wrapDx(s.b.x, s.houses[i].x));
    if (d >= 110) return i;
    if (d > bestD) { bestD = d; best = i; }
  }
  return best;
}

export function spawnSpark(s) {
  for (const sp of s.sparks) {
    if (sp.alive) continue;
    sp.alive = true;
    sp.x = s.rng() * W;
    sp.y = TOP + 40 + s.rng() * (GROUND - TOP - 150);
    sp.phase = s.rng() * 6.28;
    return sp;
  }
  return null;
}

export function maxBirds(level) {
  return Math.min(level, MAX_BIRDS);
}

export function spawnBird(s) {
  let alive = 0;
  for (const bd of s.birds) if (bd.alive) alive++;
  if (alive >= maxBirds(s.level)) return null;
  for (const bd of s.birds) {
    if (bd.alive) continue;
    const dir = s.rng() < 0.5 ? 1 : -1;
    bd.alive = true;
    bd.vx = dir * (55 + s.level * 8 + s.rng() * 30);
    bd.x = dir > 0 ? -20 : W + 20;
    bd.y = TOP + 30 + s.rng() * (GROUND - TOP - 110);
    bd.phase = s.rng() * 6.28;
    return bd;
  }
  return null;
}

export function deliveryPoints(level, carrySecs, streak) {
  const speed = Math.max(0, Math.round(60 - carrySecs * 4));
  return (100 + (level - 1) * 20 + speed) * Math.min(1 + streak * 0.25, 2.5);
}

/**
 * Advance the game by dt seconds. input: { burn: bool, vent: bool }.
 */
export function step(s, dt, input) {
  const ev = s.ev;
  ev.pickup = false; ev.deliver = 0; ev.hit = false; ev.spark = false; ev.bump = false; ev.gust = false; ev.over = false;
  if (s.over) return s;
  s.t += dt;
  const b = s.b;

  // --- wind shifts
  s.windTimer -= dt;
  if (s.windTimer <= 0) {
    genWinds(s.rng, s.level, s.windTarget);
    s.windTimer = windPeriod(s.level);
    ev.gust = true;
  }
  const k = Math.min(1, dt * 0.8);
  for (let i = 0; i < LAYERS; i++) s.winds[i] += (s.windTarget[i] - s.winds[i]) * k;

  // --- balloon physics
  const canBurn = s.fuel > 0;
  b.burning = !!input.burn && canBurn;
  b.vy += 115 * dt;
  if (b.burning) b.vy -= 270 * dt;
  if (input.vent) b.vy += 200 * dt;
  b.vy *= 1 - Math.min(1, 0.6 * dt);
  b.vy = clamp(b.vy, -170, 190);
  const w = windAt(s.winds, b.y);
  b.vx += (w - b.vx) * Math.min(1, 1.5 * dt);
  b.x = wrapX(b.x + b.vx * dt);
  b.y += b.vy * dt;
  if (b.y + BASKET_DY > GROUND) {
    b.y = GROUND - BASKET_DY;
    if (b.vy > 60) ev.bump = true;
    b.vy = b.vy > 0 ? -b.vy * 0.25 : b.vy;
    b.vx *= 1 - Math.min(1, 3 * dt); // ground drag
  }
  if (b.y - BALLOON_R < TOP - 10) {
    b.y = TOP - 10 + BALLOON_R;
    if (b.vy < -40) ev.bump = true;
    b.vy = Math.abs(b.vy) * 0.3;
  }
  if (b.invuln > 0) b.invuln -= dt;

  // --- fuel
  s.fuel -= (0.9 + s.level * 0.14 + (b.burning ? 2.6 : 0)) * dt;
  if (s.fuel <= 0) {
    s.fuel = 0;
    // out of fuel: game ends once the balloon settles on the ground
    if (b.y + BASKET_DY >= GROUND - 0.5) { s.over = true; ev.over = true; return s; }
  }

  // --- parcel pickup
  const p = s.parcel;
  if (p.active && !s.carrying) {
    const dx = wrapDx(b.x, p.x), dy = p.y - (b.y + 20);
    if (dx * dx + dy * dy < 36 * 36) {
      p.active = false;
      s.carrying = true;
      s.carryTime = 0;
      s.target = pickTarget(s);
      s.fuel = Math.min(FUEL_MAX, s.fuel + 8);
      ev.pickup = true;
    }
  }

  // --- delivery
  if (s.carrying) {
    s.carryTime += dt;
    const h = s.houses[s.target];
    const dx = wrapDx(b.x, h.x);
    if (Math.abs(dx) < 28 && b.y + BASKET_DY >= GROUND - h.h - 6) {
      const pts = Math.round(deliveryPoints(s.level, s.carryTime, s.streak));
      s.streak = s.carryTime < 12 ? s.streak + 1 : 0;
      s.score += pts;
      ev.deliver = pts;
      s.deliveries++;
      s.carrying = false;
      s.target = -1;
      s.fuel = Math.min(FUEL_MAX, s.fuel + 40);
      const nl = levelFor(s.deliveries);
      if (nl !== s.level) { s.level = nl; s.windTimer = Math.min(s.windTimer, 1.5); }
      spawnParcel(s);
    }
  }

  // --- sparks
  for (const sp of s.sparks) {
    if (!sp.alive) continue;
    sp.phase += dt * 2;
    const dx = wrapDx(b.x, sp.x), dy = sp.y - b.y;
    if (dx * dx + dy * dy < 30 * 30) {
      sp.alive = false;
      s.score += 10;
      s.fuel = Math.min(FUEL_MAX, s.fuel + 5);
      ev.spark = true;
    }
  }
  let aliveSparks = 0;
  for (const sp of s.sparks) if (sp.alive) aliveSparks++;
  if (aliveSparks < 3 && s.rng() < dt * 0.4) spawnSpark(s);

  // --- birds
  s.birdTimer -= dt;
  if (s.birdTimer <= 0) {
    spawnBird(s);
    s.birdTimer = Math.max(1.2, 5 - s.level * 0.45) * (0.6 + s.rng() * 0.8);
  }
  for (const bd of s.birds) {
    if (!bd.alive) continue;
    bd.phase += dt * 10;
    bd.x += bd.vx * dt;
    bd.y += Math.sin(bd.phase * 0.25) * 12 * dt;
    if (bd.x < -40 || bd.x > W + 40) { bd.alive = false; continue; }
    if (b.invuln <= 0) {
      const dx = wrapDx(b.x, bd.x), dy = bd.y - b.y;
      const r = BALLOON_R + 10;
      if (dx * dx + dy * dy < r * r) {
        bd.alive = false;
        s.fuel = Math.max(0, s.fuel - 14);
        b.vy += 90;
        b.vx += bd.vx * 0.6;
        b.invuln = 1.3;
        s.streak = 0;
        ev.hit = true;
        if (s.carrying) {
          s.carrying = false;
          s.target = -1;
          spawnParcel(s, b.x, b.y + 30);
        }
      }
    }
  }
  return s;
}
