// Silk Snare — pure game logic (no DOM). Shared by the game and the node tests.

export const MIN_LEN = 26;
export const MAX_THREADS = 24;
export const MAX_BUGS = 48;
export const MAX_EVENTS = 48;
export const SILK_MAX = 100;
export const HUNGER_MAX = 100;
export const COST_PER_UNIT = 0.1;
export const THREAD_LIFE = 28;
export const THREAD_HP = 3;
export const LEVEL_TIME = 20;
export const COMBO_WINDOW = 1.6;
export const EAT_TIME = 1.3;

// Event type codes
export const EV_SPIN = 1, EV_CATCH = 2, EV_SNAP = 3, EV_CUT = 4, EV_FADE = 5,
  EV_EAT = 6, EV_LEVEL = 7, EV_OVER = 8, EV_ESCAPE = 9;

// Bug kinds
export const GNAT = 0, MOTH = 1, BEETLE = 2, FIREFLY = 3, WASP = 4;
export const KINDS = [
  { name: 'gnat', r: 6, speed: 110, pts: 10, food: 10, dmg: 1, wobble: 20, silk: 4 },
  { name: 'moth', r: 11, speed: 66, pts: 20, food: 16, dmg: 1, wobble: 30, silk: 6 },
  { name: 'beetle', r: 10, speed: 54, pts: 30, food: 22, dmg: 2, wobble: 6, silk: 6 },
  { name: 'firefly', r: 7, speed: 84, pts: 50, food: 12, dmg: 1, wobble: 38, silk: 40 },
  { name: 'wasp', r: 9, speed: 128, pts: 0, food: 0, dmg: 99, wobble: 12, silk: 0 },
];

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

/** Do segments p1-p2 and p3-p4 intersect? Returns param along p1-p2 in [0,1] or -1. */
export function segIntersect(x1, y1, x2, y2, x3, y3, x4, y4) {
  const d = (x2 - x1) * (y4 - y3) - (y2 - y1) * (x4 - x3);
  if (d === 0) return -1;
  const t = ((x3 - x1) * (y4 - y3) - (y3 - y1) * (x4 - x3)) / d;
  const u = ((x3 - x1) * (y2 - y1) - (y3 - y1) * (x2 - x1)) / d;
  if (t < 0 || t > 1 || u < 0 || u > 1) return -1;
  return t;
}

/** Param (0..1) of the closest point on segment a-b to p. */
export function closestParam(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return 0;
  let u = ((px - ax) * dx + (py - ay) * dy) / l2;
  return u < 0 ? 0 : u > 1 ? 1 : u;
}

export function threadCost(x1, y1, x2, y2) {
  return Math.hypot(x2 - x1, y2 - y1) * COST_PER_UNIT;
}

export function levelParams(level) {
  const l = level - 1;
  return {
    interval: Math.max(0.42, 1.55 - 0.12 * l),
    speedMul: 1 + 0.07 * l,
    waspChance: l === 0 ? 0 : Math.min(0.3, 0.05 + 0.035 * l),
    drain: 3.4 + 0.55 * l,
  };
}

export function createState(w, h, seed = 1) {
  const s = {
    w, h, seed,
    margin: 34,
    rng: mulberry32(seed),
    time: 0, level: 1, score: 0, combo: 0, lastCatch: -99, caught: 0,
    silk: SILK_MAX, hunger: HUNGER_MAX, over: false,
    spawnT: 0.6,
    anchors: [],
    threads: [], bugs: [], events: [], evCount: 0,
    lp: levelParams(1),
  };
  for (let i = 0; i < MAX_THREADS; i++) {
    s.threads.push({ active: false, x1: 0, y1: 0, x2: 0, y2: 0, hp: 0, age: 0, vib: 0, id: 0 });
  }
  for (let i = 0; i < MAX_BUGS; i++) {
    s.bugs.push({ active: false, kind: 0, sx: 0, sy: 0, ex: 0, ey: 0, t: 0, dur: 1, x: 0, y: 0, px: 0, py: 0,
      phase: 0, amp: 0, stuck: false, stuckT: 0, thread: -1, u: 0, threadId: 0 });
  }
  for (let i = 0; i < MAX_EVENTS; i++) s.events.push({ type: 0, x: 0, y: 0, a: 0, b: 0 });
  buildAnchors(s);
  return s;
}

