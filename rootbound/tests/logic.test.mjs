import assert from 'node:assert/strict';
import { makeRng, rotateMask, minTurns, generateBoard, flood, isSolved, levelConfig,
  scoreLevel, carryOver, popcount, N, E, S, W } from '../logic.js';

assert.equal(rotateMask(N, 1), E);
assert.equal(rotateMask(W, 1), N);
assert.equal(rotateMask(N | E, -1), N | W);
assert.equal(rotateMask(N | S, 2), N | S);
assert.equal(minTurns(N, W), 1);
assert.equal(minTurns(N, S), 2);
assert.equal(minTurns(N | S, E | W), 1);
assert.equal(minTurns(N, N | S), -1);

// Generated boards are spanning trees whose solution is solved and whose scramble is not.
for (let seed = 1; seed <= 400; seed++) {
  for (const lvl of [1, 3, 6, 9]) {
    const cfg = levelConfig(lvl);
    const b = generateBoard(cfg.size, makeRng(seed * 31 + lvl), cfg.branchy);
    const n = cfg.size * cfg.size;
    let half = 0;
    for (let i = 0; i < n; i++) { half += popcount(b.solution[i]); assert.ok(b.solution[i] > 0); }
    assert.equal(half, 2 * (n - 1), 'tree edge count');
    assert.ok(isSolved(b.solution, cfg.size, b.spring), 'solution solved');
    assert.ok(!isSolved(b.tiles, cfg.size, b.spring), 'scramble not solved');
    let p = 0;
    for (let i = 0; i < n; i++) { const t = minTurns(b.tiles[i], b.solution[i]); assert.ok(t >= 0); p += t; }
    assert.equal(p, b.par);
  }
}

// Determinism
const a = generateBoard(6, makeRng(7)), b = generateBoard(6, makeRng(7));
assert.deepEqual(a.tiles, b.tiles);

// flood distances
const tiles = new Uint8Array([E, W | S, 0, N]); // 2x2, spring at index 3 (centre of 2x2 = 1*2+1)
const dist = new Int16Array(4);
assert.equal(flood(tiles, 2, 3, dist), 3);
assert.deepEqual([...dist], [2, 1, -1, 0]);

// Level config rises
assert.equal(levelConfig(1).size, 4);
assert.equal(levelConfig(20).size, 8);
assert.ok(levelConfig(9).time / 64 < levelConfig(1).time / 16);

const s = scoreLevel({ size: 4, timeLeft: 10.7, turns: 5, par: 6, level: 1 });
assert.deepEqual(s, { base: 160, time: 50, tidy: 60, total: 270 });
assert.equal(scoreLevel({ size: 4, timeLeft: -3, turns: 9, par: 6, level: 1 }).total, 160);
assert.equal(carryOver(90), 20);
assert.equal(carryOver(9), 3);
console.log('logic tests passed');
