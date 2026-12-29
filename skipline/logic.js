// Skipline — pure game logic (no DOM). Units: world units, seconds.
// Ground is h = 0. Rope k has phase p + k/2 (in revolutions); it sweeps
// under the jumper's feet every time its phase crosses a whole number.

export const CFG = {
  G: 420,            // gravity when falling or not holding
  G_HOLD: 140,       // lighter gravity while the button is held on the way up
  V0: 55,            // take-off speed
  MAX_HOLD: 0.25,    // how long holding keeps the jump floaty
  BUFFER: 0.1,       // a press this long before landing still jumps
  CLEAR: 1.0,        // feet must be at least this high when the rope passes
  PERFECT_MIN: 0.06, // take off this long before the rope passes ...
  PERFECT_MAX: 0.22, // ... up to this long → perfect
  ROUND_LEN: 12,     // clears per round
  LIVES: 3,
  STUN: 1.0,         // freeze after a trip
  BODY: 12,          // jumper height
  FLY_SPEED: 26,
  FLY_RANGE: 62,
};

export const EV = { JUMP: 1, LAND: 2, CLEAR: 3, PERFECT: 4, TRIP: 5, ROUND: 6, FLY: 7, OVER: 8, TICK: 9 };

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createGame(seed = 1) {
  const s = {
    ev: new Int8Array(32), evN: 0,
    fly: { active: false, x: 0, y: 0, dir: 1, base: 0, t: 0 },
  };
  reset(s, seed);
  return s;
}

export function reset(s, seed = 1) {
  s.rand = mulberry32(seed >>> 0);
  s.t = 0;
  s.p = 0.5;            // main rope starts overhead
  s.ropes = 1;
  s.pendingRopes = 0;   // rope count waiting to be applied at a safe phase
  s.round = 0;
  s.inRound = 0;
  s.clears = 0;
  s.score = 0;
  s.combo = 0;
  s.bestCombo = 0;
  s.perfects = 0;
  s.lives = CFG.LIVES;
  s.stun = 0;
  s.over = false;
  s.h = 0; s.vy = 0; s.grounded = true;
  s.held = false; s.holdT = 0; s.buffer = 0; s.takeoff = -10;
  s.fly.active = false; s.flyTimer = 3;
  s.freeze = false;
  s.evN = 0;
}

export function speedFor(round, inRound) {
  // rope revolutions per second
  const doubles = round % 2 === 1;
  if (doubles) return Math.min(1.15, 0.55 + 0.07 * ((round - 1) / 2) + 0.01 * inRound);
  return Math.min(2.0, 0.85 + 0.14 * (round / 2) + 0.012 * inRound);
}

export function ropesFor(round) { return round % 2 === 1 ? 2 : 1; }

export function multiplier(combo) { return Math.min(5, 1 + Math.floor(combo / 4)); }

function emit(s, e) { if (s.evN < s.ev.length) s.ev[s.evN++] = e; }

export function press(s) {
  if (s.held) return;
  s.held = true;
  s.buffer = CFG.BUFFER;
}
export function release(s) { s.held = false; }

/** Rope k's phase in revolutions. */
export function ropePhase(s, k) { return s.p + k * 0.5; }

/** Height of rope k's middle above ground, given its phase and the rope's reach. */
export function ropeMidHeight(phase, reach) { return reach * (1 - Math.cos(phase * Math.PI * 2)); }

