// Clatter Trail — pure game logic (no DOM). Units: 1 = one domino height.

export const CFG = {
  minGap: 0.3,        // closer than this and the new tile jams the falling one
  maxGap: 1.0,        // farther than this and the falling tile can't reach
  perfectLo: 0.55,
  perfectHi: 0.78,
  sweepLo: 0.12,      // marker sweep range (gap ahead of the last tile)
  sweepHi: 1.28,
  lives: 3,
  step: 0.05,         // path sample spacing
  gemRadius: 0.32,
  startTiles: 3,
};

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

/* ---------- path ---------- */

export function createPath(seed) {
  const p = {
    rng: mulberry32(seed),
    xs: [0], ys: [0], as: [0],
    len: 0,
    heading: -Math.PI / 2,
    curv: 0,
    targetCurv: 0,
    segLeft: 3,
  };
  p.as[0] = p.heading;
  return p;
}

/** Grow the path until it covers distance `toS`. */
export function extendPath(p, toS) {
  const st = CFG.step;
  while (p.len < toS) {
    if (p.segLeft <= 0) {
      // pick a new gentle bend; straight stretches now and then
      const r = p.rng();
      p.targetCurv = r < 0.25 ? 0 : (p.rng() * 2 - 1) * 0.9;
      p.segLeft = 2 + p.rng() * 4;
    }
    p.curv += (p.targetCurv - p.curv) * 0.04;
    p.heading += p.curv * st;
    const n = p.xs.length - 1;
    p.xs.push(p.xs[n] + Math.cos(p.heading) * st);
    p.ys.push(p.ys[n] + Math.sin(p.heading) * st);
    p.as.push(p.heading);
    p.len += st;
    p.segLeft -= st;
  }
}

/** Write position/angle at distance s into `out` (no allocation). */
export function pathAt(p, s, out) {
  const st = CFG.step;
  let f = s / st;
  if (f < 0) f = 0;
  const max = p.xs.length - 1;
  if (f >= max) f = max - 1e-6;
  const i = f | 0;
  const t = f - i;
  out.x = p.xs[i] + (p.xs[i + 1] - p.xs[i]) * t;
  out.y = p.ys[i] + (p.ys[i + 1] - p.ys[i]) * t;
  out.a = p.as[i] + (p.as[i + 1] - p.as[i]) * t;
  return out;
}

/* ---------- game ---------- */

export function sweepSpeed(placed) {
  return Math.min(1.45, 0.5 + placed * 0.012); // marker cycles per second
}

export function fallDuration(toppled, lead = 0) {
  // the chain gathers speed over time, and surges when you build a long lead
  const base = Math.max(0.16, 0.5 - toppled * 0.004);
  return base / (1 + 0.12 * Math.max(0, lead - 3));
}

/** Triangle wave 0→1→0 over one phase unit. */
export function tri(phase) {
  const f = phase - Math.floor(phase);
  return f < 0.5 ? f * 2 : 2 - f * 2;
}

export function markerGap(phase) {
  return CFG.sweepLo + (CFG.sweepHi - CFG.sweepLo) * tri(phase);
}

export function createGame(seed = 1) {
  const g = {
    seed,
    rng: mulberry32(seed ^ 0x9e3779b9),
    path: createPath(seed),
    tiles: [],        // {s, p (fall progress 0..1), perfect}
    gems: [],         // {s, taken}
    cracks: [],       // {s0, s1}
    nextFeatureS: 5,
    wave: 0,          // index of tile currently falling
    started: false,
    over: false,
    overReason: '',
    phase: 0,
    lives: CFG.lives,
    score: 0,
    combo: 0,
    bestCombo: 0,
    placed: 0,
    toppled: 0,
    time: 0,
    events: [],       // cleared by caller; small strings
  };
  for (let i = 0; i < CFG.startTiles; i++) g.tiles.push({ s: i * 0.65, p: 0, perfect: false });
  ensureAhead(g);
  return g;
}

