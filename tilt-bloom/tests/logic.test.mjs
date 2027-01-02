// Run: node tests/logic.test.mjs
import assert from 'node:assert/strict';
import * as L from '../js/logic.js';

let n = 0;
const test = (name, fn) => { fn(); n++; console.log('ok -', name); };
const board = (rows) => Int8Array.from(rows.join('').split('').map((ch) => (ch === '.' ? 0 : ch === 'S' ? L.STONE : +ch)));
const show = (b) => Array.from({ length: 6 }, (_, y) => Array.from(b.slice(y * 6, y * 6 + 6)).map((v) => (v === 0 ? '.' : v === L.STONE ? 'S' : v)).join(''));

test('slide left compacts each row toward the wall', () => {
  const b = board(['.1.2.3', '......', '4.....', '.....5', '......', '1.1...']);
  const moves = L.slide(b, 3);
  assert.deepEqual(show(b), ['123...', '......', '4.....', '5.....', '......', '11....']);
  assert.equal(moves.length, 5);
});

test('slide down and up', () => {
  const b = board(['1.....', '......', '2.....', '......', '......', '......']);
  L.slide(b, 2);
  assert.deepEqual(show(b).map((r) => r[0]).join(''), '....12');
  L.slide(b, 0);
  assert.deepEqual(show(b).map((r) => r[0]).join(''), '12....');
});

test('slide right keeps order', () => {
  const b = board(['12.3..', '......', '......', '......', '......', '......']);
  L.slide(b, 1);
  assert.equal(show(b)[0], '...123');
});

test('findGroups finds L-shaped group of 3 and ignores pairs and stones', () => {
  const b = board(['11....', '1.22..', '...SSS', '......', '......', '......']);
  const gs = L.findGroups(b);
  assert.equal(gs.length, 1);
  assert.deepEqual(gs[0].cells, [0, 1, 6]);
});

test('scoring rewards size, stones, multiple groups and chains', () => {
  const g3 = { cells: [0, 1, 2] }, g5 = { cells: [0, 1, 2, 3, 4] };
  assert.equal(L.scoreWave([g3], 0, 1), 30);
  assert.equal(L.scoreWave([g5], 0, 1), 80);
  assert.equal(L.scoreWave([g3], 2, 1), 80);
  assert.equal(L.scoreWave([g3, g3], 0, 1), 90);
  assert.equal(L.scoreWave([g3], 0, 3), 90);
});

test('resolve blooms, cracks adjacent stones and cascades', () => {
  // gravity left: three 1s bloom; then 2s slide left and form a group with the 2 below
  const b = board(['1112..', 'S2....', '2.....', '......', '......', '......']);
  const r = L.resolve(b, 3);
  assert.equal(r.chain, 2);
  const blooms = r.steps.filter((s) => s.type === 'bloom');
  assert.deepEqual(blooms[0].stones, [6]);
  assert.equal(L.emptyCount(b), 36);
  assert.ok(r.points > 0);
});

test('tilt that changes nothing is not a turn', () => {
  const s = L.newGame(1);
  s.board.fill(0);
  s.board[0] = 1;
  assert.equal(L.tilt(s, 3), null);
  assert.equal(L.tilt(s, 0), null);
  assert.equal(s.turn, 0);
  assert.ok(L.tilt(s, 1));
  assert.equal(s.turn, 1);
});

test('new seeds spawn on the high edge', () => {
  const b = new Int8Array(36);
  const cells = L.spawnCells(b, 2, 3, L.mulberry32(5)); // gravity down => spawn on top row
  assert.equal(cells.length, 3);
  for (const c of cells) assert.ok(c < 6);
  const r = L.spawnCells(b, 1, 2, L.mulberry32(5)); // gravity right => left column
  for (const c of r) assert.equal(c % 6, 0);
});

test('spawn falls back inward when the edge is full', () => {
  const b = new Int8Array(36);
  for (let x = 0; x < 6; x++) b[x] = 1;
  const cells = L.spawnCells(b, 2, 2, L.mulberry32(9));
  for (const c of cells) assert.ok(c >= 6 && c < 12);
});

test('new game starts with no groups and a next queue', () => {
  for (let seed = 1; seed < 50; seed++) {
    const s = L.newGame(seed);
    assert.equal(L.findGroups(s.board).length, 0);
    assert.equal(36 - L.emptyCount(s.board), 7);
    assert.equal(s.next.length, 2);
  }
});

test('difficulty ramps', () => {
  assert.equal(L.colorsFor(1), 3);
  assert.equal(L.colorsFor(5), 5);
  assert.equal(L.colorsFor(20), 5);
  assert.ok(L.spawnsFor(10) > L.spawnsFor(1));
  assert.equal(L.stoneChance(1), 0);
});

test('games are deterministic per seed and always end', () => {
  const run = (seed) => {
    const s = L.newGame(seed);
    const rng = L.mulberry32(seed * 7);
    let guard = 0;
    while (!s.over && guard++ < 5000) {
      let d = Math.floor(rng() * 4);
      for (let k = 0; k < 4 && !L.tilt(s, d); k++) d = (d + 1) % 4;
      // full board with no moves is also over
      if (L.emptyCount(s.board) === 0) break;
    }
    return [s.turn, s.score];
  };
  for (let seed = 1; seed < 20; seed++) {
    const a = run(seed), b = run(seed);
    assert.deepEqual(a, b);
    assert.ok(a[0] > 10 && a[0] < 5000, `turns ${a[0]}`);
  }
});

test('board never holds an unresolved group after a turn', () => {
  const s = L.newGame(42);
  const rng = L.mulberry32(3);
  while (!s.over) {
    let d = Math.floor(rng() * 4);
    let ok = false;
    for (let k = 0; k < 4 && !(ok = !!L.tilt(s, d)); k++) d = (d + 1) % 4;
    if (!ok) break;
    assert.equal(L.findGroups(s.board).length, 0);
  }
});

test('daily seed is stable per date and differs between dates', () => {
  assert.equal(L.dateKey(new Date(2027, 0, 2)), '2027-01-02');
  assert.equal(L.seedForDate('2027-01-02'), L.seedForDate('2027-01-02'));
  assert.notEqual(L.seedForDate('2027-01-02'), L.seedForDate('2027-01-03'));
  const a = L.newGame(L.seedForDate('2027-01-02'));
  const b = L.newGame(L.seedForDate('2027-01-02'));
  assert.deepEqual([...a.board], [...b.board]);
  assert.deepEqual(a.next, b.next);
});

console.log(`\n${n} tests passed`);
