// Spark Tether — pure game logic (no DOM). Shared by the game and the node tests.
// World: x in [0, W], y grows downward; anchors are generated upward (negative y).

export const W = 360;
export const WALL = 8;          // spark bounces off x = WALL and x = W - WALL
export const FLY_SPEED = 440;   // world units per second while flying
export const MAX_FLY = 1.7;     // seconds of free flight before the spark fizzles out
export const FALL_LIMIT = 300;  // falling this far below the last anchor is a loss
export const AHEAD = 6;         // anchors kept generated above the current one
export const PERFECT_RATIO = 0.38;

export const EV = { RELEASE: 1, CATCH: 2, PERFECT: 4, BOUNCE: 8, DIE: 16, AUTO: 32 };

/** Small deterministic PRNG (mulberry32). */
export function createRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 0 at the start, 1 at full difficulty (anchor 45 and beyond). */
export function difficulty(i) {
  return Math.min(1, i / 45);
}

/** Build anchor number i above `prev` (null for the first anchor). */
export function makeAnchor(i, prev, rng) {
  const d = difficulty(i);
  const cap = 46 - 20 * d;               // capture radius
  const orb = Math.round(cap * 0.7);     // orbit radius
  const margin = cap + 12;
  let bx, y;
  if (!prev) {
    bx = W / 2;
    y = 0;
  } else {
    y = prev.y - (150 + 80 * d + rng() * 60);
    bx = margin + rng() * (W - 2 * margin);
    // never stack anchors straight above each other: force some aiming
    if (Math.abs(bx - prev.bx) < 40) bx = bx < W / 2 ? Math.min(W - margin, bx + 80) : Math.max(margin, bx - 80);
  }
  let amp = 0, freq = 0, phase = 0;
  if (i >= 6 && rng() < 0.2 + 0.55 * d) {
    amp = Math.min(30 + 60 * d, bx - margin, W - margin - bx);
    if (amp < 12) amp = 0;
    else {
      freq = 0.6 + 0.9 * d + rng() * 0.4;
      phase = rng() * Math.PI * 2;
    }
  }
  return {
    i, bx, x: bx + amp * Math.sin(phase), y, cap, orb, margin,
    omega: 2.3 + 2.0 * d + rng() * 0.5,  // orbit speed (rad/s)
    amp, freq, phase,
    life: 1,
    decay: i < 3 ? 0 : 0.1 + 0.22 * d,     // life lost per second while orbiting
    dead: false,
  };
}

function fillAhead(s) {
  let last = s.anchors[s.anchors.length - 1];
  while (last.i < s.cur.i + AHEAD) {
    const a = makeAnchor(last.i + 1, last, s.rng);
    s.anchors.push(a);
    last = a;
  }
}

/** Fresh game state. */
export function createGame(seed = 1) {
  const rng = createRng(seed);
  const a0 = makeAnchor(0, null, rng);
  const s = {
    rng, seed,
    anchors: [a0],
    cur: a0,
    mode: 'orbit',          // 'orbit' | 'fly' | 'dead'
    x: 0, y: 0, vx: 0, vy: 0,
    angle: Math.PI, dir: 1, rad: a0.orb,
    score: 0, combo: 0, bestCombo: 0, hops: 0, perfects: 0,
    t: 0, flyT: 0,
    ev: 0,                  // bit flags of events that happened during the last step
    lastGain: 0, lastPerfect: false,
  };
  fillAhead(s);
  s.x = a0.x + Math.cos(s.angle) * s.rad;
  s.y = a0.y + Math.sin(s.angle) * s.rad;
  return s;
}

/** Let go of the current anchor: fly along the orbit tangent. Returns true if it happened. */
export function release(s) {
  if (s.mode !== 'orbit') return false;
  const sp = FLY_SPEED * s.dir;
  s.vx = -Math.sin(s.angle) * sp;
  s.vy = Math.cos(s.angle) * sp;
  s.mode = 'fly';
  s.flyT = 0;
  s.ev |= EV.RELEASE;
  return true;
}

