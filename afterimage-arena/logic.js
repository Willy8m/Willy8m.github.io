// Afterimage Arena — pure game logic (no DOM). Deterministic with a seed.
// Every gem you collect turns the path you took to reach it into an "echo":
// a hazard that replays that exact path, in sync with every following round.

export const ARENA = 1000;
export const FPS = 60;
export const DT = 1 / FPS;

export const CFG = {
  playerR: 16,
  echoR: 13,
  gemR: 20,
  speed: 390,
  accel: 14,
  hitDist: 24, // forgiving: smaller than playerR + echoR
  nearDist: 56,
  nearCooldown: 1.0,
  nearPoints: 25,
  maxEchoes: 12,
  maxRoundTime: 8,
  minRoundTime: 4.5,
  roundTimeStep: 0.15,
  invuln: 0.9,
  edgeFrames: 20, // echo is harmless this many frames after appearing / before vanishing
  gapFrames: 30, // invisible pause between loops of an echo
  gemMinDist: 260,
  gemMaxDist: 700,
  gemMargin: 70,
};

export const MAX_SAMPLES = Math.ceil(CFG.maxRoundTime * FPS) + 4;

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

export function roundTimeFor(round) {
  return Math.max(CFG.minRoundTime, CFG.maxRoundTime - round * CFG.roundTimeStep);
}

export function gemPoints(timeLeft, gems) {
  const mult = 1 + Math.floor(gems / 5) * 0.5;
  return Math.round((100 + Math.floor(Math.max(0, timeLeft) * 20)) * mult);
}

function makeEcho() {
  return {
    xs: new Float32Array(MAX_SAMPLES),
    ys: new Float32Array(MAX_SAMPLES),
    len: 0,
    active: false,
    born: -1,
    nearCd: 0,
    // scratch written by echoState()
    x: 0,
    y: 0,
    visible: false,
    harmful: false,
    fade: 0,
  };
}

export function createGame(seed = 1) {
  const echoes = [];
  for (let i = 0; i < CFG.maxEchoes; i++) echoes.push(makeEcho());
  const g = {
    rng: mulberry32(seed),
    over: false,
    cause: '',
    killer: -1, // echo slot that ended the run
    px: ARENA / 2,
    py: ARENA / 2,
    vx: 0,
    vy: 0,
    round: 0,
    frame: 0,
    timeLeft: roundTimeFor(0),
    roundTime: roundTimeFor(0),
    score: 0,
    gems: 0,
    nearMisses: 0,
    gx: 0,
    gy: 0,
    invuln: CFG.invuln,
    rec: { xs: new Float32Array(MAX_SAMPLES), ys: new Float32Array(MAX_SAMPLES), len: 0 },
    echoes,
    events: [],
  };
  g.rec.xs[0] = g.px;
  g.rec.ys[0] = g.py;
  g.rec.len = 1;
  placeGem(g);
  return g;
}

/** Fill echo.x/y/visible/harmful/fade for a given round frame. */
export function echoState(e, frame) {
  if (!e.active || e.len < 2) {
    e.visible = false;
    e.harmful = false;
    return e;
  }
  const period = e.len + CFG.gapFrames;
  const idx = frame % period;
  if (idx >= e.len) {
    e.visible = false;
    e.harmful = false;
    e.fade = 0;
    return e;
  }
  e.visible = true;
  e.x = e.xs[idx];
  e.y = e.ys[idx];
  const edge = Math.min(CFG.edgeFrames, Math.floor(e.len / 3));
  const fromStart = idx;
  const toEnd = e.len - 1 - idx;
  e.harmful = fromStart >= edge && toEnd >= edge;
  const m = Math.min(fromStart, toEnd);
  e.fade = edge > 0 ? Math.min(1, m / edge) : 1;
  return e;
}

/** Minimum distance from (x,y) to any sampled point of the active echo paths. */
export function clearance(g, x, y) {
  let best = Infinity;
  for (let i = 0; i < g.echoes.length; i++) {
    const e = g.echoes[i];
    if (!e.active) continue;
    for (let k = 0; k < e.len; k += 6) {
      const dx = e.xs[k] - x;
      const dy = e.ys[k] - y;
      const d = dx * dx + dy * dy;
      if (d < best) best = d;
    }
  }
  return Math.sqrt(best);
}

export function placeGem(g) {
  const m = CFG.gemMargin;
  let bx = 0, by = 0, bestScore = -Infinity;
  for (let i = 0; i < 28; i++) {
    const x = m + g.rng() * (ARENA - 2 * m);
    const y = m + g.rng() * (ARENA - 2 * m);
    const d = Math.hypot(x - g.px, y - g.py);
    let s = Math.min(clearance(g, x, y), 400);
    if (d < CFG.gemMinDist) s -= 2000 + (CFG.gemMinDist - d);
    if (d > CFG.gemMaxDist) s -= 1000 + (d - CFG.gemMaxDist);
    if (s > bestScore) {
      bestScore = s;
      bx = x;
      by = y;
    }
  }
  g.gx = bx;
  g.gy = by;
}

