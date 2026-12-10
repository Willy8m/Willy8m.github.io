import assert from 'node:assert/strict';
import * as L from '../life.js';
import { PATTERNS } from '../patterns.js';

function run(id, gens, w = 80, h = 60, wrap = false) {
  const p = L.parsePattern(PATTERNS.find((q) => q.id === id).rle);
  let world = L.createWorld(w, h);
  L.stamp(world, p, 10, 10, wrap);
  const pops = [L.population(world)];
  for (let i = 0; i < gens; i++) { world = L.step(world, L.CONWAY, wrap).world; pops.push(L.population(world)); }
  return { world, pops, p };
}

// blinker period 2
{ const { pops, p } = run('blinker', 2); assert.equal(p.w, 3); assert.deepEqual(pops, [3, 3, 3]); }
// glider moves (1,1) per 4 gens
{
  const a = run('glider', 0).world, b = run('glider', 4).world;
  for (let y = 0; y < 59; y++) for (let x = 0; x < 79; x++) assert.equal(L.get(a, x, y), L.get(b, x + 1, y + 1));
}
// pulsar period 3, 48 cells
{ const { pops, p } = run('pulsar', 3); assert.equal(p.w, 13); assert.equal(p.h, 13); assert.equal(pops[0], 48); assert.equal(pops[3], 48);
  const a = run('pulsar', 0).world, b = run('pulsar', 3).world; assert.equal(L.hashWorld(a), L.hashWorld(b)); }
// pentadecathlon period 15
{ const a = run('pentadecathlon', 0, 60, 60).world, b = run('pentadecathlon', 15, 60, 60).world; assert.equal(L.hashWorld(a), L.hashWorld(b)); }
// lwss
{ const { p, pops } = run('lwss', 4); assert.equal(p.cells.length, 9); assert.equal(pops[4], 9); }
// gun: 36 cells, grows by 5 per glider each 30 gens
{ const { p, pops } = run('gun', 60, 120, 80); assert.equal(p.cells.length, 36); assert.equal(pops[60], 46); }
// diehard dies at 130
{ const { pops } = run('diehard', 130, 120, 120); assert.ok(pops[129] > 0); assert.equal(pops[130], 0); }
// wrap: glider crosses edge on a torus
{ let w = L.createWorld(10, 10); L.stamp(w, L.parsePattern('bo$2bo$3o!'), 0, 0);
  for (let i = 0; i < 40; i++) w = L.step(w, L.CONWAY, true).world; assert.equal(L.population(w), 5); }
// rules
assert.equal(L.ruleToString(L.parseRule('b36/s23')), 'B36/S23');
assert.equal(L.ruleToString(L.parseRule('23/3')), 'B3/S23');
assert.equal(L.parseRule('nonsense'), null);
// RLE roundtrip
{ const g = run('gun', 0, 60, 40).world; const rle = L.toRle(g); const q = L.parsePattern(rle);
  const w2 = L.createWorld(60, 40); L.stamp(w2, q, 10, 10); assert.equal(L.hashWorld(g), L.hashWorld(w2)); assert.match(rle, /rule = B3\/S23/); }
// plaintext
{ const q = L.parsePattern('!Name: Glider\n.O.\n..O\nOOO'); assert.equal(q.cells.length, 5); assert.equal(q.name, 'Glider'); }
// resize keeps cells
{ const g = run('glider', 0).world; assert.equal(L.population(L.resize(g, 100, 100)), 5); }
console.log('all life tests passed');
// rotation
{ const q = L.parsePattern('3o!'); const r = L.rotatePattern(q); assert.equal(r.w, 1); assert.equal(r.h, 3);
  const g = L.parsePattern('bo$2bo$3o!'); let r4 = g; for (let i = 0; i < 4; i++) r4 = L.rotatePattern(r4);
  assert.deepEqual(r4.cells.map(String).sort(), g.cells.map(String).sort()); }
console.log('rotation ok');
