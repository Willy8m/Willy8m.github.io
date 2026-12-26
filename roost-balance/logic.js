// Roost Balance — pure game logic (no DOM). Deterministic given a seed.
// Coordinates: branch position x in [-1, 1] (0 = pivot). Angle in radians,
// positive = right end down.

export const CONFIG = {
  K: 4.2,            // restoring stiffness of the pivot
  DAMP: 2.4,         // angular damping
  I0: 0.7,           // inertia of the bare branch
  G: 1,              // weight-to-torque factor
  SLIP_TILT: 0.19,   // above this tilt, birds start sliding downhill
  SLIDE: 1.7,        // slide speed per radian beyond SLIP_TILT
  CREAK_TILT: 0.38,  // above this tilt the branch creaks (danger)
  MAX_TILT: 0.55,    // hard clamp for the angle
  CREAK_TIME: 1.1,   // seconds of creaking before the branch snaps
  MAX_BIRDS: 24,
  LIVES: 3,
  LEVEL_EVERY: 8,    // birds landed per level
  EDGE: 1,           // a bird past |x| > EDGE falls off
  AIM_LIMIT: 0.95,
};

export const KINDS = [
  { id: 'finch',  w: 0.6, minLevel: 1, stay: [7, 11], walk: 0,    weight: 3 },
  { id: 'robin',  w: 1.0, minLevel: 1, stay: [7, 10], walk: 0,    weight: 3 },
  { id: 'crow',   w: 1.6, minLevel: 2, stay: [6, 9],  walk: 0,    weight: 2 },
  { id: 'hopper', w: 0.8, minLevel: 3, stay: [7, 10], walk: 0.22, weight: 2 },
  { id: 'owl',    w: 2.3, minLevel: 4, stay: [5, 8],  walk: 0,    weight: 1.5 },
];

export const EV = { LAND: 1, LEAVE: 2, FALL: 3, LEVEL: 4, CALM: 5, GUST: 6, SNAP: 7, NICE: 8, SPAWN: 9, GAMEOVER: 10 };
const EV_CAP = 64;

