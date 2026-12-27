import assert from 'node:assert/strict';
import { makeGeometry, slide, play, newGame, canMove, swipeToDir, DIRS, slagInterval, SLAG_POINTS, makeRng } from '../logic.js';

const geo = makeGeometry(2);
assert.equal(geo.size, 19);
// every direction partitions all cells into lines
for (let d = 0; d < 6; d++) {
  const seen = geo.lines[d].flat().sort((a, b) => a - b);
  assert.deepEqual(seen, [...Array(19).keys()]);
  assert.equal(geo.lines[d].length, 5);
}
const idx = (q, r) => geo.at(q, r);
const blank = () => new Array(19).fill(0);

// simple merge east along r=0
let b = blank(); b[idx(-2, 0)] = 1; b[idx(0, 0)] = 1;
let r = slide(geo, b, 0);
assert.ok(r.moved); assert.equal(r.board[idx(2, 0)], 2); assert.equal(r.points, 4);
assert.equal(r.board.filter(v => v).length, 1);

// three equal: front pair merges, back one follows; no double merge
b = blank(); b[idx(0, 0)] = 1; b[idx(1, 0)] = 1; b[idx(2, 0)] = 1;
r = slide(geo, b, 0);
assert.equal(r.board[idx(2, 0)], 2); assert.equal(r.board[idx(1, 0)], 1); assert.equal(r.merges.length, 1);
// 2,1,1 -> forged 2 does not merge with the 2 in same move
b = blank(); b[idx(2, 0)] = 2; b[idx(1, 0)] = 1; b[idx(0, 0)] = 1;
r = slide(geo, b, 0);
assert.equal(r.board[idx(2, 0)], 2); assert.equal(r.board[idx(1, 0)], 2);

// slag blocks and splits lines
b = blank(); b[idx(1, 0)] = -2; b[idx(-2, 0)] = 1; b[idx(2, 0)] = 1;
r = slide(geo, b, 0);
assert.equal(r.board[idx(0, 0)], 1); assert.equal(r.board[idx(1, 0)], -2); assert.equal(r.board[idx(2, 0)], 1);
// merge next to slag cracks it, twice breaks it
b = blank(); b[idx(1, 0)] = -2; b[idx(-2, 0)] = 1; b[idx(-1, 0)] = 1;
r = slide(geo, b, 0);
assert.equal(r.board[idx(0, 0)], 2); assert.equal(r.board[idx(1, 0)], -1); assert.equal(r.cracks.length, 1);
b = r.board; b[idx(-2, 0)] = 2;
r = slide(geo, b, 0);
assert.equal(r.board[idx(1, 0)], 0); assert.ok(r.cracks[0].broken); assert.equal(r.points, 8 + SLAG_POINTS);

// no-op move
b = blank(); b[idx(2, 0)] = 1;
assert.equal(slide(geo, b, 0).moved, false);
assert.equal(slide(geo, b, 3).moved, true);

// opposite directions are mirror images on a symmetric single line
for (let d = 0; d < 6; d++) {
  b = blank(); b[idx(0, 0)] = 3;
  const res = slide(geo, b, d);
  const { q, r: rr } = geo.cells[res.board.findIndex(v => v === 3)];
  assert.equal(q + 0, 2 * DIRS[d].dq + 0); assert.equal(rr + 0, 2 * DIRS[d].dr + 0);
}

// swipes
assert.equal(swipeToDir(100, 0), 0);
assert.equal(swipeToDir(50, -86), 1);
assert.equal(swipeToDir(-50, -86), 2);
assert.equal(swipeToDir(-100, 3), 3);
assert.equal(swipeToDir(-50, 86), 4);
assert.equal(swipeToDir(50, 86), 5);
assert.equal(swipeToDir(3, 3), -1);
assert.ok(slagInterval(0) > slagInterval(200)); assert.equal(slagInterval(10000), 3);

// full games with random play always end, are deterministic, and conserve invariants
function run(seed) {
  const s = newGame(geo, seed); const rng = makeRng(seed + 99); let n = 0;
  while (!s.over && n < 5000) {
    const d = Math.floor(rng() * 6);
    const ev = play(geo, s, d);
    if (ev) { assert.ok(ev.spawned >= 0 || s.board.every(v => v !== 0)); n++; }
    assert.ok(s.board.every(v => v >= -3));
  }
  assert.ok(s.over, 'game ended'); assert.equal(canMove(geo, s.board), false);
  return s;
}
let total = 0;
for (let seed = 1; seed <= 200; seed++) { const s = run(seed); total += s.moves; }
assert.deepEqual(run(5).board, run(5).board);
console.log('ok — avg random game', (total / 200).toFixed(1), 'moves');
