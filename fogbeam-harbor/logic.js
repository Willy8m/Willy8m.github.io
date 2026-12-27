// Fogbeam Harbor — pure game logic (no DOM). Tested with node in tests/.
// World is a fixed 720 x 960 board; the renderer scales it to the screen.

export const W = 720;
export const H = 960;
export const COAST = 872;            // y of the shoreline
export const MOUTH_X = 360;          // harbour mouth centre
export const MOUTH_HALF = 64;        // half width of the harbour mouth
export const LH_X = 360;             // lighthouse lamp position
export const LH_Y = 912;
export const BEAM_MIN = -Math.PI + 0.1;
export const BEAM_MAX = -0.1;
export const BEAM_HALF = 0.1;        // half-angle of the normal beam
export const FLARE_HALF = 0.26;      // half-angle while the flare burns
export const BEAM_RANGE = 1150;
export const BEAM_SPEED = 3.4;       // rad / s the lamp can turn
export const FLARE_TIME = 1.4;
export const FLARE_COOLDOWN = 7;
export const MAX_SHIPS = 32;
export const MAX_COMBO = 8;
export const START_LIVES = 3;

export const MERCHANT = 0;
export const PIRATE = 1;

const TAU = Math.PI * 2;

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
  a %= TAU;
  if (a > Math.PI) a -= TAU;
  else if (a < -Math.PI) a += TAU;
  return a;
}

/** Keep the lamp pointing out to sea (upper half plane). */
export function clampAim(a) {
  a = wrapAngle(a);
  if (a > 0) return a > Math.PI / 2 ? BEAM_MIN : BEAM_MAX;
  if (a < BEAM_MIN) return BEAM_MIN;
  if (a > BEAM_MAX) return BEAM_MAX;
  return a;
}

/** Is a circle (x, y, r) inside the light wedge from (lx, ly)? */
export function inBeam(lx, ly, aim, half, range, x, y, r) {
  const dx = x - lx, dy = y - ly;
  const d = Math.hypot(dx, dy);
  if (d > range + r) return false;
  if (d <= r) return true;
  const diff = Math.abs(wrapAngle(Math.atan2(dy, dx) - aim));
  return diff <= half + Math.asin(Math.min(1, r / d));
}

/** Difficulty curve by elapsed seconds. */
export function difficulty(t) {
  return {
    interval: Math.max(0.95, 3.1 - t * 0.024),
    speed: 50 + Math.min(t * 0.36, 44),
    pirate: t < 24 ? 0 : Math.min(0.32, 0.1 + (t - 24) * 0.004),
  };
}

function makeShip() {
  return { alive: false, kind: MERCHANT, x: 0, y: 0, hd: 0, spd: 0, turn: 0, r: 16,
    guide: 0, lit: false, glow: 0, age: 0, id: 0 };
}

export function createGame(seed = 1) {
  const ships = new Array(MAX_SHIPS);
  for (let i = 0; i < MAX_SHIPS; i++) ships[i] = makeShip();
  return {
    rnd: mulberry32(seed),
    t: 0,
    aim: -Math.PI / 2,
    flareT: 0,
    flareCd: 0,
    spawnT: 0.8,
    ships,
    nextId: 1,
    score: 0,
    combo: 1,
    lives: START_LIVES,
    docked: 0,
    sunk: 0,
    over: false,
    events: [],
  };
}

export function shipCount(g) {
  let n = 0;
  for (let i = 0; i < g.ships.length; i++) if (g.ships[i].alive) n++;
  return n;
}

/** Spawn one ship. kind may be forced (used by tests and the opener). */
export function spawnShip(g, kind) {
  let s = null;
  for (let i = 0; i < g.ships.length; i++) if (!g.ships[i].alive) { s = g.ships[i]; break; }
  if (!s) return null;
  const rnd = g.rnd;
  const d = difficulty(g.t);
  if (kind === undefined) kind = rnd() < d.pirate ? PIRATE : MERCHANT;
  const side = g.t < 4 ? 0.5 : rnd();
  if (side < 0.6) { s.x = 50 + rnd() * (W - 100); s.y = -30; }
  else if (side < 0.8) { s.x = -30; s.y = 40 + rnd() * H * 0.42; }
  else { s.x = W + 30; s.y = 40 + rnd() * H * 0.42; }
  // Aim at a rocky stretch of coast, never at the harbour itself.
  let tx = 24 + rnd() * (W - 48 - 2 * (MOUTH_HALF + 56));
  if (tx > MOUTH_X - MOUTH_HALF - 56) tx += 2 * (MOUTH_HALF + 56);
  s.hd = Math.atan2(COAST - s.y, tx - s.x);
  s.kind = kind;
  s.spd = d.speed * (0.85 + rnd() * 0.3) * (kind === PIRATE ? 1.12 : 1);
  s.turn = kind === PIRATE ? 0.75 : 1.45;
  s.r = kind === PIRATE ? 15 : 16;
  s.guide = 0; s.lit = false; s.glow = 0; s.age = 0;
  s.id = g.nextId++;
  s.alive = true;
  return s;
}

