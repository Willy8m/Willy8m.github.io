// Halo Breaker — pure game logic (no DOM). Deterministic given a seed.
export const W = 360;
export const H = 640;
export const COLS = 8;
export const BRICK_W = 40;
export const BRICK_H = 16;
export const GAP = 3;
export const LEFT = (W - (COLS * BRICK_W + (COLS - 1) * GAP)) / 2;
export const TOP = 64;
export const HALO_Y = H - 72;
export const CORE_R = 22;
export const FIELD_R = 112;
export const BALL_R = 7;
export const BREACH_Y = HALO_Y - 46;
export const MAX_EVENTS = 64;
export const MAX_DROPS = 6;
export const MAX_LIVES = 5;
export const DROP_SPEED = 120;
export const DROP_CHANCE = 0.11;
/** Power-up capsules: kind, weight (relative odds), duration in seconds (0 = instant). */
export const POWERS = [
  { kind: 'charge', weight: 34, dur: 7 },  // pulse never drains
  { kind: 'wide', weight: 30, dur: 10 },   // bigger repulsor field
  { kind: 'freeze', weight: 26, dur: 8 },  // the wall stops creeping
  { kind: 'life', weight: 10, dur: 0 },    // +1 life (max MAX_LIVES)
];
const POWER_TOTAL = POWERS.reduce((a, p) => a + p.weight, 0);

/** Pick a power index from a uniform roll in [0,1). */
export function pickPower(roll) {
  let r = roll * POWER_TOTAL;
  for (let i = 0; i < POWERS.length; i++) { r -= POWERS[i].weight; if (r < 0) return i; }
  return POWERS.length - 1;
}

/** Current repulsor radius (grows while the Wide power is active). */
export function fieldRadius(s) {
  return s.power.wide > 0 ? FIELD_R * 1.35 : FIELD_R;
}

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

export function baseSpeed(level) {
  return Math.min(300 + 18 * (level - 1), 520);
}

export function descentRate(level) {
  return 1.2 + 0.35 * (level - 1);
}

export function comboMultiplier(combo) {
  return Math.min(1 + Math.floor(combo / 3), 8);
}

/** Build a mirrored brick layout for a level. */
export function makeLevel(level, seed) {
  const rng = mulberry32((seed ^ Math.imul(level, 2654435761)) >>> 0);
  const rows = Math.min(4 + level, 10);
  const density = Math.min(0.5 + level * 0.04, 0.85);
  const half = COLS / 2;
  const bricks = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < half; c++) {
      if (rng() > density) continue;
      let kind = 'normal';
      let hp = 1;
      const roll = rng();
      if (roll < 0.08 + Math.min(level, 8) * 0.01) kind = 'bomb';
      else if (roll < 0.12 + level * 0.05) { kind = 'armor'; hp = level >= 5 && rng() < 0.4 ? 3 : 2; }
      for (const cc of [c, COLS - 1 - c]) {
        bricks.push({
          x: LEFT + cc * (BRICK_W + GAP),
          y: TOP + r * (BRICK_H + GAP),
          w: BRICK_W, h: BRICK_H, hp, maxHp: hp, kind, alive: true, row: r, col: cc, flash: 0,
        });
      }
    }
  }
  // Guarantee a playable minimum: fill the top row if too sparse.
  if (bricks.length < 8) {
    for (let c = 0; c < COLS; c++) {
      if (bricks.some(b => b.row === 0 && b.col === c)) continue;
      bricks.push({ x: LEFT + c * (BRICK_W + GAP), y: TOP, w: BRICK_W, h: BRICK_H, hp: 1, maxHp: 1, kind: 'normal', alive: true, row: 0, col: c, flash: 0 });
    }
  }
  return bricks;
}

export function createState(seed = 1) {
  const events = new Array(MAX_EVENTS);
  for (let i = 0; i < MAX_EVENTS; i++) events[i] = { type: '', x: 0, y: 0, a: 0 };
  const s = {
    seed, mode: 'serve', level: 1, score: 0, lives: 3, combo: 0, bestCombo: 0,
    haloX: W / 2, haloVX: 0, energy: 1, pulsing: false, squash: 0,
    ball: { x: W / 2, y: 0, vx: 0, vy: 0 },
    bricks: makeLevel(1, seed), alive: 0, timer: 0, overReason: '',
    events, eventCount: 0,
    rng: mulberry32((seed * 7919 + 17) >>> 0),
    drops: [], power: { charge: 0, wide: 0, freeze: 0 },
  };
  for (let i = 0; i < MAX_DROPS; i++) s.drops.push({ active: false, x: 0, y: 0, kind: 0 });
  s.alive = s.bricks.length;
  placeOnHalo(s);
  return s;
}

