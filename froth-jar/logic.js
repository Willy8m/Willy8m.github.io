// Froth Jar — pure game rules. No DOM, no audio: everything here is testable in node.

export const MIN_R = 9;          // bubbles smaller than this fizzle away
export const BURR_R = 15;        // burr collision radius
export const START_LIVES = 3;
export const MAX_LIVES = 5;
export const BIG_PCT = 0.06;     // a bubble covering this share of the jar is "huge" (double points)

/** Small deterministic PRNG so levels can be reproduced in tests. */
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

/** Difficulty curve: more and faster burrs, slightly higher fill target. */
export function levelParams(level) {
  const l = Math.max(1, level | 0);
  return {
    burrs: Math.min(1 + l, 9),
    speed: Math.min(150 + (l - 1) * 22, 400),
    target: Math.min(0.5 + (l - 1) * 0.025, 0.68),
    time: 60,
  };
}

/** Pick a jar shape (logical units) that suits the screen's aspect ratio. */
export function arenaSize(aspect) {
  if (aspect > 1.18) return { w: 1200, h: 800 };
  if (aspect < 0.85) return { w: 800, h: 1200 };
  return { w: 980, h: 980 };
}

export function createRun() {
  return { level: 1, score: 0, lives: START_LIVES };
}

/** A reusable event record: step() fills it so the renderer can add juice without allocations. */
export function createEvents() {
  return {
    popped: false, px: 0, py: 0, pr: 0,
    frozen: null, points: 0, big: false, fizzled: false,
    bounces: 0, bx: 0, by: 0,
    cleared: false, bonus: 0,
    over: false, timeUp: false,
  };
}

export function resetEvents(ev) {
  ev.popped = false; ev.frozen = null; ev.points = 0; ev.big = false; ev.fizzled = false;
  ev.bounces = 0; ev.cleared = false; ev.bonus = 0; ev.over = false; ev.timeUp = false;
  return ev;
}

/** Build a fresh level for the run. */
export function createLevel(run, w, h, seed) {
  const rng = mulberry32(seed);
  const p = levelParams(run.level);
  const burrs = [];
  let guard = 0;
  while (burrs.length < p.burrs && guard++ < 2000) {
    const x = BURR_R + 30 + rng() * (w - 2 * (BURR_R + 30));
    const y = BURR_R + 30 + rng() * (h - 2 * (BURR_R + 30));
    let ok = true;
    for (const b of burrs) if (Math.hypot(b.x - x, b.y - y) < 140) { ok = false; break; }
    if (!ok) continue;
    // keep away from the pure axes so burrs never shuttle back and forth on one line
    const quadrant = Math.floor(rng() * 4);
    const ang = quadrant * Math.PI / 2 + Math.PI / 9 + rng() * (Math.PI / 2 - 2 * Math.PI / 9);
    burrs.push({ x, y, vx: Math.cos(ang) * p.speed, vy: Math.sin(ang) * p.speed, r: BURR_R, spin: rng() * 6.28 });
  }
  return {
    run, w, h,
    level: run.level,
    target: p.target,
    time: p.time,
    burrs,
    bubbles: [],
    growing: { active: false, x: 0, y: 0, r: 0, maxR: 0, t: 0 },
    covered: 0,
    cleared: false,
    over: false,
    hue: 0,
  };
}

/** Largest radius a bubble centred at (x,y) can reach before touching a wall or another bubble. */
export function maxRadius(s, x, y) {
  let m = Math.min(x, y, s.w - x, s.h - y);
  const bs = s.bubbles;
  for (let i = 0; i < bs.length; i++) {
    const b = bs[i];
    const d = Math.hypot(b.x - x, b.y - y) - b.r;
    if (d < m) m = d;
  }
  return m;
}

export function canStart(s, x, y) {
  if (s.over || s.cleared || s.growing.active) return false;
  return maxRadius(s, x, y) >= MIN_R;
}

export function startBubble(s, x, y) {
  if (!canStart(s, x, y)) return false;
  const g = s.growing;
  g.active = true; g.x = x; g.y = y; g.r = 2; g.t = 0;
  g.maxR = maxRadius(s, x, y);
  return true;
}

/** Growth speed accelerates with size so big bubbles are tempting but risky. */
export function growthRate(r) {
  return 60 + r * 0.95;
}

export function bubblePoints(pct) {
  const base = Math.max(1, Math.round(pct * 1000));
  return pct >= BIG_PCT ? base * 2 : base;
}

