// Lumen Lasso — pure game logic (no DOM). Usable from the browser and from node tests.

export const CFG = {
  short: 600,            // world units along the shorter screen side
  speed: 250,            // firefly speed (units/s)
  turnRate: 9,           // how fast the heading eases toward the desired one
  playerR: 11,
  trailMax: 220,         // max trail points
  trailStep: 7,          // min distance between trail samples
  trailLife: 2.6,        // seconds a trail point lives
  hearts: 3,
  lightMax: 100,
  lightDrain: 4.5,       // per second at difficulty 1
  moteLight: 8,
  sunLight: 28,
  maxEntities: 48,
  invuln: 1.6,
};

export const MOTE = 0, THORN = 1, SUN = 2;

/** Deterministic PRNG (mulberry32). */
export function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Segment AB vs CD intersection. Writes the point to out[0], out[1] and returns true when they
 * properly intersect (touching endpoints of collinear segments are ignored).
 */
export function segIntersect(ax, ay, bx, by, cx, cy, dx, dy, out) {
  const rx = bx - ax, ry = by - ay, sx = dx - cx, sy = dy - cy;
  const den = rx * sy - ry * sx;
  if (den === 0) return false;
  const qx = cx - ax, qy = cy - ay;
  const t = (qx * sy - qy * sx) / den;
  const u = (qx * ry - qy * rx) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return false;
  if (out) { out[0] = ax + t * rx; out[1] = ay + t * ry; }
  return true;
}

/** Even-odd point-in-polygon on the first n vertices of xs/ys. */
export function pointInPoly(px, py, xs, ys, n) {
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const yi = ys[i], yj = ys[j];
    if ((yi > py) !== (yj > py)) {
      const x = xs[i] + ((py - yi) * (xs[j] - xs[i])) / (yj - yi);
      if (px < x) inside = !inside;
    }
  }
  return inside;
}

/** Absolute polygon area (shoelace). */
export function polyArea(xs, ys, n) {
  let a = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) a += xs[j] * ys[i] - xs[i] * ys[j];
  return Math.abs(a) / 2;
}

/** Squared distance from point P to segment AB. */
export function distSqToSeg(px, py, ax, ay, bx, by) {
  const vx = bx - ax, vy = by - ay;
  const l = vx * vx + vy * vy;
  let t = l > 0 ? ((px - ax) * vx + (py - ay) * vy) / l : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = ax + t * vx - px, dy = ay + t * vy - py;
  return dx * dx + dy * dy;
}

/** Points scored for capturing `motes` motes in one loop (combo grows quadratically). */
export function loopScore(motes, thorns, suns) {
  return 10 * motes * motes + 40 * thorns + 60 * suns + (motes + thorns + suns >= 4 ? 50 : 0);
}

/** Difficulty multiplier from elapsed seconds. */
export function difficulty(t) {
  return 1 + t / 40;
}

/** Fixed-capacity trail of points with timestamps; detects self-crossings (closed loops). */
export class Trail {
  constructor(max = CFG.trailMax) {
    this.max = max;
    this.xs = new Float32Array(max);
    this.ys = new Float32Array(max);
    this.ts = new Float32Array(max);
    this.n = 0;
    // Polygon produced by the last closed loop.
    this.px = new Float32Array(max + 2);
    this.py = new Float32Array(max + 2);
    this.pn = 0;
    this._hit = new Float32Array(2);
  }
  clear() { this.n = 0; }
  dropHead(k) {
    if (k <= 0) return;
    if (k >= this.n) { this.n = 0; return; }
    this.xs.copyWithin(0, k, this.n);
    this.ys.copyWithin(0, k, this.n);
    this.ts.copyWithin(0, k, this.n);
    this.n -= k;
  }
  /** Remove points older than life seconds at time now. */
  expire(now, life) {
    let k = 0;
    while (k < this.n && now - this.ts[k] > life) k++;
    this.dropHead(k);
  }
  /**
   * Add a point. If the new segment crosses an older segment, the enclosed loop is written to
   * px/py/pn, the trail restarts from the crossing point, and true is returned.
   */
  add(x, y, now) {
    const n = this.n;
    if (n > 0) {
      const lx = this.xs[n - 1], ly = this.ys[n - 1];
      // check against all segments except the one adjacent to the new segment
      for (let j = n - 3; j >= 0; j--) {
        if (segIntersect(lx, ly, x, y, this.xs[j], this.ys[j], this.xs[j + 1], this.ys[j + 1], this._hit)) {
          const hx = this._hit[0], hy = this._hit[1];
          let m = 0;
          this.px[m] = hx; this.py[m] = hy; m++;
          for (let i = j + 1; i < n; i++) { this.px[m] = this.xs[i]; this.py[m] = this.ys[i]; m++; }
          this.pn = m;
          this.n = 0;
          this._push(hx, hy, now);
          this._push(x, y, now);
          return m >= 3;
        }
      }
    }
    if (this.n >= this.max) this.dropHead(1);
    this._push(x, y, now);
    return false;
  }
  _push(x, y, t) {
    const i = this.n++;
    this.xs[i] = x; this.ys[i] = y; this.ts[i] = t;
  }
  /** Does a circle touch any trail segment (optionally skipping the newest `skipTail` segments)? */
  touches(cx, cy, r, skipTail = 0) {
    const r2 = r * r;
    const last = this.n - 1 - skipTail;
    for (let i = 0; i < last; i++) {
      if (distSqToSeg(cx, cy, this.xs[i], this.ys[i], this.xs[i + 1], this.ys[i + 1]) <= r2) return true;
    }
    return false;
  }
}

