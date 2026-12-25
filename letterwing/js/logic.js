// Letterwing — pure game logic (no DOM). World units: y is up, ground at 0.

export const WORLD = { ceiling: 96, canal: 3 };
export const PHYS = {
  g: 20,            // gravity along the flight path
  drag: 0.25,       // linear drag on airspeed
  pitchUp: 0.72,    // nose-up angle while holding (rad)
  pitchDown: -0.3,  // gliding angle when released
  pitchRate: 3.4,   // how fast the nose turns (rad/s)
  stall: 9,         // below this airspeed the plane stalls
  recover: 15,      // airspeed needed to recover from a stall
  stallPitch: -0.95,
  minVx: 7,         // the wind always carries you forward
  maxSpeed: 46,
  radius: 1.4,
};
export const PICKUP_R = 2.6;
export const CROW_R = 1.9;
export const EV_LETTER = 1, EV_CRASH = 2, EV_STALL = 4, EV_DRAFT = 8, EV_CROW = 16;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 0 at the start, 1 at full difficulty (3.2 km). */
export function difficulty(x) {
  return Math.max(0, Math.min(1, x / 3200));
}

export function createWorld(seed = 1) {
  const w = {
    rng: mulberry32(seed),
    buildings: [], // {x0, x1, h, cx, cw, lift, top}  (cw = 0: no chimney)
    crows: [],     // {x, y0, amp, freq, phase}
    letters: [],   // {x, y, taken}
    nextX: -40,
    lastDraftX: -40,
  };
  // a calm runway of low roofs, then a guaranteed first updraft
  addBuilding(w, 40, 12, false);
  addBuilding(w, 18, 16, false);
  addBuilding(w, 16, 14, true, 42);
  return w;
}

function addBuilding(w, width, h, chimney, lift) {
  const x0 = w.nextX, x1 = x0 + width;
  const b = { x0, x1, h, cx: 0, cw: 0, lift: 0, top: 0 };
  if (chimney) {
    b.cw = 2.4;
    b.cx = x0 + width * (0.3 + 0.4 * w.rng());
    b.lift = lift || 40 + 10 * w.rng();
    b.top = Math.min(WORLD.ceiling - 6, h + 42 + 14 * w.rng());
    w.lastDraftX = b.cx;
  }
  w.buildings.push(b);
  w.nextX = x1;
  return b;
}

/** Keep generating city until nextX >= xMax. */
export function extend(w, xMax) {
  const r = w.rng;
  while (w.nextX < xMax) {
    const d = difficulty(w.nextX);
    // canal gap
    if (r() < 0.12 + 0.12 * d) {
      const gap = 6 + 10 * r() + 8 * d;
      maybeLetterArc(w, w.nextX + gap / 2, 18 + 30 * r(), 3);
      w.nextX += gap;
    }
    const width = 9 + 13 * r();
    let h = 8 + 26 * r() + 10 * d;
    if (r() < 0.06 + 0.12 * d && w.nextX > 300) h = 44 + 16 * r(); // tower
    const draftGap = 70 + 55 * d;
    const needDraft = w.nextX + width - w.lastDraftX > draftGap;
    const chimney = needDraft || r() < 0.32 - 0.14 * d;
    const lift = (38 + 12 * r()) * (1 - 0.15 * d);
    const b = addBuilding(w, width, h, chimney, lift);
    if (chimney) {
      // letters ride the smoke column
      const n = 1 + Math.floor(r() * 3);
      for (let i = 0; i < n; i++) {
        w.letters.push({ x: b.cx + 1.5 * (i % 2 ? 1 : -1) * r(), y: b.h + 14 + i * 7 + 4 * r(), taken: false });
      }
    } else if (r() < 0.5) {
      maybeLetterArc(w, (b.x0 + b.x1) / 2, b.h + 10 + 25 * r(), 3 + Math.floor(r() * 3));
    }
    if (r() < 0.12 + 0.45 * d && w.nextX > 160) {
      const y0 = Math.max(b.h + 10, 26 + 50 * r());
      w.crows.push({
        x: b.x0 + width * r(),
        y0: Math.min(WORLD.ceiling - 10, y0),
        amp: 3 + 9 * r() * (0.4 + d),
        freq: 0.8 + 1.6 * r(),
        phase: r() * 6.283,
      });
    }
  }
}

function maybeLetterArc(w, cx, cy, n) {
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0 : i / (n - 1) - 0.5;
    w.letters.push({ x: cx + t * 10, y: Math.min(WORLD.ceiling - 6, cy + 5 * (1 - 4 * t * t)), taken: false });
  }
}

/** Drop things far behind the camera. Cheap; call once in a while, not every frame. */
export function prune(w, xMin) {
  const keep = (arr, xOf) => {
    let i = 0;
    while (i < arr.length && xOf(arr[i]) < xMin) i++;
    if (i > 0) arr.splice(0, i);
  };
  keep(w.buildings, b => b.x1);
  keep(w.crows, c => c.x + 5);
  keep(w.letters, l => l.x + 5);
}