/** Settle the growing bubble where it is (called on release or when it touches something). */
export function releaseBubble(s, ev) {
  const g = s.growing;
  if (!g.active) return null;
  g.active = false;
  if (g.r < MIN_R) { if (ev) ev.fizzled = true; return null; }
  const pct = (Math.PI * g.r * g.r) / (s.w * s.h);
  const bubble = { x: g.x, y: g.y, r: g.r, pct, hue: s.hue++ % 6, hit: 0, born: 0 };
  s.bubbles.push(bubble);
  s.covered += pct;
  const pts = bubblePoints(pct) * s.level;
  s.run.score += pts;
  if (ev) { ev.frozen = bubble; ev.points = pts; ev.big = pct >= BIG_PCT; }
  if (s.covered >= s.target) {
    s.cleared = true;
    const bonus = Math.ceil(s.time) * 5 * s.level + Math.round((s.covered - s.target) * 2000);
    s.run.score += bonus;
    if (ev) { ev.cleared = true; ev.bonus = bonus; }
  }
  return bubble;
}

function moveBurr(s, b, dt, ev) {
  b.x += b.vx * dt; b.y += b.vy * dt;
  b.spin += dt * 3;
  let hit = false;
  if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx); hit = true; }
  else if (b.x > s.w - b.r) { b.x = s.w - b.r; b.vx = -Math.abs(b.vx); hit = true; }
  if (b.y < b.r) { b.y = b.r; b.vy = Math.abs(b.vy); hit = true; }
  else if (b.y > s.h - b.r) { b.y = s.h - b.r; b.vy = -Math.abs(b.vy); hit = true; }
  const bs = s.bubbles;
  for (let i = 0; i < bs.length; i++) {
    const c = bs[i];
    const dx = b.x - c.x, dy = b.y - c.y;
    const min = c.r + b.r;
    const d2 = dx * dx + dy * dy;
    if (d2 >= min * min) continue;
    const d = Math.sqrt(d2) || 0.0001;
    const nx = dx / d, ny = dy / d;
    b.x = c.x + nx * min; b.y = c.y + ny * min;
    const dot = b.vx * nx + b.vy * ny;
    if (dot < 0) { b.vx -= 2 * dot * nx; b.vy -= 2 * dot * ny; }
    c.hit = 1;
    hit = true;
  }
  // a push out of a bubble must never shove the burr through a wall
  if (b.x < b.r) { b.x = b.r; if (b.vx < 0) b.vx = -b.vx; }
  else if (b.x > s.w - b.r) { b.x = s.w - b.r; if (b.vx > 0) b.vx = -b.vx; }
  if (b.y < b.r) { b.y = b.r; if (b.vy < 0) b.vy = -b.vy; }
  else if (b.y > s.h - b.r) { b.y = s.h - b.r; if (b.vy > 0) b.vy = -b.vy; }
  if (hit && ev) { ev.bounces++; ev.bx = b.x; ev.by = b.y; }
}

/** Advance the simulation by dt seconds. Fills ev (reset it first). */
export function step(s, dt, ev) {
  if (s.over || s.cleared) return s;
  if (dt > 0.05) dt = 0.05;
  const sub = 2, h = dt / sub;
  const g = s.growing;
  for (let k = 0; k < sub; k++) {
    for (let i = 0; i < s.burrs.length; i++) moveBurr(s, s.burrs[i], h, ev);
    if (g.active) {
      g.t += h;
      g.r += growthRate(g.r) * h;
      if (g.r >= g.maxR) { g.r = g.maxR; releaseBubble(s, ev); }
    }
    if (g.active) {
      for (let i = 0; i < s.burrs.length; i++) {
        const b = s.burrs[i];
        const min = g.r + b.r;
        const dx = b.x - g.x, dy = b.y - g.y;
        if (dx * dx + dy * dy < min * min) {
          g.active = false;
          s.run.lives--;
          if (ev) { ev.popped = true; ev.px = g.x; ev.py = g.y; ev.pr = g.r; }
          if (s.run.lives <= 0) { s.over = true; if (ev) ev.over = true; }
          break;
        }
      }
    }
    if (s.cleared || s.over) return s;
  }
  s.time -= dt;
  if (s.time <= 0) {
    s.time = 0;
    g.active = false;
    s.over = true;
    if (ev) { ev.over = true; ev.timeUp = true; }
  }
  return s;
}

/** Move to the next level after a clear: one life back (capped). */
export function advanceRun(run) {
  run.level++;
  run.lives = Math.min(run.lives + 1, MAX_LIVES);
  return run;
}
