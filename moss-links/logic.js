// Moss Links — pure game logic: course generation, ball physics, scoring.
// No DOM access here so it can be tested in node.

export const W = 100;          // world width (units)
export const H = 160;          // world height (units)
export const BALL_R = 2.2;
export const CUP_R = 3.4;
export const MAX_SPEED = 160;  // speed of a full-power putt (units / s)
export const HOLES = 9;
export const MAX_STROKES = 8;
export const SINK_SPEED = 78;  // faster than this and the ball lips out
export const STOP_SPEED = 1.5;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rnd = (rng, a, b) => a + (b - a) * rng();
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/* ------------------------------------------------------------------ */
/* Geometry helpers                                                    */
/* ------------------------------------------------------------------ */

export function distToRect(px, py, r) {
  const cx = clamp(px, r.x, r.x + r.w);
  const cy = clamp(py, r.y, r.y + r.h);
  return Math.hypot(px - cx, py - cy);
}

export function moverOffset(m, t) {
  return m.ax * Math.sin((Math.PI * 2 * t) / m.period + m.phase);
}

export function moverVelocity(m, t) {
  return ((m.ax * Math.PI * 2) / m.period) * Math.cos((Math.PI * 2 * t) / m.period + m.phase);
}

/* ------------------------------------------------------------------ */
/* Course generation                                                   */
/* ------------------------------------------------------------------ */

const TEMPLATES = ['open', 'dogleg', 'gate', 'zigzag', 'pond', 'gate', 'dogleg', 'zigzag', 'pond'];

function buildTemplate(kind, rng, d) {
  const h = { walls: [], bumpers: [], sand: [], water: [], movers: [], tee: { x: 50, y: 146 }, cup: { x: 50, y: 22 } };
  const flip = rng() < 0.5;
  const fx = (x) => (flip ? W - x : x);
  const fr = (r) => (flip ? { x: W - r.x - r.w, y: r.y, w: r.w, h: r.h } : r);
  switch (kind) {
    case 'open': {
      h.tee.x = rnd(rng, 30, 70);
      h.cup.x = rnd(rng, 25, 75);
      h.cup.y = rnd(rng, 26, 40);
      h.tee.y = rnd(rng, 135, 146);
      break;
    }
    case 'dogleg': {
      const y = rnd(rng, 70, 90);
      const len = rnd(rng, 60, 72);
      h.walls.push(fr({ x: 0, y, w: len, h: 6 }));
      h.tee.x = fx(rnd(rng, 15, 35));
      h.cup.x = fx(rnd(rng, 15, 35));
      h.cup.y = rnd(rng, 20, 40);
      break;
    }
    case 'gate': {
      const y = rnd(rng, 65, 95);
      const gap = rnd(rng, 22, 30) - d * 6;
      const gx = rnd(rng, 8, W - 8 - gap);
      if (gx > 0.5) h.walls.push({ x: 0, y, w: gx, h: 5 });
      if (gx + gap < W - 0.5) h.walls.push({ x: gx + gap, y, w: W - gx - gap, h: 5 });
      h.tee.x = rnd(rng, 20, 80);
      h.cup.x = rnd(rng, 20, 80);
      break;
    }
    case 'zigzag': {
      const len = rnd(rng, 58, 66);
      h.walls.push(fr({ x: 0, y: rnd(rng, 100, 112), w: len, h: 5 }));
      h.walls.push(fr({ x: W - len, y: rnd(rng, 48, 60), w: len, h: 5 }));
      h.tee.x = fx(rnd(rng, 20, 40));
      h.tee.y = 148;
      h.cup.x = fx(rnd(rng, 20, 40));
      h.cup.y = rnd(rng, 18, 30);
      break;
    }
    case 'pond': {
      const r = rnd(rng, 16, 22);
      h.water.push({ x: fx(rnd(rng, 40, 58)), y: rnd(rng, 70, 90), r });
      if (rng() < 0.6) h.water.push({ x: fx(rnd(rng, 65, 85)), y: rnd(rng, 40, 60), r: rnd(rng, 7, 10) });
      h.tee.x = rnd(rng, 25, 75);
      h.cup.x = rnd(rng, 25, 75);
      break;
    }
  }
  return h;
}

function farFromKeyPoints(h, x, y, minD) {
  return Math.hypot(x - h.tee.x, y - h.tee.y) > minD && Math.hypot(x - h.cup.x, y - h.cup.y) > minD;
}