// ---------------------------------------------------------------------------------------------
// Upgrades bought with banked points between runs

export const UPGRADES = [
  { id: 'trail', name: 'Long Glow', desc: 'Trail lasts +0.4 s', base: 250, grow: 1.7, max: 4 },
  { id: 'drain', name: 'Slow Burn', desc: 'Light drains 8% slower', base: 300, grow: 1.75, max: 4 },
  { id: 'mote', name: 'Rich Motes', desc: 'Motes give +2 light', base: 200, grow: 1.6, max: 4 },
  { id: 'score', name: 'Golden Loops', desc: '+10% points per loop', base: 400, grow: 1.8, max: 5 },
  { id: 'shield', name: 'Hardened Shell', desc: 'Invulnerable +0.4 s after a sting', base: 220, grow: 1.6, max: 3 },
  { id: 'heart', name: 'Spare Heart', desc: 'Start with +1 heart', base: 900, grow: 2.2, max: 2 },
];

/** Cost of buying the next level of upgrade u when it currently has `level` levels (Infinity at max). */
export function upgradeCost(u, level) {
  if (level >= u.max) return Infinity;
  return Math.round((u.base * Math.pow(u.grow, level)) / 10) * 10;
}

/** A fresh, or sanitised, persistent save: banked points and upgrade levels. */
export function normalizeSave(raw) {
  const s = { bank: 0, levels: {} };
  if (raw && typeof raw === 'object') {
    s.bank = Math.max(0, Math.floor(+raw.bank || 0));
    for (const u of UPGRADES) {
      const lv = Math.floor(+(raw.levels && raw.levels[u.id]) || 0);
      s.levels[u.id] = Math.min(u.max, Math.max(0, lv));
    }
  } else for (const u of UPGRADES) s.levels[u.id] = 0;
  return s;
}

/** Try to buy one level of upgrade `id`. Mutates save; returns true on success. */
export function buyUpgrade(save, id) {
  const u = UPGRADES.find((x) => x.id === id);
  if (!u) return false;
  const lv = save.levels[u.id] || 0;
  const cost = upgradeCost(u, lv);
  if (!(cost <= save.bank)) return false;
  save.bank -= cost;
  save.levels[u.id] = lv + 1;
  return true;
}

/** Turn upgrade levels into per-run game modifiers. */
export function modsFromLevels(levels = {}) {
  const l = (id) => levels[id] || 0;
  return {
    trailLife: CFG.trailLife + 0.4 * l('trail'),
    drainMul: Math.pow(0.92, l('drain')),
    moteLight: CFG.moteLight + 2 * l('mote'),
    scoreMul: 1 + 0.1 * l('score'),
    invuln: CFG.invuln + 0.4 * l('shield'),
    hearts: CFG.hearts + l('heart'),
  };
}

// ---------------------------------------------------------------------------------------------
// Game state

export const EV = { CAPTURE: 1, CUT: 2, HURT: 3, OVER: 4, SPAWN_THORN: 5, MOTE: 6, THORN_POP: 7, SUN: 8 };
const MAX_EVENTS = 64;

export function worldSize(viewW, viewH) {
  const s = Math.min(viewW, viewH) || 1;
  return { w: (viewW / s) * CFG.short, h: (viewH / s) * CFG.short };
}

