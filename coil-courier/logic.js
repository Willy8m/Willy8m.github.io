// Coil Courier — pure game rules. No DOM, no timers: deterministic given a seed.
// The courier is a chain of crates. Driving over a parcel loads it right behind the head;
// only the TAIL crate can be unloaded, at a depot of its colour (first in, first out).

export const DIRS = [
  { x: 0, y: -1 }, // 0 up
  { x: 1, y: 0 },  // 1 right
  { x: 0, y: 1 },  // 2 down
  { x: -1, y: 0 }, // 3 left
];
export const WILD = 9;
export const MAX_COLORS = 4;
export const MAX_STAMINA = 100;
export const DELIVERIES_PER_LEVEL = 6;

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

export function tickMs(level) {
  return Math.max(82, 175 - (level - 1) * 11);
}
export function drainPerTick(level) {
  return 0.45 + (level - 1) * 0.07;
}
export function colorsForLevel(level) {
  return Math.min(MAX_COLORS, 1 + level);
}
export function parcelTarget(level) {
  return Math.min(5, 2 + Math.floor(level / 2));
}
export function deliveryPoints(level, chainIndex) {
  return 10 * level * chainIndex;
}
export function staminaRefill(chainIndex) {
  return 20 + 6 * (chainIndex - 1);
}

export function createGame(opts = {}) {
  const w = opts.w || 15;
  const h = opts.h || 15;
  const seed = (opts.seed ?? 1) >>> 0;
  const cx = Math.floor(w / 2);
  const cy = Math.floor(h / 2) + 2;
  const s = {
    w, h, seed,
    rng: mulberry32(seed),
    segs: [{ x: cx, y: cy, px: cx, py: cy, c: -1 }],
    dir: 0,
    queue: [],
    parcels: [],
    depots: [],
    rocks: [],
    stamina: MAX_STAMINA,
    score: 0,
    level: 1,
    delivered: 0,
    bestChain: 0,
    tick: 0,
    dead: false,
    deathReason: '',
    events: [],
  };
  addDepots(s);
  fillParcels(s);
  for (const p of s.parcels) p.born = -10;
  return s;
}

export function isOccupied(s, x, y) {
  for (const g of s.segs) if (g.x === x && g.y === y) return true;
  for (const p of s.parcels) if (p.x === x && p.y === y) return true;
  for (const d of s.depots) if (d.x === x && d.y === y) return true;
  for (const r of s.rocks) if (r.x === x && r.y === y) return true;
  return false;
}

function nearDepot(s, x, y, dist) {
  for (const d of s.depots) if (Math.abs(d.x - x) + Math.abs(d.y - y) < dist) return true;
  return false;
}

// Cells directly ahead of the head are kept clear of new rocks so nothing spawns into your face.
function inFrontOfHead(s, x, y, reach) {
  const hd = s.segs[0];
  const d = DIRS[s.dir];
  for (let i = 1; i <= reach; i++) if (hd.x + d.x * i === x && hd.y + d.y * i === y) return true;
  return Math.abs(hd.x - x) + Math.abs(hd.y - y) <= 1;
}

function freeCells(s, filter) {
  const out = [];
  for (let y = 0; y < s.h; y++) {
    for (let x = 0; x < s.w; x++) {
      if (isOccupied(s, x, y)) continue;
      if (filter && !filter(x, y)) continue;
      out.push({ x, y });
    }
  }
  return out;
}

function pick(s, list) {
  return list.length ? list[Math.floor(s.rng() * list.length)] : null;
}

export function addDepots(s) {
  const want = colorsForLevel(s.level);
  for (let c = 0; c < want; c++) {
    if (s.depots.some((d) => d.c === c)) continue;
    // keep depots off the outer ring and apart from each other
    let cell = pick(s, freeCells(s, (x, y) =>
      x > 0 && y > 0 && x < s.w - 1 && y < s.h - 1 && !nearDepot(s, x, y, 5) && !inFrontOfHead(s, x, y, 3)));
    if (!cell) cell = pick(s, freeCells(s, (x, y) => !inFrontOfHead(s, x, y, 2)));
    if (cell) s.depots.push({ x: cell.x, y: cell.y, c, born: s.tick });
  }
}

export function addRocks(s, n) {
  for (let i = 0; i < n; i++) {
    // never directly beside a depot, so every depot stays reachable from all sides but one at worst
    const cell = pick(s, freeCells(s, (x, y) => !inFrontOfHead(s, x, y, 4) && !nearDepot(s, x, y, 2)));
    if (cell) s.rocks.push({ x: cell.x, y: cell.y, born: s.tick });
  }
}

