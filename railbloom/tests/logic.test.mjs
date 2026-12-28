// Run with: node tests/logic.test.mjs
import assert from 'node:assert/strict';
import {
  createRng, generateTrack, newGame, step, flip, flipByKey, nearestSwitch, routeEnd,
  clearEvents, levelParams, multiplier, cartPos, activeCarts, EV, RAINBOW, MAX_LIVES, PER_LEVEL, W, H,
} from '../logic.js';

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('ok -', name); }
const DT = 1 / 60;

test('rng is deterministic', () => {
  const a = createRng(7), b = createRng(7);
  for (let i = 0; i < 20; i++) assert.equal(a(), b());
});

test('tracks have the requested gardens, unique colours, a valid tree and in-board layout', () => {
  for (let seed = 1; seed < 200; seed++) {
    for (let leaves = 2; leaves <= 6; leaves++) {
      const nodes = generateTrack(createRng(seed), leaves, 3);
      const gardens = nodes.filter((n) => n.kind === 'garden');
      const sw = nodes.filter((n) => n.kind === 'switch');
      assert.equal(gardens.length, leaves);
      assert.equal(sw.length, leaves - 1);
      assert.equal(new Set(gardens.map((g) => g.color)).size, leaves);
      assert.deepEqual(sw.map((s) => s.key).sort((a, b) => a - b), sw.map((_, i) => i + 1));
      for (const n of nodes) {
        assert.ok(n.x >= 0 && n.x <= W && n.y >= 0 && n.y <= H, 'in board');
        if (n.parent >= 0) assert.ok(n.len > 20, 'edges have length');
        if (n.kind === 'switch') {
          assert.ok(nodes[n.left].y > n.y && nodes[n.right].y > n.y, 'children below');
          assert.ok(nodes[n.left].x < nodes[n.right].x, 'left child is left');
        }
      }
    }
  }
});

test('routeEnd follows switches and flip changes the route', () => {
  const nodes = generateTrack(createRng(3), 4, 3);
  const g = newGame(3); g.nodes = nodes;
  const root = nodes[0].left;
  const before = routeEnd(g, 0);
  flip(g, root);
  const after = routeEnd(g, 0);
  assert.notEqual(before, after);
  assert.equal(g.events[0].type, EV.FLIP);
  assert.equal(flip(g, before), false, 'gardens cannot flip');
});

test('flipByKey and nearestSwitch find switches', () => {
  const g = newGame(5);
  const s = g.nodes.find((n) => n.key === 1);
  const st = s.state;
  assert.ok(flipByKey(g, 1));
  assert.equal(s.state, st ^ 1);
  assert.equal(flipByKey(g, 99), false);
  assert.equal(nearestSwitch(g, s.x + 10, s.y - 10), s.id);
  assert.equal(nearestSwitch(g, -500, -500), -1);
});

test('carts start after the grow phase and travel down the track', () => {
  const g = newGame(11);
  assert.equal(g.phase, 'grow');
  for (let i = 0; i < 60 * 3; i++) { step(g, DT); }
  assert.equal(g.phase, 'play');
  assert.ok(activeCarts(g) >= 1);
  const out = [0, 0];
  const c = g.carts.find((k) => k.active);
  cartPos(g, c, out);
  assert.ok(out[1] > 52);
});

// Autopilot: each switch serves the nearest cart that still has to pass it.
function steer(g) {
  const claim = new Map();
  for (const c of g.carts) {
    if (!c.active || c.color === RAINBOW) continue;
    const target = g.nodes.find((n) => n.kind === "garden" && n.color === c.color);
    const path = [];
    let n = target;
    while (n.id !== c.node && n.parent >= 0) { path.unshift(n); n = g.nodes[n.parent]; }
    if (n.id !== c.node) continue; // already off its route
    let dist = n.len - c.d;
    for (const child of path) {
      const p = g.nodes[child.parent];
      const want = p.right === child.id ? 1 : 0;
      const prev = claim.get(p.id);
      if (!prev || prev.dist > dist) claim.set(p.id, { dist, want });
      dist += child.len;
    }
  }
  for (const [id, { want }] of claim) g.nodes[id].state = want;
}

test('a perfect player scores, keeps lives and levels up through new tracks', () => {
  const g = newGame(21);
  let levels = 0, delivers = 0;
  for (let i = 0; i < 60 * 240 && g.level < 5; i++) {
    steer(g);
    step(g, DT);
    for (const e of g.events) { if (e.type === EV.LEVEL) levels++; if (e.type === EV.DELIVER) delivers++; }
    clearEvents(g);
  }
  assert.equal(g.lives, MAX_LIVES);
  assert.ok(levels >= 4, 'levelled up ' + levels);
  assert.ok(delivers >= PER_LEVEL * 4);
  assert.ok(g.score > delivers, 'multiplier kicks in');
  assert.equal(g.nodes.filter((n) => n.kind === 'garden').length, levelParams(g.level).leaves);
});

test('wrong deliveries cost lives and end the game', () => {
  const g = newGame(4);
  let wrong = 0, over = 0;
  for (let i = 0; i < 60 * 300 && !g.over; i++) {
    // Anti-steer: route the lead cart to a different garden.
    let lead = null;
    for (const c of g.carts) if (c.active && (!lead || c.age > lead.age)) lead = c;
    if (lead && lead.color !== RAINBOW) {
      const end = g.nodes[routeEnd(g, lead.node)];
      if (end.color === lead.color) {
        let n = g.nodes[lead.node];
        while (n.kind !== 'switch' && n.kind !== 'garden') n = g.nodes[n.left];
        if (n.kind === 'switch') flip(g, n.id);
      }
    }
    step(g, DT);
    for (const e of g.events) { if (e.type === EV.WRONG) wrong++; if (e.type === EV.OVER) over++; }
    clearEvents(g);
  }
  assert.ok(g.over);
  assert.equal(g.lives, 0);
  assert.equal(over, 1);
  assert.ok(wrong >= MAX_LIVES);
  step(g, DT);
  assert.equal(g.events.length, 0, 'no updates after game over');
});

test('difficulty ramps and multiplier caps', () => {
  const a = levelParams(1), b = levelParams(6);
  assert.ok(b.speed > a.speed && b.interval < a.interval && b.leaves > a.leaves);
  assert.equal(multiplier(0), 1);
  assert.equal(multiplier(5), 2);
  assert.equal(multiplier(100), 5);
});

console.log(`\n${passed} tests passed`);