function buildAnchors(s) {
  const m = s.margin, r = s.rng;
  const x0 = m, y0 = m, x1 = s.w - m, y1 = s.h - m;
  const pts = s.anchors;
  pts.push({ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x0, y: y1 }, { x: x1, y: y1 });
  const sp = 78;
  const nx = Math.max(2, Math.round((x1 - x0) / sp));
  for (let i = 1; i < nx; i++) {
    const fx = x0 + ((x1 - x0) * (i + (r() - 0.5) * 0.4)) / nx;
    pts.push({ x: fx, y: y0 });
    const fx2 = x0 + ((x1 - x0) * (i + (r() - 0.5) * 0.4)) / nx;
    pts.push({ x: fx2, y: y1 });
  }
  const ny = Math.max(2, Math.round((y1 - y0) / sp));
  for (let i = 1; i < ny; i++) {
    pts.push({ x: x0, y: y0 + ((y1 - y0) * (i + (r() - 0.5) * 0.4)) / ny });
    pts.push({ x: x1, y: y0 + ((y1 - y0) * (i + (r() - 0.5) * 0.4)) / ny });
  }
  // a few interior twig knots, kept apart from each other
  let tries = 0, added = 0;
  while (added < 3 && tries < 200) {
    tries++;
    const x = x0 + 70 + r() * (x1 - x0 - 140), y = y0 + 70 + r() * (y1 - y0 - 140);
    let ok = true;
    for (let i = pts.length - added; i < pts.length; i++) {
      if (Math.hypot(pts[i].x - x, pts[i].y - y) < 150) ok = false;
    }
    if (ok) { pts.push({ x, y, inner: true }); added++; }
  }
}

export function clearEvents(s) { s.evCount = 0; }

function emit(s, type, x, y, a = 0, b = 0) {
  if (s.evCount >= MAX_EVENTS) return;
  const e = s.events[s.evCount++];
  e.type = type; e.x = x; e.y = y; e.a = a; e.b = b;
}

export function insideFrame(s, x, y) {
  const m = s.margin - 0.5;
  return x >= m && x <= s.w - m && y >= m && y <= s.h - m;
}

/**
 * Find a point a thread can attach to near (x,y): an anchor twig, or a point on a live thread.
 * Writes into out {kind, x, y}: kind 1 = anchor, 2 = thread, 0 = none. Returns out.kind.
 */
export function findSnap(s, x, y, radius, out) {
  let best = radius * radius, kind = 0, bx = 0, by = 0;
  for (let i = 0; i < s.anchors.length; i++) {
    const a = s.anchors[i];
    const d = (a.x - x) * (a.x - x) + (a.y - y) * (a.y - y);
    if (d <= best) { best = d; kind = 1; bx = a.x; by = a.y; }
  }
  if (kind === 0) {
    const r2 = radius * 0.8 * radius * 0.8;
    best = r2;
    for (let i = 0; i < MAX_THREADS; i++) {
      const t = s.threads[i];
      if (!t.active) continue;
      const u = closestParam(x, y, t.x1, t.y1, t.x2, t.y2);
      const cx = t.x1 + (t.x2 - t.x1) * u, cy = t.y1 + (t.y2 - t.y1) * u;
      const d = (cx - x) * (cx - x) + (cy - y) * (cy - y);
      if (d <= best) { best = d; kind = 2; bx = cx; by = cy; }
    }
  }
  out.kind = kind; out.x = bx; out.y = by;
  return kind;
}

/** 0 = ok, 1 = too short, 2 = not enough silk, 3 = outside frame */
export function checkThread(s, x1, y1, x2, y2) {
  if (!insideFrame(s, x1, y1) || !insideFrame(s, x2, y2)) return 3;
  if (Math.hypot(x2 - x1, y2 - y1) < MIN_LEN) return 1;
  if (threadCost(x1, y1, x2, y2) > s.silk + 1e-9) return 2;
  return 0;
}

