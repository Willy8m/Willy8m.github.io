// Railbloom — pure game logic (no DOM). Tested in tests/logic.test.mjs.
// World space is a fixed W x H board; the renderer scales it to the screen.

export const W = 600;
export const H = 760;
export const SOURCE_Y = 52;
export const GARDEN_Y = 680;
export const MAX_LIVES = 3;
export const PER_LEVEL = 8;          // deliveries needed to advance a level
export const GROW_TIME = 1.4;        // seconds of layout "growing" between levels
export const RAINBOW = -1;           // colour id of a wild cart
export const COLORS = 6;             // palette size (render side owns actual hues)

export const EV = { DELIVER: 1, WRONG: 2, SPAWN: 3, FLIP: 4, LEVEL: 5, OVER: 6, PASS: 7 };

// Small deterministic RNG (mulberry32).
export function createRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function levelParams(level) {
  const L = Math.max(1, level);
  return {
    leaves: Math.min(6, 2 + L),
    maxDepth: L < 3 ? 2 : L < 5 ? 3 : 4,
    speed: Math.min(230, 92 + 13 * (L - 1)),
    interval: Math.max(1.05, 2.7 - 0.2 * (L - 1)),
    rainbowChance: L >= 3 ? 0.07 : 0,
  };
}

// Builds a random binary tree of switches with `leaves` gardens.
// Returns nodes: [source, root, ...]. Node fields:
// kind 'source' | 'switch' | 'garden', parent, left, right, state (0 left / 1 right),
// depth, color (gardens), x, y, len (edge length from parent), key (switch hotkey number).
export function generateTrack(rng, leaves, maxDepth) {
  leaves = Math.max(2, leaves | 0);
  // Ensure maxDepth can hold that many leaves.
  while ((1 << maxDepth) < leaves) maxDepth++;
  const nodes = [];
  const mk = (kind, parent, depth) => {
    const n = { id: nodes.length, kind, parent, left: -1, right: -1, state: 0, depth,
      color: 0, x: 0, y: 0, len: 0, key: 0 };
    nodes.push(n);
    return n;
  };
  const source = mk('source', -1, 0);
  const root = mk('garden', 0, 1);
  source.left = root.id;
  let count = 1;
  while (count < leaves) {
    // Pick a splittable garden; prefer shallower ones a little so trees stay readable.
    const cands = [];
    for (const n of nodes) if (n.kind === 'garden' && n.depth <= maxDepth) cands.push(n);
    let pick = cands[0];
    let bestScore = -Infinity;
    for (const c of cands) {
      const s = rng() - c.depth * 0.35;
      if (s > bestScore) { bestScore = s; pick = c; }
    }
    pick.kind = 'switch';
    pick.state = rng() < 0.5 ? 0 : 1;
    pick.left = mk('garden', pick.id, pick.depth + 1).id;
    pick.right = mk('garden', pick.id, pick.depth + 1).id;
    count++;
  }
  // Shuffled colours for gardens (unique per garden).
  const cols = [];
  for (let i = 0; i < COLORS; i++) cols.push(i);
  for (let i = cols.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = cols[i]; cols[i] = cols[j]; cols[j] = t;
  }
  let ci = 0;
  const gardensInOrder = [];
  const walk = (id) => {
    const n = nodes[id];
    if (n.kind === 'garden') { gardensInOrder.push(n); return; }
    walk(n.left); walk(n.right);
  };
  walk(root.id);
  for (const g of gardensInOrder) g.color = cols[ci++ % cols.length];
  layoutTrack(nodes, gardensInOrder, maxDepth);
  // Hotkeys: switches numbered top-to-bottom, left-to-right.
  const sw = nodes.filter((n) => n.kind === 'switch').sort((a, b) => a.y - b.y || a.x - b.x);
  sw.forEach((n, i) => { n.key = i + 1; });
  return nodes;
}

function layoutTrack(nodes, gardens, maxDepth) {
  const margin = 70;
  const n = gardens.length;
  gardens.forEach((g, i) => {
    g.x = n === 1 ? W / 2 : margin + (i * (W - 2 * margin)) / (n - 1);
    g.y = GARDEN_Y;
  });
  const top = SOURCE_Y + 90;
  const bottom = GARDEN_Y - 120;
  const place = (id) => {
    const nd = nodes[id];
    if (nd.kind === 'garden') return;
    place(nd.left); place(nd.right);
    nd.x = (nodes[nd.left].x + nodes[nd.right].x) / 2;
    const steps = Math.max(1, maxDepth - 1);
    nd.y = top + ((nd.depth - 1) * (bottom - top)) / steps;
  };
  place(nodes[0].left);
  const src = nodes[0];
  src.x = nodes[src.left].x;
  src.y = SOURCE_Y;
  for (const nd of nodes) {
    if (nd.parent < 0) continue;
    const p = nodes[nd.parent];
    nd.len = Math.hypot(nd.x - p.x, nd.y - p.y);
  }
}

export function gardenColors(nodes) {
  const out = [];
  for (const n of nodes) if (n.kind === 'garden') out.push(n.color);
  return out;
}

const CART_POOL = 24;

