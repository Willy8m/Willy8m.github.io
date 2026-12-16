import assert from 'node:assert/strict';
import * as L from '../logic.js';

// paths are valid for many seeds
for (let s = 1; s <= 500; s++) {
  const p = L.generatePath(L.mulberry32(s));
  assert.ok(L.isPathValid(p), 'invalid path seed ' + s + ' ' + JSON.stringify(p));
  assert.ok(p.length >= L.COLS, 'path too short');
}
// pointAt
{
  const p = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }];
  const o = { x: 0, y: 0 };
  L.pointAt(p, 1.5, o); assert.deepEqual([o.x, o.y], [1.5, 1]);
  L.pointAt(p, 0.5, o); assert.deepEqual([o.x, o.y], [1, 0.5]);
}
// waves grow
assert.ok(L.waveSpec(10).length > L.waveSpec(1).length);
assert.ok(L.waveSpec(5).some((q) => q.kind === 'moth'));
assert.ok(!L.waveSpec(4).some((q) => q.kind === 'moth'));
assert.ok(L.hpScale(10) > L.hpScale(1));

// build / upgrade / sell economy
{
  const st = L.createState(7);
  const c = st.path[0];
  assert.equal(L.build(st, 'thorn', c.x, c.y), false, 'cannot build on path');
  let spot = null;
  for (let y = 0; y < L.ROWS && !spot; y++) for (let x = 0; x < L.COLS; x++) if (L.canBuild(st, x, y)) { spot = { x, y }; break; }
  assert.ok(L.build(st, 'thorn', spot.x, spot.y));
  assert.equal(st.gold, L.START_GOLD - 40);
  assert.equal(L.build(st, 'thorn', spot.x, spot.y), false, 'occupied');
  assert.ok(L.upgrade(st, spot.x, spot.y));
  assert.equal(st.towers[spot.y * L.COLS + spot.x].level, 2);
  assert.equal(st.gold, 100 - 40 - 35);
  assert.ok(L.sell(st, spot.x, spot.y));
  assert.equal(st.gold, 25 + Math.floor(75 * 0.7));
  assert.equal(L.build(st, 'sun', spot.x, spot.y), false, 'too poor');
}

// with no towers, enemies leak and the game ends
{
  const st = L.createState(3);
  let t = 0;
  while (!st.over && t < 600) { L.step(st, 1 / 60); t += 1 / 60; }
  assert.ok(st.over, 'should lose undefended');
  assert.equal(st.lives, 0);
}

// a reasonable defence clears the first waves; kills award gold and score
function defended(seed, waves) {
  const st = L.createState(seed);
  const near = [];
  for (let y = 0; y < L.ROWS; y++) for (let x = 0; x < L.COLS; x++) {
    if (!L.canBuild(st, x, y)) continue;
    let n = 0;
    for (const c of st.path) if (Math.abs(c.x - x) <= 1 && Math.abs(c.y - y) <= 1) n++;
    near.push({ x, y, n });
  }
  near.sort((a, b) => b.n - a.n);
  let i = 0;
  while (!st.over && st.wave <= waves) {
    // spend gold: new towers first, then upgrades
    const type = i % 3 === 2 ? 'sun' : i % 3 === 1 ? 'puff' : 'thorn';
    if (i < near.length && L.build(st, type, near[i].x, near[i].y)) i++;
    else for (let j = 0; j < i; j++) L.upgrade(st, near[j].x, near[j].y);
    L.step(st, 1 / 30);
  }
  return st;
}
{
  const st = defended(11, 6);
  assert.ok(!st.over, 'defended game should survive 6 waves, lives ' + st.lives);
  assert.ok(st.kills > 30 && st.score > 0);
  const late = defended(11, 60);
  assert.ok(late.over, 'difficulty eventually wins');
  console.log('bot reached wave', late.wave, 'score', late.score);
}
// events are reset each step and bounded
{
  const st = L.createState(2);
  L.startWave(st);
  for (let k = 0; k < 200; k++) { L.step(st, 1 / 60); assert.ok(st.eventCount <= st.events.length); }
}
console.log('all logic tests passed');
