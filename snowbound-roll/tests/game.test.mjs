// Run: node tests/game.test.mjs
import assert from 'node:assert/strict';
import * as G from '../game.js';

const idle = { axis: 0, hasTarget: false, targetX: 0 };
let passed = 0;
function test(name, fn) { fn(); passed++; console.log('ok -', name); }

test('rng is deterministic', () => {
  const a = G.makeRng(42), b = G.makeRng(42);
  for (let i = 0; i < 50; i++) assert.equal(a(), b());
});

test('same seed generates the same slope', () => {
  const a = G.createGame(7), b = G.createGame(7);
  for (let i = 0; i < 60; i++) { G.step(a, 1 / 60, idle); G.step(b, 1 / 60, idle); }
  assert.deepEqual(a.objs.map(o => [o.active, o.kind, o.x, o.y]), b.objs.map(o => [o.active, o.kind, o.x, o.y]));
  assert.equal(a.r, b.r);
});

test('smash threshold', () => {
  assert.ok(G.canSmash(25, 20));
  assert.ok(!G.canSmash(24.9, 20));
});

test('pickKind covers kinds and cabins wait for difficulty', () => {
  const seen = new Set();
  for (let u = 0; u < 1; u += 0.001) seen.add(G.pickKind(u, 1));
  assert.equal(seen.size, 6);
  for (let u = 0; u < 1; u += 0.001) assert.notEqual(G.pickKind(u, 0), G.K_CABIN);
});

test('largest cabin is still smashable at max size', () => {
  assert.ok(G.canSmash(G.MAX_R, G.sizeFor(G.K_CABIN, 0.999, 1)));
});

function placeAhead(st, kind, s) {
  for (const o of st.objs) o.active = false;
  const o = st.objs[0];
  Object.assign(o, { active: true, kind, x: st.x, y: st.dist + 1, s, hit: false });
  st.nextRowY = 1e9; // no spawns
  return o;
}

test('small ball crashes into a big rock and shrinks', () => {
  const st = G.createGame(1);
  placeAhead(st, G.K_ROCK, 20);
  const r0 = st.r;
  G.step(st, 1 / 60, idle);
  assert.equal(st.events[0].type, G.EV_CRASH);
  assert.ok(st.r < r0 - 3);
  assert.equal(st.combo, 1);
  assert.ok(st.invuln > 0);
});

test('big ball smashes a tree for points and combo', () => {
  const st = G.createGame(1);
  st.r = 30;
  const o = placeAhead(st, G.K_TREE, 12);
  G.step(st, 1 / 60, idle);
  assert.equal(st.events[0].type, G.EV_SMASH);
  assert.equal(o.active, false);
  assert.equal(st.bonus, G.SMASH_POINTS[G.K_TREE]);
  assert.equal(st.combo, 2);
  assert.equal(st.smashed, 1);
});

test('drift grows, slush shrinks', () => {
  const a = G.createGame(1); placeAhead(a, G.K_DRIFT, 30);
  const r0 = a.r; G.step(a, 0.05, idle);
  assert.ok(a.r > r0 && a.onDrift);
  const b = G.createGame(1); placeAhead(b, G.K_SLUSH, 30);
  G.step(b, 0.05, idle);
  assert.ok(b.r < r0 && b.onSlush);
});

test('snowman feeds the ball once', () => {
  const st = G.createGame(1); placeAhead(st, G.K_SNOWMAN, 9);
  G.step(st, 1 / 60, idle);
  assert.equal(st.events[0].type, G.EV_SNOWMAN);
  assert.ok(st.r > G.START_R + 2);
  assert.equal(st.objs[0].active, false);
});

test('ball stays inside the slope', () => {
  const st = G.createGame(3);
  st.nextRowY = 1e9;
  for (let i = 0; i < 120; i++) G.step(st, 1 / 60, { axis: -1, hasTarget: false, targetX: 0 });
  assert.ok(st.x >= st.r - 1e-9);
  for (let i = 0; i < 240; i++) G.step(st, 1 / 60, { axis: 0, hasTarget: true, targetX: 9999 });
  assert.ok(st.x <= G.WORLD_W - st.r + 1e-9);
});

test('the sun eventually melts an idle ball', () => {
  const st = G.createGame(5);
  st.nextRowY = 1e9;
  let t = 0;
  while (!st.over && t < 600) { G.step(st, 1 / 30, idle); t += 1 / 30; }
  assert.ok(st.over);
  assert.ok(t > 3 && t < 60, 'melts in a reasonable time: ' + t);
  assert.equal(st.events[st.eventCount - 1].type, G.EV_OVER);
});

test('a long simulated run never overflows the pool or produces NaN', () => {
  const st = G.createGame(99);
  let t = 0;
  while (!st.over && t < 300) {
    G.step(st, 1 / 60, { axis: Math.sin(t), hasTarget: false, targetX: 0 });
    t += 1 / 60;
    assert.ok(Number.isFinite(st.x) && Number.isFinite(st.r) && Number.isFinite(st.score));
  }
  assert.ok(st.score > 0);
  console.log('   random-walk run lasted', t.toFixed(1), 's, score', st.score);
});

console.log(`\n${passed} tests passed`);