export function newGame(seed = 1, level = 1) {
  const g = {
    seed, rng: createRng(seed), level, score: 0, delivered: 0, levelDelivered: 0,
    lives: MAX_LIVES, streak: 0, bestStreak: 0, time: 0,
    phase: 'grow', phaseT: 0, over: false,
    nodes: null, params: levelParams(level), spawnT: 0.6, lastColor: -2, nextColor: 0,
    carts: [], events: [],
  };
  for (let i = 0; i < CART_POOL; i++) g.carts.push({ active: false, node: 0, d: 0, color: 0, age: 0 });
  g.nodes = generateTrack(g.rng, g.params.leaves, g.params.maxDepth);
  g.nextColor = pickColor(g);
  return g;
}

export function multiplier(streak) {
  return 1 + Math.min(4, Math.floor(streak / 5));
}

export function activeCarts(g) {
  let c = 0;
  for (const k of g.carts) if (k.active) c++;
  return c;
}

function emit(g, type, a = 0, b = 0, c = 0) {
  g.events.push({ type, a, b, c });
}

export function clearEvents(g) { g.events.length = 0; }

// Flip a switch by node id. Returns true if flipped.
export function flip(g, id) {
  if (g.over) return false;
  const n = g.nodes[id];
  if (!n || n.kind !== 'switch') return false;
  n.state ^= 1;
  emit(g, EV.FLIP, id, n.state);
  return true;
}

export function flipByKey(g, key) {
  for (const n of g.nodes) if (n.kind === 'switch' && n.key === key) return flip(g, n.id);
  return false;
}

// Nearest switch to a world point within radius r, or -1.
export function nearestSwitch(g, x, y, r = 60) {
  let best = -1;
  let bd = r * r;
  for (const n of g.nodes) {
    if (n.kind !== 'switch') continue;
    const dx = n.x - x, dy = n.y - y;
    const d = dx * dx + dy * dy;
    if (d <= bd) { bd = d; best = n.id; }
  }
  return best;
}

// World position of a cart, written into out[0], out[1].
export function cartPos(g, cart, out) {
  const to = g.nodes[cart.node];
  const from = g.nodes[to.parent];
  const t = to.len > 0 ? Math.min(1, cart.d / to.len) : 1;
  out[0] = from.x + (to.x - from.x) * t;
  out[1] = from.y + (to.y - from.y) * t;
  return out;
}

// Which garden would a cart reach right now from node id (following current switches)?
export function routeEnd(g, id) {
  let n = g.nodes[id];
  while (n.kind !== 'garden') n = g.nodes[n.kind === 'source' ? n.left : (n.state ? n.right : n.left)];
  return n.id;
}

function pickColor(g) {
  let color;
  if (g.rng() < g.params.rainbowChance) color = RAINBOW;
  else {
    const cols = gardenColors(g.nodes);
    // Avoid too many repeats of the same colour in a row.
    color = cols[Math.floor(g.rng() * cols.length)];
    if (color === g.lastColor) color = cols[Math.floor(g.rng() * cols.length)];
  }
  g.lastColor = color;
  return color;
}

function spawn(g) {
  let cart = null;
  for (const k of g.carts) if (!k.active) { cart = k; break; }
  if (!cart) return;
  const color = g.nextColor;
  g.nextColor = pickColor(g);
  cart.active = true;
  cart.node = g.nodes[0].left;
  cart.d = 0;
  cart.age = 0;
  cart.color = color;
  emit(g, EV.SPAWN, color);
}

function resolve(g, cart, garden) {
  cart.active = false;
  if (cart.color === RAINBOW || cart.color === garden.color) {
    g.streak++;
    if (g.streak > g.bestStreak) g.bestStreak = g.streak;
    const pts = (cart.color === RAINBOW ? 3 : 1) * multiplier(g.streak);
    g.score += pts;
    g.delivered++;
    g.levelDelivered++;
    emit(g, EV.DELIVER, garden.id, pts, g.streak);
  } else {
    g.streak = 0;
    g.lives--;
    emit(g, EV.WRONG, garden.id, cart.color, g.lives);
    if (g.lives <= 0) {
      g.over = true;
      g.phase = 'over';
      emit(g, EV.OVER, g.score);
    }
  }
}

export function step(g, dt) {
  if (g.over) return;
  g.time += dt;
  if (g.phase === 'grow') {
    g.phaseT += dt;
    if (g.phaseT >= GROW_TIME) { g.phase = 'play'; g.phaseT = 0; }
    return;
  }
  const sp = g.params.speed * dt;
  for (const cart of g.carts) {
    if (!cart.active) continue;
    cart.age += dt;
    cart.d += sp;
    let n = g.nodes[cart.node];
    while (cart.active && cart.d >= n.len) {
      if (n.kind === 'garden') { resolve(g, cart, n); break; }
      cart.d -= n.len;
      const next = n.state ? n.right : n.left;
      emit(g, EV.PASS, n.id);
      cart.node = next;
      n = g.nodes[next];
    }
    if (g.over) return;
  }
  if (g.phase === 'play') {
    if (g.levelDelivered >= PER_LEVEL) {
      g.phase = 'drain';
    } else {
      g.spawnT -= dt;
      if (g.spawnT <= 0) { spawn(g); g.spawnT += g.params.interval; }
    }
  } else if (g.phase === 'drain' && activeCarts(g) === 0) {
    g.level++;
    g.levelDelivered = 0;
    g.params = levelParams(g.level);
    g.nodes = generateTrack(g.rng, g.params.leaves, g.params.maxDepth);
    g.nextColor = pickColor(g);
    g.phase = 'grow';
    g.phaseT = 0;
    g.spawnT = 0.5;
    emit(g, EV.LEVEL, g.level);
  }
}