// Gap between two axis-aligned rectangles (0 when they touch or overlap).
function rectGap(a, b) {
  const dx = Math.max(0, a.x - (b.x + b.w), b.x - (a.x + a.w));
  const dy = Math.max(0, a.y - (b.y + b.h), b.y - (a.y + a.h));
  return Math.hypot(dx, dy);
}

// Space needed between two solid obstacles so the ball never gets pinched between them.
const PINCH = BALL_R * 2 + 1;

/**
 * Is a new feature clear of everything already on the hole?
 * shape: { x, y, r } circle or { x, y, w, h } rectangle.
 * solidGap: gap required from walls and bumpers; floorGap: gap required from sand and water.
 */
export function isClear(h, shape, solidGap, floorGap) {
  const isRect = shape.w !== undefined;
  const gapToCircle = (c) => (isRect ? distToRect(c.x, c.y, shape) : Math.hypot(c.x - shape.x, c.y - shape.y) - shape.r) - c.r;
  const gapToRect = (r) => (isRect ? rectGap(shape, r) : distToRect(shape.x, shape.y, r) - shape.r);
  for (const w of h.walls) if (gapToRect(w) < solidGap) return false;
  for (const b of h.bumpers) if (gapToCircle(b) < solidGap) return false;
  for (const m of h.movers) if (gapToRect(moverTrack(m)) < solidGap) return false;
  for (const s of h.sand) if (gapToCircle(s) < floorGap) return false;
  for (const p of h.water) if (gapToCircle(p) < floorGap) return false;
  return true;
}

/** The full rectangle a moving blocker sweeps through. */
export function moverTrack(m) {
  return { x: m.x - m.ax, y: m.y, w: m.w + m.ax * 2, h: m.h };
}

function addExtras(h, rng, d, index) {
  const n = 1 + Math.round(d * 4 + rng());
  for (let i = 0; i < n; i++) {
    const x = rnd(rng, 10, W - 10);
    const y = rnd(rng, 40, 128);
    if (!farFromKeyPoints(h, x, y, 15)) continue;
    const roll = rng();
    let item, list, solid;
    if (roll < 0.32) { item = { x, y, r: rnd(rng, 3, 4.5) }; list = h.bumpers; solid = true; }
    else if (roll < 0.58) { item = { x, y, r: rnd(rng, 7, 11) }; list = h.sand; }
    else if (roll < 0.78 && index > 1) { item = { x, y, r: rnd(rng, 5, 8) }; list = h.water; }
    else {
      const horiz = rng() < 0.5;
      const len = rnd(rng, 12, 22);
      item = horiz ? { x: x - len / 2, y: y - 2, w: len, h: 4 } : { x: x - 2, y: y - len / 2, w: 4, h: len };
      list = h.walls; solid = true;
    }
    // Solids keep a ball-wide gap from other solids; floor patches (sand, water) never overlap anything.
    if (solid ? isClear(h, item, PINCH, 0.5) : isClear(h, item, 0.5, 1)) list.push(item);
  }
  // Sand trap guarding the cup on later holes.
  if (index >= 3 && rng() < 0.6) {
    const a = rnd(rng, 0, Math.PI * 2);
    const sx = h.cup.x + Math.cos(a) * 12, sy = h.cup.y + Math.sin(a) * 12;
    const trap = { x: sx, y: sy, r: 7 };
    if (sx > 6 && sx < W - 6 && sy > 6 && isClear(h, trap, 0.5, 1)) h.sand.push(trap);
  }
  // Moving blockers from hole 5. Their whole sweep must stay clear of walls, bumpers and ponds.
  if (index >= 4) {
    const count = index >= 7 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const w = rnd(rng, 12, 16);
      const ax = rnd(rng, 22, 34);
      const period = rnd(rng, 2.6, 4.2) - d * 0.6;
      const phase = rnd(rng, 0, 6.28);
      for (let tries = 0; tries < 8; tries++) {
        const y = rnd(rng, 40, 125);
        if (Math.abs(y - h.tee.y) < 14 || Math.abs(y - h.cup.y) < 14) continue;
        const m = { x: W / 2 - w / 2, y, w, h: 4, ax, period, phase };
        if (!isClear(h, moverTrack(m), PINCH, 0.5)) continue;
        h.movers.push(m);
        break;
      }
    }
  }
}

