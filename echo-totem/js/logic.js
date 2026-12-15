// Echo Totem — pure game logic (no DOM, no audio). Tested in tests/logic.test.mjs.

export const SLOTS = 16;          // sixteenth-note slots per bar
export const BEATS_PER_BAR = 4;
export const MAX_LIVES = 3;
export const HEAL_EVERY = 5;      // clean rounds in a row to regain a heart
export const WINDOWS = { perfect: 0.045, good: 0.09, ok: 0.14 }; // seconds
export const POINTS = { perfect: 100, good: 60, ok: 30 };

/** Small deterministic PRNG. */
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

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** Difficulty settings for a 1-based round number. */
export function roundConfig(round) {
  const r = Math.max(1, round | 0);
  return {
    bpm: Math.min(84 + (r - 1) * 3, 156),
    pads: r >= 4 ? 2 : 1,
    noteCount: Math.min(8, 2 + Math.floor((r - 1) / 2)),
    // 4 = quarter notes only, 2 = eighths, 1 = sixteenths allowed
    step: r <= 2 ? 4 : r <= 6 ? 2 : 1,
    oddChance: r <= 6 ? 0 : r <= 10 ? 0.25 : 0.45,
    ghost: r <= 5 ? 1 : clamp(1 - (r - 5) / 7, 0, 1),
  };
}

export function patternKey(pattern) {
  return pattern.map((n) => n.slot + ':' + n.pad).join(',');
}

/** Build a call pattern: sorted [{slot, pad}] with distinct slots. */
export function generatePattern(round, rng, prevKey = '') {
  const cfg = roundConfig(round);
  let best = null;
  for (let attempt = 0; attempt < 12; attempt++) {
    const candidates = [];
    for (let s = 0; s < SLOTS; s += cfg.step) {
      if (cfg.step === 1 && s % 2 === 1 && rng() > cfg.oddChance) continue;
      candidates.push(s);
    }
    const chosen = new Set();
    if (round <= 3) chosen.add(0); // anchor early patterns on the downbeat
    while (chosen.size < Math.min(cfg.noteCount, candidates.length)) {
      chosen.add(candidates[Math.floor(rng() * candidates.length)]);
    }
    const slots = [...chosen].sort((a, b) => a - b);
    const pattern = slots.map((slot) => ({ slot, pad: cfg.pads === 2 && rng() < 0.5 ? 1 : 0 }));
    if (cfg.pads === 2 && pattern.length >= 2) {
      const highs = pattern.filter((n) => n.pad === 1).length;
      if (highs === 0) pattern[pattern.length - 1].pad = 1;
      else if (highs === pattern.length) pattern[0].pad = 0;
    }
    best = pattern;
    if (patternKey(pattern) !== prevKey) break;
  }
  return best;
}

/** Seconds per sixteenth slot. */
export function slotDuration(bpm) {
  return 60 / bpm / 4;
}

/** Round timing: call bar then echo bar, starting at t0. */
export function roundTimes(t0, bpm) {
  const bar = (60 / bpm) * BEATS_PER_BAR;
  return { callStart: t0, echoStart: t0 + bar, echoEnd: t0 + 2 * bar, bar };
}

export function gradeOffset(dt) {
  const a = Math.abs(dt);
  if (a <= WINDOWS.perfect) return 'perfect';
  if (a <= WINDOWS.good) return 'good';
  if (a <= WINDOWS.ok) return 'ok';
  return null;
}

/**
 * Match a tap against expected echo notes.
 * times[i]: expected time of note i, pads[i]: its pad, state[i]: 0 open, 1 hit, 2 missed.
 * Returns index of matched note or -1. Does not mutate.
 */
export function matchTap(times, pads, state, count, pad, t) {
  let bestI = -1;
  let bestD = Infinity;
  for (let i = 0; i < count; i++) {
    if (state[i] !== 0 || pads[i] !== pad) continue;
    const d = Math.abs(t - times[i]);
    if (d <= WINDOWS.ok && d < bestD) {
      bestD = d;
      bestI = i;
    }
  }
  return bestI;
}

export function multiplier(streak) {
  return 1 + Math.min(streak, 40) / 10;
}

export function createRun() {
  return {
    score: 0, streak: 0, bestStreak: 0, lives: MAX_LIVES, round: 1,
    cleanRun: 0, errors: 0, perfects: 0, hits: 0, notes: 0, over: false,
  };
}

/** Register a judged hit; returns points earned. */
export function applyHit(run, grade) {
  const pts = Math.round(POINTS[grade] * multiplier(run.streak));
  run.score += pts;
  run.streak++;
  run.hits++;
  run.notes++;
  if (grade === 'perfect') run.perfects++;
  if (run.streak > run.bestStreak) run.bestStreak = run.streak;
  return pts;
}

export function applyMiss(run) {
  run.streak = 0;
  run.errors++;
  run.notes++;
}

export function applyExtra(run) {
  run.streak = 0;
  run.errors++;
}

/** Close the current round. Returns {clean, healed, bonus, lostLife}. */
export function endRound(run) {
  const clean = run.errors === 0;
  let healed = false;
  let bonus = 0;
  if (clean) {
    run.cleanRun++;
    bonus = 50 * run.round;
    run.score += bonus;
    if (run.cleanRun % HEAL_EVERY === 0 && run.lives < MAX_LIVES) {
      run.lives++;
      healed = true;
    }
  } else {
    run.cleanRun = 0;
    run.lives--;
  }
  run.errors = 0;
  run.round++;
  if (run.lives <= 0) run.over = true;
  return { clean, healed, bonus, lostLife: !clean };
}

export function accuracy(run) {
  return run.notes ? run.hits / run.notes : 0;
}
