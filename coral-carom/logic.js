// Coral Carom — pure game logic (no DOM). Table geometry, ball physics,
// flipper kinematics, scoring and rules. Units: table pixels, seconds.

export const W = 400;
export const H = 720;
export const BALL_R = 9;
export const G0 = 950;
export const MAX_SPEED = 1500;
export const SAVE_TIME = 5;
export const FLIP = { len: 72, r0: 11, r1: 6, rest: 0.55, up: -0.42, speed: 24, e: 0.2 };
export const KICK = { bumper: 470, sling: 330, jelly: 380 };
export const EV = {
  BUMPER: 1, SLING: 2, CLAM: 3, BANK: 4, JELLY: 5, DRAIN: 6, SAVE: 7,
  OVER: 8, FLIP: 9, WALL: 10, SERVE: 11, NUDGE: 12,
};
const MAX_EV = 64;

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

/** Static table layout. Segments are packed as [x1,y1,x2,y2,kick] (kick 1 = left sling, 2 = right sling). */
export function buildTable() {
  const segs = [];
  const add = (x1, y1, x2, y2, kick = 0) => segs.push(x1, y1, x2, y2, kick);
  const cx = 200, cy = 200, R = 180, n = 18;
  let px = cx - R, py = cy;
  for (let i = 1; i <= n; i++) {
    const a = Math.PI + (Math.PI * i) / n;
    const x = cx + R * Math.cos(a), y = cy + R * Math.sin(a);
    add(px, py, x, y);
    px = x; py = y;
  }
  add(20, 200, 20, 560);
  add(380, 200, 380, 560);
  add(20, 560, 112, 616.4);
  add(380, 560, 288, 616.4);
  for (const m of [1, -1]) {
    const X = (x) => (m === 1 ? x : W - x);
    add(X(64), 478, X(64), 556);
    add(X(64), 556, X(106), 580);
    add(X(64), 478, X(106), 580, m === 1 ? 1 : 2);
  }
  return {
    segs: Float64Array.from(segs),
    nSegs: segs.length / 5,
    bumpers: [
      { x: 145, y: 240, r: 24 },
      { x: 255, y: 240, r: 24 },
      { x: 200, y: 318, r: 24 },
    ],
    clams: [
      { x: 112, y: 150, r: 12 },
      { x: 154, y: 124, r: 12 },
      { x: 200, y: 114, r: 12 },
      { x: 246, y: 124, r: 12 },
      { x: 288, y: 150, r: 12 },
    ],
    flippers: [
      { x: 120, y: 634, side: 1 },
      { x: 280, y: 634, side: -1 },
    ],
  };
}

export function newGame(seed = 1) {
  const t = buildTable();
  return {
    t,
    rng: mulberry32(seed),
    score: 0,
    balls: 3,
    level: 1,
    phase: 'serve', // serve | play | over
    serveT: 0.9,
    saveT: 0,
    saveNext: true, // ball save only on a fresh ball, not after a save
    nudgeT: 0,
    stillT: 0,
    time: 0,
    gravity: G0,
    ball: { x: 200, y: 62, vx: 0, vy: 0 },
    fl: t.flippers.map((f) => ({ x: f.x, y: f.y, side: f.side, a: FLIP.rest, w: 0, up: false })),
    lit: [false, false, false, false, false],
    jellies: [
      { x: 200, y: 408, vx: 80, r: 16, lo: 60, hi: 340, on: false },
      { x: 200, y: 466, vx: -95, r: 15, lo: 124, hi: 276, on: false },
    ],
    bumpFlash: new Float32Array(3),
    clamFlash: new Float32Array(5),
    slingFlash: new Float32Array(2),
    jellyFlash: new Float32Array(2),
    ev: {
      n: 0,
      type: new Uint8Array(MAX_EV),
      x: new Float32Array(MAX_EV),
      y: new Float32Array(MAX_EV),
      v: new Float32Array(MAX_EV),
    },
  };
}

function emit(s, type, x, y, v) {
  const e = s.ev;
  if (e.n >= MAX_EV) return;
  e.type[e.n] = type; e.x[e.n] = x; e.y[e.n] = y; e.v[e.n] = v;
  e.n++;
}
export function clearEvents(s) { s.ev.n = 0; }

const Q = new Float64Array(2); // scratch: closest point
const N = new Float64Array(2); // scratch: last contact normal

/** Closest point on segment (x1,y1)-(x2,y2) to (px,py), written to out. Returns t in [0,1]. */
export function closestOnSeg(px, py, x1, y1, x2, y2, out) {
  const dx = x2 - x1, dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - x1) * dx + (py - y1) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  out[0] = x1 + dx * t;
  out[1] = y1 + dy * t;
  return t;
}

