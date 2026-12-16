// Polarity Drift — pure game logic (no DOM). Tested with node in tests/.
// World units: the shorter side of the playfield is always VIEW units.

export const VIEW = 600;
export const MAX_ENTITIES = 80;
export const MAX_EVENTS = 48;

export const KIND_ORE = 0;
export const KIND_MINE = 1;
export const KIND_STAR = 2;

export const EV_COLLECT = 1;
export const EV_BOUNCE = 2;
export const EV_HIT = 3;
export const EV_STAR = 4;
export const EV_FLIP = 5;
export const EV_LEVEL = 6;
export const EV_OVER = 7;
export const EV_MISS = 8;
export const EV_SHIFT = 9;

export const PLAYER_R = 18;
export const FIELD_R = 230;
export const FIELD_K = 1100;
export const FLIP_COOLDOWN = 0.18;
export const INVULN = 1.6;
export const START_LIVES = 3;
export const LEVEL_TIME = 20;

/** Deterministic PRNG (mulberry32). Returns a function giving [0,1). */
export function makeRng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function worldSize(aspect) {
  // aspect = width / height
  if (aspect >= 1) return { w: VIEW * aspect, h: VIEW };
  return { w: VIEW, h: VIEW / aspect };
}

function makeEntity() {
  return { active: false, kind: 0, charge: 1, x: 0, y: 0, vx: 0, vy: 0, r: 10, age: 0, shiftT: 0, spin: 0 };
}

function makeEvent() {
  return { type: 0, x: 0, y: 0, charge: 0, value: 0 };
}

export function createGame(seed = 1, w = VIEW, h = VIEW) {
  const s = {
    rng: makeRng(seed),
    w, h,
    time: 0,
    level: 1,
    score: 0,
    combo: 0,
    mult: 1,
    lives: START_LIVES,
    over: false,
    collected: 0,
    player: { x: w / 2, y: h / 2, vx: 0, vy: 0, charge: 1, flipCd: 0, invuln: 0 },
    entities: [],
    events: [],
    eventCount: 0,
    oreTimer: 0.4,
    mineTimer: 2.5,
    starTimer: 12,
  };
  for (let i = 0; i < MAX_ENTITIES; i++) s.entities.push(makeEntity());
  for (let i = 0; i < MAX_EVENTS; i++) s.events.push(makeEvent());
  return s;
}

export function resize(s, w, h) {
  const sx = w / s.w, sy = h / s.h;
  s.w = w; s.h = h;
  s.player.x *= sx; s.player.y *= sy;
  for (const e of s.entities) { if (e.active) { e.x *= sx; e.y *= sy; } }
}

function emit(s, type, x, y, charge, value) {
  if (s.eventCount >= MAX_EVENTS) return;
  const ev = s.events[s.eventCount++];
  ev.type = type; ev.x = x; ev.y = y; ev.charge = charge; ev.value = value;
}

/** Difficulty parameters for a given level (pure). */
export function difficulty(level) {
  const l = Math.max(1, level);
  return {
    oreInterval: Math.max(0.42, 0.95 - 0.07 * (l - 1)),
    mineInterval: Math.max(0.7, 2.6 - 0.28 * (l - 1)),
    speed: Math.min(190, 70 + 14 * (l - 1)),
    unstableChance: l >= 3 ? Math.min(0.6, 0.15 * (l - 2)) : 0,
  };
}

export function multFor(combo) {
  return Math.min(8, 1 + Math.floor(combo / 5));
}