export function createGame(w, h, seed = 1, mods = modsFromLevels()) {
  const ents = [];
  for (let i = 0; i < CFG.maxEntities; i++) ents.push({ on: false, kind: 0, x: 0, y: 0, vx: 0, vy: 0, r: 0, age: 0, phase: 0 });
  const events = [];
  for (let i = 0; i < MAX_EVENTS; i++) events.push({ type: 0, x: 0, y: 0, a: 0, b: 0 });
  const g = {
    w, h, rand: rng(seed), t: 0, score: 0, hearts: mods.hearts, maxHearts: mods.hearts, light: CFG.lightMax, mods,
    x: w / 2, y: h / 2, hx: 1, hy: 0, invuln: 0, over: false, loops: 0, bestLoop: 0,
    trail: new Trail(), ents, events, evN: 0, spawnT: 0, thornT: 4,
  };
  for (let i = 0; i < 6; i++) spawn(g, MOTE);
  return g;
}

export function resize(g, w, h) {
  g.w = w; g.h = h;
  g.x = Math.min(Math.max(g.x, 0), w); g.y = Math.min(Math.max(g.y, 0), h);
  for (const e of g.ents) if (e.on) { e.x = Math.min(Math.max(e.x, e.r), w - e.r); e.y = Math.min(Math.max(e.y, e.r), h - e.r); }
  g.trail.clear();
}

function emit(g, type, x, y, a = 0, b = 0) {
  if (g.evN >= MAX_EVENTS) return;
  const e = g.events[g.evN++];
  e.type = type; e.x = x; e.y = y; e.a = a; e.b = b;
}

export function count(g, kind) {
  let c = 0;
  for (const e of g.ents) if (e.on && e.kind === kind) c++;
  return c;
}

export function spawn(g, kind) {
  let e = null;
  for (const c of g.ents) if (!c.on) { e = c; break; }
  if (!e) return null;
  const R = g.rand;
  const d = difficulty(g.t);
  e.on = true; e.kind = kind; e.age = 0; e.phase = R() * 6.283;
  e.r = kind === THORN ? 13 : kind === SUN ? 12 : 8;
  // pick a spot away from the player
  for (let tries = 0; tries < 12; tries++) {
    e.x = e.r + R() * (g.w - 2 * e.r);
    e.y = e.r + R() * (g.h - 2 * e.r);
    const dx = e.x - g.x, dy = e.y - g.y;
    if (dx * dx + dy * dy > 160 * 160) break;
  }
  const ang = R() * 6.283;
  const sp = kind === THORN ? (55 + R() * 35) * Math.min(d, 2.6) : kind === SUN ? 70 : 18 + R() * 22;
  e.vx = Math.cos(ang) * sp; e.vy = Math.sin(ang) * sp;
  if (kind === THORN) emit(g, EV.SPAWN_THORN, e.x, e.y);
  return e;
}

/**
 * Advance the game. input: {dx, dy} desired direction (zero = keep heading), or {tx, ty, target:true}.
 */
