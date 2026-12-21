// Ringlight Run — pure game logic (no DOM). Units: the play field is a circle of radius 1.
export const RING_RADII = [0.34, 0.6, 0.86];
export const RING_COUNT = RING_RADII.length;
export const KIND_LAMP = 0;
export const KIND_SHADE = 1;
export const KIND_FLARE = 2;
export const MAX_ENTITIES = 48;
export const MAX_EVENTS = 32;
export const EV_LAMP = 1;
export const EV_HIT = 2;
export const EV_FLARE = 3;
export const EV_SWITCH = 4;
export const EV_LEVEL = 5;
export const EV_OVER = 6;
export const EV_COMBO_LOST = 7;

export const HIT_ARC = 0.075;      // arc distance for a collision (field units)
export const LAMP_ARC = 0.09;      // pickups are a little more generous
export const COMBO_WINDOW = 3.5;   // seconds between lamps to keep a combo
export const LEVEL_TIME = 15;      // seconds per difficulty level
export const START_LIVES = 3;
export const SWITCH_TIME = 0.14;   // seconds to hop between rings
const TAU = Math.PI * 2;

/** Mulberry32 seeded PRNG; returns a function giving floats in [0,1). */
export function makeRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function wrapAngle(a) {
  a %= TAU;
  return a < 0 ? a + TAU : a;
}

/** Smallest absolute difference between two angles, in [0, PI]. */
export function angleDiff(a, b) {
  let d = Math.abs(wrapAngle(a) - wrapAngle(b));
  return d > Math.PI ? TAU - d : d;
}

/** Combo multiplier: x1, then +1 every 3 lamps in a row, capped at x5. */
export function multiplierFor(combo) {
  return Math.min(5, 1 + Math.floor(combo / 3));
}

/** Difficulty parameters for a level (0-based). */
export function levelParams(level) {
  return {
    playerSpeed: 0.62 + Math.min(level, 10) * 0.045,        // tangential speed, field units/s
    shadeSpeed: 0.34 + Math.min(level, 12) * 0.05,
    shadeInterval: Math.max(0.55, 2.4 - level * 0.2),          // seconds between shade spawns
    shadeLife: 7 + Math.min(level, 8) * 0.5,
    maxShades: Math.min(14, 3 + level * 1.5) | 0,
  };
}

function makeEntity() {
  return { active: false, kind: 0, ring: 0, angle: 0, speed: 0, age: 0, life: 0 };
}

export function createState(seed = 1) {
  const entities = new Array(MAX_ENTITIES);
  for (let i = 0; i < MAX_ENTITIES; i++) entities[i] = makeEntity();
  const events = new Array(MAX_EVENTS);
  for (let i = 0; i < MAX_EVENTS; i++) events[i] = { type: 0, ring: 0, angle: 0, value: 0 };
  const s = {
    rng: makeRng(seed),
    time: 0,
    level: 0,
    score: 0,
    combo: 0,
    bestCombo: 0,
    comboTimer: 0,
    lives: START_LIVES,
    invuln: 0,
    over: false,
    lampsLit: 0,
    player: { ring: 1, target: 1, ringPos: 1, angle: -Math.PI / 2, switchT: 0 },
    entities,
    events,
    eventCount: 0,
    shadeTimer: 1.6,
    lampTimer: 0,
    flareTimer: 18,
  };
  return s;
}

function pushEvent(s, type, ring, angle, value) {
  if (s.eventCount >= MAX_EVENTS) return;
  const e = s.events[s.eventCount++];
  e.type = type; e.ring = ring; e.angle = angle; e.value = value;
}

function spawn(s, kind, ring, angle, speed, life) {
  const list = s.entities;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e.active) {
      e.active = true; e.kind = kind; e.ring = ring; e.angle = wrapAngle(angle);
      e.speed = speed; e.age = 0; e.life = life;
      return e;
    }
  }
  return null;
}

export function countKind(s, kind) {
  let n = 0;
  const list = s.entities;
  for (let i = 0; i < list.length; i++) if (list[i].active && list[i].kind === kind) n++;
  return n;
}

/** Request a hop to an adjacent ring: dir = +1 outward, -1 inward. Returns true if it moved. */
export function switchRing(s, dir) {
  if (s.over) return false;
  const p = s.player;
  const next = p.target + (dir > 0 ? 1 : -1);
  if (next < 0 || next >= RING_COUNT) return false;
  p.target = next;
  p.switchT = SWITCH_TIME;
  pushEvent(s, EV_SWITCH, next, p.angle, dir);
  return true;
}

/** Pick a spawn angle on the far side of the player so nothing appears on top of them. */
function farAngle(s, spread) {
  return s.player.angle + Math.PI + (s.rng() - 0.5) * spread;
}

/** Is an entity on ring `ring` at `angle` touching the player? */
export function touchesPlayer(s, ring, angle, arc) {
  const p = s.player;
  if (Math.abs(p.ringPos - ring) > 0.4) return false;
  return angleDiff(p.angle, angle) * RING_RADII[ring] < arc;
}

