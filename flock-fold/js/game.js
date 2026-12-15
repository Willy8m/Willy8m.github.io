// Flock & Fold — pure game logic (no DOM). Field units: W x H.
export const W = 480;
export const H = 720;
export const SHEEP_R = 12;
export const DOG_R = 13;
export const WOLF_R = 15;
export const PEN_W = 136;
export const PEN_H = 100;
export const MAX_COMBO = 5;

export const CFG = {
  dogSpeed: 280,
  fleeR: 118,
  fleeAcc: 980,
  sepR: 26,
  sepAcc: 1000,
  cohR: 84,
  cohAcc: 1.5,
  alignK: 0.7,
  wanderAcc: 45,
  damping: 2.4,
  maxSpeed: 180,
  barkR: 175,
  barkImpulse: 280,
  barkCooldown: 1.6,
  wolfSpeed: 100,
  wolfScareR: 96,
  wolfFleeSpeed: 300,
  wolfFearR: 105,
  lostPenalty: 4,
};

// Pen slots flush against the field edges; open sides face the meadow.
export const PEN_SLOTS = [
  { x: 0, y: 0 },
  { x: W - PEN_W, y: 0 },
  { x: 0, y: H - PEN_H },
  { x: W - PEN_W, y: H - PEN_H },
  { x: (W - PEN_W) / 2, y: 0 },
  { x: (W - PEN_W) / 2, y: H - PEN_H },
];

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function levelSpec(level) {
  const colors = Math.min(4, 1 + Math.floor(level / 2));
  const sheep = Math.min(24, 4 + 2 * level);
  const perSheep = Math.max(2.4, 4.6 - 0.2 * level);
  return {
    colors,
    sheep,
    time: Math.round(14 + sheep * perSheep),
    wolves: level >= 3,
    wolfInterval: Math.max(5, 15 - level),
    skittish: 1 + Math.min(0.5, (level - 1) * 0.05),
  };
}

export function createGame(seed = Date.now()) {
  const s = {
    rng: mulberry32(seed),
    level: 0,
    score: 0,
    status: 'playing',
    sheep: [],
    pens: [],
    dog: { x: W / 2, y: H / 2, vx: 0, vy: 0, hx: 0, hy: -1 },
    wolf: { active: false, x: 0, y: 0, vx: 0, vy: 0, mode: 0 },
    timeLeft: 0,
    timeMax: 0,
    wolfTimer: 0,
    barkCd: 0,
    combo: 0,
    comboTimer: 0,
    lostLevel: 0,
    totalPenned: 0,
    baaCd: 0,
    spec: null,
    events: [],
    t: 0,
  };
  startLevel(s, 1);
  return s;
}

function emit(s, type, x, y, color, value) {
  s.events.push({ type, x, y, color, value });
}

export function startLevel(s, level) {
  const spec = levelSpec(level);
  const rng = s.rng;
  s.level = level;
  s.spec = spec;
  s.status = 'playing';
  s.timeLeft = s.timeMax = spec.time;
  s.wolfTimer = spec.wolfInterval * 0.6;
  s.wolf.active = false;
  s.barkCd = 0;
  s.combo = 0;
  s.comboTimer = 0;
  s.lostLevel = 0;
  s.events.length = 0;

  // Pick pen slots: one colour -> a top slot, else shuffled distinct slots.
  const idx = [0, 1, 2, 3, 4, 5];
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = idx[i]; idx[i] = idx[j]; idx[j] = t;
  }
  if (spec.colors === 1) idx[0] = 4;
  s.pens = [];
  for (let c = 0; c < spec.colors; c++) {
    const slot = PEN_SLOTS[idx[c]];
    s.pens.push({ x: slot.x, y: slot.y, w: PEN_W, h: PEN_H, color: c, count: 0, need: 0, flash: 0 });
  }

  s.sheep = [];
  for (let i = 0; i < spec.sheep; i++) {
    const color = i % spec.colors;
    s.pens[color].need++;
    let x = 0, y = 0, tries = 0;
    do {
      x = 70 + rng() * (W - 140);
      y = PEN_H + 70 + rng() * (H - 2 * PEN_H - 140);
      tries++;
    } while (tries < 30 && tooClose(s.sheep, x, y, SHEEP_R * 2.6));
    s.sheep.push({
      x, y, vx: 0, vy: 0, color,
      state: 0, // 0 free, 1 penned, 2 lost
      wa: rng() * Math.PI * 2,
      fear: 0,
      sx: 0, sy: 0,
      rejectCd: 0,
      phase: rng() * 10,
    });
  }
  const d = s.dog;
  d.x = W / 2; d.y = H / 2 + 40; d.vx = d.vy = 0;
  // keep the dog off any sheep
  for (const sh of s.sheep) {
    if (Math.hypot(sh.x - d.x, sh.y - d.y) < 60) { sh.y -= 70; }
  }
  emit(s, 'level', W / 2, H / 2, -1, level);
}