export function spawn(s, kind, charge) {
  let e = null;
  for (let i = 0; i < MAX_ENTITIES; i++) {
    if (!s.entities[i].active) { e = s.entities[i]; break; }
  }
  if (!e) return null;
  const r = s.rng;
  const d = difficulty(s.level);
  const side = Math.floor(r() * 4);
  const m = 30;
  if (side === 0) { e.x = r() * s.w; e.y = -m; }
  else if (side === 1) { e.x = s.w + m; e.y = r() * s.h; }
  else if (side === 2) { e.x = r() * s.w; e.y = s.h + m; }
  else { e.x = -m; e.y = r() * s.h; }
  // aim at a random point in the middle region
  const tx = s.w * (0.25 + 0.5 * r());
  const ty = s.h * (0.25 + 0.5 * r());
  const dx = tx - e.x, dy = ty - e.y;
  const len = Math.hypot(dx, dy) || 1;
  const sp = d.speed * (0.75 + 0.5 * r()) * (kind === KIND_STAR ? 1.3 : 1);
  e.vx = (dx / len) * sp; e.vy = (dy / len) * sp;
  e.kind = kind;
  e.charge = kind === KIND_STAR ? 0 : charge;
  e.r = kind === KIND_MINE ? 15 : kind === KIND_STAR ? 13 : 11;
  e.age = 0;
  e.spin = r() * Math.PI * 2;
  e.shiftT = kind === KIND_MINE && r() < d.unstableChance ? 2.5 + r() * 2 : 0;
  e.active = true;
  return e;
}

export function flip(s) {
  const p = s.player;
  if (s.over || p.flipCd > 0) return false;
  p.charge = -p.charge;
  p.flipCd = FLIP_COOLDOWN;
  emit(s, EV_FLIP, p.x, p.y, p.charge, 0);
  return true;
}

/** Force (acceleration) the player's field applies to a charged body at (x,y). Writes into out. */
export function fieldAccel(px, py, pcharge, x, y, charge, out) {
  out.x = 0; out.y = 0;
  if (!charge) return out;
  const dx = x - px, dy = y - py;
  const dist = Math.hypot(dx, dy);
  if (dist >= FIELD_R || dist < 1) return out;
  const falloff = 1 - dist / FIELD_R;
  // like charges repel (+ away from player), opposite attract
  const mag = FIELD_K * falloff * (pcharge * charge);
  out.x = (dx / dist) * mag;
  out.y = (dy / dist) * mag;
  return out;
}

const tmp = { x: 0, y: 0 };

/**
 * Advance the game. input: { ax, ay } in -1..1 for direct steering,
 * or { tx, ty } (world coords, may be null) to steer toward a point.
 */