/** Grid path search (ball-sized clearance) from tee to cup. Returns path length in units or -1. */
export function pathLength(h, cell = 2) {
  const gw = Math.ceil(W / cell), gh = Math.ceil(H / cell);
  const blocked = new Uint8Array(gw * gh);
  const pad = BALL_R + 0.4;
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      const x = (gx + 0.5) * cell, y = (gy + 0.5) * cell;
      let b = x < pad || y < pad || x > W - pad || y > H - pad;
      for (let i = 0; !b && i < h.walls.length; i++) b = distToRect(x, y, h.walls[i]) < pad;
      for (let i = 0; !b && i < h.water.length; i++) b = Math.hypot(x - h.water[i].x, y - h.water[i].y) < h.water[i].r + 0.5;
      for (let i = 0; !b && i < h.bumpers.length; i++) b = Math.hypot(x - h.bumpers[i].x, y - h.bumpers[i].y) < h.bumpers[i].r + pad;
      blocked[gy * gw + gx] = b ? 1 : 0;
    }
  }
  const idx = (p) => Math.min(gh - 1, Math.floor(p.y / cell)) * gw + Math.min(gw - 1, Math.floor(p.x / cell));
  const start = idx(h.tee), goal = idx(h.cup);
  if (blocked[start] || blocked[goal]) return -1;
  const dist = new Int32Array(gw * gh).fill(-1);
  const queue = new Int32Array(gw * gh);
  let qh = 0, qt = 0;
  queue[qt++] = start; dist[start] = 0;
  while (qh < qt) {
    const c = queue[qh++];
    if (c === goal) return dist[c] * cell;
    const cx = c % gw, cy = (c / gw) | 0;
    const nb = [c - 1, c + 1, c - gw, c + gw];
    const ok = [cx > 0, cx < gw - 1, cy > 0, cy < gh - 1];
    for (let k = 0; k < 4; k++) {
      if (!ok[k]) continue;
      const n = nb[k];
      if (blocked[n] || dist[n] >= 0) continue;
      dist[n] = dist[c] + 1;
      queue[qt++] = n;
    }
  }
  return -1;
}

export function computePar(h, len) {
  const hazards = h.water.length + h.movers.length + (h.sand.length > 1 ? 1 : 0);
  let par = 2;
  if (len > 140) par++;
  if (len > 210) par++;
  if (hazards >= 3) par++;
  return clamp(par, 2, 5);
}

/** Deterministic hole for (seed, index). Always returns a playable hole. */
export function generateHole(seed, index) {
  const rng = mulberry32((seed * 7919 + index * 104729 + 17) >>> 0);
  const d = index / (HOLES - 1);
  const kind = TEMPLATES[index % TEMPLATES.length];
  for (let attempt = 0; attempt < 60; attempt++) {
    const h = buildTemplate(attempt < 40 ? kind : 'open', rng, d);
    if (attempt < 50) addExtras(h, rng, d, index);
    const len = pathLength(h);
    if (len < 0) continue;
    if (Math.hypot(h.tee.x - h.cup.x, h.tee.y - h.cup.y) < 60) continue;
    h.index = index;
    h.kind = kind;
    h.pathLen = len;
    h.par = computePar(h, len);
    return h;
  }
  // Fallback: a plain straight hole.
  const h = { walls: [], bumpers: [], sand: [], water: [], movers: [], tee: { x: 50, y: 146 }, cup: { x: 50, y: 22 }, index, kind: 'open' };
  h.pathLen = pathLength(h);
  h.par = 2;
  return h;
}

export function generateCourse(seed) {
  const holes = [];
  for (let i = 0; i < HOLES; i++) holes.push(generateHole(seed, i));
  return holes;
}

/* ------------------------------------------------------------------ */
/* Physics                                                             */
/* ------------------------------------------------------------------ */

export function createBall(x, y) {
  return { x, y, vx: 0, vy: 0 };
}

/** Events written by stepBall (reused object to avoid allocations). */
export function createEvents() {
  return { wall: 0, bumper: -1, splash: false, sunk: false, sand: false, lip: false };
}

export function resetEvents(e) {
  e.wall = 0; e.bumper = -1; e.splash = false; e.sunk = false; e.sand = false; e.lip = false;
}