export function step(g, dt, input) {
  g.evN = 0;
  if (g.over) return;
  if (dt > 0.05) dt = 0.05;
  g.t += dt;
  const d = difficulty(g.t);

  // steering
  let wx = 0, wy = 0;
  if (input) {
    if (input.target) { wx = input.tx - g.x; wy = input.ty - g.y; if (wx * wx + wy * wy < 18 * 18) { wx = 0; wy = 0; } }
    else { wx = input.dx; wy = input.dy; }
  }
  const wl = Math.hypot(wx, wy);
  if (wl > 0) {
    const k = Math.min(1, CFG.turnRate * dt);
    g.hx += (wx / wl - g.hx) * k; g.hy += (wy / wl - g.hy) * k;
    const hl = Math.hypot(g.hx, g.hy) || 1;
    g.hx /= hl; g.hy /= hl;
  }
  const sp = CFG.speed * (1 + (d - 1) * 0.15);
  g.x += g.hx * sp * dt; g.y += g.hy * sp * dt;
  const pr = CFG.playerR;
  if (g.x < pr) { g.x = pr; g.hx = Math.abs(g.hx); }
  if (g.x > g.w - pr) { g.x = g.w - pr; g.hx = -Math.abs(g.hx); }
  if (g.y < pr) { g.y = pr; g.hy = Math.abs(g.hy); }
  if (g.y > g.h - pr) { g.y = g.h - pr; g.hy = -Math.abs(g.hy); }

  // trail
  const tr = g.trail;
  tr.expire(g.t, g.mods.trailLife);
  let added = tr.n === 0;
  if (!added) {
    const lx = tr.xs[tr.n - 1] - g.x, ly = tr.ys[tr.n - 1] - g.y;
    added = lx * lx + ly * ly >= CFG.trailStep * CFG.trailStep;
  }
  if (added && tr.add(g.x, g.y, g.t)) capture(g);

  // entities
  if (g.invuln > 0) g.invuln -= dt;
  for (const e of g.ents) {
    if (!e.on) continue;
    e.age += dt;
    if (e.kind === MOTE) {
      // gentle wander
      e.phase += dt * 0.9;
      e.vx += Math.cos(e.phase) * 14 * dt; e.vy += Math.sin(e.phase * 1.3) * 14 * dt;
      const s = Math.hypot(e.vx, e.vy); if (s > 45) { e.vx *= 45 / s; e.vy *= 45 / s; }
    }
    e.x += e.vx * dt; e.y += e.vy * dt;
    if (e.x < e.r) { e.x = e.r; e.vx = Math.abs(e.vx); }
    if (e.x > g.w - e.r) { e.x = g.w - e.r; e.vx = -Math.abs(e.vx); }
    if (e.y < e.r) { e.y = e.r; e.vy = Math.abs(e.vy); }
    if (e.y > g.h - e.r) { e.y = g.h - e.r; e.vy = -Math.abs(e.vy); }
    if (e.kind === SUN && e.age > 9) { e.on = false; continue; }
    if (e.kind === THORN && e.age > 0.8) {
      const dx = e.x - g.x, dy = e.y - g.y, rr = e.r + pr - 3;
      if (g.invuln <= 0 && dx * dx + dy * dy < rr * rr) {
        g.hearts--; g.invuln = g.mods.invuln; tr.clear();
        emit(g, EV.HURT, g.x, g.y, g.hearts);
        e.vx = -e.vx; e.vy = -e.vy;
        if (g.hearts <= 0) break;
      } else if (tr.n > 2 && tr.touches(e.x, e.y, e.r * 0.8, 2)) {
        emit(g, EV.CUT, e.x, e.y);
        tr.clear();
      }
    }
  }

  // light
  g.light -= CFG.lightDrain * g.mods.drainMul * (0.85 + d * 0.15) * dt;
  if (g.light <= 0 || g.hearts <= 0) {
    g.light = Math.max(0, g.light);
    g.over = true;
    emit(g, EV.OVER, g.x, g.y, g.score);
    return;
  }

  // spawning
  const wantMotes = 6 + Math.min(4, Math.floor(d));
  if (count(g, MOTE) < wantMotes) { g.spawnT -= dt; if (g.spawnT <= 0) { spawn(g, MOTE); g.spawnT = 0.6; } }
  const wantThorns = Math.min(9, Math.floor(1 + (g.t - 3) / 14));
  g.thornT -= dt;
  if (g.thornT <= 0 && count(g, THORN) < wantThorns) { spawn(g, THORN); g.thornT = 2; }
  if (g.rand() < dt / 12 && count(g, SUN) === 0 && g.t > 8) spawn(g, SUN);
}

function capture(g) {
  const tr = g.trail;
  let m = 0, th = 0, su = 0;
  for (const e of g.ents) {
    if (!e.on) continue;
    if (!pointInPoly(e.x, e.y, tr.px, tr.py, tr.pn)) continue;
    e.on = false;
    if (e.kind === MOTE) { m++; emit(g, EV.MOTE, e.x, e.y, m); }
    else if (e.kind === THORN) { th++; emit(g, EV.THORN_POP, e.x, e.y); }
    else { su++; emit(g, EV.SUN, e.x, e.y); }
  }
  const n = m + th + su;
  if (n === 0) { emit(g, EV.CAPTURE, g.x, g.y, 0, 0); return; }
  const pts = Math.round(loopScore(m, th, su) * g.mods.scoreMul);
  g.score += pts;
  g.loops++;
  if (n > g.bestLoop) g.bestLoop = n;
  g.light = Math.min(CFG.lightMax, g.light + m * g.mods.moteLight + su * CFG.sunLight + th * 4);
  let cx = 0, cy = 0;
  for (let i = 0; i < tr.pn; i++) { cx += tr.px[i]; cy += tr.py[i]; }
  emit(g, EV.CAPTURE, cx / tr.pn, cy / tr.pn, n, pts);
}

// ---------------------------------------------------------------------------------------------
// Daily challenge: one shared seed per calendar day, played without upgrades.

/** Local calendar date as YYYY-MM-DD. */
export function dayKey(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

/** Stable 32-bit seed (FNV-1a) for a day key; never 0. */
export function dailySeed(key) {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h || 1;
}

/** Sanitise the stored daily record {day, best, tries}; resets when the day changed. */
export function normalizeDaily(raw, key) {
  if (!raw || typeof raw !== 'object' || raw.day !== key) return { day: key, best: 0, tries: 0 };
  return { day: key, best: Math.max(0, Math.floor(+raw.best || 0)), tries: Math.max(0, Math.floor(+raw.tries || 0)) };
}