// ---------- seeded RNG (mulberry32 on state.seed) ----------
export function rand(s) {
  let t = (s.seed = (s.seed + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function waitTime(level) { return Math.max(1.5, 4 - 0.3 * (level - 1)); }
export function spawnGap(level) { return Math.max(0.35, 1.2 - 0.1 * (level - 1)); }

export function createGame(seed = 1) {
  const birds = [];
  for (let i = 0; i < CONFIG.MAX_BIRDS; i++) {
    birds.push({ active: false, kind: 0, x: 0, w: 0, age: 0, stay: 0, stayMax: 0, dir: 1, id: 0 });
  }
  return {
    seed: seed | 0,
    t: 0,
    angle: 0,
    vel: 0,
    birds,
    count: 0,
    nextId: 1,
    pending: { active: false, kind: 0, wait: 0, waitMax: 0 },
    spawnTimer: 0.6,
    aimX: 0,
    score: 0,
    landed: 0,
    level: 1,
    lives: CONFIG.LIVES,
    creak: 0,
    calm: 0,
    calmStreak: 0,
    gust: { phase: 0, timer: 9, dir: 1, force: 0, cur: 0 }, // phase 0 idle, 1 warn, 2 blowing
    over: false,
    reason: '',
    ev: { n: 0, type: new Int8Array(EV_CAP), x: new Float32Array(EV_CAP), v: new Float32Array(EV_CAP) },
  };
}

function emit(s, type, x, v) {
  const ev = s.ev;
  if (ev.n >= EV_CAP) return;
  ev.type[ev.n] = type; ev.x[ev.n] = x; ev.v[ev.n] = v; ev.n++;
}
export function clearEvents(s) { s.ev.n = 0; }

export function moment(s) {
  let m = 0;
  for (let i = 0; i < s.birds.length; i++) { const b = s.birds[i]; if (b.active) m += b.w * b.x; }
  return m;
}
export function inertia(s) {
  let I = CONFIG.I0;
  for (let i = 0; i < s.birds.length; i++) { const b = s.birds[i]; if (b.active) I += b.w * b.x * b.x; }
  return I;
}
/** Tilt the branch would settle at for a given moment (small-angle, no wind). */
export function equilibrium(m) { return (CONFIG.G * m) / CONFIG.K; }

/** Half-width a bird of weight w takes up on the branch. */
export function birdRadius(w) { return 0.05 * Math.sqrt(w) + 0.03; }
export const KNOT = 0.08; // the trunk knot at the pivot: no perching there

function fits(s, x, r, skip) {
  if (Math.abs(x) < KNOT + r * 0.5 || Math.abs(x) > CONFIG.AIM_LIMIT) return false;
  for (let i = 0; i < s.birds.length; i++) {
    const b = s.birds[i];
    if (!b.active || b === skip) continue;
    if (Math.abs(b.x - x) < r + birdRadius(b.w)) return false;
  }
  return true;
}
/** Nearest free perch to x for a bird of weight w (searching outward). */
export function resolvePerch(s, x, w) {
  const r = birdRadius(w);
  for (let d = 0; d <= 2; d += 0.01) {
    if (fits(s, x + d, r)) return x + d;
    if (d > 0 && fits(s, x - d, r)) return x - d;
  }
  return x;
}

export function setAim(s, x) {
  const L = CONFIG.AIM_LIMIT;
  s.aimX = x < -L ? -L : x > L ? L : x;
}

export function pickKind(s) {
  let total = 0;
  for (let i = 0; i < KINDS.length; i++) if (KINDS[i].minLevel <= s.level) total += KINDS[i].weight;
  let r = rand(s) * total;
  for (let i = 0; i < KINDS.length; i++) {
    const k = KINDS[i];
    if (k.minLevel > s.level) continue;
    r -= k.weight;
    if (r <= 0) return i;
  }
  return 0;
}

function spawnPending(s) {
  const p = s.pending;
  p.active = true;
  p.kind = pickKind(s);
  p.waitMax = p.wait = waitTime(s.level);
  emit(s, EV.SPAWN, s.aimX, KINDS[p.kind].w);
}

/** Drop the hovering bird onto the branch at the current aim. Returns true if a bird landed. */
export function drop(s) {
  const p = s.pending;
  if (s.over || !p.active) return false;
  let slot = null;
  for (let i = 0; i < s.birds.length; i++) if (!s.birds[i].active) { slot = s.birds[i]; break; }
  if (!slot) return false;
  const k = KINDS[p.kind];
  const before = Math.abs(moment(s) + (s.gust.phase === 2 ? s.gust.cur : 0));
  const px = resolvePerch(s, s.aimX, k.w);
  slot.active = true;
  slot.kind = p.kind;
  slot.x = px;
  slot.w = k.w;
  slot.age = 0;
  slot.stayMax = slot.stay = k.stay[0] + rand(s) * (k.stay[1] - k.stay[0]);
  slot.dir = rand(s) < 0.5 ? -1 : 1;
  slot.id = s.nextId++;
  s.count++;
  p.active = false;
  s.spawnTimer = spawnGap(s.level);
  s.landed++;
  const pts = Math.round(10 * k.w * (1 + Math.abs(slot.x))) * s.level;
  s.score += pts;
  emit(s, EV.LAND, slot.x, k.w);
  const after = Math.abs(moment(s) + (s.gust.phase === 2 ? s.gust.cur : 0));
  if (s.count > 1 && after < before - 0.05 && after < 0.35) {
    s.score += 5 * s.level;
    emit(s, EV.NICE, slot.x, 5 * s.level);
  }
  const lvl = 1 + Math.floor(s.landed / CONFIG.LEVEL_EVERY);
  if (lvl > s.level) { s.level = lvl; emit(s, EV.LEVEL, 0, lvl); }
  return true;
}

function endGame(s, reason) {
  if (s.over) return;
  s.over = true;
  s.reason = reason;
  emit(s, reason === 'snap' ? EV.SNAP : EV.GAMEOVER, 0, 0);
}

function stepGust(s, dt) {
  const g = s.gust;
  if (s.level < 3) { g.cur = 0; g.phase = 0; return; }
  g.timer -= dt;
  if (g.phase === 0 && g.timer <= 0) {
    g.phase = 1; g.timer = 1.6;
    g.dir = rand(s) < 0.5 ? -1 : 1;
    g.force = 0.45 + Math.min(0.6, 0.08 * (s.level - 3)) + rand(s) * 0.25;
    emit(s, EV.GUST, g.dir, g.force);
  } else if (g.phase === 1 && g.timer <= 0) {
    g.phase = 2; g.timer = 2.2 + rand(s) * 1.2;
  } else if (g.phase === 2 && g.timer <= 0) {
    g.phase = 0; g.timer = Math.max(6, 13 - s.level) + rand(s) * 5;
  }
  const target = g.phase === 2 ? g.dir * g.force : 0;
  g.cur += (target - g.cur) * Math.min(1, dt * 3);
}

function stepPhysics(s, dt) {
  const C = CONFIG;
  const m = moment(s), I = inertia(s);
  const acc = (C.G * m * Math.cos(s.angle) + s.gust.cur - C.K * s.angle) / I - C.DAMP * s.vel;
  s.vel += acc * dt;
  s.angle += s.vel * dt;
  if (s.angle > C.MAX_TILT) { s.angle = C.MAX_TILT; if (s.vel > 0) s.vel = 0; }
  if (s.angle < -C.MAX_TILT) { s.angle = -C.MAX_TILT; if (s.vel < 0) s.vel = 0; }
}

export function step(s, dt) {
  if (s.over) return;
  const C = CONFIG;
  s.t += dt;

  // hovering bird
  const p = s.pending;
  if (!p.active) {
    s.spawnTimer -= dt;
    if (s.spawnTimer <= 0) spawnPending(s);
  } else {
    p.wait -= dt;
    if (p.wait <= 0) {
      // impatient bird: picks its own perch at random
      setAim(s, (rand(s) < 0.5 ? -1 : 1) * (0.55 + rand(s) * 0.35));
      drop(s);
    }
  }

  stepGust(s, dt);

  // birds
  const a = s.angle, absA = Math.abs(a);
  for (let i = 0; i < s.birds.length; i++) {
    const b = s.birds[i];
    if (!b.active) continue;
    b.age += dt;
    b.stay -= dt;
    if (b.stay <= 0) {
      b.active = false; s.count--;
      emit(s, EV.LEAVE, b.x, b.w);
      continue;
    }
    const walk = KINDS[b.kind].walk;
    if (walk > 0) {
      b.x += b.dir * walk * dt;
      if (b.x > 0.85) { b.x = 0.85; b.dir = -1; }
      if (b.x < -0.85) { b.x = -0.85; b.dir = 1; }
    }
    if (absA > C.SLIP_TILT) b.x += Math.sign(a) * C.SLIDE * (absA - C.SLIP_TILT) * dt;
    if (b.x > C.EDGE || b.x < -C.EDGE) {
      b.active = false; s.count--;
      s.lives--;
      emit(s, EV.FALL, b.x, b.w);
    }
  }

  // physics with fixed substeps for stability
  let rem = dt;
  while (rem > 1e-6) {
    const h = rem > 1 / 120 ? 1 / 120 : rem;
    stepPhysics(s, h);
    rem -= h;
  }

  // creaking & snapping
  if (Math.abs(s.angle) > C.CREAK_TILT) {
    s.creak += dt / C.CREAK_TIME;
    if (s.creak >= 1) { s.creak = 1; endGame(s, 'snap'); return; }
  } else {
    s.creak = Math.max(0, s.creak - dt * 0.7);
  }

  // calm bonus: keep a loaded branch level
  if (s.count >= 2 && Math.abs(s.angle) < 0.05) {
    s.calm += dt;
    if (s.calm >= 1) {
      s.calm -= 1;
      s.calmStreak++;
      const pts = 2 * s.level;
      s.score += pts;
      emit(s, EV.CALM, 0, pts);
    }
  } else {
    s.calm = 0;
    s.calmStreak = 0;
  }

  if (s.lives <= 0) endGame(s, 'fell');
}