function emit(g, type, x, y, value) {
  g.events.push({ type, x, y, value });
}

function commitEcho(g) {
  let slot = null;
  for (const e of g.echoes) if (!e.active) { slot = e; break; }
  if (!slot) {
    slot = g.echoes[0];
    for (const e of g.echoes) if (e.born < slot.born) slot = e;
    emit(g, 'retire', slot.xs[slot.len - 1], slot.ys[slot.len - 1], slot.born);
  }
  slot.xs.set(g.rec.xs.subarray(0, g.rec.len));
  slot.ys.set(g.rec.ys.subarray(0, g.rec.len));
  slot.len = g.rec.len;
  slot.active = true;
  slot.born = g.round;
  slot.nearCd = 0;
}

export function activeEchoCount(g) {
  let n = 0;
  for (const e of g.echoes) if (e.active) n++;
  return n;
}

/** Advance one fixed step. ix/iy: desired direction in [-1,1]. Events are appended to g.events. */
export function step(g, ix, iy) {
  if (g.over) return g;
  const il = Math.hypot(ix, iy);
  if (il > 1) { ix /= il; iy /= il; }
  const k = Math.min(1, CFG.accel * DT);
  g.vx += (ix * CFG.speed - g.vx) * k;
  g.vy += (iy * CFG.speed - g.vy) * k;
  g.px += g.vx * DT;
  g.py += g.vy * DT;
  const r = CFG.playerR;
  if (g.px < r) { g.px = r; if (g.vx < -120) emit(g, 'bump', g.px, g.py, 0); g.vx = 0; }
  if (g.px > ARENA - r) { g.px = ARENA - r; if (g.vx > 120) emit(g, 'bump', g.px, g.py, 0); g.vx = 0; }
  if (g.py < r) { g.py = r; if (g.vy < -120) emit(g, 'bump', g.px, g.py, 0); g.vy = 0; }
  if (g.py > ARENA - r) { g.py = ARENA - r; if (g.vy > 120) emit(g, 'bump', g.px, g.py, 0); g.vy = 0; }

  g.frame++;
  if (g.rec.len < MAX_SAMPLES) {
    g.rec.xs[g.rec.len] = g.px;
    g.rec.ys[g.rec.len] = g.py;
    g.rec.len++;
  }
  g.timeLeft -= DT;
  if (g.invuln > 0) g.invuln -= DT;

  // echoes
  const hit2 = CFG.hitDist * CFG.hitDist;
  const near2 = CFG.nearDist * CFG.nearDist;
  for (let i = 0; i < g.echoes.length; i++) {
    const e = g.echoes[i];
    if (!e.active) continue;
    if (e.nearCd > 0) e.nearCd -= DT;
    echoState(e, g.frame);
    if (!e.harmful) continue;
    const dx = e.x - g.px;
    const dy = e.y - g.py;
    const d2 = dx * dx + dy * dy;
    if (g.invuln <= 0 && d2 < hit2) {
      g.over = true;
      g.cause = 'echo';
      g.killer = i;
      emit(g, 'death', g.px, g.py, i);
      return g;
    }
    if (d2 < near2 && e.nearCd <= 0 && g.invuln <= 0) {
      e.nearCd = CFG.nearCooldown;
      g.score += CFG.nearPoints;
      g.nearMisses++;
      emit(g, 'near', (e.x + g.px) / 2, (e.y + g.py) / 2, CFG.nearPoints);
    }
  }

  // gem
  const gd = CFG.playerR + CFG.gemR;
  const gdx = g.gx - g.px;
  const gdy = g.gy - g.py;
  if (gdx * gdx + gdy * gdy < gd * gd) {
    const pts = gemPoints(g.timeLeft, g.gems);
    g.score += pts;
    g.gems++;
    emit(g, 'gem', g.gx, g.gy, pts);
    commitEcho(g);
    g.round++;
    g.frame = 0;
    g.roundTime = roundTimeFor(g.round);
    g.timeLeft = g.roundTime;
    g.invuln = CFG.invuln;
    g.rec.xs[0] = g.px;
    g.rec.ys[0] = g.py;
    g.rec.len = 1;
    for (const e of g.echoes) e.nearCd = 0;
    placeGem(g);
    return g;
  }

  if (g.timeLeft <= 1e-6) {
    g.timeLeft = 0;
    g.over = true;
    g.cause = 'time';
    emit(g, 'death', g.px, g.py, -1);
  }
  return g;
}

/** Stable seed for a calendar day (local date), so everyone gets the same daily run. */
export function dailySeed(date = new Date()) {
  const key = date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
  let h = 2166136261 ^ key;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 13), 0x45d9f3b);
  return (h ^ (h >>> 16)) >>> 0;
}

/** YYYY-MM-DD for the local date. */
export function dayKey(date = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}