function placeOnHalo(s) {
  s.ball.x = s.haloX;
  s.ball.y = HALO_Y - CORE_R - BALL_R - 2;
  s.ball.vx = 0;
  s.ball.vy = 0;
}

function clearDrops(s) {
  for (let i = 0; i < s.drops.length; i++) s.drops[i].active = false;
}

function resetPowers(s) {
  s.power.charge = 0; s.power.wide = 0; s.power.freeze = 0;
}

/** Spawn a capsule at (x, y) if a slot is free. Returns true if spawned. */
export function spawnDrop(s, x, y, kind) {
  for (let i = 0; i < s.drops.length; i++) {
    const d = s.drops[i];
    if (d.active) continue;
    d.active = true; d.x = x; d.y = y; d.kind = kind;
    emit(s, 'drop', x, y, kind);
    return true;
  }
  return false;
}

/** Apply a caught power-up. */
export function applyPower(s, kind) {
  const p = POWERS[kind];
  if (p.kind === 'life') {
    if (s.lives < MAX_LIVES) s.lives++;
    else s.score += 250;
  } else {
    s.power[p.kind] = p.dur;
    if (p.kind === 'charge') s.energy = 1;
  }
}

function emit(s, type, x, y, a = 0) {
  if (s.eventCount >= MAX_EVENTS) return;
  const e = s.events[s.eventCount++];
  e.type = type; e.x = x; e.y = y; e.a = a;
}

/** Circle vs axis-aligned rect. Returns penetration depth (>0 if hit) and writes normal into out. */
export function circleRect(cx, cy, r, rx, ry, rw, rh, out) {
  const nx = cx < rx ? rx : cx > rx + rw ? rx + rw : cx;
  const ny = cy < ry ? ry : cy > ry + rh ? ry + rh : cy;
  let dx = cx - nx, dy = cy - ny;
  const d2 = dx * dx + dy * dy;
  if (d2 > r * r) return 0;
  if (d2 > 1e-9) {
    const d = Math.sqrt(d2);
    out.x = dx / d; out.y = dy / d;
    return r - d;
  }
  // Center inside rect: push out along the shallowest axis.
  const left = cx - rx, right = rx + rw - cx, top = cy - ry, bottom = ry + rh - cy;
  const m = Math.min(left, right, top, bottom);
  out.x = m === left ? -1 : m === right ? 1 : 0;
  out.y = out.x !== 0 ? 0 : m === top ? -1 : 1;
  return m + r;
}

/** Reflect velocity v about normal n if moving into it. Returns true if reflected. */
export function reflect(v, n) {
  const dot = v.vx * n.x + v.vy * n.y;
  if (dot >= 0) return false;
  v.vx -= 2 * dot * n.x;
  v.vy -= 2 * dot * n.y;
  return true;
}

const tmpN = { x: 0, y: 0 };

export function damageBrick(s, b, depth = 0) {
  if (!b.alive) return;
  b.hp--;
  b.flash = 1;
  const mult = comboMultiplier(s.combo);
  if (b.hp > 0) {
    s.score += 5 * mult;
    emit(s, 'hit', b.x + b.w / 2, b.y + b.h / 2, b.hp);
    return;
  }
  b.alive = false;
  s.alive--;
  s.combo++;
  if (s.combo > s.bestCombo) s.bestCombo = s.combo;
  s.score += 10 * b.maxHp * mult;
  emit(s, 'break', b.x + b.w / 2, b.y + b.h / 2, b.kind === 'armor' ? 2 : b.kind === 'bomb' ? 3 : 1);
  if (s.alive > 0 && s.rng() < DROP_CHANCE) spawnDrop(s, b.x + b.w / 2, b.y + b.h / 2, pickPower(s.rng()));
  if (b.kind === 'bomb' && depth < 6) {
    emit(s, 'boom', b.x + b.w / 2, b.y + b.h / 2, depth);
    const bx = b.x + b.w / 2, by = b.y + b.h / 2;
    for (let i = 0; i < s.bricks.length; i++) {
      const o = s.bricks[i];
      if (!o.alive) continue;
      const dx = o.x + o.w / 2 - bx, dy = o.y + o.h / 2 - by;
      if (Math.abs(dx) <= BRICK_W + GAP + 1 && Math.abs(dy) <= BRICK_H + GAP + 1) damageBrick(s, o, depth + 1);
    }
  }
}

