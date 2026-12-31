// Lure Line — pure game logic (no DOM). Coordinates are in a fixed 360x640 world.
export const W = 360, H = 640;
export const SURFACE = 110;          // water line
export const FLOOR = 622;            // sea bed
export const HOOK_R = 6;
export const MAX_CATCH = 6;
export const ROUND_TIME = 60;
export const SNAP_PENALTY = 3;
export const BOAT_SPEED = 270;

export const HOOK_IDLE = 0, HOOK_DROP = 1, HOOK_REEL = 2, HOOK_SNAP = 3;

// fish kinds
export const MINNOW = 0, PERCH = 1, LANTERN = 2, GOLD = 3, JELLY = 4, CLOCK = 5;
export const KINDS = [
  { name: 'minnow',  value: 10,  r: 9,  speed: 55 },
  { name: 'perch',   value: 25,  r: 12, speed: 45 },
  { name: 'lantern', value: 60,  r: 13, speed: 70 },
  { name: 'gold',    value: 150, r: 11, speed: 130 },
  { name: 'jelly',   value: 0,   r: 15, speed: 22 },
  { name: 'clock',   value: 5,   r: 10, speed: 60 },
];

export const EV_CAST = 1, EV_HOOK = 2, EV_CHAIN = 3, EV_BANK = 4, EV_SNAP = 5, EV_CLOCK = 6, EV_BOTTOM = 7, EV_OVER = 8, EV_TICK = 9, EV_EMPTY = 10;

const POOL = 32, EVENTS = 32;

export function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createGame(seed = 1) {
  const g = {
    seed, rand: rng(seed),
    t: 0, timeLeft: ROUND_TIME, score: 0, over: false,
    boatX: W / 2, boatVX: 0,
    hookY: SURFACE, hookState: HOOK_IDLE, snapTimer: 0,
    catchKinds: new Int8Array(MAX_CATCH), catchN: 0,
    banked: 0, bestHaul: 0, caught: 0, snaps: 0,
    fish: [], spawnTimer: 0, lastTick: ROUND_TIME,
    events: [], evN: 0,
  };
  for (let i = 0; i < POOL; i++) g.fish.push({ active: false, kind: 0, x: 0, y: 0, baseY: 0, vx: 0, r: 0, phase: 0 });
  for (let i = 0; i < EVENTS; i++) g.events.push({ type: 0, x: 0, y: 0, a: 0, b: 0 });
  // seed an initial population so the sea isn't empty
  for (let i = 0; i < 9; i++) spawn(g, true);
  return g;
}

export function difficulty(g) { return Math.min(1, g.t / 75); }

function emit(g, type, x, y, a = 0, b = 0) {
  if (g.evN >= EVENTS) return;
  const e = g.events[g.evN++];
  e.type = type; e.x = x; e.y = y; e.a = a; e.b = b;
}
export function clearEvents(g) { g.evN = 0; }

export function countActive(g, jelly) {
  let n = 0;
  for (let i = 0; i < POOL; i++) { const f = g.fish[i]; if (f.active && ((f.kind === JELLY) === jelly)) n++; }
  return n;
}

/** Choose a kind for a given depth fraction (0 = surface, 1 = floor). */
export function pickKind(r, depth, d) {
  if (r < 0.05 + 0.02 * d) return CLOCK;
  if (r < 0.09 + 0.03 * d && depth > 0.45) return GOLD;
  if (depth < 0.33) return r < 0.8 ? MINNOW : PERCH;
  if (depth < 0.66) return r < 0.35 ? MINNOW : r < 0.85 ? PERCH : LANTERN;
  return r < 0.25 ? PERCH : LANTERN;
}

export function spawn(g, anywhere = false, jelly = false) {
  let f = null;
  for (let i = 0; i < POOL; i++) if (!g.fish[i].active) { f = g.fish[i]; break; }
  if (!f) return null;
  const R = g.rand, d = difficulty(g);
  const top = SURFACE + 34, bottom = FLOOR - 22;
  const depth = R();
  const y = top + depth * (bottom - top);
  const kind = jelly ? JELLY : pickKind(R(), depth, d);
  const k = KINDS[kind];
  const dir = R() < 0.5 ? -1 : 1;
  const sp = k.speed * (1 + 0.6 * d) * (0.8 + 0.4 * R()) * (kind === JELLY ? 1 : (1 + depth * 0.5));
  f.active = true; f.kind = kind; f.r = k.r;
  f.vx = sp * dir;
  f.x = anywhere ? 20 + R() * (W - 40) : (dir > 0 ? -k.r - 10 : W + k.r + 10);
  f.y = f.baseY = y;
  f.phase = R() * Math.PI * 2;
  return f;
}

function addCatch(g, f) {
  g.catchKinds[g.catchN++] = f.kind;
  f.active = false;
}

function snap(g) {
  emit(g, EV_SNAP, g.boatX, g.hookY, g.catchN);
  g.catchN = 0;
  g.snaps++;
  g.timeLeft = Math.max(0, g.timeLeft - SNAP_PENALTY);
  g.hookState = HOOK_SNAP; g.snapTimer = 0.7;
}

