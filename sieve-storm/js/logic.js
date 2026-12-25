// Sieve Storm — pure game logic (no DOM). Playfield is a fixed 360×640 logical space.
export const W = 360;
export const H = 640;
export const GROUND = 572;
export const R = 30;
export const LANES = 5;
export const PRIMES = [2, 3, 5, 7, 11];
export const MAX_STONES = 24;
export const MAX_EVENTS = 64;
export const MAX_LIVES = 3;
export const JOLT = 22;
export const PER_LEVEL = 8;
const WEIGHTS = [5, 4, 3, 2.2, 1.4];

export const EV = { SPAWN: 1, HIT: 2, SHATTER: 3, FIZZLE: 4, GROUND: 5, LEVEL: 6, OVER: 7, LIFE: 8 };

export function laneX(lane) { return (W / LANES) * (lane + 0.5); }
export function unlockedCount(level) { return level <= 1 ? 2 : level === 2 ? 3 : level < 6 ? 4 : 5; }
export function fallSpeed(level) { return Math.min(92, 24 + level * 5.5); }
export function spawnInterval(level) { return Math.max(0.8, 2.7 - level * 0.19); }
export function maxFactors(level) { return Math.min(6, 2 + Math.floor((level - 1) / 2)); }
export function minFactors(level) { return level >= 7 ? 3 : level >= 3 ? 2 : 1; }
export function multiplier(combo) { return Math.min(5, 1 + Math.floor(combo / 4)); }

