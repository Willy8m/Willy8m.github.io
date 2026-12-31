import assert from 'node:assert/strict';
import { FLOOR, WALL, POND, step, solve, generate, mulberry32, levelSeed, difficulty, oilReward, solveScore, explore } from '../logic.js';

const mk = (rows, a, b, ga = -1, gb = -1) => {
  const m = { '.': FLOOR, '#': WALL, '~': POND };
  const h = rows.length, w = rows[0].length, cells = new Uint8Array(w * h);
  rows.forEach((r, y) => [...r].forEach((c, x) => { cells[y * w + x] = m[c]; }));
  return { w, h, cells, a, b, ga, gb };
};

// basic: both move right
let lv = mk(['....', '....'], 0, 4);
let r = step(lv, 0, 4, 1);
assert.equal(r.a, 1); assert.equal(r.b, 5); assert.ok(!r.bumpA && !r.bumpB);
// edge bump: A at left edge moving left stays, B too
r = step(lv, 0, 4, 3);
assert.equal(r.a, 0); assert.ok(r.bumpA && r.bumpB);
// wall blocks only one twin
lv = mk(['.#..', '....'], 0, 4);
r = step(lv, 0, 4, 1);
assert.equal(r.a, 0); assert.ok(r.bumpA); assert.equal(r.b, 5); assert.ok(!r.bumpB);
// follower into a blocked leader's cell is blocked
lv = mk(['..#.'], 0, 1);
r = step(lv, 0, 1, 1);
assert.equal(r.a, 0); assert.equal(r.b, 1); assert.ok(r.bumpA && r.bumpB);
// follower moves when the leader moves away
lv = mk(['....'], 0, 1);
r = step(lv, 0, 1, 1);
assert.equal(r.a, 1); assert.equal(r.b, 2);
// swapping through each other is cancelled
lv = mk(['..'], 0, 1);
r = step(lv, 0, 1, 1); // a->1, b blocked by edge -> collision
assert.equal(r.a, 0); assert.equal(r.b, 1);
// ponds make a twin fall
lv = mk(['.~', '..'], 0, 2);
r = step(lv, 0, 2, 1);
assert.ok(r.fellA); assert.ok(!r.fellB);

// solve: the wall lets twins change their offset
lv = mk(['...', '#..'], 0, 3 + 1, 2, 5); // A(0,0) B(1,1) -> A(2,0) B(2,1)
assert.equal(solve(lv), 2);
// unreachable goals
lv = mk(['...', '...'], 0, 3, 1, 3);
assert.equal(solve(lv), -1);

// generation: deterministic, solvable, par matches BFS, in band when possible
const lvA = generate(4, mulberry32(levelSeed(123, 4)));
const lvB = generate(4, mulberry32(levelSeed(123, 4)));
assert.deepEqual([...lvA.cells], [...lvB.cells]);
assert.equal(lvA.ga, lvB.ga);
let inBand = 0;
for (let level = 0; level < 20; level++) {
  for (let k = 0; k < 4; k++) {
    const g = generate(level, mulberry32(levelSeed(1000 + k, level)));
    const p = solve(g);
    assert.equal(p, g.par, `par mismatch L${level}`);
    assert.ok(p >= 3);
    assert.equal(g.cells[g.a], FLOOR); assert.equal(g.cells[g.b], FLOOR);
    assert.equal(g.cells[g.ga], FLOOR); assert.equal(g.cells[g.gb], FLOOR);
    assert.notEqual(g.a, g.b); assert.notEqual(g.ga, g.gb);
    const d = difficulty(level);
    if (p >= d.minPar && p <= d.maxPar) inBand++;
  }
}
assert.ok(inBand >= 70, 'most levels in band: ' + inBand);

// economy
assert.ok(oilReward(10, 10) > 10, 'par solve nets oil');
assert.equal(oilReward(10, 12), 15);
assert.equal(solveScore(2, 5, 5), 170);
assert.equal(solveScore(2, 6, 5), 120);

// timing of generation (should be fast)
const t0 = Date.now();
for (let i = 0; i < 10; i++) generate(18, mulberry32(i + 7));
console.log('gen x10 @L18 ms', Date.now() - t0, 'inBand', inBand);
console.log('all logic tests passed');
