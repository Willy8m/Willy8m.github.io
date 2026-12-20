// Seamwalker — pure game logic (no DOM). World units: x grows to the right,
// the seam is y = 0, side +1 is above the seam, side -1 below it.

export const VIEW_H = 360;          // world units visible vertically (180 each side)
export const MIN_VIEW_W = 560;      // minimum world units visible horizontally
export const PLAYER_W = 26;         // player hitbox width
export const FLIP_TIME = 0.15;      // seconds to pass through the seam
export const REACT_TIME = 0.32;     // reaction allowance used by the generator
export const BASE_SPEED = 300;
export const MAX_SPEED = 680;
export const ACCEL = 5.5;           // speed gained per second
export const LOOKAHEAD = 1500;      // how far ahead the course is generated
export const DRIFTER_R = 14;
export const CLOSE_WINDOW = 0.2;    // flip this soon before an obstacle = close call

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

export function speedAt(t) {
  return Math.min(MAX_SPEED, BASE_SPEED + ACCEL * t);
}

/** Minimum gap between blocks on opposite sides, for a given speed. */
export function reactGap(v) {
  return v * (FLIP_TIME + REACT_TIME) + PLAYER_W;
}

export function multFor(combo) {
  return 1 + Math.min(4, Math.floor(combo / 5));
}

export function createState(seed = 1) {
  return {
    seed,
    rng: mulberry32(seed),
    t: 0,
    x: 0,
    side: 1,
    fromSide: 1,
    flipT: -1,
    queued: 0,
    lastFlipT: -10,
    alive: true,
    bonus: 0,
    shards: 0,
    combo: 0,
    mult: 1,
    bestCombo: 0,
    closeCalls: 0,
    obstacles: [],
    pickups: [],
    drifters: [],
    poolO: [],
    poolP: [],
    poolD: [],
    genX: 650,
    lastEnd: 0,
    lastSide: 0,
    // event counters: the renderer diffs these to trigger juice
    ev: { flips: 0, shards: 0, close: 0, dead: 0, lost: 0 },
    deathX: 0,
    deathY: 0,
  };
}

export function score(s) {
  return Math.floor(s.x / 40) + s.bonus;
}

export function difficulty(s) {
  return Math.min(1, s.t / 100);
}

/** Side used for collisions: switches halfway through a flip. */
export function effectiveSide(s) {
  if (s.flipT < 0) return s.side;
  return s.flipT / FLIP_TIME < 0.5 ? s.fromSide : s.side;
}

/** Visual y of the player's centre in [-1, 1] (fraction of standing height). */
export function playerLift(s) {
  if (s.flipT < 0) return s.side;
  const p = Math.min(1, s.flipT / FLIP_TIME);
  const e = p * p * (3 - 2 * p);
  return s.fromSide + (s.side - s.fromSide) * e;
}

export function drifterY(d, t) {
  return Math.sin(d.phase + t * d.freq);
}

/**
 * Request a flip. dir: 0 toggles, +1 goes above the seam, -1 below.
 * Returns true if a flip started now.
 */
export function flip(s, dir = 0) {
  if (!s.alive) return false;
  if (s.flipT >= 0) {
    // buffer one input while mid-flip
    const target = dir || -s.side;
    s.queued = target;
    return false;
  }
  const target = dir || -s.side;
  if (target === s.side) return false;
  s.fromSide = s.side;
  s.side = target;
  s.flipT = 0;
  s.lastFlipT = s.t;
  s.ev.flips++;
  return true;
}

function newObstacle(s, x, w, side, h) {
  const o = s.poolO.pop() || { x: 0, w: 0, side: 1, h: 0, passed: false, seed: 0 };
  o.x = x; o.w = w; o.side = side; o.h = h; o.passed = false; o.seed = s.rng();
  s.obstacles.push(o);
  return o;
}

function newPickup(s, x, side) {
  const p = s.poolP.pop() || { x: 0, side: 1, taken: false, done: false };
  p.x = x; p.side = side; p.taken = false; p.done = false;
  s.pickups.push(p);
  return p;
}

function newDrifter(s, x, phase, freq) {
  const d = s.poolD.pop() || { x: 0, phase: 0, freq: 0, passed: false };
  d.x = x; d.phase = phase; d.freq = freq; d.passed = false;
  s.drifters.push(d);
  return d;
}

/**
 * Add a block, pushing it right if needed so that switching sides is
 * always possible. Returns the block's final start x.
 */
function addBlock(s, x, w, side, gap) {
  if (side !== s.lastSide && x < s.lastEnd + gap) x = s.lastEnd + gap;
  if (side === s.lastSide && x < s.lastEnd + 24) x = s.lastEnd + 24;
  const h = 34 + s.rng() * 60;
  newObstacle(s, x, w, side, h);
  s.lastEnd = x + w;
  s.lastSide = side;
  return x;
}

