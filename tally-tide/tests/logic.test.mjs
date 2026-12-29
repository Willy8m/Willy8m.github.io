import assert from 'node:assert/strict';
import {
  COLS, ROWS, N, mulberry32, targetForLevel, clearsForLevel, tideRate, tideRelief, scoreFor,
  idx, isAdjacent, pathSum, stepKind, judge, isValidClear, findPath, ensureSolvable, createGrid, collapse,
  dateKey, seedFrom, shareText,
} from '../js/logic.js';

let passed = 0;
const t = (name, fn) => { fn(); passed++; console.log('ok -', name); };

t('adjacency incl. diagonals, no wrap', () => {
  assert.ok(isAdjacent(idx(0, 0), idx(1, 1)));
  assert.ok(isAdjacent(idx(2, 3), idx(2, 4)));
  assert.ok(!isAdjacent(idx(5, 0), idx(0, 1))); // row wrap
  assert.ok(!isAdjacent(idx(0, 0), idx(2, 0)));
  assert.ok(!isAdjacent(3, 3));
});

t('stepKind start/extend/undo/invalid', () => {
  const p = [];
  assert.equal(stepKind(p, 7), 'start');
  p.push(idx(1, 1));
  assert.equal(stepKind(p, idx(2, 2)), 'extend');
  assert.equal(stepKind(p, idx(3, 3)), 'invalid');
  p.push(idx(2, 2));
  assert.equal(stepKind(p, idx(1, 1)), 'undo');
  assert.equal(stepKind(p, idx(2, 2)), 'same');
  p.push(idx(2, 1));
  assert.equal(stepKind(p, idx(1, 1)), 'invalid'); // revisit, not immediate undo
});

t('judge and valid clear', () => {
  const g = new Uint8Array(N).fill(1);
  g[idx(0, 0)] = 4; g[idx(1, 0)] = 6; g[idx(3, 0)] = 9;
  assert.equal(judge(10, 10), 0); assert.equal(judge(9, 10), -1); assert.equal(judge(11, 10), 1);
  assert.ok(isValidClear(g, [idx(0, 0), idx(1, 0)], 10));
  assert.ok(!isValidClear(g, [idx(0, 0), idx(3, 0)], 13)); // not adjacent
  assert.ok(!isValidClear(g, [idx(0, 0)], 4)); // too short
  assert.equal(pathSum(g, [idx(0, 0), idx(1, 0), idx(2, 0)]), 11);
});

t('findPath returns a valid path or null', () => {
  const g = new Uint8Array(N).fill(9);
  assert.equal(findPath(g, 10), null);
  g[idx(4, 6)] = 1;
  const p = findPath(g, 10);
  assert.ok(p && isValidClear(g, p, 10));
});

t('ensureSolvable always yields a solvable grid', () => {
  const rng = mulberry32(42);
  for (const target of [10, 13, 17, 24]) {
    const g = new Uint8Array(N).fill(9);
    ensureSolvable(g, () => 0.999, target); // pathological rng: always 9
    const p = findPath(g, target);
    assert.ok(p && isValidClear(g, p, target), 'fallback target ' + target);
    for (let k = 0; k < 30; k++) {
      const g2 = createGrid(rng, target);
      assert.ok(findPath(g2, target));
      for (const v of g2) assert.ok(v >= 1 && v <= 9);
    }
  }
});

t('collapse drops tiles and fills from the top', () => {
  const g = new Uint8Array(N);
  for (let i = 0; i < N; i++) g[i] = 1 + (i % 9);
  const removed = [idx(0, 6), idx(0, 5), idx(3, 2)];
  const { grid, from, fresh } = collapse(g, removed, mulberry32(1));
  assert.equal(grid[idx(0, 6)], g[idx(0, 4)]);
  assert.equal(from[idx(0, 6)], 4);
  assert.equal(fresh[idx(0, 0)], 1); assert.equal(fresh[idx(0, 1)], 1); assert.equal(fresh[idx(0, 2)], 0);
  assert.equal(from[idx(0, 1)], -1); assert.equal(from[idx(0, 0)], -2);
  assert.equal(grid[idx(3, 2)], g[idx(3, 1)]);
  assert.equal(grid[idx(1, 3)], g[idx(1, 3)]); // untouched column
  let freshCount = 0; for (const f of fresh) freshCount += f;
  assert.equal(freshCount, 3);
});

t('progression is monotonic and bounded', () => {
  for (let l = 1; l < 20; l++) {
    assert.ok(targetForLevel(l + 1) >= targetForLevel(l));
    assert.ok(tideRate(l + 1) >= tideRate(l));
    assert.ok(clearsForLevel(l) > 0);
  }
  assert.ok(tideRate(99) <= 0.05);
  assert.ok(tideRelief(5) > tideRelief(2));
  assert.ok(scoreFor(4, 0, 1) > scoreFor(2, 0, 1));
  assert.ok(scoreFor(3, 2, 1) > scoreFor(3, 0, 1));
  assert.equal(scoreFor(2, 0, 1), 40);
});

t('daily seed is stable and date-based', () => {
  assert.equal(dateKey(new Date(2026, 0, 5)), '2026-01-05');
  assert.equal(seedFrom('2026-01-05'), seedFrom('2026-01-05'));
  assert.notEqual(seedFrom('2026-01-05'), seedFrom('2026-01-06'));
  const a = createGrid(mulberry32(seedFrom('x')), 10), b = createGrid(mulberry32(seedFrom('x')), 10);
  assert.deepEqual([...a], [...b]);
  assert.match(shareText({ daily: true, date: '2026-01-05', score: 120, level: 2 }), /daily 2026-01-05: 120 points, level 2/);
  assert.ok(!shareText({ daily: false, score: 5, level: 1 }).includes('daily'));
});

t('daily seed is stable and date-based', () => {
  assert.equal(dateKey(new Date(2026, 0, 5)), '2026-01-05');
  assert.equal(seedFrom('2026-01-05'), seedFrom('2026-01-05'));
  assert.notEqual(seedFrom('2026-01-05'), seedFrom('2026-01-06'));
  const a = createGrid(mulberry32(seedFrom('x')), 10), b = createGrid(mulberry32(seedFrom('x')), 10);
  assert.deepEqual([...a], [...b]);
  const g = new Uint8Array(a); const ra = mulberry32(7), rb = mulberry32(7);
  assert.deepEqual([...collapse(g, [0, 1], ra).grid], [...collapse(g, [0, 1], rb).grid]);
  assert.match(shareText({ daily: true, date: '2026-01-05', score: 120, level: 2 }), /daily 2026-01-05: 120 points, level 2/);
  assert.ok(!shareText({ daily: false, score: 5, level: 1 }).includes('daily'));
});

console.log(`\n${passed} tests passed`);
