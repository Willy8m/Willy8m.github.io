// Skimstone — pure game logic (no DOM). Units: metres and seconds.
// Water surface sits at y = 0 (plus waves); y grows upwards.

export const G = 9.8;
export const STONE_R = 0.12;
export const STONES_PER_GAME = 5;
export const COURSE_LEN = 640;
export const LAUNCH_X = 0;
export const LAUNCH_Y = 1.6;
export const PERFECT_WINDOW = 0.07; // seconds before contact
export const GOOD_WINDOW = 0.18;
export const MIN_SKIP_VX = 2.2;
export const POWER_PERIOD = 1.3; // seconds for a full 0→1→0 sweep

export const GRADE_PERFECT = 2;
export const GRADE_GOOD = 1;
export const GRADE_MISS = 0;

// Per-grade physics: how much horizontal speed is kept and how much lift the water gives back.
const KEEP = [0.62, 0.8, 0.9];
const LIFT = [0.1, 0.2, 0.28];
const REST = [0.42, 0.58, 0.72];
const POINTS = [0, 4, 10];

/** Small deterministic PRNG (mulberry32). */
export function makeRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/** 0..1 difficulty at a distance x for the n-th stone (0-based). */
export function difficulty(x, stoneIndex) {
  return clamp(x / 220 + stoneIndex * 0.12, 0, 1);
}

/** Ping-pong power meter: 0 → 1 → 0 over POWER_PERIOD seconds of holding. */
export function powerFromHold(t) {
  const p = (t / POWER_PERIOD) % 1;
  return p < 0.5 ? p * 2 : 2 - p * 2;
}

/** Grade a tap given seconds between the tap and the water contact. */
export function gradeTap(dt) {
  if (dt < 0) return GRADE_MISS;
  if (dt <= PERFECT_WINDOW) return GRADE_PERFECT;
  if (dt <= GOOD_WINDOW) return GRADE_GOOD;
  return GRADE_MISS;
}

/**
 * Build one lake for a throw. Items are sorted by x.
 * type: 'rock' (stands out of the water, ends the throw if hit),
 *       'pad'  (lily pad on the surface, the stone sticks),
 *       'log'  (floating log, big free bounce),
 *       'fly'  (firefly in the air, bonus + a little speed).
 */
export function generateCourse(seed, stoneIndex) {
  const rng = makeRng(seed * 7919 + stoneIndex * 104729 + 17);
  const items = [];
  let x = 16 + rng() * 6;
  while (x < COURSE_LEN) {
    const d = difficulty(x, stoneIndex);
    const r = rng();
    const pRock = 0.08 + d * 0.14;
    const pPad = 0.1 + d * 0.16;
    const pLog = 0.1;
    if (r < pRock) {
      items.push({ type: 'rock', x, w: 0.5 + rng() * 0.6, h: 0.22 + rng() * (0.3 + d * 0.5), taken: false });
    } else if (r < pRock + pPad) {
      items.push({ type: 'pad', x, w: 1 + rng() * (0.8 + d * 1.4), h: 0, taken: false });
    } else if (r < pRock + pPad + pLog) {
      items.push({ type: 'log', x, w: 1.4 + rng() * 0.8, h: 0.12, taken: false });
    } else {
      // a short arc of fireflies
      const n = 1 + Math.floor(rng() * 3);
      const base = 0.5 + rng() * 1.6;
      for (let i = 0; i < n; i++) {
        items.push({ type: 'fly', x: x + i * 1.1, w: 0, h: base + Math.sin((i / Math.max(1, n - 1)) * Math.PI) * 0.5, taken: false });
      }
      x += n * 1.1;
    }
    x += (9 - d * 5) * (0.6 + rng() * 0.8);
  }
  const windDir = rng() < 0.5 ? -1 : 1;
  return {
    seed,
    stoneIndex,
    items,
    wind: stoneIndex === 0 ? 0 : windDir * (0.2 + rng() * 0.25) * stoneIndex,
    waveAmp: 0.04 + stoneIndex * 0.03,
    p1: rng() * 6.283,
    p2: rng() * 6.283,
  };
}

/** Height of the water surface at x, time t. Choppier further out. */
export function waveHeight(course, x, t) {
  const amp = Math.min(course.waveAmp * (1 + Math.max(0, x) / 70), 0.45);
  return amp * (0.6 * Math.sin(0.9 * x - 1.7 * t + course.p1) + 0.4 * Math.sin(2.1 * x + 2.3 * t + course.p2));
}

export function createStone() {
  return {
    x: LAUNCH_X, y: LAUNCH_Y, vx: 0, vy: 0, t: 0,
    flying: false, ended: false, endReason: '',
    lastTap: -99, skips: 0, combo: 0, maxCombo: 0, perfects: 0,
    bonus: 0, flies: 0, scan: 0,
  };
}

/** Launch speed for a 0..1 power. */
export function launchSpeed(power) {
  return 9 + clamp(power, 0, 1) * 15;
}

