// Thorn Ward — pure game logic (no DOM). Units are grid cells; cell (x,y) has centre (x+0.5, y+0.5).

export const COLS = 12;
export const ROWS = 8;
export const START_LIVES = 20;
export const START_GOLD = 100;
export const WAVE_GAP = 6; // seconds before the next wave starts on its own

export const TOWERS = {
  thorn: { name: 'Thorn', cost: 40, range: 2.2, rate: 1.6, dmg: 5, speed: 9, splash: 0, slow: 0, upCost: [35, 60] },
  puff: { name: 'Puffcap', cost: 50, range: 1.6, rate: 0.85, dmg: 2, speed: 0, splash: 0, slow: 1.5, upCost: [40, 70] },
  sun: { name: 'Sunburst', cost: 90, range: 2.8, rate: 0.7, dmg: 14, speed: 6, splash: 0.95, slow: 0, upCost: [70, 110] },
};
export const TOWER_KINDS = ['thorn', 'puff', 'sun'];

export const ENEMIES = {
  beetle: { hp: 10, speed: 1.4, reward: 3, leak: 1, r: 0.22 },
  ant: { hp: 6, speed: 2.4, reward: 2, leak: 1, r: 0.16 },
  snail: { hp: 38, speed: 0.85, reward: 7, leak: 2, r: 0.28 },
  moth: { hp: 190, speed: 0.7, reward: 40, leak: 5, r: 0.38 },
};
export const ENEMY_KINDS = ['beetle', 'ant', 'snail', 'moth'];

// Deterministic PRNG so levels can be tested and replayed.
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

// A winding path from the left edge to the right edge. Vertical runs are always
// separated by at least two horizontal steps, so the path never touches itself.
export function generatePath(rng, cols = COLS, rows = ROWS) {
  const cells = [];
  let x = 0;
  let y = 1 + Math.floor(rng() * (rows - 2));
  cells.push({ x, y });
  while (x < cols - 1) {
    const run = Math.min(cols - 1 - x, 2 + (rng() < 0.3 ? 1 : 0));
    for (let i = 0; i < run; i++) { x++; cells.push({ x, y }); }
    if (x >= cols - 1) break;
    if (x >= cols - 2) continue; // no room left for another bend
    let ny = y;
    for (let tries = 0; tries < 20 && Math.abs(ny - y) < 2; tries++) ny = Math.floor(rng() * rows);
    if (Math.abs(ny - y) < 2) ny = y < rows / 2 ? rows - 1 : 0;
    const step = ny > y ? 1 : -1;
    while (y !== ny) { y += step; cells.push({ x, y }); }
  }
  return cells;
}

export function isPathValid(cells, cols = COLS, rows = ROWS) {
  if (!cells.length || cells[0].x !== 0 || cells[cells.length - 1].x !== cols - 1) return false;
  const seen = new Set();
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i];
    if (c.x < 0 || c.y < 0 || c.x >= cols || c.y >= rows) return false;
    const k = c.y * cols + c.x;
    if (seen.has(k)) return false;
    seen.add(k);
    if (i > 0) {
      const p = cells[i - 1];
      if (Math.abs(p.x - c.x) + Math.abs(p.y - c.y) !== 1) return false;
    }
    // no non-consecutive neighbours (path never brushes against itself)
    for (let j = 0; j < i - 1; j++) {
      const o = cells[j];
      if (Math.abs(o.x - c.x) + Math.abs(o.y - c.y) === 1) return false;
    }
  }
  return true;
}

// Position along the path for a distance d (in cells). Writes into out {x,y}.
export function pointAt(path, d, out) {
  const last = path.length - 1;
  if (d <= 0) {
    out.x = path[0].x + 0.5 + d; out.y = path[0].y + 0.5; return out;
  }
  if (d >= last) {
    out.x = path[last].x + 0.5 + (d - last); out.y = path[last].y + 0.5; return out;
  }
  const i = Math.floor(d);
  const f = d - i;
  const a = path[i], b = path[i + 1];
  out.x = a.x + 0.5 + (b.x - a.x) * f;
  out.y = a.y + 0.5 + (b.y - a.y) * f;
  return out;
}

export function hpScale(wave) {
  const w = wave - 1;
  return Math.pow(1.24, w) * (1 + 0.05 * w);
}

// Spawn list for a wave: array of { kind, at } (seconds after wave start).
export function waveSpec(wave) {
  const list = [];
  const boss = wave % 5 === 0;
  const count = 5 + Math.floor(wave * 1.6);
  const gap = Math.max(0.3, 0.8 - wave * 0.03);
  let t = 0;
  for (let i = 0; i < count; i++) {
    let kind = 'beetle';
    if (wave >= 2 && i % 3 === 1) kind = 'ant';
    if (wave >= 3 && i % 5 === 4) kind = 'snail';
    if (wave >= 7 && i % 4 === 2) kind = 'snail';
    if (wave >= 4 && wave % 4 === 0 && i >= count / 2) kind = 'ant'; // swarm waves
    list.push({ kind, at: t });
    t += kind === 'snail' ? gap * 1.5 : kind === 'ant' ? gap * 0.6 : gap;
  }
  if (boss) {
    for (let b = 0; b < Math.floor(wave / 10) + 1; b++) { list.push({ kind: 'moth', at: t + 0.8 + b * 2 }); }
  }
  return list;
}