/** Advance the simulation by dt seconds. Events of this step are in s.events[0..eventCount). */
export function step(s, dt) {
  s.eventCount = 0;
  if (s.over) return;
  s.time += dt;
  const lvl = Math.floor(s.time / LEVEL_TIME);
  if (lvl !== s.level) { s.level = lvl; pushEvent(s, EV_LEVEL, 0, 0, lvl); }
  const P = levelParams(s.level);
  const p = s.player;

  // Player: smooth hop between rings, constant tangential speed (clockwise = +angle).
  if (p.ringPos !== p.target) {
    const k = Math.min(1, dt / Math.max(p.switchT, 1e-4));
    p.ringPos += (p.target - p.ringPos) * k;
    p.switchT = Math.max(0, p.switchT - dt);
    if (Math.abs(p.ringPos - p.target) < 0.02 || p.switchT === 0) p.ringPos = p.target;
  }
  p.ring = Math.round(p.ringPos);
  const r = RING_RADII[0] + (RING_RADII[RING_COUNT - 1] - RING_RADII[0]) * (p.ringPos / (RING_COUNT - 1));
  p.angle = wrapAngle(p.angle + (P.playerSpeed / r) * dt);

  if (s.invuln > 0) s.invuln = Math.max(0, s.invuln - dt);
  if (s.combo > 0) {
    s.comboTimer -= dt;
    if (s.comboTimer <= 0) { pushEvent(s, EV_COMBO_LOST, p.ring, p.angle, s.combo); s.combo = 0; s.comboTimer = 0; }
  }

  // Spawning
  s.shadeTimer -= dt;
  if (s.shadeTimer <= 0) {
    s.shadeTimer = P.shadeInterval * (0.75 + s.rng() * 0.5);
    if (countKind(s, KIND_SHADE) < P.maxShades) {
      const ring = Math.floor(s.rng() * RING_COUNT);
      const dir = s.level >= 3 && s.rng() < 0.3 ? 1 : -1; // later shades may chase clockwise
      const spd = P.shadeSpeed * (0.8 + s.rng() * 0.4) * (dir > 0 ? 0.55 : 1);
      spawn(s, KIND_SHADE, ring, farAngle(s, 2.2), dir * spd, P.shadeLife);
    }
  }
  s.lampTimer -= dt;
  if (s.lampTimer <= 0) {
    s.lampTimer = 0.6;
    if (countKind(s, KIND_LAMP) < 3) {
      const ring = Math.floor(s.rng() * RING_COUNT);
      spawn(s, KIND_LAMP, ring, farAngle(s, 3.6), 0, 9);
    }
  }
  s.flareTimer -= dt;
  if (s.flareTimer <= 0) {
    s.flareTimer = 20 + s.rng() * 10;
    if (countKind(s, KIND_FLARE) === 0) spawn(s, KIND_FLARE, Math.floor(s.rng() * RING_COUNT), farAngle(s, 2), 0, 8);
  }

  // Entities
  const list = s.entities;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e.active) continue;
    e.age += dt;
    if (e.age >= e.life) { e.active = false; continue; }
    if (e.speed !== 0) e.angle = wrapAngle(e.angle + (e.speed / RING_RADII[e.ring]) * dt);
    if (e.kind === KIND_SHADE) {
      if (e.age > 0.5 && s.invuln === 0 && touchesPlayer(s, e.ring, e.angle, HIT_ARC)) {
        e.active = false;
        s.lives -= 1;
        s.invuln = 1.5;
        if (s.combo > 0) pushEvent(s, EV_COMBO_LOST, e.ring, e.angle, s.combo);
        s.combo = 0; s.comboTimer = 0;
        pushEvent(s, EV_HIT, e.ring, e.angle, s.lives);
        if (s.lives <= 0) { s.over = true; pushEvent(s, EV_OVER, e.ring, e.angle, s.score); return; }
      }
    } else if (touchesPlayer(s, e.ring, e.angle, LAMP_ARC)) {
      e.active = false;
      if (e.kind === KIND_LAMP) {
        s.combo += 1;
        if (s.combo > s.bestCombo) s.bestCombo = s.combo;
        s.comboTimer = COMBO_WINDOW;
        const pts = 10 * multiplierFor(s.combo);
        s.score += pts;
        s.lampsLit += 1;
        pushEvent(s, EV_LAMP, e.ring, e.angle, pts);
      } else {
        let cleared = 0;
        for (let j = 0; j < list.length; j++) {
          const o = list[j];
          if (o.active && o.kind === KIND_SHADE) { o.active = false; cleared++; pushEvent(s, EV_FLARE, o.ring, o.angle, 0); }
        }
        const pts = 25 + cleared * 5;
        s.score += pts;
        pushEvent(s, EV_FLARE, e.ring, e.angle, pts);
      }
    }
  }
}

/** Convert ring/angle to field coordinates (unit circle). */
export function toXY(ring, angle, out) {
  const r = typeof ring === 'number' && ring % 1 !== 0
    ? RING_RADII[0] + (RING_RADII[RING_COUNT - 1] - RING_RADII[0]) * (ring / (RING_COUNT - 1))
    : RING_RADII[ring];
  out.x = Math.cos(angle) * r;
  out.y = Math.sin(angle) * r;
  return out;
}
