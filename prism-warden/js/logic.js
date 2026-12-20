// Prism Warden — pure game logic (no DOM). Safe to import from node tests.
//
// A four-colour ring guards a core. Pulses glide in along four spokes
// (0 = up, 1 = right, 2 = down, 3 = left). When a pulse reaches the ring,
// the segment facing its spoke must match its colour.

export const COLORS = 4;
export const DIRS = 4;
export const START_DIST = 1;      // normalised spawn distance from the centre
export const HIT_DIST = 0.22;     // ring radius (normalised)
export const MAX_LIVES = 3;
export const MAX_PULSES = 24;
export const MAX_EVENTS = 16;
export const HITS_PER_LEVEL = 12;
export const SPARK = 4;           // colour id of a white "spark" pulse (matches any segment)

// Events emitted by step() — reused objects, never reallocated.
export const EV_HIT = 1;
export const EV_MISS = 2;
export const EV_SPARK = 3;
export const EV_LEVEL = 4;
export const EV_OVER = 5;

/** Small deterministic PRNG (mulberry32). Returns [0,1). */
export function rand(state) {
  let t = (state.seed = (state.seed + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Colour of the ring segment facing direction `dir` for ring rotation `rot`. */
export function segmentColor(rot, dir) {
  return (((dir - rot) % DIRS) + DIRS) % DIRS;
}

/** Ring rotation needed so `color` faces `dir`. */
export function rotationFor(color, dir) {
  return (((dir - color) % DIRS) + DIRS) % DIRS;
}

/** Fewest single-step turns between two rotations (0..2). */
export function turnsBetween(a, b) {
  const d = (((a - b) % DIRS) + DIRS) % DIRS;
  return Math.min(d, DIRS - d);
}

/** Difficulty curve for a given level (1-based). */
export function speedFor(level) {
  // normalised distance per second
  return Math.min(0.34 + (level - 1) * 0.045, 0.95);
}
export function intervalFor(level) {
  return Math.max(1.25 - (level - 1) * 0.09, 0.36);
}
/** Minimum time between two arrivals needing `turns` ring turns. */
export function gapFor(level, turns) {
  const base = Math.max(0.42 - (level - 1) * 0.02, 0.2);
  const perTurn = Math.max(0.2 - (level - 1) * 0.01, 0.11);
  return base + turns * perTurn;
}

export function comboMultiplier(combo) {
  return 1 + Math.min(Math.floor(combo / 5), 7);
}

/** Local calendar date as YYYY-MM-DD (the daily challenge key). */
export function dateKey(d = new Date()) {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/** Deterministic 32-bit seed for a date key (FNV-1a): the same for everyone that day. */
export function dailySeed(key) {
  let h = 0x811c9dc5;
  const s = 'prism-warden:' + key;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h | 0;
}

export function createGame(seed = 1) {
  const pulses = [];
  for (let i = 0; i < MAX_PULSES; i++) {
    pulses.push({ active: false, dir: 0, color: 0, dist: 0, speed: 0, arrival: 0 });
  }
  const events = [];
  for (let i = 0; i < MAX_EVENTS; i++) events.push({ type: 0, dir: 0, color: 0, value: 0 });
  const g = {
    seed: seed | 0,
    rot: 0,
    time: 0,
    score: 0,
    combo: 0,
    bestCombo: 0,
    hits: 0,
    level: 1,
    lives: MAX_LIVES,
    over: false,
    nextSpawn: 0.8,
    lastArrival: -10,
    lastReq: 0,
    spawned: 0,
    pulses,
    events,
    eventCount: 0,
  };
  return g;
}

export function resetGame(g, seed) {
  g.seed = seed | 0;
  g.rot = 0; g.time = 0; g.score = 0; g.combo = 0; g.bestCombo = 0; g.hits = 0;
  g.level = 1; g.lives = MAX_LIVES; g.over = false;
  g.nextSpawn = 0.8; g.lastArrival = -10; g.lastReq = 0; g.spawned = 0; g.eventCount = 0;
  for (let i = 0; i < MAX_PULSES; i++) g.pulses[i].active = false;
}

/** Turn the ring one step: +1 clockwise, -1 counter-clockwise. */
export function rotate(g, delta) {
  if (g.over) return;
  g.rot = (((g.rot + delta) % DIRS) + DIRS) % DIRS;
}

function emit(g, type, dir, color, value) {
  if (g.eventCount >= MAX_EVENTS) return;
  const e = g.events[g.eventCount++];
  e.type = type; e.dir = dir; e.color = color; e.value = value;
}

function freePulse(g) {
  for (let i = 0; i < MAX_PULSES; i++) if (!g.pulses[i].active) return g.pulses[i];
  return null;
}

/** Try to spawn one pulse at the current time, respecting the fairness gap. */
export function trySpawn(g) {
  const p = freePulse(g);
  if (!p) { g.nextSpawn = g.time + 0.1; return null; }
  const dir = Math.floor(rand(g) * DIRS);
  // Sparks: occasional white pulse, more likely when hurt.
  const sparkChance = g.spawned > 6 ? (g.lives < MAX_LIVES ? 0.07 : 0.03) : 0;
  // Always draw both numbers so the colour sequence for a seed stays the same
  // whatever happens with sparks (keeps the daily challenge comparable).
  const sparkRoll = rand(g);
  const colorRoll = rand(g);
  const color = sparkRoll < sparkChance ? SPARK : Math.floor(colorRoll * COLORS);
  const speed = speedFor(g.level);
  const travel = (START_DIST - HIT_DIST) / speed;
  const req = color === SPARK ? g.lastReq : rotationFor(color, dir);
  const turns = color === SPARK ? 0 : turnsBetween(req, g.lastReq);
  const minArrival = g.lastArrival + gapFor(g.level, turns);
  const arrival = g.time + travel;
  if (arrival < minArrival) {
    // too soon: launch it later instead, at the first fair moment
    g.nextSpawn = minArrival - travel;
    return null;
  }
  p.active = true; p.dir = dir; p.color = color; p.dist = START_DIST; p.speed = speed; p.arrival = arrival;
  g.lastArrival = arrival;
  g.lastReq = req;
  g.spawned++;
  g.nextSpawn = g.time + intervalFor(g.level) * (0.8 + rand(g) * 0.4);
  return p;
}

/** Resolve a pulse touching the ring. Returns true if caught. */
export function resolve(g, p) {
  p.active = false;
  if (p.color === SPARK) {
    if (g.lives < MAX_LIVES) g.lives++;
    const pts = 50 * comboMultiplier(g.combo);
    g.score += pts;
    emit(g, EV_SPARK, p.dir, p.color, pts);
    return true;
  }
  if (segmentColor(g.rot, p.dir) === p.color) {
    g.combo++;
    if (g.combo > g.bestCombo) g.bestCombo = g.combo;
    const pts = 10 * comboMultiplier(g.combo);
    g.score += pts;
    g.hits++;
    emit(g, EV_HIT, p.dir, p.color, pts);
    if (g.hits % HITS_PER_LEVEL === 0) {
      g.level++;
      emit(g, EV_LEVEL, 0, 0, g.level);
    }
    return true;
  }
  g.combo = 0;
  g.lives--;
  emit(g, EV_MISS, p.dir, p.color, g.lives);
  if (g.lives <= 0) {
    g.over = true;
    emit(g, EV_OVER, 0, 0, g.score);
  }
  return false;
}

/** Advance the simulation by dt seconds. Events land in g.events[0..eventCount). */
export function step(g, dt) {
  g.eventCount = 0;
  if (g.over) return;
  g.time += dt;
  for (let i = 0; i < MAX_PULSES; i++) {
    const p = g.pulses[i];
    if (!p.active) continue;
    p.dist -= p.speed * dt;
    if (p.dist <= HIT_DIST) {
      resolve(g, p);
      if (g.over) return;
    }
  }
  if (g.time >= g.nextSpawn) trySpawn(g);
}
