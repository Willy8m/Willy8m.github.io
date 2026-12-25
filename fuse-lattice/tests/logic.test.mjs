// Run: node tests/logic.test.mjs
import assert from 'node:assert/strict';
import * as G from '../logic.js';

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('ok -', name); }

test('rng is deterministic', () => {
  const a = G.createRng(42), b = G.createRng(42);
  for (let i = 0; i < 20; i++) assert.equal(a(), b());
});

test('generated levels have valid charges and at least 3 nodes', () => {
  for (let L = 1; L <= 30; L++) {
    const { w, h, cells } = G.generateCells(L, G.createRng(L * 99));
    assert.equal(cells.length, w * h);
    let n = 0;
    for (const c of cells) { assert.ok(c >= 0 && c <= 3); if (c) n++; }
    assert.ok(n >= 3);
  }
});

test('tapping an empty cell is rejected', () => {
  const b = G.createBoard(3, 1, [0, 1, 0]);
  assert.equal(G.tap(b, 0), false);
  assert.equal(G.tap(b, 1), true);
  assert.equal(b.cells[1], 2);
});

test('a node at 3 bursts into four sparks when tapped', () => {
  const b = G.createBoard(3, 3, [0, 0, 0, 0, 3, 0, 0, 0, 0]);
  G.tap(b, 4);
  assert.equal(b.cells[4], 0);
  assert.equal(b.sparkCount, 4);
  assert.equal(b.evType[0], G.EV_BURST);
  assert.equal(G.resolve(b), 1);
  assert.ok(G.isClear(b));
});

test('sparks travel across empty cells and charge the first node hit', () => {
  // row: [3, 0, 0, 1]
  const b = G.createBoard(4, 1, [3, 0, 0, 1]);
  G.tap(b, 0);
  G.step(b); // spark right moves to x=1; up/down/left fizzle
  assert.equal(b.sparkCount, 1);
  G.step(b); // x=2
  assert.equal(b.cells[3], 1);
  G.step(b); // hits x=3
  assert.equal(b.cells[3], 2);
  assert.equal(b.sparkCount, 0);
});

test('chains propagate', () => {
  const b = G.createBoard(3, 1, [3, 3, 3]);
  G.tap(b, 0);
  assert.equal(G.resolve(b), 3);
  assert.ok(G.isClear(b));
});

test('simultaneous hits on one node burst it only once', () => {
  // 3 0 2 0 3 on a line: middle node 2 gets hit from both sides at the same tick
  const b = G.createBoard(5, 1, [3, 0, 2, 0, 3]);
  G.tap(b, 0);
  G.resolve(b);
  assert.equal(b.cells[2], 3); // only one spark reached it
  // a plus of full nodes: the centre bursts all four neighbours in one tick
  const d = G.createBoard(3, 3, [0, 3, 0, 3, 3, 3, 0, 3, 0]);
  G.tap(d, 4);
  assert.equal(G.resolve(d), 5);
});

test('cannot tap while sparks are in flight', () => {
  const b = G.createBoard(3, 1, [3, 0, 1]);
  G.tap(b, 0);
  assert.equal(G.tap(b, 2), false);
});

test('scoring and refunds', () => {
  assert.equal(G.chainScore(0), 0);
  assert.equal(G.chainScore(1), 10);
  assert.equal(G.chainScore(3), 60);
  assert.equal(G.chainRefund(9), 0);
  assert.equal(G.chainRefund(10), 1);
  const run = G.createRun(1);
  const t0 = run.taps;
  const r = G.settleChain(run, 12);
  assert.equal(r.refund, 1);
  assert.equal(run.taps, t0 + 1);
  assert.equal(run.bestChain, 12);
  const bonus = G.completeLevel(run);
  assert.equal(run.level, 2);
  assert.equal(run.taps, t0 + 1 + bonus);
});

test('run ends only when out of taps with nodes left', () => {
  const run = G.createRun(1);
  const b = G.createBoard(2, 1, [1, 0]);
  run.taps = 1;
  assert.equal(G.checkOver(run, b), false);
  run.taps = 0;
  assert.equal(G.checkOver(run, b), true);
  const clear = G.createBoard(2, 1, [0, 0]);
  assert.equal(G.checkOver(run, clear), false);
});

test('level seeds differ per level and are reproducible', () => {
  const run = G.createRun(123);
  const s1 = G.levelSeed(run); run.level = 2;
  assert.notEqual(s1, G.levelSeed(run));
  const a = G.generateCells(5, G.createRng(7)).cells, b = G.generateCells(5, G.createRng(7)).cells;
  assert.deepEqual(a, b);
});

test('greedy bot clears early levels within the starting taps', () => {
  let cleared = 0;
  for (let s = 1; s <= 50; s++) {
    const { w, h, cells } = G.generateCells(1, G.createRng(s));
    const b = G.createBoard(w, h, cells);
    let taps = G.START_TAPS;
    while (taps > 0 && !G.isClear(b)) { G.tap(b, G.bestTap(b)); taps--; G.resolve(b); }
    if (G.isClear(b)) cleared++;
  }
  assert.ok(cleared >= 45, `cleared ${cleared}/50`);
});

test('daily seed is stable per date and differs across dates', () => {
  assert.equal(G.dateKey(new Date(2026, 11, 5)), '2026-12-05');
  assert.equal(G.dailySeed('2026-12-25'), G.dailySeed('2026-12-25'));
  assert.notEqual(G.dailySeed('2026-12-25'), G.dailySeed('2026-12-26'));
  const s = G.dailySeed('2026-12-25');
  assert.ok(Number.isInteger(s) && s >= 0 && s < 2 ** 32);
  const a = G.createRun(s), b = G.createRun(s);
  assert.deepEqual(G.generateCells(1, G.createRng(G.levelSeed(a))).cells, G.generateCells(1, G.createRng(G.levelSeed(b))).cells);
});

console.log(`\n${passed} tests passed`);
