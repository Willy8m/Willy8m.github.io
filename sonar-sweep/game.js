// Sonar Sweep — pure game logic (no DOM). Units: the cave is H = 100 units tall.
export const H = 100;
export const SEG = 6;            // horizontal spacing of cave wall points
export const NSEG = 192;         // ring buffer of wall points (1152 units)
export const AHEAD = 420;        // how far ahead of the sub the cave is generated
export const SUB_R = 2.4;
export const MAX_HULL = 3;
export const MAX_CHARGE = 3;
export const CHARGE_TIME = 3.2;  // seconds to regain one ping charge
export const PING_SPEED = 150;
export const PING_MAX = 120;
export const REVEAL = 2.4;       // seconds a revealed thing stays visible
export const NEAR_LIGHT = 13;    // radius of the sub's own dim lamp
export const MAX_ROCKS = 48;
export const MAX_PEARLS = 24;
export const MAX_PINGS = 4;
export const MAX_EVENTS = 32;

export const EV_PING = 1, EV_ECHO = 2, EV_PEARL = 3, EV_HIT = 4, EV_DEAD = 5, EV_DRY = 6;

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

export function gapAt(x) {
  return Math.max(30, 64 - x * 0.0095);
}

export function speedAt(x) {
  return 21 + Math.min(29, x * 0.0055);
}

export function createGame(seed = 1) {
  const s = {
    seed,
    rand: mulberry32(seed),
    time: 0,
    x: 0, y: H / 2, vy: 0,
    hull: MAX_HULL,
    charge: MAX_CHARGE,
    cooldown: 0,
    invuln: 0,
    pearls: 0,
    pingsFired: 0,
    dead: false,
    // cave ring buffer
    top: new Float32Array(NSEG),
    bot: new Float32Array(NSEG),
    litTop: new Float32Array(NSEG).fill(-1e9),
    litBot: new Float32Array(NSEG).fill(-1e9),
    genK: -1,           // last generated segment index
    center: H / 2, cvel: 0,
    nextRockK: 14, nextPearlK: 10,
    // pools
    rx: new Float32Array(MAX_ROCKS), ry: new Float32Array(MAX_ROCKS), rr: new Float32Array(MAX_ROCKS),
    rlit: new Float32Array(MAX_ROCKS).fill(-1e9), ron: new Uint8Array(MAX_ROCKS),
    px: new Float32Array(MAX_PEARLS), py: new Float32Array(MAX_PEARLS),
    plit: new Float32Array(MAX_PEARLS).fill(-1e9), pon: new Uint8Array(MAX_PEARLS),
    gx: new Float32Array(MAX_PINGS), gy: new Float32Array(MAX_PINGS), gr: new Float32Array(MAX_PINGS),
    gt: new Float32Array(MAX_PINGS), gon: new Uint8Array(MAX_PINGS),
    ev: new Uint8Array(MAX_EVENTS), evV: new Float32Array(MAX_EVENTS), evN: 0,
  };
  generate(s, AHEAD);
  // start exactly in the middle of the opening
  s.y = (topAt(s, 0) + botAt(s, 0)) / 2;
  return s;
}

function emit(s, type, v) {
  if (s.evN < MAX_EVENTS) { s.ev[s.evN] = type; s.evV[s.evN] = v; s.evN++; }
}

function freeSlot(on) {
  for (let i = 0; i < on.length; i++) if (!on[i]) return i;
  return -1;
}