/** Generate one pattern at s.genX. Exposed for tests. */
export function genPattern(s) {
  const r = s.rng;
  const aheadT = s.t + Math.max(0, s.genX - s.x) / speedAt(s.t);
  const v = speedAt(aheadT);
  const gap = reactGap(v);
  const d = Math.min(1, aheadT / 100);
  let x = s.genX;
  const roll = r();
  let side = r() < 0.5 ? 1 : -1;

  if (roll < 0.26) {
    // single block, shards on the safe side
    const w = 40 + r() * 70 * (1 + d);
    x = addBlock(s, x, w, side, gap);
    const n = Math.max(1, Math.floor(w / 45));
    for (let i = 0; i < n; i++) newPickup(s, x + (w * (i + 0.5)) / n, -side);
    x += w;
  } else if (roll < 0.52) {
    // zig-zag
    const n = 2 + Math.floor(d * 3 + r() * 1.5);
    for (let i = 0; i < n; i++) {
      const w = 40 + r() * 50;
      x = addBlock(s, x, w, side, gap * (1.02 + r() * (0.35 - 0.25 * d)));
      newPickup(s, x + w / 2, -side);
      x += w;
      side = -side;
    }
  } else if (roll < 0.68) {
    // tunnel: one long wall, a row of shards opposite
    const w = 220 + r() * (200 + 200 * d);
    x = addBlock(s, x, w, side, gap);
    for (let px = x + 30; px < x + w - 10; px += 55) newPickup(s, px, -side);
    x += w;
  } else if (roll < 0.84) {
    // risky gap: two blocks on one side with a shard in between
    const w1 = 50 + r() * 40, w2 = 50 + r() * 40;
    const g = gap * (2.1 + r() * 0.4);
    x = addBlock(s, x, w1, side, gap);
    newPickup(s, x + w1 + g / 2, side);
    const x2 = addBlock(s, x + w1 + g, w2, side, gap);
    x = x2 + w2;
  } else {
    // drifter: an orb bobbing through the seam
    let dx = x + DRIFTER_R;
    if (dx - DRIFTER_R < s.lastEnd + gap) dx = s.lastEnd + gap + DRIFTER_R;
    const freq = 1.8 + r() * (0.8 + d * 0.9);
    newDrifter(s, dx, r() * Math.PI * 2, freq);
    s.lastEnd = dx + DRIFTER_R;
    s.lastSide = 0; // counts as both sides: next block needs a full gap
    x = dx + DRIFTER_R;
  }
  // breathing room after each pattern shrinks with difficulty
  s.genX = x + 40 + r() * (180 - 120 * d);
}

function recycle(arr, pool, cutoff, endOf) {
  let j = 0;
  for (let i = 0; i < arr.length; i++) {
    const it = arr[i];
    if (endOf(it) < cutoff) pool.push(it);
    else arr[j++] = it;
  }
  arr.length = j;
}

const oEnd = (o) => o.x + o.w;
const pEnd = (p) => p.x + 10;
const dEnd = (d) => d.x + DRIFTER_R;

function die(s, y) {
  s.alive = false;
  s.ev.dead++;
  s.deathX = s.x;
  s.deathY = y;
}

/** Advance the simulation by dt seconds. */
export function step(s, dt) {
  if (!s.alive) return;
  s.t += dt;
  const v = speedAt(s.t);
  s.x += v * dt;

  if (s.flipT >= 0) {
    s.flipT += dt;
    if (s.flipT >= FLIP_TIME) {
      s.flipT = -1;
      if (s.queued) {
        const q = s.queued;
        s.queued = 0;
        flip(s, q);
      }
    }
  }

  while (s.genX < s.x + LOOKAHEAD) genPattern(s);

  const eff = effectiveSide(s);
  const pl = s.x - PLAYER_W / 2, pr = s.x + PLAYER_W / 2;

  for (let i = 0; i < s.obstacles.length; i++) {
    const o = s.obstacles[i];
    if (o.x < pr && o.x + o.w > pl) {
      if (o.side === eff) { die(s, eff); return; }
      if (!o.passed) {
        o.passed = true;
        if (s.fromSide === o.side && s.t - s.lastFlipT < CLOSE_WINDOW) {
          s.closeCalls++;
          s.bonus += 25 * s.mult;
          s.ev.close++;
        }
      }
    }
  }

  for (let i = 0; i < s.drifters.length; i++) {
    const d = s.drifters[i];
    if (d.x - DRIFTER_R < pr && d.x + DRIFTER_R > pl) {
      const y = drifterY(d, s.t);
      if (Math.abs(y) > 0.15 && (y > 0 ? 1 : -1) === eff) { die(s, eff); return; }
    }
  }

  for (let i = 0; i < s.pickups.length; i++) {
    const p = s.pickups[i];
    if (p.done) continue;
    if (p.x - 10 < pr && p.x + 10 > pl && p.side === eff) {
      p.taken = true; p.done = true;
      s.combo++;
      if (s.combo > s.bestCombo) s.bestCombo = s.combo;
      s.mult = multFor(s.combo);
      s.shards++;
      s.bonus += 10 * s.mult;
      s.ev.shards++;
    } else if (p.x + 10 < pl) {
      p.done = true;
      if (s.combo > 0) s.ev.lost++;
      s.combo = 0;
      s.mult = 1;
    }
  }

  const cutoff = s.x - 900;
  recycle(s.obstacles, s.poolO, cutoff, oEnd);
  recycle(s.pickups, s.poolP, cutoff, pEnd);
  recycle(s.drifters, s.poolD, cutoff, dEnd);
}