/**
 * Resolve ball b against a circle (cx,cy,rad) moving at (cvx,cvy).
 * Pushes the ball out and reflects with restitution e.
 * Returns the approach speed (>0) if it bounced, 0 otherwise. Contact normal in N.
 */
export function bounceCircle(b, cx, cy, rad, e, cvx = 0, cvy = 0) {
  let dx = b.x - cx, dy = b.y - cy;
  const R = rad + BALL_R;
  const d2 = dx * dx + dy * dy;
  if (d2 >= R * R) return 0;
  let d = Math.sqrt(d2);
  if (d < 1e-6) { dx = 0; dy = -1; d = 1; }
  const nx = dx / d, ny = dy / d;
  N[0] = nx; N[1] = ny;
  b.x = cx + nx * R;
  b.y = cy + ny * R;
  const vn = (b.vx - cvx) * nx + (b.vy - cvy) * ny;
  if (vn >= 0) return 0;
  b.vx -= (1 + e) * vn * nx;
  b.vy -= (1 + e) * vn * ny;
  return -vn;
}

/** Make sure the ball leaves along the last contact normal at least at speed k. */
function kickOut(b, k) {
  const vn = b.vx * N[0] + b.vy * N[1];
  if (vn < k) { b.vx += (k - vn) * N[0]; b.vy += (k - vn) * N[1]; }
}

export function flipperTip(f, out) {
  const c = Math.cos(f.a), sn = Math.sin(f.a);
  out[0] = f.x + f.side * c * FLIP.len;
  out[1] = f.y + sn * FLIP.len;
  return out;
}

export function levelUp(s) {
  s.level++;
  s.gravity = G0 * (1 + 0.07 * (s.level - 1));
  s.jellies[0].on = s.level >= 2;
  s.jellies[1].on = s.level >= 4;
  for (let i = 0; i < 5; i++) s.lit[i] = false;
}

function serve(s) {
  const b = s.ball;
  b.x = 200 + (s.rng() - 0.5) * 30;
  b.y = 62;
  b.vx = (s.rng() < 0.5 ? -1 : 1) * (70 + s.rng() * 90);
  b.vy = 0;
  s.phase = 'play';
  s.saveT = s.saveNext ? SAVE_TIME : 0;
  s.saveNext = false;
  s.stillT = 0;
  emit(s, EV.SERVE, b.x, b.y, 0);
}

const TIP = new Float64Array(2);

