// Ember Orchard — pure game logic (no DOM). Tested with node: tests/logic.test.mjs
// All entity storage is preallocated; step() allocates nothing in its hot loops.

export const ARENA_R = 520;
export const MAX_ENEMIES = 240;
export const MAX_SHOTS = 200;
export const MAX_SAP = 320;
export const MAX_EVENTS = 128;
export const ORB_RADIUS = 62;

export const EV = { SHOOT: 1, HIT: 2, KILL: 3, PICK: 4, HURT: 5, LEVEL: 6, NOVA: 7, OVER: 8, SPLIT: 9 };

// Frost creatures creeping into the orchard.
export const TYPES = [
  { name: 'mite', r: 12, hp: 3, speed: 58, accel: 4, sap: 1, score: 10 },
  { name: 'darter', r: 9, hp: 2, speed: 120, accel: 2.2, sap: 1, score: 15 },
  { name: 'beetle', r: 21, hp: 16, speed: 36, accel: 3, sap: 4, score: 40 },
  { name: 'cluster', r: 16, hp: 7, speed: 46, accel: 4, sap: 2, score: 25 },
];
export const MITE = 0, DARTER = 1, BEETLE = 2, CLUSTER = 3;

export const BOONS = [
  { id: 'rate', name: 'Quick Kindling', desc: 'Fire 20% faster', max: 6 },
  { id: 'twin', name: 'Twin Sparks', desc: '+1 ember per volley', max: 4 },
  { id: 'pierce', name: 'Searing Core', desc: 'Embers pass through +1 foe', max: 3 },
  { id: 'dmg', name: 'Hot Coals', desc: '+1 ember damage', max: 6 },
  { id: 'speed', name: 'Light Step', desc: 'Move 12% faster', max: 4 },
  { id: 'magnet', name: 'Sap Lure', desc: 'Draw in sap from further away', max: 4 },
  { id: 'heart', name: 'Heartwood', desc: '+1 max heart and heal 2', max: 4 },
  { id: 'orb', name: 'Lantern Moth', desc: 'A moth of flame circles you', max: 4 },
  { id: 'nova', name: 'Ember Bloom', desc: 'Burst a ring of fire every few seconds', max: 4 },
  { id: 'range', name: 'Long Flame', desc: 'Longer reach, faster embers', max: 3 },
];
const MEND = { id: 'mend', name: 'Warm Rest', desc: 'Heal 2 hearts', max: Infinity };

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

export function xpFor(level) {
  return Math.round(4 + level * 3 + level * level * 0.6);
}

export function spawnInterval(t) {
  return Math.max(0.16, 1.0 * Math.pow(0.991, t));
}

export function hpScale(t) {
  return 1 + t / 140;
}

/** Choose an enemy type for elapsed time t given a uniform random u in [0,1). */
export function pickType(t, u) {
  const wm = 1;
  const wd = t > 25 ? Math.min(0.6, (t - 25) / 60) : 0;
  const wc = t > 50 ? 0.35 : 0;
  const wb = t > 80 ? Math.min(0.35, (t - 80) / 150) : 0;
  let x = u * (wm + wd + wc + wb);
  if ((x -= wm) < 0) return MITE;
  if ((x -= wd) < 0) return DARTER;
  if ((x -= wc) < 0) return CLUSTER;
  return BEETLE;
}

export function createGame(seed = 1) {
  const enemies = [];
  for (let i = 0; i < MAX_ENEMIES; i++) enemies.push({ alive: false, type: 0, x: 0, y: 0, vx: 0, vy: 0, hp: 0, maxHp: 0, r: 0, flash: 0, orbCd: 0, phase: 0 });
  const shots = [];
  for (let i = 0; i < MAX_SHOTS; i++) shots.push({ alive: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, pierce: 0, dmg: 0, lastHit: -1 });
  const saps = [];
  for (let i = 0; i < MAX_SAP; i++) saps.push({ alive: false, x: 0, y: 0, value: 0, pulled: false, age: 0 });
  const events = [];
  for (let i = 0; i < MAX_EVENTS; i++) events.push({ type: 0, x: 0, y: 0, a: 0 });
  return {
    seed,
    rand: rng(seed),
    state: 'play', // play | choose | over
    time: 0,
    score: 0,
    kills: 0,
    level: 1,
    xp: 0,
    xpNeed: xpFor(1),
    player: { x: 0, y: 0, r: 13, hp: 5, maxHp: 5, inv: 0, fireCd: 0.6, aim: 0, mx: 0, my: 0 },
    stats: { fireRate: 2.2, dmg: 2, shots: 1, pierce: 0, shotSpeed: 400, range: 320, speed: 160, magnet: 90, orbs: 0, nova: 0 },
    boonLv: {},
    choices: [],
    novaCd: 3,
    orbAngle: 0,
    spawnCd: 1,
    burstCd: 40,
    enemies, shots, saps, events,
    evCount: 0,
    enemyCount: 0,
  };
}

