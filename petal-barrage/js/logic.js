// Petal Barrage — pure game logic (no DOM). Fixed-size pools, no per-frame allocation.
export const W = 600;
export const H = 800;
export const GROUND = 735;
export const BED_X = [80, 190, 300, 410, 520];
export const BED_HP = 3;
export const BED_REACH = 36;
export const MAX_SAP = 10;
export const SAP_REGEN = 1.15; // seconds per sap point
export const BASE_R = 60;
export const SPORE_R = 7;
export const GROW = 0.28, HOLD = 0.36, SHRINK = 0.36;
export const BLOOM_LIFE = GROW + HOLD + SHRINK;
export const INTERMISSION = 2.6;

export const KIND_SPORE = 0, KIND_SPLITTER = 1, KIND_MOTH = 2;

export const EV_PLANT = 1, EV_POP = 2, EV_HIT_BED = 3, EV_GROUND = 4, EV_SPLIT = 5,
  EV_WAVE_CLEAR = 6, EV_WITHER = 7, EV_GAMEOVER = 8, EV_NECTAR = 9, EV_NOSAP = 10,
  EV_WAVE_START = 11, EV_HEAL = 12;

const MAX_SPORES = 128, MAX_BLOOMS = 128, MAX_EVENTS = 256;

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

/** Difficulty for wave n (1-based). */
export function waveConfig(n) {
  return {
    count: 6 + 3 * n,
    speed: Math.min(150, 42 + 8 * n),
    interval: Math.max(0.32, 1.5 - 0.11 * n),
    splitChance: n >= 3 ? Math.min(0.32, (n - 2) * 0.06) : 0,
    mothChance: n >= 2 ? 0.08 : 0,
  };
}

/** Radius of a bloom given its age and max radius. */
export function bloomRadius(age, maxR) {
  if (age < 0 || age >= BLOOM_LIFE) return 0;
  if (age < GROW) { const k = age / GROW; return maxR * (1 - (1 - k) * (1 - k) * (1 - k)); }
  if (age < GROW + HOLD) return maxR;
  const k = (age - GROW - HOLD) / SHRINK;
  return maxR * (1 - k * k);
}

/** Radius of a chain bloom spawned at chain depth c (c >= 1). */
export function chainRadius(c) { return Math.max(28, BASE_R * Math.pow(0.86, c)); }

/** Points for a pop caused by a bloom at chain depth c (0 = planted). */
export function popScore(c) { return 10 * (c + 1); }

export function createGame(seed = 1) {
  const spores = [], blooms = [];
  for (let i = 0; i < MAX_SPORES; i++) spores.push({ active: false, kind: 0, x: 0, y: 0, vx: 0, vy: 0, splitY: 0, t: 0, baseY: 0 });
  for (let i = 0; i < MAX_BLOOMS; i++) blooms.push({ active: false, x: 0, y: 0, r: 0, maxR: 0, age: 0, chain: 0, seed: 0 });
  const g = {
    rng: mulberry32(seed), seed,
    t: 0, wave: 0, state: 'intermission', interTimer: 0.9,
    toSpawn: 0, spawnTimer: 0, cfg: waveConfig(1),
    score: 0, sap: MAX_SAP, sapTimer: 0,
    beds: BED_X.map(() => BED_HP),
    spores, blooms,
    popped: 0, bestChain: 0, planted: 0,
    events: { n: 0, type: new Int16Array(MAX_EVENTS), x: new Float32Array(MAX_EVENTS), y: new Float32Array(MAX_EVENTS), v: new Float32Array(MAX_EVENTS) },
  };
  return g;
}

function emit(g, type, x, y, v) {
  const e = g.events;
  if (e.n >= MAX_EVENTS) return;
  e.type[e.n] = type; e.x[e.n] = x; e.y[e.n] = y; e.v[e.n] = v; e.n++;
}

export function clearEvents(g) { g.events.n = 0; }

export function livingBeds(g) { let n = 0; for (let i = 0; i < g.beds.length; i++) if (g.beds[i] > 0) n++; return n; }