export function towerStat(type, level) {
  const s = TOWERS[type];
  const l = level - 1;
  return {
    range: s.range + 0.3 * l,
    rate: s.rate * (1 + 0.15 * l),
    dmg: s.dmg * Math.pow(1.65, l),
    slow: s.slow ? s.slow + 0.4 * l : 0,
    splash: s.splash ? s.splash + 0.15 * l : 0,
  };
}

export function upgradeCost(tower) {
  const s = TOWERS[tower.type];
  return tower.level >= 3 ? 0 : s.upCost[tower.level - 1];
}

export function sellValue(tower) {
  return Math.floor(tower.invested * 0.7);
}

const MAX_ENEMIES = 160;
const MAX_SHOTS = 160;
const MAX_EVENTS = 128;

export function createState(seed = 1) {
  const rng = mulberry32(seed);
  const path = generatePath(rng);
  const pathSet = new Uint8Array(COLS * ROWS);
  for (const c of path) pathSet[c.y * COLS + c.x] = 1;
  const enemies = [];
  for (let i = 0; i < MAX_ENEMIES; i++) enemies.push({ alive: false, kind: 'beetle', hp: 0, maxHp: 0, speed: 0, dist: 0, slowT: 0, x: 0, y: 0, r: 0, reward: 0, leak: 0, hitT: 0, id: 0 });
  const shots = [];
  for (let i = 0; i < MAX_SHOTS; i++) shots.push({ alive: false, x: 0, y: 0, tx: 0, ty: 0, target: null, targetId: 0, dmg: 0, speed: 0, splash: 0, type: 'thorn' });
  const events = [];
  for (let i = 0; i < MAX_EVENTS; i++) events.push({ type: '', x: 0, y: 0, a: 0, kind: '' });
  return {
    seed, path, pathSet,
    towers: new Array(COLS * ROWS).fill(null),
    enemies, shots, events, eventCount: 0,
    lives: START_LIVES, gold: START_GOLD, score: 0, kills: 0,
    wave: 0, inWave: false, spawnList: [], spawnIdx: 0, waveT: 0,
    countdown: WAVE_GAP, time: 0, over: false, nextId: 1,
    tmp: { x: 0, y: 0 },
  };
}

function emit(st, type, x, y, a = 0, kind = '') {
  if (st.eventCount >= st.events.length) return;
  const e = st.events[st.eventCount++];
  e.type = type; e.x = x; e.y = y; e.a = a; e.kind = kind;
}

export function canBuild(st, x, y) {
  if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return false;
  const k = y * COLS + x;
  return !st.pathSet[k] && !st.towers[k];
}

export function build(st, type, x, y) {
  const s = TOWERS[type];
  if (!s || st.over || !canBuild(st, x, y) || st.gold < s.cost) return false;
  st.gold -= s.cost;
  st.towers[y * COLS + x] = { type, level: 1, x, y, cool: 0, invested: s.cost, aim: 0, flash: 0 };
  emit(st, 'build', x + 0.5, y + 0.5, 0, type);
  return true;
}

export function upgrade(st, x, y) {
  const t = st.towers[y * COLS + x];
  if (!t || st.over || t.level >= 3) return false;
  const c = upgradeCost(t);
  if (st.gold < c) return false;
  st.gold -= c; t.invested += c; t.level++;
  emit(st, 'upgrade', x + 0.5, y + 0.5, t.level, t.type);
  return true;
}

export function sell(st, x, y) {
  const k = y * COLS + x;
  const t = st.towers[k];
  if (!t || st.over) return false;
  st.gold += sellValue(t);
  st.towers[k] = null;
  emit(st, 'sell', x + 0.5, y + 0.5, 0, t.type);
  return true;
}

export function startWave(st) {
  if (st.inWave || st.over) return false;
  // calling a wave early pays a small bonus for the time skipped
  const early = Math.floor(st.countdown);
  if (st.wave > 0 && early > 0) { st.gold += early; st.score += early * 5; }
  st.wave++;
  st.inWave = true;
  st.spawnList = waveSpec(st.wave);
  st.spawnIdx = 0;
  st.waveT = 0;
  emit(st, 'wave', 0, 0, st.wave);
  return true;
}

function firstFree(arr) {
  for (let i = 0; i < arr.length; i++) if (!arr[i].alive) return arr[i];
  return null;
}

function spawn(st, kind) {
  const e = firstFree(st.enemies);
  if (!e) return;
  const s = ENEMIES[kind];
  const hp = Math.round(s.hp * hpScale(st.wave));
  e.alive = true; e.kind = kind; e.hp = hp; e.maxHp = hp; e.speed = s.speed;
  e.dist = -0.6; e.slowT = 0; e.r = s.r; e.reward = s.reward; e.leak = s.leak; e.hitT = 0;
  e.id = st.nextId++;
  pointAt(st.path, e.dist, e);
}