const REST_WALL = 0.72;
const REST_BUMPER = 1.15;

function collideRect(b, r, ev, mvx) {
  const cx = clamp(b.x, r.x, r.x + r.w);
  const cy = clamp(b.y, r.y, r.y + r.h);
  let dx = b.x - cx, dy = b.y - cy;
  let d = Math.hypot(dx, dy);
  if (d >= BALL_R) return;
  if (d < 1e-6) {
    // Centre inside the rectangle: push out along the shallowest axis.
    const left = b.x - r.x, right = r.x + r.w - b.x, top = b.y - r.y, bottom = r.y + r.h - b.y;
    const m = Math.min(left, right, top, bottom);
    if (m === left) { dx = -1; dy = 0; } else if (m === right) { dx = 1; dy = 0; } else if (m === top) { dx = 0; dy = -1; } else { dx = 0; dy = 1; }
    b.x = (dx < 0 ? r.x : dx > 0 ? r.x + r.w : b.x) + dx * BALL_R;
    b.y = (dy < 0 ? r.y : dy > 0 ? r.y + r.h : b.y) + dy * BALL_R;
    d = 1;
  } else {
    dx /= d; dy /= d;
    b.x = cx + dx * BALL_R;
    b.y = cy + dy * BALL_R;
  }
  const rvx = b.vx - mvx;
  const vn = rvx * dx + b.vy * dy;
  if (vn < 0) {
    b.vx -= (1 + REST_WALL) * vn * dx;
    b.vy -= (1 + REST_WALL) * vn * dy;
    if (-vn > ev.wall) ev.wall = -vn;
  }
  if (mvx !== 0 && dx !== 0) b.vx += mvx * 0.15;
}

/**
 * Advance the ball by dt seconds at course time t. Mutates b and ev.
 * Returns true while the ball is still moving.
 */
export function stepBall(h, b, t, dt, ev) {
  let inSand = false;
  for (let i = 0; i < h.sand.length; i++) {
    const s = h.sand[i];
    const dx = b.x - s.x, dy = b.y - s.y;
    if (dx * dx + dy * dy < s.r * s.r) { inSand = true; break; }
  }
  if (inSand) ev.sand = true;

  // Rolling friction: proportional damping plus constant deceleration.
  let speed = Math.hypot(b.vx, b.vy);
  if (speed > 0) {
    const damp = inSand ? 2.4 : 0.55;
    const decel = inSand ? 150 : 28;
    let s = speed * Math.exp(-damp * dt) - decel * dt;
    if (s < 0) s = 0;
    const k = s / speed;
    b.vx *= k; b.vy *= k;
    speed = s;
  }

  // Cup: gentle pull when slow and close, sink if slow enough.
  const cdx = h.cup.x - b.x, cdy = h.cup.y - b.y;
  const cd = Math.hypot(cdx, cdy);
  if (cd < CUP_R) {
    if (speed < SINK_SPEED) { ev.sunk = true; b.vx = 0; b.vy = 0; b.x = h.cup.x; b.y = h.cup.y; return false; }
    // Lip: deflect a little and lose speed.
    b.vx = b.vx * 0.9 + (cdx / (cd || 1)) * 12;
    b.vy = b.vy * 0.9 + (cdy / (cd || 1)) * 12;
    ev.lip = true;
  } else if (cd < CUP_R * 2.2 && speed < 45 && speed > 0) {
    b.vx += (cdx / cd) * 20 * dt;
    b.vy += (cdy / cd) * 20 * dt;
  }

  b.x += b.vx * dt;
  b.y += b.vy * dt;

  // Field boundary.
  if (b.x < BALL_R) { b.x = BALL_R; if (b.vx < 0) { ev.wall = Math.max(ev.wall, -b.vx); b.vx = -b.vx * REST_WALL; } }
  if (b.x > W - BALL_R) { b.x = W - BALL_R; if (b.vx > 0) { ev.wall = Math.max(ev.wall, b.vx); b.vx = -b.vx * REST_WALL; } }
  if (b.y < BALL_R) { b.y = BALL_R; if (b.vy < 0) { ev.wall = Math.max(ev.wall, -b.vy); b.vy = -b.vy * REST_WALL; } }
  if (b.y > H - BALL_R) { b.y = H - BALL_R; if (b.vy > 0) { ev.wall = Math.max(ev.wall, b.vy); b.vy = -b.vy * REST_WALL; } }

  for (let i = 0; i < h.walls.length; i++) collideRect(b, h.walls[i], ev, 0);

  for (let i = 0; i < h.movers.length; i++) {
    const m = h.movers[i];
    const off = moverOffset(m, t);
    // Temporarily shift the rectangle instead of allocating a new one.
    m.x += off;
    collideRect(b, m, ev, moverVelocity(m, t));
    m.x -= off;
  }

  for (let i = 0; i < h.bumpers.length; i++) {
    const p = h.bumpers[i];
    let dx = b.x - p.x, dy = b.y - p.y;
    const d = Math.hypot(dx, dy);
    const min = p.r + BALL_R;
    if (d < min && d > 1e-6) {
      dx /= d; dy /= d;
      b.x = p.x + dx * min; b.y = p.y + dy * min;
      const vn = b.vx * dx + b.vy * dy;
      if (vn < 0) {
        b.vx -= (1 + REST_BUMPER) * vn * dx;
        b.vy -= (1 + REST_BUMPER) * vn * dy;
        // Bumpers always kick at least a little.
        const out = b.vx * dx + b.vy * dy;
        if (out < 40) { b.vx += dx * (40 - out); b.vy += dy * (40 - out); }
        const s = Math.hypot(b.vx, b.vy);
        if (s > MAX_SPEED) { b.vx *= MAX_SPEED / s; b.vy *= MAX_SPEED / s; }
        ev.bumper = i;
      }
    }
  }

  for (let i = 0; i < h.water.length; i++) {
    const w = h.water[i];
    const dx = b.x - w.x, dy = b.y - w.y;
    if (dx * dx + dy * dy < w.r * w.r) { ev.splash = true; b.vx = 0; b.vy = 0; return false; }
  }

  const sp = Math.hypot(b.vx, b.vy);
  if (sp < STOP_SPEED) { b.vx = 0; b.vy = 0; return false; }
  return true;
}

