// Crater Crest — pure game rules. No DOM, no audio: safe to import from node tests.

export const W = 1000;          // world width (logical units)
export const H = 600;           // world height
export const COLS = 250;        // terrain columns
export const COL_W = W / COLS;  // width of one column
export const FLOOR = H - 10;    // bedrock: the surface never sinks below this
export const GRAVITY = 300;
export const WIND_ACC = 110;    // horizontal acceleration at wind = ±1
export const MIN_SPEED = 150;
export const MAX_SPEED = 640;
export const PLAYER_R = 16;
export const MAX_HP = 100;

export const AMMO = {
  pebble: { radius: 36, damage: 42 },
  cluster: { radius: 24, damage: 20 },
};

// ---------- seeded RNG (mulberry32) ----------
export function makeRng(seed) {
  let a = seed >>> 0;
  const rng = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  rng.range = (lo, hi) => lo + (hi - lo) * rng();
  rng.gauss = () => {
    let u = 0, v = 0;
    while (u === 0) u = rng();
    v = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  return rng;
}

// ---------- terrain ----------
// Surface y per column (y grows downward). Sum of a few seeded sine waves,
// with gentle plateaus carved where the two players stand.
export function generateTerrain(rng, roughness = 1) {
  const t = new Float32Array(COLS + 1);
  const waves = [];
  for (let i = 0; i < 4; i++) {
    waves.push({
      amp: rng.range(18, 60) * roughness / (i + 1) ** 0.6,
      freq: rng.range(0.6, 1.6) * (i + 1),
      phase: rng.range(0, Math.PI * 2),
    });
  }
  const base = rng.range(H * 0.6, H * 0.7);
  const hump = rng.range(70, 170) * roughness; // a ridge in the middle forces lobs
  for (let i = 0; i <= COLS; i++) {
    const u = i / COLS;
    let y = base - hump * Math.sin(u * Math.PI) ** 2;
    for (const w of waves) y += w.amp * Math.sin(u * Math.PI * 2 * w.freq + w.phase);
    t[i] = clamp(y, H * 0.28, FLOOR - 20);
  }
  flatten(t, spawnX(0), 18);
  flatten(t, spawnX(1), 18);
  return t;
}

function flatten(t, x, halfW) {
  const c = Math.round(x / COL_W);
  const r = Math.round(halfW / COL_W);
  const y = t[c];
  for (let i = Math.max(0, c - r); i <= Math.min(COLS, c + r); i++) t[i] = y;
}

export function spawnX(idx) { return idx === 0 ? 110 : W - 110; }

export function heightAt(t, x) {
  if (x <= 0) return t[0];
  if (x >= W) return t[COLS];
  const f = x / COL_W;
  const i = f | 0;
  const k = f - i;
  return t[i] * (1 - k) + t[i + 1] * k;
}

// Blast a circular crater; returns how much ground was removed (area units).
export function carve(t, cx, cy, r) {
  let removed = 0;
  const c0 = Math.max(0, Math.ceil((cx - r) / COL_W));
  const c1 = Math.min(COLS, Math.floor((cx + r) / COL_W));
  for (let i = c0; i <= c1; i++) {
    const dx = i * COL_W - cx;
    const h = Math.sqrt(Math.max(0, r * r - dx * dx));
    const bottom = Math.min(FLOOR, cy + h);
    const top = cy - h;
    if (t[i] < bottom && bottom > top) {
      // ground above the circle collapses into the crater: surface drops to its bottom
      removed += (bottom - t[i]) * COL_W;
      t[i] = bottom;
    }
  }
  return removed;
}

// ---------- duel state ----------
export function makePlayer(idx, t) {
  const x = spawnX(idx);
  return {
    idx, x, y: heightAt(t, x), hp: MAX_HP,
    angle: idx === 0 ? 50 : 130,   // degrees, 0 = right, 90 = straight up
    power: 0.55,                   // 0..1
    cluster: 2,                    // limited special shells per duel
  };
}

export function createDuel(seed, opts = {}) {
  const rng = makeRng(seed);
  const terrain = generateTerrain(rng, opts.roughness ?? 1);
  const s = {
    seed, rng, terrain,
    players: [makePlayer(0, terrain), makePlayer(1, terrain)],
    turn: opts.firstTurn ?? 0,
    windMax: opts.windMax ?? 0.6,
    wind: 0,
    shots: 0,
  };
  rollWind(s);
  return s;
}

export function rollWind(s) {
  s.wind = Math.round(s.rng.range(-s.windMax, s.windMax) * 20) / 20;
  return s.wind;
}

export function nextTurn(s) {
  s.turn = 1 - s.turn;
  s.shots++;
  rollWind(s);
}

export function winner(s) {
  const a = s.players[0].hp <= 0, b = s.players[1].hp <= 0;
  if (a && b) return 2;          // draw: both destroyed
  if (a) return 1;
  if (b) return 0;
  return -1;
}

// ---------- shells ----------
export function makeShell() {
  return { active: false, x: 0, y: 0, vx: 0, vy: 0, kind: 'pebble', owner: 0, age: 0, split: false };
}

export function speedOf(power) { return MIN_SPEED + clamp(power, 0, 1) * (MAX_SPEED - MIN_SPEED); }

export function muzzle(p) {
  const a = p.angle * Math.PI / 180;
  return { x: p.x + Math.cos(a) * 22, y: p.y - 14 - Math.sin(a) * 22 };
}

export function launch(shell, p, kind) {
  const a = p.angle * Math.PI / 180;
  const sp = speedOf(p.power);
  shell.active = true;
  shell.x = p.x + Math.cos(a) * 22;
  shell.y = p.y - 14 - Math.sin(a) * 22;
  shell.vx = Math.cos(a) * sp;
  shell.vy = -Math.sin(a) * sp;
  shell.kind = kind;
  shell.owner = p.idx;
  shell.age = 0;
  shell.split = kind !== 'cluster';
  return shell;
}

export const EV_NONE = 0, EV_GROUND = 1, EV_PLAYER = 2, EV_OUT = 3, EV_SPLIT = 4;

// Advance one shell by dt. Returns an event code; on EV_PLAYER, shell.hitIdx is set.
export function stepShell(s, sh, dt) {
  if (!sh.active) return EV_NONE;
  const prevVy = sh.vy;
  sh.vx += s.wind * WIND_ACC * dt;
  sh.vy += GRAVITY * dt;
  sh.x += sh.vx * dt;
  sh.y += sh.vy * dt;
  sh.age += dt;
  if (sh.x < -60 || sh.x > W + 60 || sh.y > H + 40) { sh.active = false; return EV_OUT; }
  for (let i = 0; i < 2; i++) {
    const p = s.players[i];
    if (p.hp <= 0) continue;
    if (i === sh.owner && sh.age < 0.25) continue; // don't hit yourself on the way out
    const dx = sh.x - p.x, dy = sh.y - (p.y - 12);
    if (dx * dx + dy * dy < (PLAYER_R + 3) * (PLAYER_R + 3)) { sh.hitIdx = i; return EV_PLAYER; }
  }
  if (sh.x >= 0 && sh.x <= W && sh.y >= heightAt(s.terrain, sh.x)) return EV_GROUND;
  if (!sh.split && prevVy < 0 && sh.vy >= 0) { sh.split = true; return EV_SPLIT; }
  return EV_NONE;
}

// Split a cluster shell at its apex into the shell itself plus two siblings.
export function splitInto(sh, a, b) {
  for (const [o, dv] of [[a, -55], [b, 55]]) {
    o.active = true; o.x = sh.x; o.y = sh.y; o.vx = sh.vx + dv; o.vy = sh.vy - 10;
    o.kind = 'cluster'; o.owner = sh.owner; o.age = 1; o.split = true;
  }
  sh.kind = 'cluster';
}

// Explosion: carves the ground, damages players. Writes dealt damage into out[0..1].
export function explode(s, x, y, kind, out) {
  const a = AMMO[kind] || AMMO.pebble;
  out[0] = 0; out[1] = 0;
  for (let i = 0; i < 2; i++) {
    const p = s.players[i];
    if (p.hp <= 0) continue;
    const dx = x - p.x, dy = y - (p.y - 12);
    const d = Math.sqrt(dx * dx + dy * dy);
    const reach = a.radius + PLAYER_R;
    if (d < reach) {
      const k = 1 - Math.max(0, d - PLAYER_R * 0.5) / reach;
      const dmg = Math.round(a.damage * clamp(k, 0.15, 1));
      p.hp = Math.max(0, p.hp - dmg);
      out[i] = dmg;
    }
  }
  carve(s.terrain, x, y, a.radius);
}

// After the ground changes, drop players onto it. Falls deal a little damage.
// Writes fall damage into out[0..1].
export function settlePlayers(s, out) {
  for (let i = 0; i < 2; i++) {
    const p = s.players[i];
    // stand on the lowest-supported point under the bunker's footprint
    const g = Math.min(heightAt(s.terrain, p.x - 8), heightAt(s.terrain, p.x), heightAt(s.terrain, p.x + 8));
    const fall = g - p.y;
    out[i] = 0;
    if (fall > 0) {
      p.y = g;
      if (fall > 28 && p.hp > 0) {
        const dmg = Math.round((fall - 28) * 0.25);
        p.hp = Math.max(0, p.hp - dmg);
        out[i] = dmg;
      }
    }
  }
}

// ---------- trajectory simulation (for CPU + aim preview) ----------
// Fly a shot from player p (with its current angle/power, or the overrides)
// without touching the world. Returns landing x, or NaN if it flies off the map.
// If pts (Float32Array) is given, fills it with sampled path points and sets pts.count.
const _sim = makeShell();
export function simulate(s, p, angle, power, wind, maxT = 8, pts = null, sampleEvery = 4) {
  const saveA = p.angle, saveP = p.power, saveW = s.wind;
  p.angle = angle; p.power = power; s.wind = wind;
  launch(_sim, p, 'pebble');
  _sim.split = true;
  p.angle = saveA; p.power = saveP;
  const dt = 1 / 60;
  let n = 0, step = 0, res = NaN;
  const cap = pts ? pts.length >> 1 : 0;
  for (let t = 0; t < maxT; t += dt) {
    const ev = stepShell(s, _sim, dt);
    if (pts && step++ % sampleEvery === 0 && n < cap) { pts[n * 2] = _sim.x; pts[n * 2 + 1] = _sim.y; n++; }
    if (ev === EV_GROUND || ev === EV_PLAYER) { res = _sim.x; break; }
    if (ev === EV_OUT) break;
  }
  _sim.active = false;
  s.wind = saveW;
  if (pts) pts.count = n;
  return res;
}

// ---------- CPU ----------
// Difficulty level 0.. : higher level = less aim noise, faster learning.
export function cpuNoise(level) {
  return { angle: Math.max(1.2, 9 - level * 1.1), power: Math.max(0.012, 0.07 - level * 0.009) };
}

// Pick a shot for player idx at the opponent. Searches angles/powers for the
// closest landing, then adds noise that shrinks with level and with every shot
// already taken this duel (the CPU "zeroes in").
export function cpuChooseShot(s, idx, level, shotsTaken = 0) {
  const me = s.players[idx], foe = s.players[1 - idx];
  const dir = foe.x > me.x ? 1 : -1;
  let best = Infinity, bestA = 45, bestP = 0.6;
  for (let a = 25; a <= 80; a += 2.5) {
    const ang = dir > 0 ? a : 180 - a;
    for (let pw = 0.1; pw <= 1.0001; pw += 0.025) {
      const lx = simulate(s, me, ang, pw, s.wind, 6);
      if (Number.isNaN(lx)) continue;
      const err = Math.abs(lx - foe.x) + a * 0.05; // slight preference for flatter shots
      if (err < best) { best = err; bestA = ang; bestP = pw; }
    }
  }
  const n = cpuNoise(level);
  const learn = Math.pow(0.72, shotsTaken);
  const angle = clamp(bestA + s.rng.gauss() * n.angle * learn, 5, 175);
  const power = clamp(bestP + s.rng.gauss() * n.power * learn, 0, 1);
  const useCluster = me.cluster > 0 && foe.hp > 20 && s.rng() < 0.25 + 0.05 * level;
  return { angle, power, kind: useCluster ? 'cluster' : 'pebble', ideal: best };
}

// ---------- ladder & scoring ----------
export function stageConfig(stage) {
  return {
    level: stage,
    windMax: Math.min(1, 0.35 + stage * 0.1),
    roughness: Math.min(1.5, 0.8 + stage * 0.08),
  };
}

export function duelScore(stage, hpLeft, shotsUsed) {
  return 100 + stage * 50 + hpLeft * 2 + Math.max(0, 8 - shotsUsed) * 15;
}

// ---------- input helpers ----------
// Convert a slingshot drag (screen-space pull vector, in world units) to angle/power.
export function dragToAim(dx, dy, maxPull = 170) {
  const len = Math.hypot(dx, dy);
  // launch direction is opposite the pull; flip y for "up is positive"
  let ang = Math.atan2(dy, -dx) * 180 / Math.PI;
  if (ang < 0) ang = ang < -90 ? 175 : 5;
  return { angle: clamp(ang, 5, 175), power: clamp(len / maxPull, 0, 1), len };
}

export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