let threadSerial = 0;
export function addThread(s, x1, y1, x2, y2) {
  if (s.over || checkThread(s, x1, y1, x2, y2) !== 0) return -1;
  let idx = -1, oldest = -1, oldAge = -1;
  for (let i = 0; i < MAX_THREADS; i++) {
    const t = s.threads[i];
    if (!t.active) { idx = i; break; }
    if (t.age > oldAge) { oldAge = t.age; oldest = i; }
  }
  if (idx < 0) { removeThread(s, oldest, EV_FADE); idx = oldest; }
  const t = s.threads[idx];
  t.active = true; t.x1 = x1; t.y1 = y1; t.x2 = x2; t.y2 = y2;
  t.hp = THREAD_HP; t.age = 0; t.vib = 0.6; t.id = ++threadSerial;
  const cost = threadCost(x1, y1, x2, y2);
  s.silk -= cost;
  emit(s, EV_SPIN, (x1 + x2) / 2, (y1 + y2) / 2, Math.hypot(x2 - x1, y2 - y1), idx);
  return idx;
}

function removeThread(s, i, evType) {
  const t = s.threads[i];
  if (!t.active) return;
  t.active = false;
  emit(s, evType, (t.x1 + t.x2) / 2, (t.y1 + t.y2) / 2, i, 0);
}

export function spawnBug(s, kind) {
  let b = null;
  for (let i = 0; i < MAX_BUGS; i++) if (!s.bugs[i].active) { b = s.bugs[i]; break; }
  if (!b) return null;
  const r = s.rng, w = s.w, h = s.h, pad = 24;
  const side = Math.floor(r() * 4);
  const a = 0.1 + r() * 0.8, c = 0.1 + r() * 0.8;
  if (side === 0) { b.sx = -pad; b.sy = h * a; b.ex = w + pad; b.ey = h * c; }
  else if (side === 1) { b.sx = w + pad; b.sy = h * a; b.ex = -pad; b.ey = h * c; }
  else if (side === 2) { b.sx = w * a; b.sy = -pad; b.ex = w * c; b.ey = h + pad; }
  else { b.sx = w * a; b.sy = h + pad; b.ex = w * c; b.ey = -pad; }
  const k = KINDS[kind];
  const speed = k.speed * s.lp.speedMul * (0.85 + r() * 0.3);
  b.active = true; b.kind = kind; b.t = 0;
  b.dur = Math.hypot(b.ex - b.sx, b.ey - b.sy) / speed;
  b.x = b.px = b.sx; b.y = b.py = b.sy;
  b.phase = r() * Math.PI * 2; b.amp = k.wobble * (0.6 + r() * 0.8);
  b.stuck = false; b.stuckT = 0; b.thread = -1; b.u = 0; b.threadId = 0;
  return b;
}

export function pickKind(s) {
  const r = s.rng();
  if (r < s.lp.waspChance) return WASP;
  const q = s.rng();
  if (q < 0.05) return FIREFLY;
  if (s.level >= 2 && q < 0.22) return BEETLE;
  if (q < 0.5) return MOTH;
  return GNAT;
}

function bugPos(b) {
  const t = b.t;
  const dx = b.ex - b.sx, dy = b.ey - b.sy;
  const len = Math.hypot(dx, dy) || 1;
  const wob = Math.sin(t * 9 + b.phase) * b.amp * Math.sin(Math.PI * Math.min(1, t));
  b.x = b.sx + dx * t + (-dy / len) * wob;
  b.y = b.sy + dy * t + (dx / len) * wob;
}