function tooClose(list, x, y, r) {
  for (const o of list) if ((o.x - x) ** 2 + (o.y - y) ** 2 < r * r) return true;
  return false;
}

export function freeCount(s) {
  let n = 0;
  for (const sh of s.sheep) if (sh.state === 0) n++;
  return n;
}

export function inRect(x, y, p) {
  return x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h;
}

// Push a point out of a pen through one of its open (non-boundary) sides.
// Returns 0 if not touching, else 1 and mutates obj position/velocity.
export function pushOutOfPen(o, p, r) {
  const L = p.x - r, R = p.x + p.w + r, T = p.y - r, B = p.y + p.h + r;
  if (o.x <= L || o.x >= R || o.y <= T || o.y >= B) return 0;
  let best = Infinity, side = -1;
  if (p.x > 0 && o.x - L < best) { best = o.x - L; side = 0; }
  if (p.x + p.w < W && R - o.x < best) { best = R - o.x; side = 1; }
  if (p.y > 0 && o.y - T < best) { best = o.y - T; side = 2; }
  if (p.y + p.h < H && B - o.y < best) { best = B - o.y; side = 3; }
  if (side === 0) { o.x = L; if (o.vx > 0) o.vx = -o.vx * 0.6; }
  else if (side === 1) { o.x = R; if (o.vx < 0) o.vx = -o.vx * 0.6; }
  else if (side === 2) { o.y = T; if (o.vy > 0) o.vy = -o.vy * 0.6; }
  else if (side === 3) { o.y = B; if (o.vy < 0) o.vy = -o.vy * 0.6; }
  return 1;
}

export function penSlot(p, idx) {
  const i = idx % 12;
  const col = i % 4, row = Math.floor(i / 4);
  const innerTop = p.y === 0 ? 0 : 1;
  return {
    x: p.x + 22 + col * ((p.w - 44) / 3),
    y: p.y + 20 + row * 30 + (innerTop ? 0 : 0),
  };
}

function penSheep(s, sh, pen) {
  sh.state = 1;
  const slot = penSlot(pen, pen.count);
  sh.sx = slot.x; sh.sy = slot.y;
  pen.count++;
  pen.flash = 1;
  s.combo = s.comboTimer > 0 ? Math.min(MAX_COMBO, s.combo + 1) : 1;
  s.comboTimer = 2.2;
  const pts = 100 * s.combo;
  s.score += pts;
  s.totalPenned++;
  emit(s, 'pen', sh.x, sh.y, sh.color, pts);
}

function bark(s) {
  const d = s.dog;
  s.barkCd = CFG.barkCooldown;
  for (const sh of s.sheep) {
    if (sh.state !== 0) continue;
    const dx = sh.x - d.x, dy = sh.y - d.y;
    const dist = Math.hypot(dx, dy);
    if (dist < CFG.barkR && dist > 0.001) {
      const k = (1 - dist / CFG.barkR) * CFG.barkImpulse * s.spec.skittish;
      sh.vx += (dx / dist) * k; sh.vy += (dy / dist) * k;
      sh.fear = 1;
    }
  }
  const w = s.wolf;
  if (w.active && w.mode === 0 && Math.hypot(w.x - d.x, w.y - d.y) < CFG.barkR + 40) {
    w.mode = 1;
    emit(s, 'wolfScared', w.x, w.y, -1, 0);
  }
  emit(s, 'bark', d.x, d.y, -1, 0);
}

function spawnWolf(s) {
  const w = s.wolf;
  const left = s.rng() < 0.5;
  w.x = left ? -WOLF_R : W + WOLF_R;
  w.y = PEN_H + 60 + s.rng() * (H - 2 * PEN_H - 120);
  w.vx = w.vy = 0;
  w.mode = 0;
  w.active = true;
  emit(s, 'wolf', w.x, w.y, -1, 0);
}

/**
 * Advance the simulation.
 * input: { kx, ky (keyboard dir -1..1), hasTarget, tx, ty, bark }
 */