export function fillParcels(s) {
  const target = parcelTarget(s.level);
  const ncol = colorsForLevel(s.level);
  while (s.parcels.length < target) {
    const cell = pick(s, freeCells(s, (x, y) => !inFrontOfHead(s, x, y, 1)));
    if (!cell) break;
    const wild = s.level >= 2 && s.rng() < 0.07;
    s.parcels.push({ x: cell.x, y: cell.y, c: wild ? WILD : Math.floor(s.rng() * ncol), born: s.tick });
  }
}

// Queue a turn. Up to 3 buffered turns; reversals and repeats are ignored.
export function turn(s, d) {
  if (s.dead || d < 0 || d > 3) return false;
  const last = s.queue.length ? s.queue[s.queue.length - 1] : s.dir;
  if (d === last || (d + 2) % 4 === last) return false;
  if (s.queue.length >= 3) return false;
  s.queue.push(d);
  return true;
}

function die(s, reason) {
  s.dead = true;
  s.deathReason = reason;
  s.events.push({ type: 'dead', reason, x: s.segs[0].x, y: s.segs[0].y });
}

export function step(s) {
  s.events.length = 0;
  if (s.dead) return s.events;
  if (s.queue.length) s.dir = s.queue.shift();
  const d = DIRS[s.dir];
  const head = s.segs[0];
  const nx = head.x + d.x;
  const ny = head.y + d.y;
  s.tick++;

  if (nx < 0 || ny < 0 || nx >= s.w || ny >= s.h) { die(s, 'wall'); return s.events; }
  for (const r of s.rocks) if (r.x === nx && r.y === ny) { die(s, 'rock'); return s.events; }

  let pi = -1;
  for (let i = 0; i < s.parcels.length; i++) if (s.parcels[i].x === nx && s.parcels[i].y === ny) { pi = i; break; }
  const growing = pi >= 0;
  const n = s.segs.length;
  for (let i = 1; i < n; i++) {
    if (i === n - 1 && !growing) continue; // the tail slides away this tick
    if (s.segs[i].x === nx && s.segs[i].y === ny) { die(s, 'self'); return s.events; }
  }

  if (growing) {
    const p = s.parcels[pi];
    for (let i = 1; i < n; i++) { s.segs[i].px = s.segs[i].x; s.segs[i].py = s.segs[i].y; }
    s.segs.splice(1, 0, { x: head.x, y: head.y, px: head.x, py: head.y, c: p.c });
    s.parcels.splice(pi, 1);
    s.score += 1;
    s.events.push({ type: 'pickup', x: nx, y: ny, c: p.c });
  } else {
    for (let i = n - 1; i >= 1; i--) {
      const g = s.segs[i], f = s.segs[i - 1];
      g.px = g.x; g.py = g.y; g.x = f.x; g.y = f.y;
    }
  }
  head.px = head.x; head.py = head.y; head.x = nx; head.y = ny;

  let depot = null;
  for (const dp of s.depots) if (dp.x === nx && dp.y === ny) { depot = dp; break; }
  if (depot) {
    let chain = 0;
    while (s.segs.length > 1) {
      const tail = s.segs[s.segs.length - 1];
      if (tail.c !== depot.c && tail.c !== WILD) break;
      s.segs.pop();
      chain++;
      const pts = deliveryPoints(s.level, chain);
      s.score += pts;
      s.stamina = Math.min(MAX_STAMINA, s.stamina + staminaRefill(chain));
      s.delivered++;
      s.events.push({ type: 'deliver', x: tail.x, y: tail.y, c: tail.c, depotC: depot.c, chain, points: pts });
    }
    if (chain > s.bestChain) s.bestChain = chain;
    if (chain === 0 && s.segs.length > 1) s.events.push({ type: 'bump', x: nx, y: ny, c: depot.c });
    while (s.delivered >= s.level * DELIVERIES_PER_LEVEL) {
      s.level++;
      addDepots(s);
      addRocks(s, s.level <= 2 ? 1 : 2);
      s.events.push({ type: 'level', level: s.level });
    }
  }

  s.stamina -= drainPerTick(s.level);
  if (s.stamina <= 0) { s.stamina = 0; die(s, 'stamina'); return s.events; }
  if (growing || depot) fillParcels(s);
  return s.events;
}
