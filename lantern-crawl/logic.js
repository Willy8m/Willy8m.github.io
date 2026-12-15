// Lantern Crawl — pure game logic (no DOM). Deterministic given a seed.
export const COLS = 7;
export const ROWS = 9;
export const WALL = 1;
export const FLOOR = 0;
export const MAX_FLARES = 3;

const ORTHO = [[0, -1], [0, 1], [-1, 0], [1, 0]];
const KING = [[0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]];
export const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

export const ENEMY_TYPES = {
  crawler: { hp: 1, score: 10 },
  brute: { hp: 2, score: 25 },
  wisp: { hp: 1, score: 20 },
};

/** Advance the seeded RNG stored on the state (mulberry32). Returns [0,1). */
export function rand(s) {
  s.rs = (s.rs + 0x6d2b79f5) | 0;
  let t = s.rs;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const randInt = (s, n) => Math.floor(rand(s) * n);

export const idx = (x, y) => y * COLS + x;
export const inBounds = (x, y) => x >= 0 && y >= 0 && x < COLS && y < ROWS;
export const manhattan = (ax, ay, bx, by) => Math.abs(ax - bx) + Math.abs(ay - by);
export const chebyshev = (ax, ay, bx, by) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));

export function createGame(seed = 1) {
  const s = {
    rs: seed | 0, floor: 0, hp: 3, maxHp: 5, score: 0, gems: 0, kills: 0,
    flares: 1, turn: 0, over: false, grid: new Uint8Array(COLS * ROWS),
    player: { x: 3, y: ROWS - 1 }, exit: { x: 3, y: 0 }, enemies: [], items: [], nextId: 1,
  };
  genFloor(s);
  return s;
}

/** Breadth-first distance map from (sx,sy) over floor cells (orthogonal). */
export function distanceMap(grid, sx, sy) {
  const d = new Int16Array(COLS * ROWS).fill(-1);
  const q = [idx(sx, sy)];
  d[q[0]] = 0;
  for (let h = 0; h < q.length; h++) {
    const c = q[h], x = c % COLS, y = (c / COLS) | 0;
    for (const [dx, dy] of ORTHO) {
      const nx = x + dx, ny = y + dy;
      if (!inBounds(nx, ny)) continue;
      const n = idx(nx, ny);
      if (d[n] !== -1 || grid[n] === WALL) continue;
      d[n] = d[c] + 1;
      q.push(n);
    }
  }
  return d;
}

export function enemyCount(floor) { return Math.min(2 + Math.floor(floor * 0.8), 12); }

export function genFloor(s) {
  s.floor += 1;
  s.turn = 0;
  const f = s.floor;
  const p = { x: randInt(s, COLS), y: ROWS - 1 };
  const e = { x: randInt(s, COLS), y: 0 };
  const density = Math.min(0.12 + f * 0.012, 0.24);
  let grid;
  for (let attempt = 0; attempt < 60; attempt++) {
    grid = new Uint8Array(COLS * ROWS);
    for (let i = 0; i < grid.length; i++) grid[i] = rand(s) < density ? WALL : FLOOR;
    grid[idx(p.x, p.y)] = FLOOR;
    grid[idx(e.x, e.y)] = FLOOR;
    const d = distanceMap(grid, p.x, p.y);
    if (d[idx(e.x, e.y)] !== -1) {
      // seal off unreachable pockets so nothing spawns in them
      for (let i = 0; i < grid.length; i++) if (d[i] === -1) grid[i] = WALL;
      break;
    }
    if (attempt === 59) grid.fill(FLOOR);
  }
  s.grid = grid;
  s.player = p;
  s.exit = e;
  s.enemies = [];
  s.items = [];

  const free = [];
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    if (grid[idx(x, y)] === WALL) continue;
    if ((x === e.x && y === e.y) || manhattan(x, y, p.x, p.y) < 2) continue;
    free.push({ x, y });
  }
  const take = (minDist) => {
    const pool = free.filter((c) => manhattan(c.x, c.y, p.x, p.y) >= minDist);
    const list = pool.length ? pool : free;
    if (!list.length) return null;
    const c = list[randInt(s, list.length)];
    free.splice(free.indexOf(c), 1);
    return c;
  };

  const n = enemyCount(f);
  for (let i = 0; i < n; i++) {
    const c = take(4);
    if (!c) break;
    const r = rand(s);
    let type = 'crawler';
    if (f >= 5 && r < 0.25) type = 'wisp';
    else if (f >= 3 && r < 0.55) type = 'brute';
    s.enemies.push({ id: s.nextId++, type, x: c.x, y: c.y, hp: ENEMY_TYPES[type].hp, ready: type !== 'brute' || randInt(s, 2) === 0 });
  }
  const gems = 2 + randInt(s, 2);
  for (let i = 0; i < gems; i++) {
    const c = take(1);
    if (c) s.items.push({ id: s.nextId++, kind: 'gem', x: c.x, y: c.y });
  }
  if (f > 1 && rand(s) < 0.4) {
    const c = take(2);
    if (c) s.items.push({ id: s.nextId++, kind: 'heart', x: c.x, y: c.y });
  }
  if (f > 1 && f % 3 === 1 && s.flares < MAX_FLARES) {
    const c = take(2);
    if (c) s.items.push({ id: s.nextId++, kind: 'flare', x: c.x, y: c.y });
  }
}

export const enemyAt = (s, x, y) => s.enemies.find((en) => en.x === x && en.y === y) || null;
const blocked = (s, x, y) => !inBounds(x, y) || s.grid[idx(x, y)] === WALL;