function catchAnchor(s, a, dist) {
  const rx = s.x - a.x, ry = s.y - a.y;
  // how centred the shot was: closest approach of the flight line to the anchor centre
  const miss = Math.abs(rx * s.vy - ry * s.vx) / (Math.hypot(s.vx, s.vy) || 1);
  const perfect = miss < a.cap * PERFECT_RATIO;
  const passed = a.i - s.cur.i;
  s.cur = a;
  s.mode = 'orbit';
  s.angle = Math.atan2(ry, rx);
  // keep spinning the way we arrived: sign of the angular momentum
  s.dir = rx * s.vy - ry * s.vx >= 0 ? 1 : -1;
  s.rad = dist;
  if (perfect) {
    s.combo++;
    s.perfects++;
    if (s.combo > s.bestCombo) s.bestCombo = s.combo;
  } else s.combo = 0;
  const gain = passed + (perfect ? s.combo : 0);
  s.score += gain;
  s.hops++;
  s.lastGain = gain;
  s.lastPerfect = perfect;
  s.ev |= EV.CATCH | (perfect ? EV.PERFECT : 0);
  a.life = 1;
  fillAhead(s);
  while (s.anchors[0].i < a.i - 2) s.anchors.shift();
}

/** Advance the simulation by dt seconds. Sets s.ev to the events of this step. */
export function step(s, dt) {
  s.ev = 0;
  if (s.mode === 'dead') return s;
  s.t += dt;
  const list = s.anchors;
  for (let k = 0; k < list.length; k++) {
    const a = list[k];
    if (a.amp) a.x = a.bx + a.amp * Math.sin(a.phase + s.t * a.freq);
  }
  if (s.mode === 'orbit') {
    const a = s.cur;
    s.angle += s.dir * a.omega * dt;
    s.rad += (a.orb - s.rad) * Math.min(1, dt * 10);
    s.x = a.x + Math.cos(s.angle) * s.rad;
    s.y = a.y + Math.sin(s.angle) * s.rad;
    if (a.decay > 0) {
      a.life -= a.decay * dt;
      if (a.life <= 0) {
        a.life = 0;
        a.dead = true;
        release(s);
        s.ev |= EV.AUTO;
      }
    }
    return s;
  }
  // flying
  s.flyT += dt;
  s.x += s.vx * dt;
  s.y += s.vy * dt;
  if (s.x < WALL) { s.x = 2 * WALL - s.x; s.vx = -s.vx; s.ev |= EV.BOUNCE; }
  else if (s.x > W - WALL) { s.x = 2 * (W - WALL) - s.x; s.vx = -s.vx; s.ev |= EV.BOUNCE; }
  const ci = s.cur.i;
  for (let k = 0; k < list.length; k++) {
    const a = list[k];
    if (a.i <= ci) continue;
    const dx = s.x - a.x, dy = s.y - a.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < a.cap * a.cap) {
      catchAnchor(s, a, Math.sqrt(d2));
      return s;
    }
  }
  if (s.flyT > MAX_FLY || s.y > s.cur.y + FALL_LIMIT) {
    s.mode = 'dead';
    s.ev |= EV.DIE;
  }
  return s;
}

/** Angle on the current orbit whose tangent passes through anchor `a` (for tests / hints). */
export function aimAngle(s, a) {
  const c = s.cur;
  const dx = a.x - c.x, dy = a.y - c.y;
  const D = Math.hypot(dx, dy);
  const r = c.orb;
  // tangent point angle: base direction rotated by ±acos(r/D)
  const base = Math.atan2(dy, dx);
  const off = Math.acos(Math.min(1, r / D));
  // for dir = +1 (angle increasing) velocity is (-sin, cos): tangent point is base - off
  return s.dir > 0 ? base - off : base + off;
}

/** Local calendar date as YYYY-MM-DD (the key of the daily challenge). */
export function dateKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Deterministic 32-bit seed from a string (FNV-1a), so everyone gets the same daily course. */
export function seedFrom(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
