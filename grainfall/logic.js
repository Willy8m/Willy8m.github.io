// Grainfall — pure game logic (no DOM). Falling-sand grid, plank, jars, scoring.

export const EMPTY = 0;
export const WALL = 1;
export const PLANK = 2;
export const GRAIN0 = 3; // grain of colour c is stored as GRAIN0 + c
export const COLORS = 4;

export const W = 72;
export const H = 120;
export const JAR_H = 24;
export const PLANK_LEN = 34;
export const PLANK_Y = 46;
export const LEVEL_TIME = 22; // seconds per level
export const SUBSTEPS = 2;

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function difficulty(level) {
  const l = Math.max(1, level) - 1;
  return {
    flow: Math.min(74, 24 + 5 * l), // grains per second
    spoutSpeed: Math.min(44, 9 + 3.2 * l), // cells per second
    batch: Math.max(36, 150 - 12 * l), // grains per colour batch
    jars: level < 3 ? 2 : level < 6 ? 3 : 4,
    shuffle: level >= 4,
    pegs: level >= 5 ? Math.min(6, level - 3) : 0,
    wrongCost: Math.min(0.45, 0.28 + 0.02 * l),
  };
}

export function createWorld(w = W, h = H) {
  const n = w * h;
  const wd = {
    w, h,
    cells: new Uint8Array(n),
    shade: new Uint8Array(n),
    stamp: new Uint8Array(n),
    tick: 0,
    jarTop: h - JAR_H,
    plankDir: 1,
    plankCells: new Int32Array(PLANK_LEN * 2),
    plankCount: 0,
    pegCells: new Int32Array(64),
    pegCount: 0,
    entered: new Uint16Array(COLORS * w), // grains entering the jar zone per colour/column this step
    dispV: new Uint8Array(PLANK_LEN * 2),
    dispS: new Uint8Array(PLANK_LEN * 2),
    dispI: new Int32Array(PLANK_LEN * 2),
  };
  // outer walls and floor
  for (let y = 0; y < h; y++) { wd.cells[y * w] = WALL; wd.cells[y * w + w - 1] = WALL; }
  for (let x = 0; x < w; x++) wd.cells[(h - 1) * w + x] = WALL;
  return wd;
}

function moveGrain(wd, i, j, t) {
  const c = wd.cells;
  const v = c[i];
  c[j] = v; c[i] = EMPTY;
  wd.shade[j] = wd.shade[i];
  wd.stamp[j] = t;
  const w = wd.w;
  const yi = (i / w) | 0, yj = (j / w) | 0;
  if (yi < wd.jarTop && yj >= wd.jarTop) {
    wd.entered[(v - GRAIN0) * w + (j - yj * w)]++;
  }
}

/** One sand step over the whole grid. Deterministic. */
export function stepSand(wd) {
  const { w, h, cells, stamp } = wd;
  wd.tick = (wd.tick % 250) + 1;
  const t = wd.tick;
  const pd = wd.plankDir;
  for (let y = h - 2; y >= 0; y--) {
    const ltr = ((y + t) & 1) === 0;
    const row = y * w;
    for (let k = 0; k < w; k++) {
      const x = ltr ? k : w - 1 - k;
      const i = row + x;
      const v = cells[i];
      if (v < GRAIN0 || stamp[i] === t) continue;
      const j = i + w;
      const below = cells[j];
      if (below === EMPTY) { moveGrain(wd, i, j, t); continue; }
      const first = ((x + y + t) & 1) === 0 ? -1 : 1;
      let dx = first;
      if (x + dx > 0 && x + dx < w - 1 && cells[i + dx] === EMPTY && cells[j + dx] === EMPTY) { moveGrain(wd, i, j + dx, t); continue; }
      dx = -first;
      if (x + dx > 0 && x + dx < w - 1 && cells[i + dx] === EMPTY && cells[j + dx] === EMPTY) { moveGrain(wd, i, j + dx, t); continue; }
      if (below === PLANK) {
        const nx = x + pd;
        if (nx > 0 && nx < w - 1 && cells[i + pd] === EMPTY) moveGrain(wd, i, i + pd, t);
      }
    }
  }
}