function aliveCount(st) {
  let n = 0;
  for (const e of st.enemies) if (e.alive) n++;
  return n;
}

function damage(st, e, dmg) {
  if (!e.alive) return;
  e.hp -= dmg;
  e.hitT = 0.12;
  if (e.hp <= 0) {
    e.alive = false;
    st.gold += e.reward;
    st.score += e.reward * 10;
    st.kills++;
    emit(st, 'kill', e.x, e.y, e.reward, e.kind);
  } else {
    emit(st, 'hit', e.x, e.y, dmg, e.kind);
  }
}

// Furthest-along enemy within range of (x,y).
export function findTarget(st, x, y, range) {
  let best = null;
  const r2 = range * range;
  for (const e of st.enemies) {
    if (!e.alive || e.dist < 0) continue;
    const dx = e.x - x, dy = e.y - y;
    if (dx * dx + dy * dy <= r2 && (!best || e.dist > best.dist)) best = e;
  }
  return best;
}

function fire(st, t, stat, target) {
  const sh = firstFree(st.shots);
  if (!sh) return;
  sh.alive = true; sh.x = t.x + 0.5; sh.y = t.y + 0.5;
  sh.target = target; sh.targetId = target.id; sh.tx = target.x; sh.ty = target.y;
  sh.dmg = stat.dmg; sh.speed = TOWERS[t.type].speed; sh.splash = stat.splash; sh.type = t.type;
}

export function step(st, dt) {
  st.eventCount = 0;
  if (st.over) return;
  st.time += dt;

  // waves
  if (!st.inWave) {
    st.countdown -= dt;
    if (st.countdown <= 0) { st.countdown = 0; startWave(st); }
  } else {
    st.waveT += dt;
    while (st.spawnIdx < st.spawnList.length && st.spawnList[st.spawnIdx].at <= st.waveT) {
      spawn(st, st.spawnList[st.spawnIdx].kind);
      st.spawnIdx++;
    }
  }

  // enemies
  const end = st.path.length - 1 + 0.6;
  for (const e of st.enemies) {
    if (!e.alive) continue;
    let sp = e.speed;
    if (e.slowT > 0) { e.slowT -= dt; sp *= 0.5; }
    if (e.hitT > 0) e.hitT -= dt;
    e.dist += sp * dt;
    pointAt(st.path, e.dist, e);
    if (e.dist >= end) {
      e.alive = false;
      st.lives -= e.leak;
      emit(st, 'leak', e.x, e.y, e.leak, e.kind);
      if (st.lives <= 0) { st.lives = 0; st.over = true; emit(st, 'over', 0, 0); return; }
    }
  }

  // towers
  for (const t of st.towers) {
    if (!t) continue;
    if (t.flash > 0) t.flash -= dt;
    t.cool -= dt;
    if (t.cool > 0) continue;
    const stat = towerStat(t.type, t.level);
    const cx = t.x + 0.5, cy = t.y + 0.5;
    const target = findTarget(st, cx, cy, stat.range);
    if (!target) { t.cool = 0; continue; }
    t.cool = 1 / stat.rate;
    t.flash = 0.12;
    t.aim = Math.atan2(target.y - cy, target.x - cx);
    if (t.type === 'puff') {
      const r2 = stat.range * stat.range;
      for (const e of st.enemies) {
        if (!e.alive || e.dist < 0) continue;
        const dx = e.x - cx, dy = e.y - cy;
        if (dx * dx + dy * dy <= r2) { e.slowT = Math.max(e.slowT, stat.slow); damage(st, e, stat.dmg); }
      }
      emit(st, 'pulse', cx, cy, stat.range, 'puff');
    } else {
      fire(st, t, stat, target);
      emit(st, 'fire', cx, cy, 0, t.type);
    }
  }

  // projectiles
  for (const sh of st.shots) {
    if (!sh.alive) continue;
    const tg = sh.target;
    if (tg && tg.alive && tg.id === sh.targetId) { sh.tx = tg.x; sh.ty = tg.y; } else sh.target = null;
    const dx = sh.tx - sh.x, dy = sh.ty - sh.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    const mv = sh.speed * dt;
    if (d <= mv || d < 0.05) {
      sh.alive = false;
      if (sh.splash > 0) {
        const r2 = sh.splash * sh.splash;
        for (const e of st.enemies) {
          if (!e.alive) continue;
          const ex = e.x - sh.tx, ey = e.y - sh.ty;
          if (ex * ex + ey * ey <= r2) damage(st, e, sh.dmg);
        }
        emit(st, 'boom', sh.tx, sh.ty, sh.splash, 'sun');
      } else if (sh.target) {
        damage(st, sh.target, sh.dmg);
      }
    } else {
      sh.x += (dx / d) * mv;
      sh.y += (dy / d) * mv;
    }
  }

  // wave cleared?
  if (st.inWave && st.spawnIdx >= st.spawnList.length && aliveCount(st) === 0) {
    st.inWave = false;
    st.countdown = WAVE_GAP;
    const bonus = 10 + st.wave * 2;
    st.gold += bonus;
    st.score += st.wave * 100;
    emit(st, 'cleared', 0, 0, bonus);
  }
}
