// Run: node tests/logic.test.mjs
import assert from 'node:assert/strict';
import {
  CFG, createGame, place, update, markerGap, tri, judge, lastTile, buffer,
  createPath, extendPath, pathAt, inCrack, fallDuration, sweepSpeed,
} from '../js/logic.js';

let n = 0;
function test(name, fn) { fn(); n++; console.log('ok -', name); }

/** Set phase so the marker sits at a wanted gap (rising half of the sweep). */
function aim(g, gap) {
  g.phase = ((gap - CFG.sweepLo) / (CFG.sweepHi - CFG.sweepLo)) / 2;
  assert.ok(Math.abs(markerGap(g.phase) - gap) < 1e-9);
}

test('triangle wave', () => {
  assert.equal(tri(0), 0);
  assert.equal(tri(0.5), 1);
  assert.ok(Math.abs(tri(0.25) - 0.5) < 1e-12);
  assert.ok(Math.abs(tri(1.75) - 0.5) < 1e-12);
});

test('path is continuous and unit-spaced', () => {
  const p = createPath(7);
  extendPath(p, 50);
  assert.ok(p.len >= 50);
  const o = { x: 0, y: 0, a: 0 };
  for (let i = 1; i < p.xs.length; i++) {
    const d = Math.hypot(p.xs[i] - p.xs[i - 1], p.ys[i] - p.ys[i - 1]);
    assert.ok(Math.abs(d - CFG.step) < 1e-9);
  }
  pathAt(p, 10.02, o);
  assert.ok(Number.isFinite(o.x) && Number.isFinite(o.a));
  pathAt(p, -5, o); assert.equal(o.x, 0);
});

test('same seed, same course', () => {
  const a = createGame(42), b = createGame(42);
  assert.deepEqual(a.cracks, b.cracks);
  assert.deepEqual(a.gems, b.gems);
});

test('judging gaps', () => {
  const g = createGame(1);
  g.cracks.length = 0;
  assert.equal(judge(g, 0.1), 'close');
  assert.equal(judge(g, 1.2), 'far');
  assert.equal(judge(g, 0.65), 'perfect');
  assert.equal(judge(g, 0.4), 'good');
});

test('placing perfect tiles builds combo and score', () => {
  const g = createGame(3);
  g.cracks.length = 0; g.gems.length = 0;
  for (let i = 0; i < 8; i++) { aim(g, 0.66); assert.equal(place(g), 'perfect'); g.cracks.length = 0; g.gems.length = 0; }
  assert.equal(g.combo, 8);
  assert.equal(g.placed, 8);
  // 2 + floor(c/4) for c = 1..8 → 2*8 + (0+0+0+1+1+1+1+2) = 22
  assert.equal(g.score, 22);
  assert.equal(g.phase, 0);
});

test('a miss costs a life, resets combo and ends the game at zero', () => {
  const g = createGame(3);
  aim(g, 0.66); place(g);
  aim(g, 0.15); assert.equal(place(g), 'close');
  assert.equal(g.lives, CFG.lives - 1);
  assert.equal(g.combo, 0);
  aim(g, 1.25); assert.equal(place(g), 'far');
  aim(g, 1.25); place(g);
  assert.equal(g.over, true);
  assert.equal(place(g), 'over');
});

test('crack rejects a tile inside it', () => {
  const g = createGame(3);
  const L = lastTile(g).s;
  g.cracks.push({ s0: L + 0.5, s1: L + 0.8 });
  assert.equal(judge(g, 0.6), 'crack');
  assert.ok(inCrack(g, L + 0.7));
  assert.equal(judge(g, 0.95), 'good');
});

test('every crack can be bridged from any last-tile position', () => {
  for (let seed = 1; seed < 40; seed++) {
    const g = createGame(seed);
    for (const c of g.cracks) {
      for (let L = c.s0 - 1.2; L < c.s0 - 0.06; L += 0.01) {
        let ok = false;
        for (let gap = CFG.minGap; gap <= CFG.maxGap; gap += 0.005) if (!inCrack(g, L + gap)) { ok = true; break; }
        assert.ok(ok, `dead end seed ${seed} at ${L}`);
      }
    }
  }
});

test('gems are collected by landing near them', () => {
  const g = createGame(5);
  g.cracks.length = 0;
  g.gems.length = 0;
  g.gems.push({ s: lastTile(g).s + 0.66, taken: false });
  aim(g, 0.66); place(g);
  assert.equal(g.gems[0].taken, true);
  assert.equal(g.score, 2 + 5);
  assert.ok(g.events.includes('gem'));
});

test('wave topples in order and catches up when the buffer runs out', () => {
  const g = createGame(9);
  aim(g, 0.6); place(g); // starts the wave
  assert.equal(buffer(g), CFG.startTiles);
  let steps = 0;
  while (!g.over && steps < 10000) { update(g, 1 / 60); g.phase = 0; steps++; }
  assert.equal(g.over, true);
  assert.equal(g.toppled, CFG.startTiles + 1);
  assert.match(g.overReason, /caught/);
});

test('nothing falls before the first tap', () => {
  const g = createGame(9);
  for (let i = 0; i < 300; i++) update(g, 1 / 60);
  assert.equal(g.tiles[0].p, 0);
  assert.equal(g.started, false);
});

test('difficulty ramps but stays bounded', () => {
  assert.ok(fallDuration(0) > fallDuration(50));
  assert.ok(fallDuration(1e6) >= 0.16);
  assert.ok(fallDuration(10, 12) < fallDuration(10, 2));
  assert.equal(fallDuration(10, 3), fallDuration(10, 0));
  assert.ok(sweepSpeed(100) > sweepSpeed(0));
  assert.ok(sweepSpeed(1e6) <= 1.45);
});

test('a life is restored every 25 tiles', () => {
  const g = createGame(11);
  g.lives = 1;
  for (let i = 0; i < 25; i++) { g.cracks.length = 0; aim(g, 0.5); place(g); }
  assert.equal(g.lives, 2);
});

console.log(`\n${n} tests passed`);