export function emitGrain(wd, x, color, shade) {
  const i = wd.w + x; // row 1
  if (x <= 0 || x >= wd.w - 1 || wd.cells[i] !== EMPTY) return false;
  wd.cells[i] = GRAIN0 + color;
  wd.shade[i] = shade & 3;
  return true;
}

export function plankRow(i, len, dir) {
  return PLANK_Y + Math.round((i - (len - 1) / 2) * 0.5 * dir);
}

/** Rasterise the plank centred on column cx, sloping down toward dir (+1 = right). */
export function placePlank(wd, cx, dir) {
  const { w, cells } = wd;
  for (let k = 0; k < wd.plankCount; k++) {
    const idx = wd.plankCells[k];
    if (cells[idx] === PLANK) cells[idx] = EMPTY;
  }
  wd.plankCount = 0;
  wd.plankDir = dir;
  const len = PLANK_LEN;
  const x0 = Math.round(cx - (len - 1) / 2);
  let nd = 0;
  for (let i = 0; i < len; i++) {
    const x = x0 + i;
    if (x <= 0 || x >= w - 1) continue;
    const y = plankRow(i, len, dir);
    for (let dy = 0; dy < 2; dy++) {
      const idx = (y + dy) * w + x;
      const v = cells[idx];
      if (v >= GRAIN0) { wd.dispV[nd] = v; wd.dispS[nd] = wd.shade[idx]; wd.dispI[nd] = idx; nd++; }
      if (v !== WALL) { cells[idx] = PLANK; wd.plankCells[wd.plankCount++] = idx; }
    }
  }
  // push displaced grains upward to the nearest free cell
  for (let k = 0; k < nd; k++) {
    let idx = wd.dispI[k] - w;
    for (let n = 0; n < 12 && idx > w; n++, idx -= w) {
      if (cells[idx] === EMPTY) { cells[idx] = wd.dispV[k]; wd.shade[idx] = wd.dispS[k]; break; }
    }
  }
  return x0;
}

/** Jar boundary columns for a given jar count: returns array of [x0, x1] interiors. */
export function jarBounds(count, w = W) {
  const inner = w - 2;
  const walls = [0];
  for (let k = 1; k < count; k++) walls.push(1 + Math.round((k * inner) / count));
  walls.push(w - 1);
  const out = [];
  for (let k = 0; k < count; k++) out.push([walls[k] + 1, walls[k + 1] - 1]);
  return out;
}

/** Clear the jar zone, build walls, return the jars. Colours are assigned by caller order. */
export function layoutJars(wd, colors) {
  const { w, h, cells, jarTop } = wd;
  for (let y = jarTop; y < h - 1; y++) for (let x = 1; x < w - 1; x++) cells[y * w + x] = EMPTY;
  const bounds = jarBounds(colors.length, w);
  for (let k = 0; k < bounds.length - 1; k++) {
    const wx = bounds[k][1] + 1;
    for (let y = jarTop; y < h - 1; y++) cells[y * w + wx] = WALL;
  }
  return bounds.map((b, k) => ({ x0: b[0], x1: b[1], color: colors[k], good: 0, bad: 0 }));
}

export function placePegs(wd, count, rng) {
  const { w, cells } = wd;
  for (let k = 0; k < wd.pegCount; k++) cells[wd.pegCells[k]] = EMPTY;
  wd.pegCount = 0;
  const yMin = PLANK_Y + 16, yMax = wd.jarTop - 8;
  for (let p = 0; p < count; p++) {
    const cx = 5 + Math.floor(rng() * (w - 10));
    const cy = yMin + Math.floor(rng() * (yMax - yMin));
    // small diamond: 1 / 3 / 1
    const pts = [[0, -1], [-1, 0], [0, 0], [1, 0], [0, 1]];
    for (const [dx, dy] of pts) {
      const idx = (cy + dy) * w + cx + dx;
      if (cells[idx] === WALL || cells[idx] === PLANK) continue;
      cells[idx] = WALL;
      if (wd.pegCount < wd.pegCells.length) wd.pegCells[wd.pegCount++] = idx;
    }
  }
}