function generate(s, untilX) {
  const r = s.rand;
  while (s.genK * SEG < untilX) {
    const k = ++s.genK;
    const x = k * SEG;
    const gap = gapAt(x);
    const wig = Math.min(1.6, 0.5 + x * 0.0003);
    s.cvel = s.cvel * 0.92 + (r() - 0.5) * wig;
    s.center += s.cvel;
    const lo = gap / 2 + 4, hi = H - gap / 2 - 4;
    if (s.center < lo) { s.center = lo; s.cvel = Math.abs(s.cvel) * 0.5; }
    if (s.center > hi) { s.center = hi; s.cvel = -Math.abs(s.cvel) * 0.5; }
    const i = k % NSEG;
    const t = s.center - gap / 2 + (r() - 0.5) * 3;
    const b = s.center + gap / 2 + (r() - 0.5) * 3;
    s.top[i] = Math.max(1, t);
    s.bot[i] = Math.min(H - 1, b);
    s.litTop[i] = -1e9;
    s.litBot[i] = -1e9;
    if (k >= s.nextRockK) {
      placeRock(s, x, s.top[i], s.bot[i]);
      const minGap = Math.max(3, 8 - Math.floor(x / 900));
      s.nextRockK = k + minGap + Math.floor(r() * 5);
      if (s.nextPearlK === k) s.nextPearlK++;
    } else if (k >= s.nextPearlK) {
      placePearl(s, x, s.top[i], s.bot[i]);
      s.nextPearlK = k + 9 + Math.floor(r() * 10);
    }
  }
}

function placeRock(s, x, t, b) {
  const j = freeSlot(s.ron);
  if (j < 0) return;
  const r = s.rand;
  const gap = b - t;
  const rad = 3 + r() * Math.min(4.5, gap * 0.12);
  const clear = SUB_R * 2 + 5;          // passage that always stays open
  let y;
  const mode = r();
  if (mode < 0.35 + Math.min(0.3, x / 8000) && gap - 2 * rad > 2 * clear) {
    // free-floating rock: leave a passage above and below
    y = t + clear + rad + r() * (gap - 2 * clear - 2 * rad);
  } else if (mode < 0.68) {
    y = t + rad * 0.55;   // hangs from the ceiling
  } else {
    y = b - rad * 0.55;   // sits on the floor
  }
  // never close the cave completely
  if (y - rad - t < clear && b - (y + rad) < clear) y = t + rad * 0.55;
  s.rx[j] = x + (r() - 0.5) * SEG;
  s.ry[j] = y;
  s.rr[j] = rad;
  s.rlit[j] = -1e9;
  s.ron[j] = 1;
}

function placePearl(s, x, t, b) {
  const j = freeSlot(s.pon);
  if (j < 0) return;
  const m = 6;
  s.px[j] = x;
  s.py[j] = t + m + s.rand() * Math.max(0, b - t - 2 * m);
  s.plit[j] = -1e9;
  s.pon[j] = 1;
}

export function topAt(s, x) {
  const f = x / SEG, k = Math.floor(f), u = f - k;
  return s.top[k % NSEG] * (1 - u) + s.top[(k + 1) % NSEG] * u;
}
export function botAt(s, x) {
  const f = x / SEG, k = Math.floor(f), u = f - k;
  return s.bot[k % NSEG] * (1 - u) + s.bot[(k + 1) % NSEG] * u;
}

export function brightness(s, litAt) {
  const a = 1 - (s.time - litAt) / REVEAL;
  return a > 0 ? a : 0;
}

export function score(s) {
  return Math.floor(s.x / 5) + s.pearls * 25;
}

/** Fire a sonar ping. Returns true if it fired. */
export function ping(s) {
  if (s.dead) return false;
  if (s.cooldown > 0) return false;
  if (s.charge < 1) { emit(s, EV_DRY, 0); s.cooldown = 0.25; return false; }
  const j = freeSlot(s.gon);
  if (j < 0) return false;
  s.charge -= 1;
  s.cooldown = 0.3;
  s.gx[j] = s.x; s.gy[j] = s.y; s.gr[j] = 0; s.gt[j] = s.time; s.gon[j] = 1;
  s.pingsFired++;
  emit(s, EV_PING, 0);
  return true;
}

/**
 * Advance the game. input.dir in [-1, 1] (up/down) or input.targetY (number, NaN when unused).
 */
