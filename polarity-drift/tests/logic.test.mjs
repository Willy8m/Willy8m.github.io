import assert from 'node:assert/strict';
import * as L from '../logic.js';

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('ok -', name); }

test('rng is deterministic and in range', () => {
  const a = L.makeRng(42), b = L.makeRng(42);
  for (let i = 0; i < 100; i++) { const x = a(); assert.equal(x, b()); assert.ok(x >= 0 && x < 1); }
});

test('worldSize keeps the short side at VIEW', () => {
  assert.deepEqual(L.worldSize(2), { w: 1200, h: 600 });
  assert.deepEqual(L.worldSize(0.5), { w: 600, h: 1200 });
});

test('opposite charges attract, like charges repel', () => {
  const o = { x: 0, y: 0 };
  L.fieldAccel(0, 0, 1, 100, 0, -1, o);
  assert.ok(o.x < 0, 'opposite pulled toward player');
  L.fieldAccel(0, 0, 1, 100, 0, 1, o);
  assert.ok(o.x > 0, 'like pushed away');
  L.fieldAccel(0, 0, 1, L.FIELD_R + 5, 0, 1, o);
  assert.equal(o.x, 0, 'no force beyond field radius');
  L.fieldAccel(0, 0, 1, 50, 0, 0, o);
  assert.equal(o.x, 0, 'neutral unaffected');
});

test('flip toggles charge with cooldown', () => {
  const s = L.createGame(1);
  assert.equal(s.player.charge, 1);
  assert.ok(L.flip(s));
  assert.equal(s.player.charge, -1);
  assert.equal(L.flip(s), false, 'cooldown blocks');
  L.step(s, { ax: 0, ay: 0 }, 0.05); L.step(s, { ax: 0, ay: 0 }, 0.05); L.step(s, { ax: 0, ay: 0 }, 0.05); L.step(s, { ax: 0, ay: 0 }, 0.05);
  assert.ok(L.flip(s));
});

function placeAtPlayer(s, kind, charge) {
  const e = L.spawn(s, kind, charge);
  e.x = s.player.x + 5; e.y = s.player.y; e.vx = 0; e.vy = 0;
  return e;
}

test('collecting opposite ore scores and builds combo', () => {
  const s = L.createGame(3);
  s.oreTimer = s.mineTimer = s.starTimer = 999;
  for (let i = 0; i < 6; i++) {
    placeAtPlayer(s, L.KIND_ORE, -1);
    L.step(s, null, 0.01);
  }
  assert.equal(s.collected, 6);
  assert.equal(s.combo, 6);
  assert.equal(s.mult, 2);
  assert.equal(s.score, 4 * 10 + 2 * 20);
});

test('like-charged ore bounces off without scoring', () => {
  const s = L.createGame(3);
  s.oreTimer = s.mineTimer = s.starTimer = 999;
  const e = placeAtPlayer(s, L.KIND_ORE, 1);
  L.step(s, null, 0.01);
  assert.equal(s.score, 0);
  assert.ok(e.active);
  assert.ok(e.vx > 0, 'knocked away');
  assert.equal(s.events[0].type, L.EV_BOUNCE);
});

test('mine hit costs a life, grants invulnerability, ends game at 0', () => {
  const s = L.createGame(5);
  s.oreTimer = s.mineTimer = s.starTimer = 999;
  s.combo = 7; s.mult = 2;
  placeAtPlayer(s, L.KIND_MINE, 1);
  L.step(s, null, 0.01);
  assert.equal(s.lives, 2);
  assert.equal(s.combo, 0);
  assert.ok(s.player.invuln > 0);
  placeAtPlayer(s, L.KIND_MINE, 1);
  L.step(s, null, 0.01);
  assert.equal(s.lives, 2, 'invulnerable');
  s.player.invuln = 0; s.lives = 1;
  for (const e of s.entities) e.active = false;
  placeAtPlayer(s, L.KIND_MINE, -1);
  L.step(s, null, 0.01);
  assert.equal(s.over, true);
  const before = s.time;
  L.step(s, null, 0.01);
  assert.equal(s.time, before, 'no updates after game over');
});

test('star is worth 50x multiplier', () => {
  const s = L.createGame(5);
  s.oreTimer = s.mineTimer = s.starTimer = 999;
  s.mult = 3;
  placeAtPlayer(s, L.KIND_STAR, 0);
  L.step(s, null, 0.01);
  assert.equal(s.score, 150);
});

test('difficulty ramps and is bounded', () => {
  const a = L.difficulty(1), b = L.difficulty(5), c = L.difficulty(100);
  assert.ok(b.oreInterval < a.oreInterval && b.speed > a.speed && b.mineInterval < a.mineInterval);
  assert.equal(a.unstableChance, 0);
  assert.ok(c.oreInterval >= 0.42 && c.speed <= 190 && c.unstableChance <= 0.6);
  assert.equal(L.multFor(0), 1); assert.equal(L.multFor(100), 8);
});

test('player stays in bounds and long simulation stays sane', () => {
  const s = L.createGame(9, 900, 600);
  for (let i = 0; i < 60 * 120 && !s.over; i++) {
    L.step(s, { ax: Math.sin(i / 50), ay: 1 }, 1 / 60);
    assert.ok(s.player.x >= 0 && s.player.x <= 900 && s.player.y >= 0 && s.player.y <= 600);
    assert.ok(L.activeCount(s) <= L.MAX_ENTITIES);
  }
  assert.ok(s.time > 5);
  assert.ok(Number.isFinite(s.score));
});

test('level advances over time and emits event', () => {
  const s = L.createGame(2);
  s.player.invuln = 1e9;
  let sawLevel = false;
  for (let i = 0; i < 60 * 21; i++) {
    L.step(s, { tx: 300, ty: 300 }, 1 / 60);
    for (let k = 0; k < s.eventCount; k++) if (s.events[k].type === L.EV_LEVEL) sawLevel = true;
  }
  assert.equal(s.level, 2);
  assert.ok(sawLevel);
});

test('resize scales positions', () => {
  const s = L.createGame(1, 600, 600);
  L.resize(s, 1200, 600);
  assert.equal(s.player.x, 600);
});

console.log(`\n${passed} tests passed`);