function emit(g, type, x, y, a) {
  if (g.evCount >= MAX_EVENTS) return;
  const e = g.events[g.evCount++];
  e.type = type; e.x = x; e.y = y; e.a = a;
}

export function spawnEnemy(g, type, x, y) {
  const es = g.enemies;
  for (let i = 0; i < MAX_ENEMIES; i++) {
    const e = es[i];
    if (e.alive) continue;
    const T = TYPES[type];
    e.alive = true; e.type = type; e.x = x; e.y = y; e.vx = 0; e.vy = 0;
    e.r = T.r; e.maxHp = e.hp = Math.round(T.hp * hpScale(g.time) * 10) / 10;
    e.flash = 0; e.orbCd = 0; e.phase = g.rand() * 6.283;
    g.enemyCount++;
    return i;
  }
  return -1;
}

/** Position a new enemy just beyond view distance from the player, biased to stay near the arena. */
function spawnAround(g, type, dist, angle) {
  const p = g.player;
  let x = p.x + Math.cos(angle) * dist, y = p.y + Math.sin(angle) * dist;
  if (x * x + y * y > (ARENA_R + 40) * (ARENA_R + 40)) {
    const a2 = Math.atan2(-p.y, -p.x) + (g.rand() - 0.5) * 1.6;
    x = p.x + Math.cos(a2) * dist; y = p.y + Math.sin(a2) * dist;
  }
  return spawnEnemy(g, type, x, y);
}

function dropSap(g, x, y, value) {
  const ss = g.saps;
  for (let i = 0; i < MAX_SAP; i++) {
    const s = ss[i];
    if (s.alive) continue;
    s.alive = true; s.x = x; s.y = y; s.value = value; s.pulled = false; s.age = 0;
    return;
  }
  ss[g.kills % MAX_SAP].value += value; // pool full: fold into an existing drop
}

function killEnemy(g, i) {
  const e = g.enemies[i];
  e.alive = false;
  g.enemyCount--;
  g.kills++;
  const T = TYPES[e.type];
  g.score += T.score;
  dropSap(g, e.x, e.y, T.sap);
  emit(g, EV.KILL, e.x, e.y, e.type);
  if (e.type === CLUSTER) {
    for (let k = 0; k < 3; k++) {
      const a = e.phase + k * 2.094;
      const j = spawnEnemy(g, MITE, e.x + Math.cos(a) * 14, e.y + Math.sin(a) * 14);
      if (j >= 0) {
        const m = g.enemies[j];
        m.vx = Math.cos(a) * 160; m.vy = Math.sin(a) * 160;
        m.hp = m.maxHp = Math.max(1, m.maxHp * 0.6);
      }
    }
    emit(g, EV.SPLIT, e.x, e.y, 0);
  }
}

export function damageEnemy(g, i, dmg, kx, ky) {
  const e = g.enemies[i];
  if (!e.alive) return false;
  e.hp -= dmg;
  e.flash = 0.1;
  const heavy = e.type === BEETLE ? 0.35 : 1;
  e.vx += kx * heavy; e.vy += ky * heavy;
  if (e.hp <= 0) { killEnemy(g, i); return true; }
  emit(g, EV.HIT, e.x, e.y, e.type);
  return false;
}

function fireShot(g, angle) {
  const ss = g.shots, st = g.stats, p = g.player;
  for (let i = 0; i < MAX_SHOTS; i++) {
    const s = ss[i];
    if (s.alive) continue;
    s.alive = true;
    s.x = p.x + Math.cos(angle) * 14; s.y = p.y + Math.sin(angle) * 14;
    s.vx = Math.cos(angle) * st.shotSpeed; s.vy = Math.sin(angle) * st.shotSpeed;
    s.life = (st.range + 80) / st.shotSpeed;
    s.pierce = st.pierce; s.dmg = st.dmg; s.lastHit = -1;
    return;
  }
}

