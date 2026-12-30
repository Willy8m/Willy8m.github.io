// Rune Rain — pure game logic (no DOM). World units: height 100, width variable.
import { wordsByLength } from './words.js';

export const MAX_WORDS = 16;
export const GROUND = 92;          // y where runes hit the wall
export const FONT = 4.4;           // world units per glyph height
export const CHAR_W = FONT * 0.62; // approx glyph advance

const BY_LEN = wordsByLength();
const LENGTHS = Object.keys(BY_LEN).map(Number).sort((a, b) => a - b);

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

export function levelFor(cleared) { return 1 + Math.floor(cleared / 8); }
export function fallSpeed(level) { return 5.5 + Math.min(level - 1, 14) * 0.85; }
export function spawnInterval(level) { return Math.max(0.85, 2.8 - (level - 1) * 0.17); }
/** Allowed word length range for a level. */
export function lengthRange(level) {
  const lo = Math.min(3 + Math.floor((level - 1) / 3), 6);
  const hi = Math.min(4 + Math.floor((level - 1) / 1.5), 13);
  return [lo, Math.max(lo, hi)];
}
export function wordScore(len, combo, kind) {
  const mult = 1 + Math.min(combo, 20) * 0.1;
  const k = kind === 'gold' ? 3 : 1;
  return Math.round(len * 10 * mult * k);
}

function makeSlot() {
  return { active: false, text: '', x: 0, y: 0, w: 0, progress: 0, kind: 'plain', age: 0, id: 0 };
}

export function createGame(seed = Date.now(), width = 100) {
  const words = [];
  for (let i = 0; i < MAX_WORDS; i++) words.push(makeSlot());
  return {
    rng: mulberry32(seed), width, words, target: -1,
    score: 0, combo: 0, bestCombo: 0, lives: 3, cleared: 0, level: 1,
    time: 0, spawnTimer: 0.6, frost: 0, nextId: 1,
    keys: 0, hits: 0, over: false,
    events: [], // reused each step / key: {type, ...}
  };
}

export function setWidth(g, width) {
  g.width = width;
  for (const w of g.words) if (w.active && w.x + w.w > width - 1) w.x = Math.max(1, width - 1 - w.w);
}

function usedInitials(g) {
  let s = '';
  for (const w of g.words) if (w.active) s += w.text[0];
  return s;
}

/** Choose a word for the level, preferring an initial not already on screen. */
export function pickWord(g) {
  const [lo, hi] = lengthRange(g.level);
  const used = usedInitials(g);
  let fallback = null;
  for (let tries = 0; tries < 24; tries++) {
    let len = lo + Math.floor(g.rng() * (hi - lo + 1));
    // snap to an existing length bucket
    let best = LENGTHS[0];
    for (const L of LENGTHS) if (Math.abs(L - len) < Math.abs(best - len)) best = L;
    const list = BY_LEN[best];
    const word = list[Math.floor(g.rng() * list.length)];
    let onScreen = false;
    for (const w of g.words) if (w.active && w.text === word) onScreen = true;
    if (onScreen) continue;
    if (!used.includes(word[0])) return word;
    if (!fallback) fallback = word;
  }
  return fallback || 'rune';
}

export function spawn(g, forcedText, forcedKind) {
  let slot = -1;
  for (let i = 0; i < g.words.length; i++) if (!g.words[i].active) { slot = i; break; }
  if (slot < 0) return -1;
  const w = g.words[slot];
  w.text = forcedText || pickWord(g);
  w.w = w.text.length * CHAR_W + 2;
  const span = Math.max(0, g.width - 2 - w.w);
  w.x = 1 + g.rng() * span;
  w.y = -FONT;
  w.progress = 0; w.age = 0; w.id = g.nextId++;
  const r = g.rng();
  w.kind = forcedKind || (g.level >= 3 && r < 0.035 ? 'nova' : r < 0.09 ? 'gold' : r < 0.14 ? 'frost' : 'plain');
  w.active = true;
  return slot;
}