export function step(s, dt) {
  s.evN = 0;
  if (s.over) return s;
  if (dt > 0.05) dt = 0.05;
  s.t += dt;

  // --- jumper physics ---
  if (s.buffer > 0) s.buffer -= dt;
  if (s.grounded && s.buffer > 0 && s.stun <= 0) {
    s.grounded = false; s.vy = CFG.V0; s.holdT = 0; s.buffer = 0; s.takeoff = s.t;
    emit(s, EV.JUMP);
  }
  if (!s.grounded) {
    let g = CFG.G;
    if (s.held && s.vy > 0 && s.holdT < CFG.MAX_HOLD) { g = CFG.G_HOLD; s.holdT += dt; }
    s.vy -= g * dt;
    s.h += s.vy * dt;
    if (s.h <= 0) { s.h = 0; s.vy = 0; s.grounded = true; emit(s, EV.LAND); }
  }

  // --- firefly ---
  stepFly(s, dt);

  // --- ropes ---
  if (s.freeze) return s;
  if (s.stun > 0) {
    s.stun -= dt;
    if (s.stun <= 0) { s.stun = 0; s.p = 0.3; }
    return s;
  }
  const speed = speedFor(s.round, s.inRound);
  const prev = s.p;
  s.p += speed * dt;

  // apply a pending rope change once the main rope is safely past a quarter turn
  if (s.pendingRopes) {
    const fPrev = prev - Math.floor(prev), fNow = s.p - Math.floor(s.p);
    if (fPrev < 0.25 && fNow >= 0.25) { s.ropes = s.pendingRopes; s.pendingRopes = 0; }
  }

  for (let k = 0; k < s.ropes; k++) {
    const a = prev + k * 0.5, b = s.p + k * 0.5;
    if (Math.floor(b) > Math.floor(a)) { crossing(s); if (s.stun > 0 || s.over) break; }
  }
  return s;
}

function crossing(s) {
  emit(s, EV.TICK);
  if (s.grounded || s.h < CFG.CLEAR) {
    s.lives--; s.combo = 0; s.stun = CFG.STUN;
    emit(s, EV.TRIP);
    if (s.lives <= 0) { s.over = true; emit(s, EV.OVER); }
    return;
  }
  const since = s.t - s.takeoff;
  const perfect = since >= CFG.PERFECT_MIN && since <= CFG.PERFECT_MAX;
  if (perfect) { s.combo++; s.perfects++; if (s.combo > s.bestCombo) s.bestCombo = s.combo; }
  else s.combo = 0;
  const m = multiplier(s.combo);
  s.score += (perfect ? 2 : 1) * m;
  s.clears++; s.inRound++;
  emit(s, perfect ? EV.PERFECT : EV.CLEAR);
  if (s.inRound >= CFG.ROUND_LEN) {
    s.round++; s.inRound = 0;
    const want = ropesFor(s.round);
    if (want !== s.ropes) s.pendingRopes = want;
    emit(s, EV.ROUND);
  }
}

function stepFly(s, dt) {
  const f = s.fly;
  if (!f.active) {
    if (s.clears < 3) return;
    s.flyTimer -= dt;
    if (s.flyTimer <= 0) {
      f.active = true;
      f.dir = s.rand() < 0.5 ? 1 : -1;
      f.x = -f.dir * CFG.FLY_RANGE;
      f.base = 15 + s.rand() * 7;
      f.t = s.rand() * 6;
      f.y = f.base;
    }
    return;
  }
  f.t += dt;
  f.x += f.dir * CFG.FLY_SPEED * dt;
  f.y = f.base + Math.sin(f.t * 3) * 1.5;
  if (flyHit(s.h, f.x, f.y)) {
    f.active = false;
    s.score += 5 * multiplier(s.combo);
    s.flyTimer = 3 + s.rand() * 3;
    emit(s, EV.FLY);
  } else if (f.x * f.dir > CFG.FLY_RANGE) {
    f.active = false;
    s.flyTimer = 2 + s.rand() * 3;
  }
}

/** Does the jumper (feet at height h, standing at x = 0) touch a firefly at (x, y)? */
export function flyHit(h, x, y) {
  return Math.abs(x) < 4 && y >= h + 2 && y <= h + CFG.BODY + 2;
}

/** Apex height of a jump: full hold or quick tap (for tests/tuning). */
export function simulateApex(hold, dt = 1 / 240) {
  const s = createGame(1);
  press(s);
  let apex = 0, air = 0;
  s.freeze = true; // keep ropes still
  for (let i = 0; i < 2000; i++) {
    if (!hold && i === 1) release(s);
    step(s, dt);
    if (!s.grounded) air += dt;
    apex = Math.max(apex, s.h);
    if (i > 2 && s.grounded) break;
  }
  return { apex, air };
}