/** Index of nearest living enemy within maxDist of (x,y), or -1. */
export function nearestEnemy(g, x, y, maxDist) {
  let best = -1, bd = maxDist * maxDist;
  const es = g.enemies;
  for (let i = 0; i < MAX_ENEMIES; i++) {
    const e = es[i];
    if (!e.alive) continue;
    const dx = e.x - x, dy = e.y - y, d = dx * dx + dy * dy;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

export function pickBoons(g, n = 3) {
  const pool = [];
  for (const b of BOONS) if ((g.boonLv[b.id] || 0) < b.max) pool.push(b);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(g.rand() * (i + 1));
    const t = pool[i]; pool[i] = pool[j]; pool[j] = t;
  }
  const out = pool.slice(0, n);
  if (out.length === 0) out.push(MEND);
  return out;
}

export function applyBoon(g, id) {
  const st = g.stats, p = g.player;
  switch (id) {
    case 'rate': st.fireRate *= 1.2; break;
    case 'twin': st.shots += 1; break;
    case 'pierce': st.pierce += 1; break;
    case 'dmg': st.dmg += 1; break;
    case 'speed': st.speed *= 1.12; break;
    case 'magnet': st.magnet += 35; break;
    case 'heart': p.maxHp += 1; p.hp = Math.min(p.maxHp, p.hp + 2); break;
    case 'orb': st.orbs += 1; break;
    case 'nova': st.nova += 1; g.novaCd = Math.min(g.novaCd, 1); break;
    case 'range': st.range += 60; st.shotSpeed += 60; break;
    case 'mend': p.hp = Math.min(p.maxHp, p.hp + 2); break;
    default: return false;
  }
  g.boonLv[id] = (g.boonLv[id] || 0) + 1;
  return true;
}

export function chooseBoon(g, index) {
  if (g.state !== 'choose') return false;
  const b = g.choices[index];
  if (!b) return false;
  applyBoon(g, b.id);
  g.choices = [];
  g.state = 'play';
  return true;
}

function hurtPlayer(g) {
  const p = g.player;
  p.hp -= 1;
  p.inv = 1.1;
  emit(g, EV.HURT, p.x, p.y, p.hp);
  // shove nearby foes away so the player can escape
  const es = g.enemies;
  for (let i = 0; i < MAX_ENEMIES; i++) {
    const e = es[i];
    if (!e.alive) continue;
    const dx = e.x - p.x, dy = e.y - p.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
    if (d < 110) { e.vx = (dx / d) * 300; e.vy = (dy / d) * 300; }
  }
  if (p.hp <= 0) {
    p.hp = 0;
    g.state = 'over';
    emit(g, EV.OVER, p.x, p.y, 0);
  }
}

/**
 * Advance the simulation by dt seconds. (ix, iy) is the movement input, each in [-1, 1].
 * Events produced during this step are in g.events[0..g.evCount).
 */
export function step(g, dt, ix, iy) {
  g.evCount = 0;
  if (g.state !== 'play') return;
  const p = g.player, st = g.stats, es = g.enemies;
  g.time += dt;
  g.score += dt;

  // --- player movement ---
  let il = Math.sqrt(ix * ix + iy * iy);
  if (il > 1) { ix /= il; iy /= il; il = 1; }
  p.mx = ix; p.my = iy;
  p.x += ix * st.speed * dt; p.y += iy * st.speed * dt;
  const pd = Math.sqrt(p.x * p.x + p.y * p.y), lim = ARENA_R - p.r;
  if (pd > lim) { p.x *= lim / pd; p.y *= lim / pd; }
  if (p.inv > 0) p.inv -= dt;

  // --- spawning ---
  g.spawnCd -= dt;
  while (g.spawnCd <= 0) {
    g.spawnCd += spawnInterval(g.time);
    spawnAround(g, pickType(g.time, g.rand()), 380 + g.rand() * 60, g.rand() * 6.283);
  }
  g.burstCd -= dt;
  if (g.burstCd <= 0) {
    g.burstCd = 40;
    const n = 10 + Math.floor(g.time / 20);
    const base = g.rand() * 6.283;
    for (let k = 0; k < n; k++) {
      const a = base + (k / n) * 6.283;
      spawnEnemy(g, g.time > 100 && k % 3 === 0 ? DARTER : MITE, p.x + Math.cos(a) * 360, p.y + Math.sin(a) * 360);
    }
  }

  // --- enemies: steer, separate, touch ---
  for (let i = 0; i < MAX_ENEMIES; i++) {
    const e = es[i];
    if (!e.alive) continue;
    const T = TYPES[e.type];
    const dx = p.x - e.x, dy = p.y - e.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
    let sp = T.speed * (1 + g.time / 400);
    if (e.type === DARTER) sp *= 0.75 + 0.5 * Math.max(0, Math.sin(g.time * 3 + e.phase)); // surging dashes
    const k = Math.min(1, dt * T.accel);
    e.vx += ((dx / d) * sp - e.vx) * k;
    e.vy += ((dy / d) * sp - e.vy) * k;
    e.x += e.vx * dt; e.y += e.vy * dt;
    if (e.flash > 0) e.flash -= dt;
    if (e.orbCd > 0) e.orbCd -= dt;
    for (let j = i + 1; j < MAX_ENEMIES; j++) {
      const o = es[j];
      if (!o.alive) continue;
      const sx = o.x - e.x, sy = o.y - e.y, rr = e.r + o.r;
      if (sx > rr || sx < -rr || sy > rr || sy < -rr) continue;
      const sd = Math.sqrt(sx * sx + sy * sy);
      if (sd >= rr || sd === 0) continue;
      const push = (rr - sd) * 0.5 / sd;
      e.x -= sx * push; e.y -= sy * push; o.x += sx * push; o.y += sy * push;
    }
    if (p.inv <= 0 && g.state === 'play' && d < e.r + p.r * 0.8) hurtPlayer(g);
  }
  if (g.state !== 'play') return;

  // --- auto-fire at the nearest foe ---
  p.fireCd -= dt;
  if (p.fireCd <= 0) {
    const t = nearestEnemy(g, p.x, p.y, st.range);
    if (t >= 0) {
      const e = es[t];
      // lead the target a little
      const lead = Math.sqrt((e.x - p.x) ** 2 + (e.y - p.y) ** 2) / st.shotSpeed;
      p.aim = Math.atan2(e.y + e.vy * lead - p.y, e.x + e.vx * lead - p.x);
      for (let s = 0; s < st.shots; s++) fireShot(g, p.aim + (s - (st.shots - 1) / 2) * 0.16);
      p.fireCd += 1 / st.fireRate;
      emit(g, EV.SHOOT, p.x, p.y, p.aim);
    } else p.fireCd = 0.05;
  }

  // --- embers ---
  const ss = g.shots;
  for (let i = 0; i < MAX_SHOTS; i++) {
    const s = ss[i];
    if (!s.alive) continue;
    s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt;
    if (s.life <= 0) { s.alive = false; continue; }
    for (let j = 0; j < MAX_ENEMIES; j++) {
      const e = es[j];
      if (!e.alive || j === s.lastHit) continue;
      const dx = e.x - s.x, dy = e.y - s.y, rr = e.r + 5;
      if (dx * dx + dy * dy > rr * rr) continue;
      s.lastHit = j;
      damageEnemy(g, j, s.dmg, s.vx * 0.35, s.vy * 0.35);
      if (s.pierce > 0) s.pierce--; else { s.alive = false; break; }
    }
  }

  // --- lantern moths (orbiting flames) ---
  if (st.orbs > 0) {
    g.orbAngle += 3.2 * dt;
    for (let k = 0; k < st.orbs; k++) {
      const a = g.orbAngle + (k * 6.283) / st.orbs;
      const ox = p.x + Math.cos(a) * ORB_RADIUS, oy = p.y + Math.sin(a) * ORB_RADIUS;
      for (let j = 0; j < MAX_ENEMIES; j++) {
        const e = es[j];
        if (!e.alive || e.orbCd > 0) continue;
        const dx = e.x - ox, dy = e.y - oy, rr = e.r + 10;
        if (dx * dx + dy * dy > rr * rr) continue;
        e.orbCd = 0.45;
        damageEnemy(g, j, 2 + st.dmg * 0.75, -Math.sin(a) * 140, Math.cos(a) * 140);
      }
    }
  }

  // --- ember bloom (periodic nova) ---
  if (st.nova > 0) {
    g.novaCd -= dt;
    if (g.novaCd <= 0) {
      g.novaCd = 4.5 - st.nova * 0.6;
      const rad = 90 + st.nova * 30, dmg = 4 + st.nova * 2;
      emit(g, EV.NOVA, p.x, p.y, rad);
      for (let j = 0; j < MAX_ENEMIES; j++) {
        const e = es[j];
        if (!e.alive) continue;
        const dx = e.x - p.x, dy = e.y - p.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
        if (d < rad + e.r) damageEnemy(g, j, dmg, (dx / d) * 260, (dy / d) * 260);
      }
    }
  }

  // --- sap ---
  const sp = g.saps, mag = st.magnet;
  for (let i = 0; i < MAX_SAP; i++) {
    const s = sp[i];
    if (!s.alive) continue;
    s.age += dt;
    const dx = p.x - s.x, dy = p.y - s.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
    if (d < p.r + 8) {
      s.alive = false;
      g.xp += s.value;
      g.score += s.value * 2;
      emit(g, EV.PICK, s.x, s.y, s.value);
      continue;
    }
    if (s.pulled || d < mag) {
      s.pulled = true;
      const v = Math.min(d, (300 + s.age * 40) * dt + 4 * dt * d);
      s.x += (dx / d) * v; s.y += (dy / d) * v;
    }
  }

  // --- level up ---
  if (g.xp >= g.xpNeed) {
    g.xp -= g.xpNeed;
    g.level++;
    g.xpNeed = xpFor(g.level);
    g.choices = pickBoons(g, 3);
    g.state = 'choose';
    emit(g, EV.LEVEL, p.x, p.y, g.level);
  }
}