/** Advance one fixed substep. inp = {left, right, nudge}. */
export function step(s, dt, inp) {
  s.time += dt;
  const over = s.phase === 'over';
  for (let i = 0; i < 2; i++) {
    const f = s.fl[i];
    const want = !over && (f.side === 1 ? !!inp.left : !!inp.right);
    if (want && !f.up) emit(s, EV.FLIP, f.x, f.y, f.side);
    f.up = want;
    const tgt = f.up ? FLIP.up : FLIP.rest;
    const maxd = FLIP.speed * dt;
    let d = tgt - f.a;
    if (d > maxd) d = maxd; else if (d < -maxd) d = -maxd;
    f.a += d;
    f.w = d / dt;
  }
  const fade = dt * 3;
  for (let i = 0; i < 3; i++) s.bumpFlash[i] = Math.max(0, s.bumpFlash[i] - fade);
  for (let i = 0; i < 5; i++) s.clamFlash[i] = Math.max(0, s.clamFlash[i] - fade);
  for (let i = 0; i < 2; i++) {
    s.slingFlash[i] = Math.max(0, s.slingFlash[i] - fade);
    s.jellyFlash[i] = Math.max(0, s.jellyFlash[i] - fade);
    const j = s.jellies[i];
    if (j.on) {
      const sp = 1 + 0.08 * (s.level - 1);
      j.x += j.vx * sp * dt;
      if (j.x < j.lo) { j.x = j.lo; j.vx = Math.abs(j.vx); }
      if (j.x > j.hi) { j.x = j.hi; j.vx = -Math.abs(j.vx); }
    }
  }

  if (s.phase === 'serve') {
    s.serveT -= dt;
    if (s.serveT <= 0) serve(s);
    return;
  }
  if (s.phase !== 'play') return;

  const b = s.ball;
  const mult = s.level;
  s.saveT -= dt;
  s.nudgeT -= dt;
  if (inp.nudge && s.nudgeT <= 0) {
    s.nudgeT = 1.5;
    b.vx += (s.rng() < 0.5 ? -1 : 1) * 110;
    b.vy -= 240;
    emit(s, EV.NUDGE, b.x, b.y, 0);
  }

  b.vy += s.gravity * dt;
  let sp2 = b.vx * b.vx + b.vy * b.vy;
  if (sp2 > MAX_SPEED * MAX_SPEED) {
    const k = MAX_SPEED / Math.sqrt(sp2);
    b.vx *= k; b.vy *= k;
  }
  b.x += b.vx * dt;
  b.y += b.vy * dt;

  // Static segments
  const sg = s.t.segs;
  for (let i = 0, o = 0; i < s.t.nSegs; i++, o += 5) {
    closestOnSeg(b.x, b.y, sg[o], sg[o + 1], sg[o + 2], sg[o + 3], Q);
    const kick = sg[o + 4];
    const imp = bounceCircle(b, Q[0], Q[1], 0, kick ? 0.5 : 0.42);
    if (imp > 0) {
      if (kick && imp > 50) {
        kickOut(b, KICK.sling);
        s.slingFlash[kick - 1] = 1;
        s.score += 30 * mult;
        emit(s, EV.SLING, Q[0], Q[1], 30 * mult);
      } else if (imp > 140) {
        emit(s, EV.WALL, Q[0], Q[1], imp);
      }
    }
  }

  // Pop bumpers
  const bu = s.t.bumpers;
  for (let i = 0; i < bu.length; i++) {
    const imp = bounceCircle(b, bu[i].x, bu[i].y, bu[i].r, 0.6);
    if (imp > 0) {
      kickOut(b, KICK.bumper + 15 * (s.level - 1));
      s.bumpFlash[i] = 1;
      s.score += 100 * mult;
      emit(s, EV.BUMPER, bu[i].x, bu[i].y, 100 * mult);
    }
  }

  // Clams (targets)
  const cl = s.t.clams;
  for (let i = 0; i < cl.length; i++) {
    const imp = bounceCircle(b, cl[i].x, cl[i].y, cl[i].r, 0.55);
    if (imp > 30) {
      s.clamFlash[i] = 1;
      if (!s.lit[i]) {
        s.lit[i] = true;
        s.score += 400 * mult;
        emit(s, EV.CLAM, cl[i].x, cl[i].y, 400 * mult);
        if (s.lit.every(Boolean)) {
          const bonus = 2500 * s.level;
          s.score += bonus;
          levelUp(s);
          emit(s, EV.BANK, 200, 200, bonus);
        }
      } else {
        s.score += 50 * mult;
        emit(s, EV.CLAM, cl[i].x, cl[i].y, 50 * mult);
      }
    }
  }

  // Jellies (moving bumpers)
  for (let i = 0; i < 2; i++) {
    const j = s.jellies[i];
    if (!j.on) continue;
    const imp = bounceCircle(b, j.x, j.y, j.r, 0.6, j.vx, 0);
    if (imp > 0) {
      kickOut(b, KICK.jelly);
      s.jellyFlash[i] = 1;
      s.score += 250 * mult;
      emit(s, EV.JELLY, j.x, j.y, 250 * mult);
    }
  }

  // Flippers (tapered capsules)
  for (let i = 0; i < 2; i++) {
    const f = s.fl[i];
    flipperTip(f, TIP);
    const t = closestOnSeg(b.x, b.y, f.x, f.y, TIP[0], TIP[1], Q);
    const rr = FLIP.r0 + (FLIP.r1 - FLIP.r0) * t;
    const ww = f.side * f.w;
    const rx = Q[0] - f.x, ry = Q[1] - f.y;
    bounceCircle(b, Q[0], Q[1], rr, FLIP.e, -ww * ry, ww * rx);
  }

  // Unstick a ball that came to rest away from the flippers
  sp2 = b.vx * b.vx + b.vy * b.vy;
  if (sp2 < 15 * 15 && b.y < 590) s.stillT += dt; else s.stillT = 0;
  if (s.stillT > 2) {
    s.stillT = 0;
    b.vy = -300;
    b.vx = (s.rng() - 0.5) * 300;
    emit(s, EV.NUDGE, b.x, b.y, 0);
  }

  if (b.y > H + 40) {
    if (s.saveT > 0) {
      s.phase = 'serve';
      s.serveT = 0.6;
      emit(s, EV.SAVE, 200, H - 40, 0);
    } else {
      s.balls--;
      if (s.balls <= 0) {
        s.balls = 0;
        s.phase = 'over';
        emit(s, EV.OVER, 200, H - 40, s.score);
      } else {
        s.phase = 'serve';
        s.serveT = 1.2;
        s.saveNext = true;
        emit(s, EV.DRAIN, 200, H - 40, s.balls);
      }
    }
  }
}