function shuffled(rng, arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
  return a;
}

export function createGame(seed = 1) {
  const rng = mulberry32(seed);
  const wd = createWorld();
  const g = {
    rng, wd, time: 0, level: 1, params: difficulty(1), score: 0, purity: 100,
    streak: 0, mult: 1, over: false,
    spoutX: W / 2, spoutTarget: W / 2, spoutWait: 0.6, emitAcc: 0,
    color: 0, nextColor: 1, batchLeft: 0,
    plankX: W / 2, plankDir: 1, plankDrawnX: -999, plankDrawnDir: 0,
    jars: [], colJar: new Int8Array(W), layoutVersion: 0,
    ev: { good: 0, bad: 0, badX: 0, seals: [], levelUp: false, flipped: false, relayout: false },
    sealsTotal: 0,
  };
  setupJars(g, difficulty(1).jars);
  g.color = g.jars[0].color;
  g.nextColor = g.jars[1].color;
  g.batchLeft = g.params.batch;
  syncPlank(g);
  return g;
}

function setupJars(g, count) {
  const colors = shuffled(g.rng, [0, 1, 2, 3]).slice(0, count);
  g.jars = layoutJars(g.wd, colors);
  g.colJar.fill(-1);
  g.jars.forEach((j, k) => { for (let x = j.x0; x <= j.x1; x++) g.colJar[x] = k; });
  g.layoutVersion++;
}

function pickNextColor(g) {
  const n = g.jars.length;
  let c = g.jars[Math.floor(g.rng() * n)].color;
  for (let tries = 0; tries < 6 && c === g.color; tries++) c = g.jars[Math.floor(g.rng() * n)].color;
  return c;
}

function syncPlank(g) {
  const rx = Math.round(g.plankX);
  if (rx !== g.plankDrawnX || g.plankDir !== g.plankDrawnDir) {
    placePlank(g.wd, rx, g.plankDir);
    g.plankDrawnX = rx; g.plankDrawnDir = g.plankDir;
  }
}

export const PLANK_MIN = (PLANK_LEN - 1) / 2 + 1;
export const PLANK_MAX = W - 2 - (PLANK_LEN - 1) / 2;

function sealJar(g, k, auto) {
  const j = g.jars[k];
  const total = j.good + j.bad;
  const purity = total > 0 ? j.good / total : 0;
  const bonus = total > 0 ? Math.round(30 * g.level * purity * purity) : 0;
  g.score += bonus;
  g.ev.seals.push({ jar: k, x0: j.x0, x1: j.x1, color: j.color, bonus, purity, auto });
  const { w, h, cells, jarTop } = g.wd;
  for (let y = jarTop; y < h - 1; y++) for (let x = j.x0; x <= j.x1; x++) cells[y * w + x] = EMPTY;
  j.good = 0; j.bad = 0;
  if (!auto) {
    g.sealsTotal++;
    if (g.params.shuffle && g.jars.length > 1) {
      let o = Math.floor(g.rng() * (g.jars.length - 1));
      if (o >= k) o++;
      const t = g.jars[o].color; g.jars[o].color = j.color; j.color = t;
    }
  }
}

/**
 * Advance the game by dt seconds.
 * input: { move: -1..1, targetX: number|NaN, flip: boolean }
 */