/** Turn an aim angle (radians, 0 = right, -PI/2 = up) and power 0..1 into a velocity. */
export function shotVelocity(angle, power) {
  const p = clamp(power, 0, 1);
  const s = MAX_SPEED * Math.pow(p, 1.15);
  return { vx: Math.cos(angle) * s, vy: Math.sin(angle) * s };
}

/* ------------------------------------------------------------------ */
/* Scoring                                                             */
/* ------------------------------------------------------------------ */

export function scoreName(strokes, par) {
  if (strokes === 1) return 'Hole in one!';
  const diff = strokes - par;
  if (diff <= -3) return 'Albatross!';
  if (diff === -2) return 'Eagle!';
  if (diff === -1) return 'Birdie!';
  if (diff === 0) return 'Par';
  if (diff === 1) return 'Bogey';
  if (diff === 2) return 'Double bogey';
  return '+' + diff;
}

export function formatRelative(n) {
  if (n === 0) return 'E';
  return n > 0 ? '+' + n : String(n);
}

/** Sum of (strokes - par) over completed holes. */
export function relativeTotal(cards) {
  let t = 0;
  for (const c of cards) t += c.strokes - c.par;
  return t;
}

/** Lower is better. Returns true if `score` should replace `best` (null = no best yet). */
export function isNewBest(score, best) {
  return best === null || best === undefined || score < best;
}

/* ------------------------------------------------------------------ */
/* Course codes and the daily course                                   */
/* ------------------------------------------------------------------ */

/** Local calendar date as "YYYY-MM-DD". */
export function dateKey(date) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

/** Everyone gets the same course on the same calendar day. */
export function dailySeed(key) {
  let h = 2166136261;
  const s = 'moss-links:' + key;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) % 1e9;
}

/** Short, shareable code for a seed (base 36, upper case). */
export function seedToCode(seed) {
  return (seed >>> 0).toString(36).toUpperCase();
}

/** Parse a course code back into a seed. Returns null for anything invalid. */
export function codeToSeed(code) {
  if (typeof code !== 'string') return null;
  const c = code.trim().toUpperCase();
  if (!/^[0-9A-Z]{1,7}$/.test(c)) return null;
  const n = parseInt(c, 36);
  return Number.isFinite(n) && n >= 0 && n <= 0xffffffff ? n : null;
}
