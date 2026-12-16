// Twin Wake — pure game logic (no DOM). World is W x H logical units.
export const W = 360;
export const H = 640;
export const PLAYER_Y = H - 92;
export const PLAYER_R = 17;
export const OBJ_R = 13;
export const MAX_OBJ = 96;
export const MAX_EVENTS = 32;
export const MAX_LIVES = 5;
export const START_LIVES = 3;
export const INVULN = 1.1;

export const WARM = 0, COOL = 1, THORN = 2, HEART = 3;
// event kinds for the renderer / audio
export const EV_CATCH = 1, EV_WRONG = 2, EV_HIT = 3, EV_MISS = 4, EV_HEART = 5, EV_LEVEL = 6, EV_OVER = 7, EV_STREAK = 8;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Warm twin x -> cool twin x (mirror across the centre line). */
export function mirrorX(x) { return W - x; }

export function clampX(x) {
  return x < PLAYER_R ? PLAYER_R : x > W - PLAYER_R ? W - PLAYER_R : x;
}

/** Fall speed (units/s) at elapsed time t seconds. */
export function fallSpeed(t) { return Math.min(520, 175 + t * 3.2); }
/** Seconds between spawn waves at elapsed time t. */
export function spawnGap(t) { return Math.max(0.42, 1.05 - t * 0.0075); }
/** Level shown to the player: one every 20 s. */
export function levelAt(t) { return 1 + Math.floor(t / 20); }
/** Score multiplier for a given streak. */
export function multiplier(streak) { return Math.min(5, 1 + Math.floor(streak / 6)); }

export function circleHit(ax, ay, ar, bx, by, br) {
  const dx = ax - bx, dy = ay - by, r = ar + br;
  return dx * dx + dy * dy <= r * r;
}

export function createState(seed = 1) {
  const objs = new Array(MAX_OBJ);
  for (let i = 0; i < MAX_OBJ; i++) objs[i] = { active: false, kind: 0, x: 0, y: 0, vy: 0, spin: 0 };
  const events = new Array(MAX_EVENTS);
  for (let i = 0; i < MAX_EVENTS; i++) events[i] = { kind: 0, x: 0, y: 0, value: 0 };
  return {
    rng: mulberry32(seed),
    seed,
    x: W * 0.3,        // warm twin x; cool twin at mirrorX(x)
    targetX: W * 0.3,
    t: 0,
    spawnT: 0.6,
    score: 0,
    streak: 0,
    bestStreak: 0,
    caught: 0,
    lives: START_LIVES,
    invuln: 0,
    level: 1,
    over: false,
    objs,
    events,
    eventCount: 0,
  };
}

function emit(s, kind, x, y, value) {
  if (s.eventCount >= MAX_EVENTS) return;
  const e = s.events[s.eventCount++];
  e.kind = kind; e.x = x; e.y = y; e.value = value;
}

export function spawnObj(s, kind, x, y, vy) {
  for (let i = 0; i < MAX_OBJ; i++) {
    const o = s.objs[i];
    if (!o.active) {
      o.active = true; o.kind = kind; o.x = x; o.y = y; o.vy = vy; o.spin = s.rng() * 6.283;
      return o;
    }
  }
  return null;
}

const SAFE = PLAYER_R + OBJ_R + 6;
/** A thorn lane clear of both twins while one sits under gem x (the other at its mirror). NaN if none found. */
export function safeThornX(r, x) {
  const m = mirrorX(x);
  for (let k = 0; k < 8; k++) {
    const tx = laneX(r());
    if (Math.abs(tx - x) > SAFE && Math.abs(tx - m) > SAFE) return tx;
  }
  return NaN;
}

export function laneX(r) { return OBJ_R + 10 + r * (W - 2 * (OBJ_R + 10)); }

