import assert from 'node:assert/strict';
import { makeRng, segmentsCross, countCrossings, linesForLevel, nodesForLines, generateGraph, makeLevel, timeBonus, levelScore, clampUnit, pickNode } from '../logic.js';

// crossing test
assert.equal(segmentsCross(0,0,1,1, 0,1,1,0), true);
assert.equal(segmentsCross(0,0,1,0, 0,1,1,1), false);
assert.equal(segmentsCross(0,0,1,0, 1,0,2,1), false, 'touching endpoints do not count');
assert.equal(segmentsCross(0,0,2,0, 1,0,3,0), false, 'collinear does not count');

// rng determinism
const r1 = makeRng(42), r2 = makeRng(42);
for (let i = 0; i < 10; i++) assert.equal(r1(), r2());

// difficulty curve monotone
for (let l = 1; l < 40; l++) assert.ok(linesForLevel(l + 1) >= linesForLevel(l));
assert.equal(nodesForLines(4), 6);

// generated graphs: right size, solution is crossing-free, in bounds
for (let seed = 1; seed <= 200; seed++) {
  for (const L of [4, 6, 9]) {
    const g = generateGraph(L, makeRng(seed * 31 + L));
    assert.equal(g.n, nodesForLines(L));
    assert.equal(g.edges.length / 2, L * (L - 2));
    assert.equal(countCrossings(g.solution, g.edges), 0, `seed ${seed} L ${L} solution must be planar`);
    for (const v of g.solution) assert.ok(v >= 0.099 && v <= 0.901);
  }
}

// levels start tangled, deterministic by seed
for (let lv = 1; lv <= 14; lv++) {
  const a = makeLevel(lv, 1000 + lv), b = makeLevel(lv, 1000 + lv);
  assert.deepEqual([...a.pos], [...b.pos]);
  assert.ok(a.startCrossings >= 2, `level ${lv} starts tangled`);
  assert.equal(countCrossings(a.pos, a.edges), a.startCrossings);
  // moving nodes to solution solves it
  assert.equal(countCrossings(a.solution, a.edges), 0);
}

// flags + points
const flags = new Uint8Array(2), pts = new Float32Array(4);
const c = countCrossings([0,0, 1,1, 0,1, 1,0], [0,1, 2,3], flags, pts);
assert.equal(c, 1); assert.deepEqual([...flags], [1,1]);
assert.ok(Math.abs(pts[0] - 0.5) < 1e-6 && Math.abs(pts[1] - 0.5) < 1e-6);

// scoring
assert.ok(timeBonus(21) > timeBonus(6));
assert.ok(levelScore(10, 5) > levelScore(10, 30));
assert.equal(levelScore(10, 1000), 100);
assert.equal(clampUnit(-1), 0.03); assert.equal(clampUnit(2), 0.97); assert.equal(clampUnit(0.5), 0.5);
assert.equal(pickNode([0.1,0.1, 0.5,0.5], 2, 0.48, 0.5, 0.05), 1);
assert.equal(pickNode([0.1,0.1, 0.5,0.5], 2, 0.9, 0.9, 0.05), -1);
console.log('all logic tests passed');