function spawnBloom(g, x, y, maxR, chain) {
  for (let i = 0; i < MAX_BLOOMS; i++) {
    const b = g.blooms[i];
    if (!b.active) {
      b.active = true; b.x = x; b.y = y; b.r = 0; b.maxR = maxR; b.age = 0; b.chain = chain; b.seed = g.rng() * 6.283;
      return b;
    }
  }
  return null;
}

function freeSpore(g) {
  for (let i = 0; i < MAX_SPORES; i++) if (!g.spores[i].active) return g.spores[i];
  return null;
}

function pickTargetX(g) {
  if (g.rng() < 0.72) {
    const alive = livingBeds(g);
    if (alive > 0) {
      let k = Math.floor(g.rng() * alive);
      for (let i = 0; i < g.beds.length; i++) if (g.beds[i] > 0 && k-- === 0) return BED_X[i];
    }
  }
  return 20 + g.rng() * (W - 40);
}

function aim(s, tx, speed) {
  const dx = tx - s.x, dy = GROUND - s.y;
  const d = Math.hypot(dx, dy) || 1;
  s.vx = dx / d * speed; s.vy = dy / d * speed;
}

export function spawnSpore(g, kind, x, y) {
  const s = freeSpore(g);
  if (!s) return null;
  s.active = true; s.kind = kind; s.t = 0;
  if (kind === KIND_MOTH) {
    const left = g.rng() < 0.5;
    s.x = left ? -30 : W + 30; s.baseY = 110 + g.rng() * 200; s.y = s.baseY;
    s.vx = (left ? 1 : -1) * (85 + g.rng() * 30); s.vy = 0;
    return s;
  }
  s.x = x; s.y = y;
  s.splitY = 220 + g.rng() * 220;
  aim(s, pickTargetX(g), g.cfg.speed * (kind === KIND_SPLITTER ? 0.85 : 0.9 + g.rng() * 0.25));
  return s;
}

function startWave(g) {
  g.wave++;
  g.cfg = waveConfig(g.wave);
  g.toSpawn = g.cfg.count;
  g.spawnTimer = 0.4;
  g.state = 'wave';
  emit(g, EV_WAVE_START, W / 2, H / 2, g.wave);
}

/** Player taps at world (x, y). Returns true if a bloom was planted. */
export function plant(g, x, y) {
  if (g.state === 'over') return false;
  if (g.sap < 1) { emit(g, EV_NOSAP, x, y, 0); return false; }
  if (y > GROUND - 8) y = GROUND - 8;
  if (y < 0) y = 0;
  if (x < 0) x = 0; else if (x > W) x = W;
  if (!spawnBloom(g, x, y, BASE_R, 0)) return false;
  g.sap -= 1; g.planted++;
  emit(g, EV_PLANT, x, y, 0);
  return true;
}

function activeThreats(g) {
  let n = 0;
  for (let i = 0; i < MAX_SPORES; i++) { const s = g.spores[i]; if (s.active && s.kind !== KIND_MOTH) n++; }
  return n;
}