/** Spawn one wave. Patterns get nastier with time. Returns pattern id (for tests). */
export function spawnWave(s) {
  const r = s.rng, t = s.t, v = fallSpeed(t);
  const y = -OBJ_R * 2;
  const hard = Math.min(1, t / 90);
  const roll = r();
  // keep a small dead zone near the centre so mirrored pairs are distinct
  let x = laneX(r());
  if (Math.abs(x - W / 2) < 22) x += x < W / 2 ? -22 : 22;
  const warmFirst = r() < 0.5;
  const a = warmFirst ? WARM : COOL, b = warmFirst ? COOL : WARM;
  if (s.lives < MAX_LIVES && roll < 0.025) { spawnObj(s, HEART, x, y, v * 0.8); return 5; }
  if (roll < 0.30 - hard * 0.15) { spawnObj(s, a, x, y, v); return 0; }                       // single gem
  if (roll < 0.52 - hard * 0.12) { spawnObj(s, a, x, y, v); spawnObj(s, b, mirrorX(x), y, v); return 1; } // mirrored pair (always catchable)
  if (roll < 0.74 - hard * 0.06) {                 // gem + a thorn that misses both twins if you catch the gem right
    spawnObj(s, a, x, y, v);
    const tx = safeThornX(r, x);
    if (tx === tx) spawnObj(s, THORN, tx, y, v);
    return 2;
  }
  if (roll < 0.88) {                                                                           // thorn alone
    spawnObj(s, THORN, x, y, v);
    if (hard > 0.3 && r() < hard) spawnObj(s, THORN, laneX(r()), y - 60, v);
    return 3;
  }
  // same-side pair: both colours on one half, staggered — forces a cross-over
  spawnObj(s, a, x, y, v);
  spawnObj(s, b, x, y - 150 - (1 - hard) * 80, v);
  return 4;
}

/** Advance the simulation by dt seconds. input: desired warm-twin x (or NaN for none). */
export function step(s, dt, targetX) {
  s.eventCount = 0;
  if (s.over) return s;
  if (dt > 0.05) dt = 0.05;
  s.t += dt;
  if (targetX === targetX) s.targetX = clampX(targetX);
  // smooth follow: snappy but not teleporting
  const maxMove = 1100 * dt;
  const d = s.targetX - s.x;
  s.x += d > maxMove ? maxMove : d < -maxMove ? -maxMove : d;
  if (s.invuln > 0) s.invuln -= dt;

  const lvl = levelAt(s.t);
  if (lvl !== s.level) { s.level = lvl; emit(s, EV_LEVEL, W / 2, H / 2, lvl); }

  s.spawnT -= dt;
  if (s.spawnT <= 0) { spawnWave(s); s.spawnT += spawnGap(s.t); }

  const wx = s.x, cx = mirrorX(s.x);
  for (let i = 0; i < MAX_OBJ; i++) {
    const o = s.objs[i];
    if (!o.active) continue;
    o.y += o.vy * dt;
    o.spin += dt * 3;
    const hitW = circleHit(o.x, o.y, OBJ_R, wx, PLAYER_Y, PLAYER_R);
    const hitC = !hitW && circleHit(o.x, o.y, OBJ_R, cx, PLAYER_Y, PLAYER_R);
    if (hitW || hitC) {
      const who = hitW ? WARM : COOL;
      resolveHit(s, o, who);
      continue;
    }
    if (o.y > H + OBJ_R * 2) {
      o.active = false;
      if (o.kind === WARM || o.kind === COOL) {
        if (s.streak > 0) emit(s, EV_MISS, o.x, H, s.streak);
        s.streak = 0;
      }
    }
  }
  return s;
}

/** Apply the effect of object o touching twin `who` (WARM or COOL). */
export function resolveHit(s, o, who) {
  o.active = false;
  if (o.kind === HEART) {
    if (s.lives < MAX_LIVES) s.lives++;
    s.score += 25;
    emit(s, EV_HEART, o.x, o.y, s.lives);
    return;
  }
  if (o.kind === who) {
    s.streak++;
    if (s.streak > s.bestStreak) s.bestStreak = s.streak;
    s.caught++;
    const m = multiplier(s.streak);
    s.score += 10 * m;
    emit(s, EV_CATCH, o.x, o.y, m);
    if (s.streak % 6 === 0 && m <= 5 && s.streak <= 24) emit(s, EV_STREAK, o.x, o.y, m);
    return;
  }
  // thorn, or wrong colour
  const kind = o.kind === THORN ? EV_HIT : EV_WRONG;
  if (s.invuln > 0) { emit(s, kind, o.x, o.y, -1); return; }
  s.lives--;
  s.streak = 0;
  s.invuln = INVULN;
  emit(s, kind, o.x, o.y, s.lives);
  if (s.lives <= 0) { s.over = true; emit(s, EV_OVER, o.x, o.y, s.score); }
}

export function activeCount(s) {
  let n = 0;
  for (let i = 0; i < MAX_OBJ; i++) if (s.objs[i].active) n++;
  return n;
}