/** Does enemy `en` threaten (attack on its turn) the cell (x,y)? */
export function threatens(en, x, y) {
  if (!en.ready) return false;
  return en.type === 'wisp' ? chebyshev(en.x, en.y, x, y) === 1 : manhattan(en.x, en.y, x, y) === 1;
}

/** Cells an enemy would attack if the player stood there when enemies act. */
export function threatMap(s) {
  const m = new Uint8Array(COLS * ROWS);
  for (const en of s.enemies) {
    if (!en.ready) continue;
    const dirs = en.type === 'wisp' ? KING : ORTHO;
    for (const [dx, dy] of dirs) {
      const x = en.x + dx, y = en.y + dy;
      if (inBounds(x, y) && s.grid[idx(x, y)] !== WALL) m[idx(x, y)] = 1;
    }
  }
  return m;
}

/** Choose the next cell for an enemy: a free neighbour strictly closer to the player. */
export function chooseMove(s, en) {
  const wisp = en.type === 'wisp';
  const dist = wisp ? chebyshev : manhattan;
  const px = s.player.x, py = s.player.y;
  const cur = dist(en.x, en.y, px, py);
  let best = null, bestD = cur, bestE = Infinity;
  for (const [dx, dy] of wisp ? KING : ORTHO) {
    const x = en.x + dx, y = en.y + dy;
    if (blocked(s, x, y) || (x === px && y === py) || enemyAt(s, x, y)) continue;
    const d = dist(x, y, px, py);
    const e2 = (x - px) * (x - px) + (y - py) * (y - py);
    if (d < bestD || (d === bestD && best && e2 < bestE)) { best = { x, y }; bestD = d; bestE = e2; }
  }
  return best;
}

function damageEnemy(s, en, ev) {
  en.hp -= 1;
  ev.push({ type: 'hit', id: en.id, x: en.x, y: en.y });
  if (en.hp <= 0) {
    s.enemies.splice(s.enemies.indexOf(en), 1);
    const pts = ENEMY_TYPES[en.type].score;
    s.score += pts;
    s.kills += 1;
    ev.push({ type: 'kill', id: en.id, enemy: en.type, x: en.x, y: en.y, points: pts });
  }
}

function enemyTurn(s, ev) {
  s.turn += 1;
  for (const en of s.enemies.slice()) {
    if (s.hp <= 0) break;
    if (!en.ready) { if (en.type === 'brute') en.ready = true; continue; }
    if (threatens(en, s.player.x, s.player.y)) {
      s.hp -= 1;
      ev.push({ type: 'hurt', id: en.id, x: en.x, y: en.y, hp: s.hp });
    } else {
      const m = chooseMove(s, en);
      if (m) { ev.push({ type: 'emove', id: en.id, fx: en.x, fy: en.y, x: m.x, y: m.y }); en.x = m.x; en.y = m.y; }
    }
    if (en.type === 'brute') en.ready = false;
  }
  if (s.hp <= 0) { s.hp = 0; s.over = true; ev.push({ type: 'gameover', score: s.score, floor: s.floor }); }
}

/**
 * Apply one player action: 'up'|'down'|'left'|'right'|'wait'|'flare'.
 * Returns an array of events for the presentation layer.
 */
export function step(s, action) {
  const ev = [];
  if (s.over) return ev;
  if (action === 'flare') {
    if (s.flares <= 0) { ev.push({ type: 'blocked', reason: 'noflare' }); return ev; }
    s.flares -= 1;
    ev.push({ type: 'flare', x: s.player.x, y: s.player.y });
    for (const en of s.enemies.slice()) {
      if (chebyshev(en.x, en.y, s.player.x, s.player.y) <= 1) damageEnemy(s, en, ev);
    }
    enemyTurn(s, ev);
    return ev;
  }
  if (action === 'wait') { ev.push({ type: 'wait' }); enemyTurn(s, ev); return ev; }
  const d = DIRS[action];
  if (!d) return ev;
  const tx = s.player.x + d[0], ty = s.player.y + d[1];
  if (blocked(s, tx, ty)) { ev.push({ type: 'blocked', reason: 'wall', dx: d[0], dy: d[1] }); return ev; }
  const target = enemyAt(s, tx, ty);
  if (target) {
    ev.push({ type: 'attack', dx: d[0], dy: d[1] });
    damageEnemy(s, target, ev);
    enemyTurn(s, ev);
    return ev;
  }
  ev.push({ type: 'move', fx: s.player.x, fy: s.player.y, x: tx, y: ty });
  s.player.x = tx; s.player.y = ty;
  const it = s.items.find((i) => i.x === tx && i.y === ty);
  if (it) {
    s.items.splice(s.items.indexOf(it), 1);
    if (it.kind === 'gem') { s.gems += 1; s.score += 25; }
    else if (it.kind === 'heart') { s.hp = Math.min(s.maxHp, s.hp + 1); }
    else if (it.kind === 'flare') { s.flares = Math.min(MAX_FLARES, s.flares + 1); }
    ev.push({ type: 'pickup', kind: it.kind, id: it.id, x: tx, y: ty });
  }
  if (tx === s.exit.x && ty === s.exit.y) {
    const bonus = 50 * s.floor;
    s.score += bonus;
    ev.push({ type: 'descend', floor: s.floor + 1, bonus });
    genFloor(s);
    return ev;
  }
  enemyTurn(s, ev);
  return ev;
}
