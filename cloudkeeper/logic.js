// Cloudkeeper — pure game logic (no DOM). Tested in tests/logic.test.mjs.

export const W = 360;
export const H = 640;
export const PUFF_R = 26;
export const GUST_R = 112;
export const STAR_R = 16;
export const THORN_R = 13;
export const MAX_PUFFS = 4;
export const LEVEL_TIME = 20;
export const START_LIVES = 3;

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

function makePuff(i) {
  return { x: 0, y: 0, vx: 0, vy: 0, r: PUFF_R, alive: false, respawn: 0, hue: i, squash: 0, blink: 0 };
}

export function gravityFor(level) {
  return 230 + Math.min(level - 1, 12) * 22;
}

export function puffTarget(level) {
  // 1 puff at level 1, 2 at level 2, 3 at level 4, 4 at level 7
  if (level >= 7) return 4;
  if (level >= 4) return 3;
  if (level >= 2) return 2;
  return 1;
}

export function hitPoints(combo) {
  return 1 + Math.floor(combo / 5);
}

export function createState(seed = 1) {
  const puffs = [];
  for (let i = 0; i < MAX_PUFFS; i++) puffs.push(makePuff(i));
  const stars = [];
  for (let i = 0; i < 3; i++) stars.push({ x: 0, y: 0, alive: false, life: 0, spin: 0 });
  const thorns = [];
  for (let i = 0; i < 3; i++) thorns.push({ x: 0, y: 0, vx: 0, alive: false, phase: 0 });
  const s = {
    rng: mulberry32(seed),
    time: 0,
    level: 1,
    score: 0,
    combo: 0,
    bestCombo: 0,
    lives: START_LIVES,
    over: false,
    puffs,
    stars,
    thorns,
    starTimer: 4,
    thornTimer: 6,
    events: [],
  };
  spawnPuff(s, puffs[0], W / 2);
  return s;
}

function emit(s, type, x, y, value = 0) {
  s.events.push({ type, x, y, value });
}

export function spawnPuff(s, p, x) {
  p.alive = true;
  p.respawn = 0;
  p.x = x == null ? PUFF_R + s.rng() * (W - 2 * PUFF_R) : x;
  p.y = -PUFF_R;
  p.vx = (s.rng() - 0.5) * 60;
  p.vy = 40;
  p.squash = 0;
  emit(s, 'spawn', p.x, 40);
}

export function activePuffs(s) {
  let n = 0;
  for (const p of s.puffs) if (p.alive || p.respawn > 0) n++;
  return n;
}

/** Apply a gust at (x, y). Returns number of puffs hit. */
export function gust(s, x, y) {
  if (s.over) return 0;
  let hits = 0;
  for (const p of s.puffs) {
    if (!p.alive) continue;
    const dx = p.x - x;
    const dy = p.y - y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d > GUST_R + p.r * 0.5) continue;
    const k = 1 - Math.min(d / (GUST_R + p.r * 0.5), 1) * 0.45;
    const nx = d > 0.001 ? dx / d : 0;
    const ny = d > 0.001 ? dy / d : -1;
    // Push away from the gust point, always with a strong upward lift.
    if (p.vy > 0) p.vy *= 0.2;
    p.vx += nx * 330 * k;
    p.vy += ny * 160 * k - 430 * k;
    const sp = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
    if (sp > 900) {
      p.vx *= 900 / sp;
      p.vy *= 900 / sp;
    }
    p.squash = 1;
    hits++;
  }
  if (hits > 0) {
    for (let i = 0; i < hits; i++) {
      s.combo++;
      s.score += hitPoints(s.combo);
    }
    if (s.combo > s.bestCombo) s.bestCombo = s.combo;
    emit(s, 'hit', x, y, s.combo);
  } else {
    if (s.combo > 0) emit(s, 'whiff', x, y, s.combo);
    s.combo = 0;
  }
  return hits;
}

function loseLife(s, p, cause) {
  p.alive = false;
  p.respawn = 1.2;
  s.lives--;
  s.combo = 0;
  emit(s, cause, p.x, Math.min(p.y, H - 10), s.lives);
  if (s.lives <= 0) {
    s.lives = 0;
    s.over = true;
    emit(s, 'over', W / 2, H / 2, s.score);
  }
}