export function step(s, dt, input) {
  s.evN = 0;
  if (s.dead) { s.time += dt; return; }
  s.time += dt;
  s.cooldown = Math.max(0, s.cooldown - dt);
  s.invuln = Math.max(0, s.invuln - dt);
  s.charge = Math.min(MAX_CHARGE, s.charge + dt / CHARGE_TIME);

  // vertical steering
  let want;
  if (input && Number.isFinite(input.targetY)) {
    want = Math.max(-1, Math.min(1, (input.targetY - s.y) / 6)) * 52;
  } else {
    want = (input ? input.dir : 0) * 52;
  }
  s.vy += (want - s.vy) * Math.min(1, dt * 10);
  s.y += s.vy * dt;
  if (s.y < SUB_R) s.y = SUB_R;
  if (s.y > H - SUB_R) s.y = H - SUB_R;

  s.x += speedAt(s.x) * dt;
  generate(s, s.x + AHEAD);

  // sonar rings
  const k0 = Math.max(0, s.genK - NSEG + 1);
  for (let g = 0; g < MAX_PINGS; g++) {
    if (!s.gon[g]) continue;
    s.gr[g] += PING_SPEED * dt;
    const R = s.gr[g], ox = s.gx[g], oy = s.gy[g], t0 = s.gt[g];
    const ka = Math.max(k0, Math.floor((ox - R) / SEG)), kb = Math.min(s.genK, Math.ceil((ox + R) / SEG));
    for (let k = ka; k <= kb; k++) {
      const i = k % NSEG, dx = k * SEG - ox;
      if (s.litTop[i] < t0) { const dy = s.top[i] - oy; if (dx * dx + dy * dy <= R * R) s.litTop[i] = s.time; }
      if (s.litBot[i] < t0) { const dy = s.bot[i] - oy; if (dx * dx + dy * dy <= R * R) s.litBot[i] = s.time; }
    }
    for (let j = 0; j < MAX_ROCKS; j++) {
      if (!s.ron[j] || s.rlit[j] >= t0) continue;
      const dx = s.rx[j] - ox, dy = s.ry[j] - oy;
      if (Math.sqrt(dx * dx + dy * dy) - s.rr[j] <= R) { s.rlit[j] = s.time; emit(s, EV_ECHO, R / PING_MAX); }
    }
    for (let j = 0; j < MAX_PEARLS; j++) {
      if (!s.pon[j] || s.plit[j] >= t0) continue;
      const dx = s.px[j] - ox, dy = s.py[j] - oy;
      if (dx * dx + dy * dy <= R * R) s.plit[j] = s.time;
    }
    if (R >= PING_MAX) s.gon[g] = 0;
  }

  // retire things behind the sub
  const behind = s.x - 200;
  for (let j = 0; j < MAX_ROCKS; j++) if (s.ron[j] && s.rx[j] < behind) s.ron[j] = 0;
  for (let j = 0; j < MAX_PEARLS; j++) if (s.pon[j] && s.px[j] < behind) s.pon[j] = 0;

  // pearls
  for (let j = 0; j < MAX_PEARLS; j++) {
    if (!s.pon[j]) continue;
    const dx = s.px[j] - s.x, dy = s.py[j] - s.y;
    if (dx * dx + dy * dy < (SUB_R + 2.6) * (SUB_R + 2.6)) {
      s.pon[j] = 0;
      s.pearls++;
      s.charge = Math.min(MAX_CHARGE, s.charge + 1);
      emit(s, EV_PEARL, s.py[j]);
    }
  }

  // collisions
  const hit = collides(s);
  if (hit && s.invuln <= 0) {
    s.hull--;
    s.invuln = 1.6;
    // knock back toward the middle of the passage and light up the surroundings
    const mid = (topAt(s, s.x) + botAt(s, s.x)) / 2;
    s.vy = (mid - s.y) * 4;
    s.y += (mid - s.y) * 0.35;
    emit(s, EV_HIT, s.hull);
    if (s.hull <= 0) { s.dead = true; emit(s, EV_DEAD, score(s)); }
  }
}

/** 0 = clear, 1 = wall, 2 = rock */
export function collides(s) {
  const r = SUB_R * 0.8;
  for (let d = -1; d <= 1; d++) {
    const x = s.x + d * SUB_R;
    if (s.y - r < topAt(s, x) || s.y + r > botAt(s, x)) return 1;
  }
  for (let j = 0; j < MAX_ROCKS; j++) {
    if (!s.ron[j]) continue;
    const dx = s.rx[j] - s.x, dy = s.ry[j] - s.y, rr = s.rr[j] + r;
    if (dx * dx + dy * dy < rr * rr) return 2;
  }
  return 0;
}