/** Roof height under x (canal level if there is no building). */
export function roofAt(w, x) {
  const bs = w.buildings;
  for (let i = 0; i < bs.length; i++) {
    const b = bs[i];
    if (x < b.x0) return WORLD.canal;
    if (x < b.x1) {
      if (b.cw && x > b.cx - b.cw / 2 && x < b.cx + b.cw / 2) return b.h + 4; // chimney stack
      return b.h;
    }
  }
  return WORLD.canal;
}

/** Updraft strength at (x, y), 0 if none. */
export function draftAt(w, x, y) {
  const bs = w.buildings;
  for (let i = 0; i < bs.length; i++) {
    const b = bs[i];
    if (b.x0 > x + 6) break;
    if (!b.cw) continue;
    const dx = Math.abs(x - b.cx);
    const half = 4.5 + (y - b.h) * 0.11; // smoke widens as it rises
    if (dx < half && y > b.h && y < b.top) {
      const fadeTop = Math.min(1, (b.top - y) / 12);
      const core = 1 - (dx / half) * 0.5;
      return b.lift * fadeTop * core;
    }
  }
  return 0;
}

export function crowY(c, t) {
  return c.y0 + c.amp * Math.sin(t * c.freq + c.phase);
}

export function createPlane() {
  return { x: 0, y: 34, pitch: -0.1, speed: 22, vy: 0, stalled: false, alive: true, inDraft: false };
}

/**
 * Advance the plane by dt seconds. Returns a bitmask of EV_* events.
 * Collected letters are marked taken; `out.letters` counts how many this step.
 */
export function stepPlane(p, w, hold, dt, t, out) {
  if (!p.alive) return 0;
  let ev = 0;
  if (out) out.letters = 0;
  // stall handling
  if (!p.stalled && p.speed < PHYS.stall) { p.stalled = true; ev |= EV_STALL; }
  else if (p.stalled && p.speed > PHYS.recover) p.stalled = false;
  const target = p.stalled ? PHYS.stallPitch : hold ? PHYS.pitchUp : PHYS.pitchDown;
  const dp = target - p.pitch, maxStep = PHYS.pitchRate * dt;
  p.pitch += Math.abs(dp) < maxStep ? dp : Math.sign(dp) * maxStep;

  const s = Math.sin(p.pitch), c = Math.cos(p.pitch);
  p.speed += (-PHYS.g * s - PHYS.drag * p.speed) * dt;
  if (p.speed < 0) p.speed = 0;
  if (p.speed > PHYS.maxSpeed) p.speed = PHYS.maxSpeed;

  const lift = draftAt(w, p.x, p.y);
  const wasIn = p.inDraft;
  p.inDraft = lift > 0;
  if (p.inDraft && !wasIn) ev |= EV_DRAFT;

  let vx = p.speed * c;
  if (vx < PHYS.minVx) vx = PHYS.minVx;
  let vy = p.speed * s + lift;
  if (p.stalled) vy -= 6;
  // ceiling: a cold wind pushes you back down
  if (p.y > WORLD.ceiling - 8) vy -= (p.y - (WORLD.ceiling - 8)) * 4;
  p.vy = vy;
  p.x += vx * dt;
  p.y += vy * dt;

  // roofs & canal
  if (p.y - PHYS.radius * 0.6 < roofAt(w, p.x + PHYS.radius) || p.y - PHYS.radius * 0.6 < roofAt(w, p.x - PHYS.radius)) {
    p.alive = false;
    return ev | EV_CRASH;
  }
  // crows
  const cr = PHYS.radius + CROW_R;
  for (let i = 0; i < w.crows.length; i++) {
    const k = w.crows[i];
    if (k.x > p.x + 6) break;
    const dx = k.x - p.x, dy = crowY(k, t) - p.y;
    if (dx * dx + dy * dy < cr * cr) { p.alive = false; return ev | EV_CRASH | EV_CROW; }
  }
  // letters
  const lr = PHYS.radius + PICKUP_R;
  for (let i = 0; i < w.letters.length; i++) {
    const l = w.letters[i];
    if (l.x > p.x + 6) break;
    if (l.taken) continue;
    const dx = l.x - p.x, dy = l.y - p.y;
    if (dx * dx + dy * dy < lr * lr) {
      l.taken = true;
      ev |= EV_LETTER;
      if (out) out.letters++;
    }
  }
  return ev;
}

/** Score bookkeeping: distance in metres plus letters with a chain multiplier. */
export function createScore() {
  return { dist: 0, letters: 0, bonus: 0, chain: 0, chainTimer: 0, best: 0 };
}
export const CHAIN_WINDOW = 2.5;
export function addLetter(sc) {
  sc.chain = sc.chainTimer > 0 ? sc.chain + 1 : 1;
  sc.chainTimer = CHAIN_WINDOW;
  sc.letters++;
  const pts = 25 * Math.min(sc.chain, 8);
  sc.bonus += pts;
  if (sc.chain > sc.best) sc.best = sc.chain;
  return pts;
}
export function tickScore(sc, dt, x) {
  sc.dist = Math.max(sc.dist, Math.floor(x / 2));
  if (sc.chainTimer > 0) { sc.chainTimer -= dt; if (sc.chainTimer <= 0) sc.chain = 0; }
}
export function total(sc) { return sc.dist + sc.bonus; }