/** Find the first live thread the bug crossed while moving px,py -> x,y. */
function hitThread(s, b) {
  const rr = KINDS[b.kind].r * 0.6;
  let best = 2, bi = -1;
  for (let i = 0; i < MAX_THREADS; i++) {
    const t = s.threads[i];
    if (!t.active) continue;
    let p = segIntersect(b.px, b.py, b.x, b.y, t.x1, t.y1, t.x2, t.y2);
    if (p < 0) {
      const u = closestParam(b.x, b.y, t.x1, t.y1, t.x2, t.y2);
      const cx = t.x1 + (t.x2 - t.x1) * u, cy = t.y1 + (t.y2 - t.y1) * u;
      if ((cx - b.x) * (cx - b.x) + (cy - b.y) * (cy - b.y) <= rr * rr) p = 1;
    }
    if (p >= 0 && p < best) { best = p; bi = i; }
  }
  return bi;
}

function catchBug(s, b, ti) {
  const t = s.threads[ti];
  const k = KINDS[b.kind];
  const u = closestParam(b.x, b.y, t.x1, t.y1, t.x2, t.y2);
  b.x = t.x1 + (t.x2 - t.x1) * u; b.y = t.y1 + (t.y2 - t.y1) * u;
  b.stuck = true; b.stuckT = 0; b.thread = ti; b.u = u; b.threadId = t.id;
  if (s.time - s.lastCatch <= COMBO_WINDOW) s.combo = Math.min(8, s.combo + 1); else s.combo = 1;
  s.lastCatch = s.time;
  const pts = k.pts * s.combo;
  s.score += pts; s.caught++;
  s.hunger = Math.min(HUNGER_MAX, s.hunger + k.food);
  s.silk = Math.min(SILK_MAX, s.silk + k.silk);
  t.vib = 1;
  emit(s, EV_CATCH, b.x, b.y, pts, b.kind);
  t.hp -= k.dmg;
  if (t.hp <= 0) removeThread(s, ti, EV_SNAP);
}

export function step(s, dt) {
  if (s.over) return;
  s.time += dt;
  const lvl = 1 + Math.floor(s.time / LEVEL_TIME);
  if (lvl !== s.level) { s.level = lvl; s.lp = levelParams(lvl); emit(s, EV_LEVEL, s.w / 2, s.h / 2, lvl); }
  s.silk = Math.min(SILK_MAX, s.silk + 5 * dt);
  s.hunger -= s.lp.drain * dt;
  if (s.time - s.lastCatch > COMBO_WINDOW) s.combo = 0;

  for (let i = 0; i < MAX_THREADS; i++) {
    const t = s.threads[i];
    if (!t.active) continue;
    t.age += dt;
    t.vib *= Math.exp(-3 * dt);
    if (t.age >= THREAD_LIFE) removeThread(s, i, EV_FADE);
  }

  s.spawnT -= dt;
  if (s.spawnT <= 0) {
    spawnBug(s, pickKind(s));
    s.spawnT += s.lp.interval * (0.7 + s.rng() * 0.6);
  }

  for (let i = 0; i < MAX_BUGS; i++) {
    const b = s.bugs[i];
    if (!b.active) continue;
    if (b.stuck) {
      b.stuckT += dt;
      const t = s.threads[b.thread];
      const held = t.active && t.id === b.threadId;
      if (held) { b.x = t.x1 + (t.x2 - t.x1) * b.u; b.y = t.y1 + (t.y2 - t.y1) * b.u; }
      if (b.stuckT >= EAT_TIME) { b.active = false; emit(s, EV_EAT, b.x, b.y, b.kind, held ? 1 : 0); }
      continue;
    }
    b.px = b.x; b.py = b.y;
    b.t += dt / b.dur;
    if (b.t >= 1) { b.active = false; emit(s, EV_ESCAPE, b.x, b.y, b.kind); continue; }
    bugPos(b);
    const ti = hitThread(s, b);
    if (ti < 0) continue;
    if (b.kind === WASP) {
      const t = s.threads[ti];
      // cut the thread; anything stuck on it drops (still counted as caught)
      t.vib = 1;
      removeThread(s, ti, EV_CUT);
    } else {
      catchBug(s, b, ti);
    }
  }

  if (s.hunger <= 0) {
    s.hunger = 0; s.over = true;
    emit(s, EV_OVER, s.w / 2, s.h / 2, s.score);
  }
}