/**
 * Advance the simulation.
 * input: { move: -1..1, targetX: number|null, pulse: bool, launch: bool }
 */
export function step(s, input, dt) {
  s.eventCount = 0;
  if (dt > 0.05) dt = 0.05;
  for (let i = 0; i < s.bricks.length; i++) if (s.bricks[i].flash > 0) s.bricks[i].flash = Math.max(0, s.bricks[i].flash - dt * 5);
  if (s.squash > 0) s.squash = Math.max(0, s.squash - dt * 4);

  if (s.mode === 'over') return s;
  if (s.mode === 'clear') {
    s.timer -= dt;
    if (s.timer <= 0) {
      s.level++;
      s.bricks = makeLevel(s.level, s.seed);
      s.alive = s.bricks.length;
      s.mode = 'serve';
      s.combo = 0;
      clearDrops(s);
      resetPowers(s);
      placeOnHalo(s);
      emit(s, 'level', W / 2, H / 2, s.level);
    }
    return s;
  }

  // Halo movement
  const prevX = s.haloX;
  if (input.targetX != null) {
    const diff = input.targetX - s.haloX;
    const maxMove = 1100 * dt;
    s.haloX += diff > maxMove ? maxMove : diff < -maxMove ? -maxMove : diff;
  } else {
    s.haloX += (input.move || 0) * 430 * dt;
  }
  if (s.haloX < CORE_R) s.haloX = CORE_R;
  if (s.haloX > W - CORE_R) s.haloX = W - CORE_R;
  s.haloVX = dt > 0 ? (s.haloX - prevX) / dt : 0;

  // Pulse energy
  const wasPulsing = s.pulsing;
  s.pulsing = !!input.pulse && s.energy > 0.02 && s.mode === 'play';
  if (s.pulsing && s.power.charge > 0) s.energy = 1;
  else if (s.pulsing) s.energy = Math.max(0, s.energy - 0.85 * dt);
  else s.energy = Math.min(1, s.energy + 0.3 * dt);
  if (s.pulsing && !wasPulsing) emit(s, 'pulse', s.haloX, HALO_Y, 0);

  if (s.mode === 'serve') {
    placeOnHalo(s);
    if (input.launch) {
      const sp = baseSpeed(s.level);
      s.ball.vx = Math.max(-0.5, Math.min(0.5, s.haloVX / 800)) * sp + (s.level % 2 ? 40 : -40);
      s.ball.vy = -Math.sqrt(sp * sp - s.ball.vx * s.ball.vx);
      s.mode = 'play';
      emit(s, 'launch', s.ball.x, s.ball.y, 0);
    }
    return s;
  }

  // Power-up timers
  if (s.power.charge > 0) s.power.charge = Math.max(0, s.power.charge - dt);
  if (s.power.wide > 0) s.power.wide = Math.max(0, s.power.wide - dt);
  if (s.power.freeze > 0) s.power.freeze = Math.max(0, s.power.freeze - dt);

  // Falling capsules: caught by the halo core, lost off the bottom.
  for (let i = 0; i < s.drops.length; i++) {
    const d = s.drops[i];
    if (!d.active) continue;
    d.y += DROP_SPEED * dt;
    const dx = d.x - s.haloX, dy = d.y - HALO_Y;
    if (Math.abs(dx) < CORE_R + 14 && Math.abs(dy) < CORE_R + 6) {
      d.active = false;
      applyPower(s, d.kind);
      emit(s, 'catch', d.x, d.y, d.kind);
    } else if (d.y > H + 12) d.active = false;
  }

  // Brick descent
  const rate = s.power.freeze > 0 ? 0 : descentRate(s.level) * dt;
  let lowest = 0;
  for (let i = 0; i < s.bricks.length; i++) {
    const b = s.bricks[i];
    b.y += rate;
    if (b.alive && b.y + b.h > lowest) lowest = b.y + b.h;
  }
  if (lowest >= BREACH_Y) {
    s.mode = 'over';
    s.overReason = 'breach';
    emit(s, 'over', W / 2, BREACH_Y, 1);
    return s;
  }

  const ball = s.ball;
  const sp0 = baseSpeed(s.level);
  const speedNow = Math.hypot(ball.vx, ball.vy);
  const fieldR = fieldRadius(s);
  const n = Math.max(1, Math.ceil((speedNow * dt) / 3));
  const h = dt / n;
  for (let k = 0; k < n; k++) {
    // Repulsor field
    const dx = ball.x - s.haloX, dy = ball.y - HALO_Y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < fieldR && d > 0.001) {
      const strength = (s.pulsing ? 3200 : 900) * (1 - d / fieldR);
      ball.vx += (dx / d) * strength * h;
      ball.vy += (dy / d) * strength * h;
    }
    ball.x += ball.vx * h;
    ball.y += ball.vy * h;

    // Walls
    if (ball.x < BALL_R) { ball.x = BALL_R; if (ball.vx < 0) { ball.vx = -ball.vx; emit(s, 'wall', ball.x, ball.y, 0); } }
    else if (ball.x > W - BALL_R) { ball.x = W - BALL_R; if (ball.vx > 0) { ball.vx = -ball.vx; emit(s, 'wall', ball.x, ball.y, 0); } }
    if (ball.y < BALL_R) { ball.y = BALL_R; if (ball.vy < 0) { ball.vy = -ball.vy; emit(s, 'wall', ball.x, ball.y, 0); } }

    // Halo core
    const cx = ball.x - s.haloX, cy = ball.y - HALO_Y;
    const cd = Math.sqrt(cx * cx + cy * cy);
    if (cd < CORE_R + BALL_R && cd > 0.001) {
      tmpN.x = cx / cd; tmpN.y = cy / cd;
      if (reflect(ball, tmpN)) {
        ball.vx += s.haloVX * 0.25;
        if (s.pulsing) { ball.vx += tmpN.x * 140; ball.vy += tmpN.y * 140; }
        s.combo = 0;
        s.squash = 1;
        emit(s, 'bounce', ball.x, ball.y, s.pulsing ? 1 : 0);
      }
      ball.x = s.haloX + tmpN.x * (CORE_R + BALL_R);
      ball.y = HALO_Y + tmpN.y * (CORE_R + BALL_R);
    }

    // Bricks (one per substep)
    for (let i = 0; i < s.bricks.length; i++) {
      const b = s.bricks[i];
      if (!b.alive) continue;
      const pen = circleRect(ball.x, ball.y, BALL_R, b.x, b.y, b.w, b.h, tmpN);
      if (pen > 0) {
        ball.x += tmpN.x * pen;
        ball.y += tmpN.y * pen;
        reflect(ball, tmpN);
        damageBrick(s, b);
        break;
      }
    }

    // Speed regulation: drift toward base speed, avoid flat trajectories.
    let sp = Math.sqrt(ball.vx * ball.vx + ball.vy * ball.vy);
    if (sp < 1) { ball.vy = -sp0; sp = sp0; }
    const target = sp + (sp0 - sp) * Math.min(1, 0.8 * h);
    const clamped = Math.max(sp0 * 0.55, Math.min(sp0 * 1.7, target));
    ball.vx *= clamped / sp;
    ball.vy *= clamped / sp;
    const minVy = clamped * 0.22;
    if (Math.abs(ball.vy) < minVy) {
      ball.vy = ball.vy < 0 ? -minVy : minVy;
      const sign = ball.vx < 0 ? -1 : 1;
      ball.vx = sign * Math.sqrt(Math.max(0, clamped * clamped - minVy * minVy));
    }

    if (s.alive <= 0) {
      const bonus = 100 * s.level + s.lives * 25;
      s.score += bonus;
      s.mode = 'clear';
      s.timer = 1.4;
      emit(s, 'clear', W / 2, H / 2, bonus);
      return s;
    }

    if (ball.y > H + BALL_R * 2) {
      s.lives--;
      s.combo = 0;
      emit(s, 'lost', ball.x, H, s.lives);
      if (s.lives <= 0) {
        s.mode = 'over';
        s.overReason = 'lives';
        emit(s, 'over', ball.x, H, 0);
      } else {
        s.mode = 'serve';
        clearDrops(s);
        resetPowers(s);
        placeOnHalo(s);
      }
      return s;
    }
  }
  return s;
}
