// Snowbound Roll — pure game logic (no DOM). Importable from node for tests.
// World: x in [0, WORLD_W], y grows downhill. The ball sits at y = state.dist.

export const WORLD_W = 400;
export const MIN_R = 6;
export const START_R = 13;
export const MAX_R = 46;
export const SMASH_RATIO = 1.25;
export const MAX_VX = 270;

export const K_TREE = 0;
export const K_ROCK = 1;
export const K_CABIN = 2;
export const K_SNOWMAN = 3;
export const K_DRIFT = 4;
export const K_SLUSH = 5;
export const SOLID = [true, true, true, false, false, false];
export const SMASH_POINTS = [10, 25, 60, 15, 0, 0];

export const EV_SMASH = 1;
export const EV_CRASH = 2;
export const EV_SNOWMAN = 3;
export const EV_DRIFT = 4;
export const EV_SLUSH = 5;
export const EV_OVER = 6;

const POOL = 80;
const EVENTS = 32;

export function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return function rand() {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createGame(seed = 1) {
  const objs = [];
  for (let i = 0; i < POOL; i++) objs.push({ active: false, kind: 0, x: 0, y: 0, s: 0, hit: false, v: 0 });
  const events = [];
  for (let i = 0; i < EVENTS; i++) events.push({ type: 0, x: 0, y: 0, v: 0, k: 0 });
  return {
    seed,
    rand: makeRng(seed),
    x: WORLD_W / 2,
    vx: 0,
    r: START_R,
    peakR: START_R,
    dist: 0,
    speed: 0,
    time: 0,
    bonus: 0,
    score: 0,
    combo: 1,
    comboTimer: 0,
    invuln: 0,
    smashed: 0,
    over: false,
    onDrift: false,
    onSlush: false,
    nextRowY: 420,
    objs,
    events,
    eventCount: 0,
  };
}

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export function difficulty(dist) { return Math.min(1, dist / 24000); }
export function speedFor(time, r) { return Math.min(430, 150 + time * 5) * (1 + (r - START_R) / 160); }
export function meltRate(time) { return Math.min(2.4, 0.55 + time * 0.022); }
export function canSmash(r, s) { return r >= s * SMASH_RATIO; }

// Weighted kind choice. u in [0,1), d = difficulty in [0,1].
export function pickKind(u, d) {
  const wTree = 0.36;
  const wRock = 0.13 + 0.1 * d;
  const wCabin = d < 0.08 ? 0 : 0.03 + 0.09 * d;
  const wSnowman = 0.1;
  const wDrift = 0.24 - 0.07 * d;
  const wSlush = 0.05 + 0.09 * d;
  const total = wTree + wRock + wCabin + wSnowman + wDrift + wSlush;
  let t = u * total;
  if ((t -= wTree) < 0) return K_TREE;
  if ((t -= wRock) < 0) return K_ROCK;
  if ((t -= wCabin) < 0) return K_CABIN;
  if ((t -= wSnowman) < 0) return K_SNOWMAN;
  if ((t -= wDrift) < 0) return K_DRIFT;
  return K_SLUSH;
}

export function sizeFor(kind, u, d) {
  switch (kind) {
    case K_TREE: return 11 + u * 6 + d * 4;
    case K_ROCK: return 14 + u * 8 + d * 6;
    case K_CABIN: return 26 + u * 6 + d * 4;
    case K_SNOWMAN: return 9;
    case K_DRIFT: return 20 + u * 12;
    default: return 18 + u * 14 + d * 8;
  }
}

function spawn(st, kind, x, y, s) {
  const objs = st.objs;
  // keep things from overlapping
  for (let i = 0; i < objs.length; i++) {
    const o = objs[i];
    if (!o.active) continue;
    const dy = o.y - y;
    if (dy > 60 || dy < -60) continue;
    const dx = o.x - x;
    const m = o.s + s + 10;
    if (dx * dx + dy * dy < m * m) return false;
  }
  for (let i = 0; i < objs.length; i++) {
    const o = objs[i];
    if (o.active) continue;
    o.active = true; o.kind = kind; o.x = x; o.y = y; o.s = s; o.hit = false;
    o.v = st.rand();
    return true;
  }
  return false;
}

export function spawnRow(st) {
  const rand = st.rand;
  const d = difficulty(st.nextRowY);
  const n = 1 + Math.floor(rand() * (1.6 + d * 1.8));
  for (let i = 0; i < n; i++) {
    const kind = pickKind(rand(), d);
    const s = sizeFor(kind, rand(), d);
    const margin = Math.min(s, 30);
    const x = margin + rand() * (WORLD_W - 2 * margin);
    const y = st.nextRowY + (rand() - 0.5) * 30;
    spawn(st, kind, x, y, s);
  }
  st.nextRowY += 120 - 50 * d + rand() * 50;
}

function emit(st, type, x, y, v, k) {
  if (st.eventCount >= st.events.length) return;
  const e = st.events[st.eventCount++];
  e.type = type; e.x = x; e.y = y; e.v = v; e.k = k;
}

function bumpCombo(st) {
  st.combo = Math.min(st.combo + 1, 10);
  st.comboTimer = 2.5;
}

// input: { axis: -1..1, hasTarget: bool, targetX: world x }
export function step(st, dt, input) {
  st.eventCount = 0;
  if (st.over) return;
  st.time += dt;
  const sp = speedFor(st.time, st.r);
  st.speed = sp;
  st.dist += sp * dt;

  // steering — bigger balls carry more inertia
  const desired = input.hasTarget
    ? clamp((input.targetX - st.x) * 7, -MAX_VX, MAX_VX)
    : clamp(input.axis, -1, 1) * MAX_VX;
  const resp = 12 / (1 + (st.r - START_R) / 18);
  st.vx += (desired - st.vx) * Math.min(1, resp * dt);
  st.x += st.vx * dt;
  if (st.x < st.r) { st.x = st.r; if (st.vx < 0) st.vx = 0; }
  if (st.x > WORLD_W - st.r) { st.x = WORLD_W - st.r; if (st.vx > 0) st.vx = 0; }

  // rolling packs a little snow, the sun melts more as time goes on
  st.r += (0.45 - meltRate(st.time)) * dt;

  while (st.nextRowY < st.dist + 1100) spawnRow(st);

  if (st.invuln > 0) st.invuln -= dt;
  if (st.comboTimer > 0) { st.comboTimer -= dt; if (st.comboTimer <= 0) st.combo = 1; }

  st.onDrift = false; st.onSlush = false;
  const objs = st.objs;
  for (let i = 0; i < objs.length; i++) {
    const o = objs[i];
    if (!o.active) continue;
    if (o.y < st.dist - 500) { o.active = false; continue; }
    const dx = o.x - st.x;
    const dy = o.y - st.dist;
    const reach = (SOLID[o.kind] ? o.s * 0.8 : o.s * 0.85) + st.r;
    if (dx * dx + dy * dy > reach * reach) continue;
    const k = o.kind;
    if (k === K_DRIFT) {
      st.r += 16 * dt; st.onDrift = true;
      if (!o.hit) { o.hit = true; emit(st, EV_DRIFT, o.x, o.y, 0, k); }
    } else if (k === K_SLUSH) {
      st.r -= 14 * dt; st.onSlush = true;
      if (!o.hit) { o.hit = true; emit(st, EV_SLUSH, o.x, o.y, 0, k); }
    } else if (k === K_SNOWMAN) {
      o.active = false;
      st.r += 2.5;
      const pts = SMASH_POINTS[k] * st.combo;
      st.bonus += pts;
      bumpCombo(st);
      emit(st, EV_SNOWMAN, o.x, o.y, pts, k);
    } else {
      if (o.hit) continue;
      o.hit = true;
      if (canSmash(st.r, o.s)) {
        o.active = false;
        const pts = SMASH_POINTS[k] * st.combo;
        st.bonus += pts;
        st.smashed++;
        bumpCombo(st);
        st.r -= o.s * 0.06;
        emit(st, EV_SMASH, o.x, o.y, pts, k);
      } else if (st.invuln <= 0) {
        const loss = Math.max(3.5, o.s * 0.4);
        st.r -= loss;
        st.vx = (dx > 0 ? -1 : 1) * MAX_VX;
        st.combo = 1; st.comboTimer = 0;
        st.invuln = 0.5;
        emit(st, EV_CRASH, o.x, o.y, loss, k);
      }
    }
  }

  if (st.r > MAX_R) st.r = MAX_R;
  if (st.r > st.peakR) st.peakR = st.r;
  st.score = Math.floor(st.dist / 10) + st.bonus;
  if (st.r < MIN_R) {
    st.r = MIN_R;
    st.over = true;
    emit(st, EV_OVER, st.x, st.dist, st.score, 0);
  }
}