export function step(s, input, dt) {
  s.eventCount = 0;
  if (s.over) return;
  if (dt > 0.05) dt = 0.05;
  s.time += dt;
  const newLevel = 1 + Math.floor(s.time / LEVEL_TIME);
  if (newLevel !== s.level) { s.level = newLevel; emit(s, EV_LEVEL, s.w / 2, s.h / 2, 0, newLevel); }

  // --- player
  const p = s.player;
  let ax = 0, ay = 0;
  if (input && input.tx != null) {
    const dx = input.tx - p.x, dy = input.ty - p.y;
    // spring toward target
    ax = dx * 60 - p.vx * 12;
    ay = dy * 60 - p.vy * 12;
    const al = Math.hypot(ax, ay);
    if (al > 5200) { ax = (ax / al) * 5200; ay = (ay / al) * 5200; }
  } else if (input) {
    ax = (input.ax || 0) * 2600;
    ay = (input.ay || 0) * 2600;
    ax -= p.vx * 6; ay -= p.vy * 6;
  }
  p.vx += ax * dt; p.vy += ay * dt;
  const ps = Math.hypot(p.vx, p.vy);
  if (ps > 520) { p.vx = (p.vx / ps) * 520; p.vy = (p.vy / ps) * 520; }
  p.x += p.vx * dt; p.y += p.vy * dt;
  if (p.x < PLAYER_R) { p.x = PLAYER_R; p.vx = Math.abs(p.vx) * 0.3; }
  if (p.x > s.w - PLAYER_R) { p.x = s.w - PLAYER_R; p.vx = -Math.abs(p.vx) * 0.3; }
  if (p.y < PLAYER_R) { p.y = PLAYER_R; p.vy = Math.abs(p.vy) * 0.3; }
  if (p.y > s.h - PLAYER_R) { p.y = s.h - PLAYER_R; p.vy = -Math.abs(p.vy) * 0.3; }
  if (p.flipCd > 0) p.flipCd -= dt;
  if (p.invuln > 0) p.invuln -= dt;

  // --- spawning
  const d = difficulty(s.level);
  s.oreTimer -= dt;
  if (s.oreTimer <= 0) { s.oreTimer += d.oreInterval; spawn(s, KIND_ORE, s.rng() < 0.5 ? 1 : -1); }
  s.mineTimer -= dt;
  if (s.mineTimer <= 0) { s.mineTimer += d.mineInterval; spawn(s, KIND_MINE, s.rng() < 0.5 ? 1 : -1); }
  s.starTimer -= dt;
  if (s.starTimer <= 0) { s.starTimer += 14 + s.rng() * 8; spawn(s, KIND_STAR, 0); }

  // --- entities
  const margin = 90;
  for (let i = 0; i < MAX_ENTITIES; i++) {
    const e = s.entities[i];
    if (!e.active) continue;
    e.age += dt;
    e.spin += dt * (e.kind === KIND_MINE ? 1.2 : 2);
    if (e.shiftT > 0) {
      e.shiftT -= dt;
      if (e.shiftT <= 0) { e.charge = -e.charge; e.shiftT = 3 + s.rng() * 2; emit(s, EV_SHIFT, e.x, e.y, e.charge, 0); }
    }
    fieldAccel(p.x, p.y, p.charge, e.x, e.y, e.charge, tmp);
    e.vx += tmp.x * dt; e.vy += tmp.y * dt;
    // gentle drag above cruise speed
    const sp = Math.hypot(e.vx, e.vy);
    const cap = 420;
    if (sp > cap) { e.vx = (e.vx / sp) * cap; e.vy = (e.vy / sp) * cap; }
    e.x += e.vx * dt; e.y += e.vy * dt;

    if (e.age > 1 && (e.x < -margin || e.x > s.w + margin || e.y < -margin || e.y > s.h + margin)) {
      e.active = false;
      if (e.kind === KIND_ORE && e.charge !== p.charge && s.combo > 0) {
        // a catchable ore slipped away: combo breaks
        s.combo = 0; s.mult = 1;
        emit(s, EV_MISS, e.x, e.y, e.charge, 0);
      }
      continue;
    }

    const dx = e.x - p.x, dy = e.y - p.y;
    const rr = e.r + PLAYER_R;
    if (dx * dx + dy * dy < rr * rr) {
      if (e.kind === KIND_STAR) {
        e.active = false;
        const v = 50 * s.mult;
        s.score += v;
        emit(s, EV_STAR, e.x, e.y, 0, v);
      } else if (e.kind === KIND_ORE) {
        if (e.charge !== p.charge) {
          e.active = false;
          s.combo++;
          s.collected++;
          s.mult = multFor(s.combo);
          const v = 10 * s.mult;
          s.score += v;
          emit(s, EV_COLLECT, e.x, e.y, e.charge, v);
        } else {
          // like-charged ore is knocked away
          const dist = Math.sqrt(dx * dx + dy * dy) || 1;
          e.vx = (dx / dist) * 320 + p.vx * 0.5;
          e.vy = (dy / dist) * 320 + p.vy * 0.5;
          e.x = p.x + (dx / dist) * (rr + 1);
          e.y = p.y + (dy / dist) * (rr + 1);
          emit(s, EV_BOUNCE, e.x, e.y, e.charge, 0);
        }
      } else if (e.kind === KIND_MINE && p.invuln <= 0) {
        e.active = false;
        s.lives--;
        s.combo = 0; s.mult = 1;
        p.invuln = INVULN;
        emit(s, EV_HIT, e.x, e.y, e.charge, s.lives);
        if (s.lives <= 0) {
          s.over = true;
          emit(s, EV_OVER, p.x, p.y, 0, s.score);
          return;
        }
      }
    }
  }
}

export function activeCount(s, kind) {
  let n = 0;
  for (const e of s.entities) if (e.active && (kind == null || e.kind === kind)) n++;
  return n;
}