export function step(g, dt) {
  if (g.state === 'over') { updateBlooms(g, dt); return; }
  g.t += dt;
  // sap regen
  if (g.sap < MAX_SAP) {
    g.sapTimer += dt;
    while (g.sapTimer >= SAP_REGEN && g.sap < MAX_SAP) { g.sapTimer -= SAP_REGEN; g.sap = Math.min(MAX_SAP, g.sap + 1); }
  } else g.sapTimer = 0;

  if (g.state === 'intermission') {
    g.interTimer -= dt;
    if (g.interTimer <= 0) startWave(g);
  } else if (g.state === 'wave') {
    if (g.toSpawn > 0) {
      g.spawnTimer -= dt;
      if (g.spawnTimer <= 0) {
        g.spawnTimer += g.cfg.interval * (0.6 + g.rng() * 0.8);
        g.toSpawn--;
        const kind = g.rng() < g.cfg.splitChance ? KIND_SPLITTER : KIND_SPORE;
        spawnSpore(g, kind, 20 + g.rng() * (W - 40), -15);
        if (g.rng() < g.cfg.mothChance) spawnSpore(g, KIND_MOTH, 0, 0);
      }
    }
  }

  // move spores
  for (let i = 0; i < MAX_SPORES; i++) {
    const s = g.spores[i];
    if (!s.active) continue;
    s.t += dt;
    if (s.kind === KIND_MOTH) {
      s.x += s.vx * dt;
      s.y = s.baseY + Math.sin(s.t * 3.1) * 26;
      if (s.x < -60 || s.x > W + 60) s.active = false;
      continue;
    }
    s.x += s.vx * dt; s.y += s.vy * dt;
    if (s.kind === KIND_SPLITTER && s.y >= s.splitY) {
      s.active = false;
      emit(g, EV_SPLIT, s.x, s.y, 0);
      for (let k = 0; k < 3; k++) {
        const c = spawnSpore(g, KIND_SPORE, s.x, s.y);
        if (c) c.splitY = H * 2;
      }
      continue;
    }
    if (s.y >= GROUND - 4) {
      s.active = false;
      let hit = -1;
      for (let b = 0; b < BED_X.length; b++) if (g.beds[b] > 0 && Math.abs(BED_X[b] - s.x) <= BED_REACH) { hit = b; break; }
      if (hit >= 0) {
        g.beds[hit]--;
        emit(g, EV_HIT_BED, BED_X[hit], GROUND, hit);
        if (g.beds[hit] === 0) emit(g, EV_WITHER, BED_X[hit], GROUND, hit);
        if (livingBeds(g) === 0) { g.state = 'over'; emit(g, EV_GAMEOVER, W / 2, H / 2, g.score); return; }
      } else emit(g, EV_GROUND, s.x, GROUND, 0);
    }
  }

  updateBlooms(g, dt);

  // collisions: blooms pop spores
  for (let j = 0; j < MAX_BLOOMS; j++) {
    const b = g.blooms[j];
    if (!b.active || b.r < 3) continue;
    for (let i = 0; i < MAX_SPORES; i++) {
      const s = g.spores[i];
      if (!s.active) continue;
      const dx = s.x - b.x, dy = s.y - b.y, rr = b.r + SPORE_R + (s.kind === KIND_MOTH ? 6 : 0);
      if (dx * dx + dy * dy > rr * rr) continue;
      s.active = false;
      const c = b.chain + 1;
      if (s.kind === KIND_MOTH) {
        g.sap = MAX_SAP; g.score += 50;
        emit(g, EV_NECTAR, s.x, s.y, 50);
        continue;
      }
      const pts = popScore(b.chain) * (s.kind === KIND_SPLITTER ? 2 : 1);
      g.score += pts; g.popped++;
      if (c > g.bestChain) g.bestChain = c;
      if (c >= 3) g.sap = Math.min(MAX_SAP, g.sap + 0.5);
      emit(g, EV_POP, s.x, s.y, c);
      spawnBloom(g, s.x, s.y, chainRadius(c), c);
    }
  }

  if (g.state === 'wave' && g.toSpawn === 0 && activeThreats(g) === 0) endWave(g);
}

function updateBlooms(g, dt) {
  for (let j = 0; j < MAX_BLOOMS; j++) {
    const b = g.blooms[j];
    if (!b.active) continue;
    b.age += dt;
    if (b.age >= BLOOM_LIFE) { b.active = false; b.r = 0; continue; }
    b.r = bloomRadius(b.age, b.maxR);
  }
}

function endWave(g) {
  let bonus = 0;
  for (let i = 0; i < g.beds.length; i++) bonus += g.beds[i] * 25;
  g.score += bonus;
  emit(g, EV_WAVE_CLEAR, W / 2, H / 2, bonus);
  // heal the weakest living, damaged bed; every 3rd wave revive a withered one
  let weakest = -1;
  for (let i = 0; i < g.beds.length; i++) if (g.beds[i] > 0 && g.beds[i] < BED_HP && (weakest < 0 || g.beds[i] < g.beds[weakest])) weakest = i;
  if (weakest >= 0) { g.beds[weakest]++; emit(g, EV_HEAL, BED_X[weakest], GROUND, weakest); }
  if (g.wave % 3 === 0) {
    for (let i = 0; i < g.beds.length; i++) if (g.beds[i] === 0) { g.beds[i] = 1; emit(g, EV_HEAL, BED_X[i], GROUND, i); break; }
  }
  g.sap = MAX_SAP; g.sapTimer = 0;
  g.state = 'intermission';
  g.interTimer = INTERMISSION;
}
