import assert from 'node:assert/strict';
import { ICE, ROCK, SNOW, GOAL, WATER, slide, solve, generate, mulberry32, solveReward, difficulty, levelSeed } from '../logic.js';

const mk = (rows) => {
  const map = { '.': ICE, '#': ROCK, '*': SNOW, 'G': GOAL, '~': WATER };
  const h = rows.length, w = rows[0].length, cells = new Uint8Array(w * h);
  rows.forEach((r, y) => [...r].forEach((c, x) => { cells[y * w + x] = map[c]; }));
  return { w, h, cells };
};

// slide basics
let lv = mk(['....#', '.....', '..*..', '~....']);
assert.deepEqual(slide(lv, 0, 0, 1), { x: 3, y: 0, steps: 3, result: 'stop' });
assert.equal(slide(lv, 0, 0, 0).result, 'fall');
assert.equal(slide(lv, 3, 0, 1).result, 'none');
assert.deepEqual(slide(lv, 2, 0, 2), { x: 2, y: 2, steps: 2, result: 'stop' });
assert.equal(slide(lv, 0, 1, 2).result, 'fall'); // water hole at (0,3)
lv = mk(['.G..', '....']);
assert.equal(slide(lv, 3, 0, 3).result, 'goal');

// solve
lv = mk(['#....', '.....', '....G', '#....']);
// from (1,0): right->(4,0) fall... need path
const s = solve(lv, 1, 1);
assert.ok(s.par === -1 || s.par > 0);
lv = mk(['#...#', '.....', '#..G.', '.....']);
let r = solve(lv, 1, 0);
// verify path actually reaches goal
if (r.par > 0) {
  let x = 1, y = 0, res;
  for (const d of r.path) { res = slide(lv, x, y, d); x = res.x; y = res.y; }
  assert.equal(res.result, 'goal');
  assert.equal(r.path.length, r.par);
}

// generated levels are solvable, in range, deterministic
for (let n = 0; n < 25; n++) {
  const a = generate(n, mulberry32(levelSeed(1234, n)));
  const b = generate(n, mulberry32(levelSeed(1234, n)));
  assert.ok(a, 'level generated ' + n);
  assert.deepEqual(a.cells, b.cells);
  const D = difficulty(n);
  assert.ok(a.par >= 1 && a.par <= D.maxPar, `par ${a.par} level ${n}`);
  const check = solve(a, a.start.x, a.start.y);
  assert.equal(check.par, a.par);
  let x = a.start.x, y = a.start.y, res;
  for (const d of check.path) { res = slide(a, x, y, d); assert.notEqual(res.result, 'fall'); x = res.x; y = res.y; }
  assert.equal(res.result, 'goal');
  assert.equal(a.cells[a.goal.y * a.w + a.goal.x], GOAL);
}

// in-range rate over many seeds
let inRange = 0;
for (let seed = 0; seed < 60; seed++) {
  const n = seed % 15; const a = generate(n, mulberry32(seed * 77 + 1));
  if (a.par >= difficulty(n).minPar) inRange++;
}
console.log('in-range levels:', inRange, '/ 60');
assert.ok(inRange >= 50);

// rewards
assert.deepEqual(solveReward(3, 3, 0), { perfect: true, points: 450, time: 12 });
assert.equal(solveReward(3, 5, 2).perfect, false);
assert.equal(solveReward(3, 5, 2).points, 320);
console.log('all logic tests passed');