function emit(g, type, a = 0, b = 0, c = 0) {
  g.events.push({ type, a, b, c });
}

function complete(g, i) {
  const w = g.words[i];
  g.combo++;
  if (g.combo > g.bestCombo) g.bestCombo = g.combo;
  const pts = wordScore(w.text.length, g.combo, w.kind);
  g.score += pts;
  g.cleared++;
  const before = g.level;
  g.level = levelFor(g.cleared);
  emit(g, 'clear', i, pts, w.kind === 'nova' ? 2 : w.kind === 'gold' ? 1 : w.kind === 'frost' ? 3 : 0);
  w.active = false;
  g.target = -1;
  if (w.kind === 'frost') g.frost = 4;
  if (w.kind === 'nova') {
    for (let j = 0; j < g.words.length; j++) {
      const o = g.words[j];
      if (!o.active) continue;
      const p = Math.round(o.text.length * 5);
      g.score += p; g.cleared++;
      emit(g, 'shatter', j, p);
      o.active = false;
    }
    g.level = levelFor(g.cleared);
  }
  if (g.level > before) emit(g, 'level', g.level);
}

/** Handle one typed letter. Returns 'hit' | 'lock' | 'clear' | 'miss'. Clears g.events first. */
export function typeKey(g, ch) {
  g.events.length = 0;
  if (g.over) return 'miss';
  ch = ch.toLowerCase();
  g.keys++;
  if (g.target >= 0 && g.words[g.target].active) {
    const w = g.words[g.target];
    if (w.text[w.progress] === ch) {
      w.progress++; g.hits++;
      emit(g, 'hit', g.target, w.progress);
      if (w.progress >= w.text.length) { complete(g, g.target); return 'clear'; }
      return 'hit';
    }
    g.combo = 0;
    emit(g, 'miss', g.target);
    return 'miss';
  }
  // find the lowest rune starting with ch
  let best = -1;
  for (let i = 0; i < g.words.length; i++) {
    const w = g.words[i];
    if (w.active && w.text[0] === ch && (best < 0 || w.y > g.words[best].y)) best = i;
  }
  if (best < 0) { g.combo = 0; emit(g, 'miss', -1); return 'miss'; }
  g.target = best; g.hits++;
  const w = g.words[best];
  w.progress = 1;
  emit(g, 'hit', best, 1);
  if (w.text.length === 1) { complete(g, best); return 'clear'; }
  return 'lock';
}

/** Drop the current lock (progress is lost). */
export function release(g) {
  if (g.target >= 0) { g.words[g.target].progress = 0; g.target = -1; }
}

/** Advance the simulation. Clears g.events first. */
export function step(g, dt) {
  g.events.length = 0;
  if (g.over) return;
  g.time += dt;
  if (g.frost > 0) g.frost = Math.max(0, g.frost - dt);
  const slow = g.frost > 0 ? 0.35 : 1;
  g.spawnTimer -= dt * slow;
  if (g.spawnTimer <= 0) {
    spawn(g);
    g.spawnTimer += spawnInterval(g.level) * (0.8 + g.rng() * 0.4);
  }
  const v = fallSpeed(g.level) * slow;
  for (let i = 0; i < g.words.length; i++) {
    const w = g.words[i];
    if (!w.active) continue;
    w.age += dt;
    w.y += v * (w.kind === 'gold' ? 1.25 : 1) * dt;
    if (w.y >= GROUND) {
      w.active = false;
      if (g.target === i) g.target = -1;
      g.combo = 0;
      g.lives--;
      emit(g, 'breach', i, w.x + w.w / 2);
      if (g.lives <= 0) { g.over = true; emit(g, 'over'); return; }
    }
  }
}

export function accuracy(g) { return g.keys ? g.hits / g.keys : 1; }

/** Which letters are useful right now (for the touch keyboard hint). */
export function hintLetters(g) {
  if (g.target >= 0 && g.words[g.target].active) {
    const w = g.words[g.target];
    return w.text[w.progress] || '';
  }
  return usedInitials(g);
}