export function step(s, dt, input) {
  if (s.status !== 'playing') return;
  s.t += dt;
  const d = s.dog;
  const spec = s.spec;

  // --- timers
  s.timeLeft -= dt;
  if (s.barkCd > 0) s.barkCd -= dt;
  if (s.comboTimer > 0) { s.comboTimer -= dt; if (s.comboTimer <= 0) s.combo = 0; }
  if (s.baaCd > 0) s.baaCd -= dt;
  for (const p of s.pens) if (p.flash > 0) p.flash = Math.max(0, p.flash - dt * 2.5);

  // --- dog
  let dvx = 0, dvy = 0;
  if (input.kx || input.ky) {
    const m = Math.hypot(input.kx, input.ky) || 1;
    dvx = (input.kx / m) * CFG.dogSpeed; dvy = (input.ky / m) * CFG.dogSpeed;
  } else if (input.hasTarget) {
    const dx = input.tx - d.x, dy = input.ty - d.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 2) {
      const sp = Math.min(CFG.dogSpeed, dist * 7);
      dvx = (dx / dist) * sp; dvy = (dy / dist) * sp;
    }
  }
  const blend = Math.min(1, dt * 14);
  d.vx += (dvx - d.vx) * blend; d.vy += (dvy - d.vy) * blend;
  d.x += d.vx * dt; d.y += d.vy * dt;
  if (d.x < DOG_R) d.x = DOG_R; if (d.x > W - DOG_R) d.x = W - DOG_R;
  if (d.y < DOG_R) d.y = DOG_R; if (d.y > H - DOG_R) d.y = H - DOG_R;
  const dsp = Math.hypot(d.vx, d.vy);
  if (dsp > 20) { d.hx = d.vx / dsp; d.hy = d.vy / dsp; }

  if (input.bark && s.barkCd <= 0) bark(s);

  // --- wolf
  const w = s.wolf;
  if (spec.wolves) {
    if (!w.active) {
      s.wolfTimer -= dt;
      if (s.wolfTimer <= 0 && freeCount(s) > 0) spawnWolf(s);
    } else {
      const dd = Math.hypot(w.x - d.x, w.y - d.y);
      if (w.mode === 0 && dd < CFG.wolfScareR) { w.mode = 1; emit(s, 'wolfScared', w.x, w.y, -1, 0); }
      if (w.mode === 0) {
        let best = null, bd = Infinity;
        for (const sh of s.sheep) {
          if (sh.state !== 0) continue;
          const q = (sh.x - w.x) ** 2 + (sh.y - w.y) ** 2;
          if (q < bd) { bd = q; best = sh; }
        }
        if (!best) w.mode = 1;
        else {
          const dist = Math.sqrt(bd) || 1;
          const sp = CFG.wolfSpeed + s.level * 4;
          w.vx += ((best.x - w.x) / dist * sp - w.vx) * blend * 0.5;
          w.vy += ((best.y - w.y) / dist * sp - w.vy) * blend * 0.5;
          if (dist < SHEEP_R + WOLF_R - 4) {
            best.state = 2;
            s.lostLevel++;
            s.timeLeft -= CFG.lostPenalty;
            s.combo = 0; s.comboTimer = 0;
            w.mode = 1;
            emit(s, 'lost', best.x, best.y, best.color, CFG.lostPenalty);
          }
        }
      }
      if (w.mode === 1) {
        // run to the nearest side edge, away from the dog
        const ax = w.x - d.x, ay = w.y - d.y;
        const am = Math.hypot(ax, ay) || 1;
        const ex = w.x < W / 2 ? -1 : 1;
        const fx = ex * 0.8 + (ax / am) * 0.6, fy = (ay / am) * 0.6;
        const fm = Math.hypot(fx, fy) || 1;
        w.vx += (fx / fm * CFG.wolfFleeSpeed - w.vx) * blend;
        w.vy += (fy / fm * CFG.wolfFleeSpeed - w.vy) * blend;
      }
      w.x += w.vx * dt; w.y += w.vy * dt;
      if (w.mode === 1) {
        if (w.x < -40 || w.x > W + 40 || w.y < -40 || w.y > H + 40) {
          w.active = false;
          s.wolfTimer = spec.wolfInterval;
        }
      } else {
        if (w.y < WOLF_R) w.y = WOLF_R; if (w.y > H - WOLF_R) w.y = H - WOLF_R;
      }
    }
  }

  // --- sheep
  const sheep = s.sheep;
  const n = sheep.length;
  const damp = Math.exp(-CFG.damping * dt);
  const sk = spec.skittish;
  for (let i = 0; i < n; i++) {
    const a = sheep[i];
    if (a.state === 1) {
      a.x += (a.sx - a.x) * Math.min(1, dt * 6);
      a.y += (a.sy - a.y) * Math.min(1, dt * 6);
      a.fear = Math.max(0, a.fear - dt);
      continue;
    }
    if (a.state !== 0) continue;
    let ax = 0, ay = 0;
    // flee dog
    const ddx = a.x - d.x, ddy = a.y - d.y;
    const dd = Math.hypot(ddx, ddy);
    const prevFear = a.fear;
    if (dd < CFG.fleeR && dd > 0.001) {
      const k = (1 - dd / CFG.fleeR);
      ax += (ddx / dd) * k * CFG.fleeAcc * sk;
      ay += (ddy / dd) * k * CFG.fleeAcc * sk;
      a.fear = Math.max(a.fear, k);
    }
    // fear wolf
    if (w.active && w.mode === 0) {
      const wx = a.x - w.x, wy = a.y - w.y;
      const wd = Math.hypot(wx, wy);
      if (wd < CFG.wolfFearR && wd > 0.001) {
        const k = 1 - wd / CFG.wolfFearR;
        ax += (wx / wd) * k * 700; ay += (wy / wd) * k * 700;
        a.fear = Math.max(a.fear, k);
      }
    }
    if (prevFear < 0.55 && a.fear >= 0.55 && s.baaCd <= 0) {
      s.baaCd = 0.35;
      emit(s, 'baa', a.x, a.y, a.color, 0);
    }
    // flocking
    let cx = 0, cy = 0, cvx = 0, cvy = 0, cn = 0;
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const b = sheep[j];
      if (b.state === 2) continue;
      const ox = a.x - b.x, oy = a.y - b.y;
      const q = ox * ox + oy * oy;
      if (b.state === 0 && q < CFG.sepR * CFG.sepR && q > 0.0001) {
        const dist = Math.sqrt(q);
        const k = (1 - dist / CFG.sepR) * CFG.sepAcc;
        ax += (ox / dist) * k; ay += (oy / dist) * k;
      }
      if (b.state === 0 && b.color === a.color && q < CFG.cohR * CFG.cohR) {
        cx += b.x; cy += b.y; cvx += b.vx; cvy += b.vy; cn++;
      }
    }
    if (cn > 0) {
      ax += (cx / cn - a.x) * CFG.cohAcc; ay += (cy / cn - a.y) * CFG.cohAcc;
      ax += (cvx / cn - a.vx) * CFG.alignK; ay += (cvy / cn - a.vy) * CFG.alignK;
    }
    // wander
    a.wa += (s.rng() - 0.5) * 4 * dt;
    ax += Math.cos(a.wa) * CFG.wanderAcc; ay += Math.sin(a.wa) * CFG.wanderAcc;

    a.vx = (a.vx + ax * dt) * damp;
    a.vy = (a.vy + ay * dt) * damp;
    const sp = Math.hypot(a.vx, a.vy);
    const maxS = CFG.maxSpeed * sk;
    if (sp > maxS) { a.vx = a.vx / sp * maxS; a.vy = a.vy / sp * maxS; }
    a.x += a.vx * dt; a.y += a.vy * dt;
    if (a.x < SHEEP_R) { a.x = SHEEP_R; a.vx = Math.abs(a.vx) * 0.5; a.wa = 0; }
    if (a.x > W - SHEEP_R) { a.x = W - SHEEP_R; a.vx = -Math.abs(a.vx) * 0.5; a.wa = Math.PI; }
    if (a.y < SHEEP_R) { a.y = SHEEP_R; a.vy = Math.abs(a.vy) * 0.5; a.wa = Math.PI / 2; }
    if (a.y > H - SHEEP_R) { a.y = H - SHEEP_R; a.vy = -Math.abs(a.vy) * 0.5; a.wa = -Math.PI / 2; }
    a.fear = Math.max(0, a.fear - dt * 1.2);
    if (a.rejectCd > 0) a.rejectCd -= dt;

    for (const p of s.pens) {
      if (p.color === a.color) {
        if (inRect(a.x, a.y, p)) { penSheep(s, a, p); break; }
      } else if (pushOutOfPen(a, p, SHEEP_R)) {
        if (a.rejectCd <= 0) { a.rejectCd = 0.8; emit(s, 'reject', a.x, a.y, a.color, p.color); }
      }
    }
  }

  // --- end conditions
  if (freeCount(s) === 0) {
    const bonus = Math.max(0, Math.floor(s.timeLeft)) * 10 + (s.lostLevel === 0 ? 250 : 0);
    s.score += bonus;
    s.status = 'cleared';
    s.lastBonus = bonus;
    emit(s, 'cleared', W / 2, H / 2, -1, bonus);
  } else if (s.timeLeft <= 0) {
    s.timeLeft = 0;
    s.status = 'over';
    emit(s, 'over', W / 2, H / 2, -1, s.score);
  }
}

export function nextLevel(s) {
  startLevel(s, s.level + 1);
}