export function lastTile(g) {
  return g.tiles[g.tiles.length - 1];
}

export function markerS(g) {
  return lastTile(g).s + markerGap(g.phase);
}

function ensureAhead(g) {
  const need = lastTile(g).s + 30;
  extendPath(g.path, need + 2);
  while (g.nextFeatureS < need) {
    const s = g.nextFeatureS;
    const r = g.rng();
    const progress = s / 12; // roughly tiles placed so far
    if (s > 9 && r < Math.min(0.55, 0.2 + progress * 0.01)) {
      const len = 0.3 + g.rng() * 0.2; // always bridgeable from any last-tile position
      g.cracks.push({ s0: s, s1: s + len });
      g.nextFeatureS = s + len + 2.5 + g.rng() * 4;
    } else {
      g.gems.push({ s: s + 0.3, taken: false });
      g.nextFeatureS = s + 2 + g.rng() * 4;
    }
  }
}

export function inCrack(g, s) {
  for (let i = g.cracks.length - 1; i >= 0; i--) {
    const c = g.cracks[i];
    if (s >= c.s0 - 0.06 && s <= c.s1 + 0.06) return true;
    if (c.s1 < s - 5) break;
  }
  return false;
}

/** Judge a gap without changing state. */
export function judge(g, gap) {
  const s = lastTile(g).s + gap;
  if (inCrack(g, s)) return 'crack';
  if (gap < CFG.minGap) return 'close';
  if (gap > CFG.maxGap) return 'far';
  if (gap >= CFG.perfectLo && gap <= CFG.perfectHi) return 'perfect';
  return 'good';
}

/** Player taps: place a tile at the marker. Returns the verdict string. */
export function place(g) {
  if (g.over) return 'over';
  const gap = markerGap(g.phase);
  const v = judge(g, gap);
  g.started = true;
  if (v === 'crack' || v === 'close' || v === 'far') {
    g.lives--;
    g.combo = 0;
    g.phase = 0;
    g.events.push('miss');
    if (g.lives <= 0) {
      g.over = true;
      g.overReason = v === 'crack' ? 'Your last tile fell into a crack.' : v === 'close' ? 'Too close — the tiles jammed.' : 'Too far — out of reach.';
    }
    return v;
  }
  const s = lastTile(g).s + gap;
  const perfect = v === 'perfect';
  g.tiles.push({ s, p: 0, perfect });
  g.placed++;
  if (perfect) {
    g.combo++;
    if (g.combo > g.bestCombo) g.bestCombo = g.combo;
    g.score += 2 + Math.floor(g.combo / 4);
  } else {
    g.combo = 0;
    g.score += 1;
  }
  for (let i = g.gems.length - 1; i >= 0; i--) {
    const gm = g.gems[i];
    if (gm.s < s - 3) break;
    if (!gm.taken && Math.abs(gm.s - s) <= CFG.gemRadius) {
      gm.taken = true;
      g.score += 5;
      g.events.push('gem');
    }
  }
  if (g.placed % 25 === 0 && g.lives < CFG.lives) {
    g.lives++;
    g.events.push('life');
  }
  g.phase = 0;
  ensureAhead(g);
  return v;
}

/** Advance the simulation by dt seconds. */
export function update(g, dt) {
  if (g.over) return;
  g.phase += dt * sweepSpeed(g.placed);
  if (!g.started) return;
  g.time += dt;
  const t = g.tiles[g.wave];
  t.p += dt / fallDuration(g.toppled, g.tiles.length - 1 - g.wave);
  if (t.p >= 1) {
    t.p = 1;
    g.toppled++;
    g.events.push('topple');
    if (g.wave + 1 < g.tiles.length) {
      g.wave++;
    } else {
      g.over = true;
      g.overReason = 'The chain caught up with you.';
      g.events.push('caught');
    }
  }
}

/** Tiles standing ahead of the falling one: the buffer the player has. */
export function buffer(g) {
  return g.tiles.length - 1 - g.wave;
}