export function launch(s, power) {
  const speed = launchSpeed(power);
  const ang = (13 * Math.PI) / 180;
  s.x = LAUNCH_X; s.y = LAUNCH_Y; s.t = 0;
  s.vx = speed * Math.cos(ang);
  s.vy = speed * Math.sin(ang);
  s.flying = true; s.ended = false; s.endReason = '';
  s.lastTap = -99; s.skips = 0; s.combo = 0; s.maxCombo = 0; s.perfects = 0;
  s.bonus = 0; s.flies = 0; s.scan = 0;
}

export function tap(s) {
  if (s.flying) s.lastTap = s.t;
}

function end(s, reason, emit) {
  s.flying = false;
  s.ended = true;
  s.endReason = reason;
  if (emit) emit('end', s.x, s.y, 0);
}

/** Time until the stone (falling) meets a flat surface at height h. Infinity if never. */
export function timeToContact(s, h) {
  const dy = s.y - STONE_R - h;
  if (dy <= 0) return 0;
  const disc = s.vy * s.vy + 2 * G * dy;
  return (s.vy + Math.sqrt(disc)) / G;
}

/**
 * Advance the stone by dt. emit(type, x, y, value) is called for events:
 * 'fly', 'rock', 'pad', 'log', 'skip' (value = grade), 'plunk', 'end'.
 */
export function step(s, course, dt, emit) {
  if (!s.flying) return;
  s.t += dt;
  s.vy -= G * dt;
  s.vx += course.wind * 0.35 * dt;
  s.vx -= s.vx * 0.012 * dt;
  s.x += s.vx * dt;
  s.y += s.vy * dt;

  const items = course.items;
  while (s.scan < items.length && items[s.scan].x + items[s.scan].w < s.x - 2) s.scan++;
  for (let i = s.scan; i < items.length; i++) {
    const it = items[i];
    if (it.x - it.w > s.x + 2) break;
    if (it.type === 'fly') {
      if (!it.taken) {
        const dx = it.x - s.x, dy = it.h - s.y;
        if (dx * dx + dy * dy < 0.36) {
          it.taken = true;
          s.flies++;
          s.bonus += 25;
          s.vx += 0.6;
          if (emit) emit('fly', it.x, it.h, s.flies);
        }
      }
    } else if (it.type === 'rock') {
      const half = it.w / 2 + STONE_R;
      if (s.x > it.x - half && s.x < it.x + half && s.y - STONE_R < it.h) {
        s.x = it.x - half;
        if (emit) emit('rock', s.x, s.y, 0);
        end(s, 'rock', emit);
        return;
      }
    }
  }

  const h = waveHeight(course, s.x, s.t);
  if (s.vy < 0 && s.y - STONE_R <= h) {
    // what is on the surface here?
    for (let i = s.scan; i < items.length; i++) {
      const it = items[i];
      if (it.x - it.w > s.x + 1) break;
      if ((it.type === 'pad' || it.type === 'log') && Math.abs(s.x - it.x) < it.w / 2) {
        if (it.type === 'pad') {
          s.y = h + STONE_R;
          if (emit) emit('pad', s.x, s.y, 0);
          end(s, 'pad', emit);
          return;
        }
        s.y = h + it.h + STONE_R;
        s.vy = Math.max(-s.vy * 0.9, 4.2);
        s.vx = s.vx * 1.03 + 0.5;
        s.skips++;
        s.bonus += 15;
        s.lastTap = -99;
        if (emit) emit('log', s.x, s.y, 0);
        return;
      }
    }
    if (-s.vy > s.vx * 1.1) {
      s.y = h;
      if (emit) emit('plunk', s.x, s.y, 0);
      end(s, 'plunk', emit);
      return;
    }
    const grade = gradeTap(s.t - s.lastTap);
    s.lastTap = -99;
    s.vx *= KEEP[grade];
    s.vy = Math.max(-s.vy * REST[grade], s.vx * LIFT[grade]);
    s.y = h + STONE_R;
    s.skips++;
    if (grade === GRADE_PERFECT) { s.combo++; s.perfects++; } else s.combo = 0;
    if (s.combo > s.maxCombo) s.maxCombo = s.combo;
    s.bonus += POINTS[grade] * (1 + s.combo);
    if (emit) emit('skip', s.x, s.y, grade);
    if (s.vx < MIN_SKIP_VX) {
      end(s, 'sink', emit);
    }
  }
  if (s.x > COURSE_LEN) end(s, 'shore', emit);
}

export function throwScore(s) {
  return Math.max(0, Math.floor(s.x)) + s.bonus;
}

/** Simulate a whole throw with a tap policy; handy for tests and balancing. */
export function simulate(course, power, tapLead, maxT = 120) {
  const s = createStone();
  launch(s, power);
  const dt = 1 / 120;
  let tapped = false;
  while (s.flying && s.t < maxT) {
    if (tapLead >= 0 && !tapped && s.vy < 0) {
      const tc = timeToContact(s, waveHeight(course, s.x, s.t));
      if (tc <= tapLead) { tap(s); tapped = true; }
    }
    const before = s.skips;
    step(s, course, dt, null);
    if (s.skips !== before) tapped = false;
  }
  return s;
}