function emit(g, type, x, y, pts, kind) {
  g.events.push({ type, x, y, pts, kind });
}

function loseLife(g) {
  g.lives--;
  g.combo = 1;
  if (g.lives <= 0 && !g.over) { g.lives = 0; g.over = true; emit(g, 'over', LH_X, LH_Y, 0, 0); }
}

/** Resolve a ship reaching the shoreline. Returns 'dock' | 'raid' | 'wreck' | 'sink'. */
export function landShip(g, s) {
  s.alive = false;
  const inMouth = Math.abs(s.x - MOUTH_X) <= MOUTH_HALF - s.r * 0.35;
  if (s.kind === MERCHANT) {
    if (inMouth) {
      const pts = 10 * g.combo;
      g.score += pts;
      g.docked++;
      emit(g, 'dock', s.x, s.y, pts, s.kind);
      g.combo = Math.min(MAX_COMBO, g.combo + 1);
      return 'dock';
    }
    emit(g, 'wreck', s.x, s.y, 0, s.kind);
    loseLife(g);
    return 'wreck';
  }
  if (inMouth) {
    emit(g, 'raid', s.x, s.y, 0, s.kind);
    loseLife(g);
    return 'raid';
  }
  g.score += 5;
  g.sunk++;
  emit(g, 'sink', s.x, s.y, 5, s.kind);
  return 'sink';
}

/**
 * Advance the game.
 * input: { target: desired lamp angle, flare: boolean (pressed this frame) }
 */
export function step(g, dt, input) {
  if (g.over) return;
  g.t += dt;

  // Lamp turns toward the requested angle at a limited speed.
  const target = clampAim(input.target);
  const diff = target - g.aim;
  const maxTurn = BEAM_SPEED * dt;
  g.aim += diff > maxTurn ? maxTurn : diff < -maxTurn ? -maxTurn : diff;

  if (g.flareCd > 0) g.flareCd = Math.max(0, g.flareCd - dt);
  if (g.flareT > 0) g.flareT = Math.max(0, g.flareT - dt);
  if (input.flare && g.flareCd <= 0) {
    g.flareT = FLARE_TIME;
    g.flareCd = FLARE_COOLDOWN;
    emit(g, 'flare', LH_X, LH_Y, 0, 0);
  }
  const flaring = g.flareT > 0;
  const half = flaring ? FLARE_HALF : BEAM_HALF;

  g.spawnT -= dt;
  if (g.spawnT <= 0) {
    spawnShip(g, g.t < 10 ? MERCHANT : undefined);
    const d = difficulty(g.t);
    g.spawnT = d.interval * (0.75 + g.rnd() * 0.5);
  }

  const mouthY = COAST + 40;
  for (let i = 0; i < g.ships.length; i++) {
    const s = g.ships[i];
    if (!s.alive) continue;
    s.age += dt;
    s.lit = inBeam(LH_X, LH_Y, g.aim, half, BEAM_RANGE, s.x, s.y, s.r);
    if (s.lit) s.guide = s.kind === PIRATE ? 0.12 : 0.3;
    s.glow += ((s.lit ? 1 : 0) - s.glow) * Math.min(1, dt * 8);
    if (s.guide > 0) {
      s.guide -= dt;
      const want = Math.atan2(mouthY - s.y, MOUTH_X - s.x);
      const dh = wrapAngle(want - s.hd);
      const rate = s.turn * (flaring ? 1.8 : 1) * dt;
      s.hd = wrapAngle(s.hd + (dh > rate ? rate : dh < -rate ? -rate : dh));
    }
    s.x += Math.cos(s.hd) * s.spd * dt;
    s.y += Math.sin(s.hd) * s.spd * dt;
    if (s.y + s.r >= COAST) { landShip(g, s); if (g.over) return; continue; }
    if (s.x < -60 || s.x > W + 60 || s.y < -90) s.alive = false; // sailed away
  }
}

export function loadBest(storage, key) {
  try { const v = parseInt(storage.getItem(key), 10); return Number.isFinite(v) && v > 0 ? v : 0; }
  catch { return 0; }
}