export function updateGame(g, dt, input) {
  const ev = g.ev;
  ev.good = 0; ev.bad = 0; ev.seals.length = 0; ev.levelUp = false; ev.flipped = false; ev.relayout = false;
  if (g.over) return g;
  const wd = g.wd;
  g.time += dt;

  // levels
  const lvl = 1 + Math.floor(g.time / LEVEL_TIME);
  if (lvl !== g.level) {
    const prev = g.params;
    g.level = lvl;
    g.params = difficulty(lvl);
    ev.levelUp = true;
    if (g.params.jars !== prev.jars) {
      for (let k = 0; k < g.jars.length; k++) sealJar(g, k, true);
      setupJars(g, g.params.jars);
      ev.relayout = true;
      if (!g.jars.some((j) => j.color === g.color)) g.color = g.jars[0].color;
      g.nextColor = pickNextColor(g);
    }
    if (g.params.pegs !== prev.pegs) placePegs(wd, g.params.pegs, g.rng);
  }
  const p = g.params;

  // plank
  if (input.flip) { g.plankDir = -g.plankDir; ev.flipped = true; }
  if (input.targetX === input.targetX && input.targetX != null) {
    const d = input.targetX - g.plankX;
    const maxStep = 95 * dt;
    g.plankX += Math.max(-maxStep, Math.min(maxStep, d));
  } else if (input.move) {
    g.plankX += input.move * 48 * dt;
  }
  g.plankX = Math.max(PLANK_MIN, Math.min(PLANK_MAX, g.plankX));
  syncPlank(g);

  // spout wanders
  if (g.spoutWait > 0) {
    g.spoutWait -= dt;
    if (g.spoutWait <= 0) g.spoutTarget = 3 + g.rng() * (W - 7);
  } else {
    const d = g.spoutTarget - g.spoutX;
    const s = p.spoutSpeed * dt;
    if (Math.abs(d) <= s) { g.spoutX = g.spoutTarget; g.spoutWait = 0.25 + g.rng() * (1.1 - Math.min(0.7, g.level * 0.06)); }
    else g.spoutX += Math.sign(d) * s;
  }

  // emission
  g.emitAcc += p.flow * dt;
  while (g.emitAcc >= 1) {
    g.emitAcc -= 1;
    const off = Math.floor(g.rng() * 3) - 1;
    const x = Math.max(1, Math.min(W - 2, Math.round(g.spoutX) + off));
    emitGrain(wd, x, g.color, Math.floor(g.rng() * 4));
    if (--g.batchLeft <= 0) {
      g.color = g.nextColor;
      g.nextColor = pickNextColor(g);
      g.batchLeft = p.batch;
    }
  }

  for (let s = 0; s < SUBSTEPS; s++) stepSand(wd);

  // tally grains that entered jars
  const ent = wd.entered;
  const w = wd.w;
  for (let c = 0; c < COLORS; c++) {
    const base = c * w;
    for (let x = 1; x < w - 1; x++) {
      const n = ent[base + x];
      if (!n) continue;
      ent[base + x] = 0;
      const k = g.colJar[x];
      if (k < 0) continue;
      const jar = g.jars[k];
      if (jar.color === c) {
        jar.good += n; ev.good += n;
        g.score += n * g.mult;
        g.streak += n;
        g.mult = 1 + Math.min(4, Math.floor(g.streak / 80));
        g.purity = Math.min(100, g.purity + n * 0.07);
      } else {
        jar.bad += n; ev.bad += n; ev.badX = x;
        g.purity -= n * p.wrongCost;
        g.streak = 0; g.mult = 1;
      }
    }
  }

  // full jars seal
  const rim = (wd.jarTop + 2) * w;
  for (let k = 0; k < g.jars.length; k++) {
    const j = g.jars[k];
    for (let x = j.x0; x <= j.x1; x++) {
      const i = rim + x;
      if (wd.cells[i] >= GRAIN0 && wd.stamp[i] !== wd.tick && wd.cells[i + w] !== EMPTY) { sealJar(g, k, false); break; }
    }
  }

  if (g.purity <= 0) { g.purity = 0; g.over = true; }
  return g;
}

export function countGrains(wd) {
  let n = 0;
  for (let i = 0; i < wd.cells.length; i++) if (wd.cells[i] >= GRAIN0) n++;
  return n;
}