export function rand(s) {
  let t = (s.seed = (s.seed + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function createGame(seed = 1) {
  const s = {
    seed: seed | 0, stones: [], events: [], evN: 0,
    score: 0, combo: 0, bestCombo: 0, lives: MAX_LIVES, level: 1, broken: 0,
    spawnTimer: 0.4, time: 0, over: false,
  };
  for (let i = 0; i < MAX_STONES; i++) s.stones.push({ active: false, id: 0, lane: 0, x: 0, y: 0, value: 1, orig: 1, factors: 0, pulse: 0, hitP: 0 });
  for (let i = 0; i < MAX_EVENTS; i++) s.events.push({ type: 0, x: 0, y: 0, a: 0, b: 0 });
  s.nextId = 1;
  return s;
}

function emit(s, type, x, y, a, b) {
  if (s.evN >= MAX_EVENTS) return;
  const e = s.events[s.evN++];
  e.type = type; e.x = x; e.y = y; e.a = a; e.b = b;
}

function pickPrime(s, n) {
  let total = 0;
  for (let i = 0; i < n; i++) total += WEIGHTS[i];
  let r = rand(s) * total;
  for (let i = 0; i < n; i++) { r -= WEIGHTS[i]; if (r < 0) return PRIMES[i]; }
  return PRIMES[n - 1];
}

/** Random value built from unlocked primes; returns [value, factorCount]. */
export function makeValue(s, level, out) {
  const n = unlockedCount(level);
  const lo = minFactors(level), hi = maxFactors(level);
  const want = lo + Math.floor(rand(s) * (hi - lo + 1));
  let v = 1, f = 0;
  for (let i = 0; i < want; i++) {
    const p = pickPrime(s, n);
    if (v * p > 2310) break;
    v *= p; f++;
  }
  if (f === 0) { v = PRIMES[Math.floor(rand(s) * n)]; f = 1; }
  out[0] = v; out[1] = f;
  return out;
}

export function factorCount(v) {
  let f = 0;
  for (let i = 0; i < PRIMES.length; i++) while (v % PRIMES[i] === 0) { v /= PRIMES[i]; f++; }
  return v === 1 ? f : -1;
}

const tmp = [0, 0];
const laneTop = new Float64Array(LANES);

/** Try to spawn a stone in a free lane; returns the stone or null. */
export function spawn(s) {
  for (let l = 0; l < LANES; l++) laneTop[l] = Infinity;
  let slot = null;
  for (let i = 0; i < MAX_STONES; i++) {
    const st = s.stones[i];
    if (st.active) { if (st.y < laneTop[st.lane]) laneTop[st.lane] = st.y; }
    else if (!slot) slot = st;
  }
  if (!slot) return null;
  let free = 0;
  for (let l = 0; l < LANES; l++) if (laneTop[l] > R * 2.4) free++;
  if (!free) return null;
  let k = Math.floor(rand(s) * free);
  let lane = 0;
  for (let l = 0; l < LANES; l++) if (laneTop[l] > R * 2.4) { if (k === 0) { lane = l; break; } k--; }
  makeValue(s, s.level, tmp);
  slot.active = true; slot.id = s.nextId++; slot.lane = lane;
  slot.x = laneX(lane); slot.y = -R; slot.value = tmp[0]; slot.orig = tmp[0]; slot.factors = tmp[1]; slot.pulse = 0;
  emit(s, EV.SPAWN, slot.x, slot.y, slot.value, 0);
  return slot;
}

function loseLife(s, st) {
  st.active = false;
  s.lives--; s.combo = 0;
  emit(s, EV.GROUND, st.x, GROUND, st.value, s.lives);
  if (s.lives <= 0 && !s.over) { s.over = true; emit(s, EV.OVER, 0, 0, s.score, s.level); }
}

/** Advance time by dt seconds. */
export function step(s, dt) {
  if (s.over) return;
  s.time += dt;
  s.spawnTimer -= dt;
  if (s.spawnTimer <= 0) {
    if (spawn(s)) s.spawnTimer += spawnInterval(s.level);
    else s.spawnTimer = 0.15;
  }
  const v = fallSpeed(s.level) * dt;
  for (let i = 0; i < MAX_STONES; i++) {
    const st = s.stones[i];
    if (!st.active) continue;
    st.y += v;
    if (st.pulse > 0) st.pulse = Math.max(0, st.pulse - dt * 4);
    if (st.y + R >= GROUND) { loseLife(s, st); if (s.over) return; }
  }
}

/** Strike every stone divisible by prime p. Returns number of stones hit (0 = fizzle, -1 = locked/invalid). */
export function strike(s, p) {
  if (s.over) return -1;
  const idx = PRIMES.indexOf(p);
  if (idx < 0 || idx >= unlockedCount(s.level)) return -1;
  let hits = 0, shatters = 0;
  const mult = multiplier(s.combo);
  for (let i = 0; i < MAX_STONES; i++) {
    const st = s.stones[i];
    if (!st.active || st.value % p !== 0) continue;
    st.value /= p; st.pulse = 1; st.hitP = p; hits++;
    s.score += p * mult;
    emit(s, EV.HIT, st.x, st.y, p, st.value);
    if (st.value === 1) {
      st.active = false; shatters++; s.broken++;
      const pts = 10 * st.factors * mult;
      s.score += pts;
      emit(s, EV.SHATTER, st.x, st.y, st.orig, pts);
    }
  }
  if (hits === 0) {
    s.combo = 0;
    emit(s, EV.FIZZLE, 0, 0, p, 0);
    for (let i = 0; i < MAX_STONES; i++) {
      const st = s.stones[i];
      if (!st.active) continue;
      st.y += JOLT;
      if (st.y + R >= GROUND) { loseLife(s, st); if (s.over) break; }
    }
    return 0;
  }
  s.combo++;
  if (s.combo > s.bestCombo) s.bestCombo = s.combo;
  if (shatters >= 2) s.score += 25 * (shatters - 1) * mult;
  const lvl = 1 + Math.floor(s.broken / PER_LEVEL);
  while (s.level < lvl) {
    s.level++;
    emit(s, EV.LEVEL, 0, 0, s.level, unlockedCount(s.level));
    if (s.level % 3 === 0 && s.lives < MAX_LIVES) { s.lives++; emit(s, EV.LIFE, 0, 0, s.lives, 0); }
  }
  return hits;
}

/** Lowest (most dangerous) stone's y, or -Infinity when the sky is clear. */
export function lowestY(s) {
  let y = -Infinity;
  for (let i = 0; i < MAX_STONES; i++) if (s.stones[i].active && s.stones[i].y > y) y = s.stones[i].y;
  return y;
}