export function step(s, dt) {
  if (s.over) return;
  if (dt > 0.05) dt = 0.05;
  s.time += dt;
  const newLevel = 1 + Math.floor(s.time / LEVEL_TIME);
  if (newLevel !== s.level) {
    s.level = newLevel;
    emit(s, 'level', W / 2, H / 3, newLevel);
  }
  const g = gravityFor(s.level);

  // Bring in extra puffs as the level rises.
  const target = puffTarget(s.level);
  if (activePuffs(s) < target) {
    for (const p of s.puffs) {
      if (!p.alive && p.respawn <= 0) {
        spawnPuff(s, p);
        break;
      }
    }
  }

  for (const p of s.puffs) {
    if (!p.alive) {
      if (p.respawn > 0) {
        p.respawn -= dt;
        if (p.respawn <= 0) {
          p.respawn = 0;
          if (!s.over) spawnPuff(s, p);
        }
      }
      continue;
    }
    p.vy += g * dt;
    p.vx *= 1 - 0.6 * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.squash > 0) p.squash = Math.max(0, p.squash - dt * 4);
    if (p.x < p.r) {
      p.x = p.r;
      p.vx = Math.abs(p.vx) * 0.8;
      emit(s, 'wall', p.x - p.r, p.y);
    } else if (p.x > W - p.r) {
      p.x = W - p.r;
      p.vx = -Math.abs(p.vx) * 0.8;
      emit(s, 'wall', p.x + p.r, p.y);
    }
    if (p.y < p.r && p.vy < 0) {
      p.y = p.r;
      p.vy = Math.abs(p.vy) * 0.5;
      emit(s, 'wall', p.x, 0);
    }
    if (p.y - p.r > H) loseLife(s, p, 'drop');
  }

  // Puff-puff collisions (soft elastic).
  const ps = s.puffs;
  for (let i = 0; i < ps.length; i++) {
    const a = ps[i];
    if (!a.alive) continue;
    for (let j = i + 1; j < ps.length; j++) {
      const b = ps[j];
      if (!b.alive) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const min = a.r + b.r;
      const d2 = dx * dx + dy * dy;
      if (d2 >= min * min || d2 < 0.0001) continue;
      const d = Math.sqrt(d2);
      const nx = dx / d;
      const ny = dy / d;
      const overlap = (min - d) / 2;
      a.x -= nx * overlap;
      a.y -= ny * overlap;
      b.x += nx * overlap;
      b.y += ny * overlap;
      const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (rel < 0) {
        const imp = -rel * 0.9;
        a.vx -= nx * imp;
        a.vy -= ny * imp;
        b.vx += nx * imp;
        b.vy += ny * imp;
        emit(s, 'bump', a.x + nx * a.r, a.y + ny * a.r);
      }
    }
  }

  // Stars: fly a puff through one for a bonus.
  s.starTimer -= dt;
  if (s.starTimer <= 0) {
    s.starTimer = 3.5 + s.rng() * 3;
    for (const st of s.stars) {
      if (!st.alive) {
        st.alive = true;
        st.life = 7;
        st.x = 30 + s.rng() * (W - 60);
        st.y = 60 + s.rng() * (H * 0.5);
        st.spin = 0;
        break;
      }
    }
  }
  for (const st of s.stars) {
    if (!st.alive) continue;
    st.life -= dt;
    st.spin += dt;
    if (st.life <= 0) {
      st.alive = false;
      continue;
    }
    for (const p of s.puffs) {
      if (!p.alive) continue;
      const dx = p.x - st.x;
      const dy = p.y - st.y;
      const rr = p.r + STAR_R;
      if (dx * dx + dy * dy < rr * rr) {
        st.alive = false;
        const pts = 5 * (1 + Math.floor(s.combo / 10));
        s.score += pts;
        emit(s, 'star', st.x, st.y, pts);
        break;
      }
    }
  }

  // Thorns drift across from level 3 on.
  if (s.level >= 3) {
    s.thornTimer -= dt;
    if (s.thornTimer <= 0) {
      s.thornTimer = Math.max(2.2, 7 - s.level * 0.45) + s.rng() * 2;
      for (const t of s.thorns) {
        if (!t.alive) {
          t.alive = true;
          const left = s.rng() < 0.5;
          t.x = left ? -THORN_R : W + THORN_R;
          t.vx = (left ? 1 : -1) * (55 + s.level * 6 + s.rng() * 30);
          t.y = 120 + s.rng() * (H * 0.55);
          t.phase = s.rng() * 6.28;
          break;
        }
      }
    }
  }
  for (const t of s.thorns) {
    if (!t.alive) continue;
    t.x += t.vx * dt;
    t.phase += dt * 2;
    const ty = t.y + Math.sin(t.phase) * 18;
    if (t.x < -THORN_R * 3 || t.x > W + THORN_R * 3) {
      t.alive = false;
      continue;
    }
    for (const p of s.puffs) {
      if (!p.alive) continue;
      const dx = p.x - t.x;
      const dy = p.y - ty;
      const rr = p.r * 0.85 + THORN_R;
      if (dx * dx + dy * dy < rr * rr) {
        t.alive = false;
        loseLife(s, p, 'pop');
        break;
      }
    }
  }
}

export function thornY(t) {
  return t.y + Math.sin(t.phase) * 18;
}