/** Score for a haul: sum of values times the number of fish (clock fish give time, not points). */
export function haulScore(kinds, n) {
  let sum = 0, cnt = 0;
  for (let i = 0; i < n; i++) { if (kinds[i] === CLOCK) continue; sum += KINDS[kinds[i]].value; cnt++; }
  return sum * cnt;
}
export function haulTime(kinds, n) {
  let s = 0;
  for (let i = 0; i < n; i++) if (kinds[i] === CLOCK) s += KINDS[CLOCK].value;
  return s;
}

export function dropSpeed(g) { return 200 + 70 * difficulty(g); }
export function reelSpeed(g) { return 330 - 18 * g.catchN; }

/**
 * Advance the game. input: { dir: -1..1, targetX: number|NaN, cast: boolean (edge) }
 */
export function step(g, dt, input) {
  if (g.over) return;
  g.t += dt;
  g.timeLeft -= dt;
  const secs = Math.ceil(g.timeLeft);
  if (secs < g.lastTick && secs <= 5 && secs >= 1) emit(g, EV_TICK, 0, 0, secs);
  g.lastTick = secs;
  if (g.timeLeft <= 0) {
    g.timeLeft = 0; g.over = true;
    emit(g, EV_OVER, g.boatX, SURFACE, g.score);
    return;
  }

  // boat
  let dir = input.dir || 0;
  if (Number.isFinite(input.targetX)) {
    const dx = input.targetX - g.boatX;
    dir = Math.abs(dx) < 2 ? 0 : Math.max(-1, Math.min(1, dx / 24));
  }
  const reelDrag = g.hookState === HOOK_IDLE ? 1 : 0.75;
  g.boatVX += (dir * BOAT_SPEED * reelDrag - g.boatVX) * Math.min(1, dt * 12);
  g.boatX += g.boatVX * dt;
  if (g.boatX < 22) { g.boatX = 22; g.boatVX = 0; }
  if (g.boatX > W - 22) { g.boatX = W - 22; g.boatVX = 0; }

  // hook
  const hx = g.boatX;
  if (g.hookState === HOOK_IDLE) {
    g.hookY = SURFACE;
    if (input.cast) { g.hookState = HOOK_DROP; emit(g, EV_CAST, hx, SURFACE); }
  } else if (g.hookState === HOOK_DROP) {
    g.hookY += dropSpeed(g) * dt;
    if (input.cast) g.hookState = HOOK_REEL;
    if (g.hookY >= FLOOR - HOOK_R) { g.hookY = FLOOR - HOOK_R; g.hookState = HOOK_REEL; emit(g, EV_BOTTOM, hx, g.hookY); }
  } else if (g.hookState === HOOK_REEL) {
    g.hookY -= reelSpeed(g) * dt;
    if (g.hookY <= SURFACE) {
      g.hookY = SURFACE; g.hookState = HOOK_IDLE;
      if (g.catchN > 0) {
        const pts = haulScore(g.catchKinds, g.catchN);
        const tm = haulTime(g.catchKinds, g.catchN);
        g.score += pts; g.timeLeft += tm; g.banked++;
        g.caught += g.catchN;
        if (g.catchN > g.bestHaul) g.bestHaul = g.catchN;
        emit(g, EV_BANK, hx, SURFACE, pts, g.catchN);
        if (tm > 0) emit(g, EV_CLOCK, hx, SURFACE - 20, tm);
        g.catchN = 0;
      } else emit(g, EV_EMPTY, hx, SURFACE);
    }
  } else if (g.hookState === HOOK_SNAP) {
    g.snapTimer -= dt;
    g.hookY = SURFACE;
    if (g.snapTimer <= 0) g.hookState = HOOK_IDLE;
  }

  // fish
  const d = difficulty(g);
  for (let i = 0; i < POOL; i++) {
    const f = g.fish[i];
    if (!f.active) continue;
    f.phase += dt * (f.kind === JELLY ? 1.6 : 4);
    f.x += f.vx * dt;
    if (f.kind === JELLY) f.y = f.baseY + Math.sin(f.phase) * 14;
    else f.y = f.baseY + Math.sin(f.phase) * 3;
    if (f.x < -40 || f.x > W + 40) { f.active = false; continue; }
    if (g.hookState === HOOK_DROP || g.hookState === HOOK_REEL) {
      const dx = f.x - hx, dy = f.y - g.hookY, rr = f.r + HOOK_R;
      if (dx * dx + dy * dy < rr * rr) {
        if (f.kind === JELLY) { snap(g); continue; }
        if (g.catchN < MAX_CATCH) {
          const first = g.catchN === 0;
          addCatch(g, f);
          emit(g, first ? EV_HOOK : EV_CHAIN, f.x, f.y, g.catchN, f.kind);
          if (g.hookState === HOOK_DROP) g.hookState = HOOK_REEL;
        }
      }
    }
  }

  // spawning
  g.spawnTimer -= dt;
  if (g.spawnTimer <= 0) {
    g.spawnTimer = 0.35;
    const fishTarget = 9 + Math.round(4 * d);
    const jellyTarget = 1 + Math.floor(d * 5.5);
    if (countActive(g, true) < jellyTarget) spawn(g, false, true);
    else if (countActive(g, false) < fishTarget) spawn(g, false, false);
  }
}
