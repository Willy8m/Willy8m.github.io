// Run with: node tests/logic.test.mjs
import assert from 'node:assert/strict';
import {
  createGame, step, spawnEnemy, damageEnemy, chooseBoon, pickBoons, applyBoon, nearestEnemy,
  pickType, spawnInterval, xpFor, BOONS, EV, ARENA_R, MITE, DARTER, BEETLE, CLUSTER, MAX_ENEMIES,
} from '../logic.js';

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; } catch (e) { console.error('FAIL', name); throw e; }
}
function clearEnemies(g) { for (const e of g.enemies) e.alive = false; g.enemyCount = 0; }
function events(g, type) { let n = 0; for (let i = 0; i < g.evCount; i++) if (g.events[i].type === type) n++; return n; }

test('deterministic with the same seed', () => {
  const a = createGame(42), b = createGame(42);
  for (let i = 0; i < 600; i++) { step(a, 1 / 60, 0.3, -0.2); step(b, 1 / 60, 0.3, -0.2); }
  assert.equal(a.score, b.score);
  assert.equal(a.enemyCount, b.enemyCount);
  assert.equal(a.player.x, b.player.x);
});

test('player moves and is clamped inside the arena', () => {
  const g = createGame(1);
  g.spawnCd = 1e9; g.burstCd = 1e9;
  step(g, 0.5, 1, 0);
  assert.ok(Math.abs(g.player.x - 80) < 1e-6);
  for (let i = 0; i < 400; i++) step(g, 0.05, 1, 1);
  const d = Math.hypot(g.player.x, g.player.y);
  assert.ok(d <= ARENA_R - g.player.r + 1e-6, 'clamped: ' + d);
});

test('diagonal input is normalised', () => {
  const g = createGame(1);
  g.spawnCd = 1e9; g.burstCd = 1e9;
  step(g, 1, 1, 1);
  assert.ok(Math.abs(Math.hypot(g.player.x, g.player.y) - 160) < 1e-6);
});

test('enemies spawn over time and difficulty ramps', () => {
  const g = createGame(7);
  for (let i = 0; i < 300; i++) step(g, 1 / 60, 0, 0);
  assert.ok(g.enemyCount > 0);
  assert.ok(spawnInterval(120) < spawnInterval(10));
  assert.equal(pickType(5, 0.99), MITE);
  let seen = new Set();
  for (let u = 0; u < 1; u += 0.01) seen.add(pickType(200, u));
  assert.deepEqual([...seen].sort(), [MITE, DARTER, BEETLE, CLUSTER].sort());
});

test('auto-fire hits and kills the nearest enemy and drops sap', () => {
  const g = createGame(3);
  g.spawnCd = 1e9; g.burstCd = 1e9;
  const i = spawnEnemy(g, MITE, 100, 0);
  assert.equal(nearestEnemy(g, 0, 0, 320), i);
  let killed = false;
  for (let t = 0; t < 240 && !killed; t++) { step(g, 1 / 60, 0, 0); if (events(g, EV.KILL)) killed = true; }
  assert.ok(killed, 'enemy should die');
  assert.equal(g.kills, 1);
  assert.ok(g.saps.some((s) => s.alive), 'sap dropped');
  assert.ok(g.score >= 10);
});

test('cluster splits into three mites', () => {
  const g = createGame(3);
  const i = spawnEnemy(g, CLUSTER, 200, 200);
  const before = g.enemyCount;
  damageEnemy(g, i, 999, 0, 0);
  assert.equal(g.enemyCount, before - 1 + 3);
  assert.equal(g.enemies.filter((e) => e.alive && e.type === MITE).length, 3);
});

test('collecting sap levels up and offers distinct boons', () => {
  const g = createGame(5);
  g.spawnCd = 1e9; g.burstCd = 1e9;
  g.xp = g.xpNeed - 1;
  g.saps[0].alive = true; g.saps[0].x = 5; g.saps[0].y = 0; g.saps[0].value = 1;
  step(g, 1 / 60, 0, 0);
  assert.equal(g.state, 'choose');
  assert.equal(g.level, 2);
  assert.equal(g.xpNeed, xpFor(2));
  assert.equal(g.choices.length, 3);
  assert.equal(new Set(g.choices.map((c) => c.id)).size, 3);
  // simulation is frozen while choosing
  const t = g.time; step(g, 1, 1, 0); assert.equal(g.time, t);
  const id = g.choices[1].id;
  assert.ok(chooseBoon(g, 1));
  assert.equal(g.state, 'play');
  assert.equal(g.boonLv[id], 1);
});

test('boons apply and respect their max level', () => {
  const g = createGame(9);
  applyBoon(g, 'twin'); assert.equal(g.stats.shots, 2);
  applyBoon(g, 'heart'); assert.equal(g.player.maxHp, 6);
  for (const b of BOONS) while ((g.boonLv[b.id] || 0) < b.max) applyBoon(g, b.id);
  const c = pickBoons(g, 3);
  assert.equal(c.length, 1);
  assert.equal(c[0].id, 'mend');
});

test('touching a foe hurts, grants invulnerability, and ends the run at 0 hearts', () => {
  const g = createGame(11);
  g.spawnCd = 1e9; g.burstCd = 1e9; g.player.fireCd = 1e9;
  spawnEnemy(g, BEETLE, 5, 0);
  step(g, 1 / 60, 0, 0);
  assert.equal(g.player.hp, 4);
  assert.ok(g.player.inv > 0);
  g.player.hp = 1; g.player.inv = 0;
  clearEnemies(g);
  spawnEnemy(g, BEETLE, 5, 0);
  step(g, 1 / 60, 0, 0);
  assert.equal(g.state, 'over');
  const s = g.score; step(g, 1, 0, 0); assert.equal(g.score, s);
});

test('nova and orbs damage nearby foes', () => {
  const g = createGame(2);
  g.spawnCd = 1e9; g.burstCd = 1e9; g.player.fireCd = 1e9;
  applyBoon(g, 'nova');
  const i = spawnEnemy(g, BEETLE, 60, 0);
  g.enemies[i].hp = 1000;
  g.novaCd = 0.001;
  step(g, 1 / 60, 0, 0);
  assert.equal(events(g, EV.NOVA), 1);
  assert.ok(g.enemies[i].hp < 1000);
  const h = createGame(2);
  h.spawnCd = 1e9; h.burstCd = 1e9; h.player.fireCd = 1e9;
  applyBoon(h, 'orb');
  const j = spawnEnemy(h, BEETLE, 62, 0);
  h.enemies[j].hp = 1000;
  step(h, 1 / 60, 0, 0);
  assert.ok(h.enemies[j].hp < 1000);
});

test('long survival run stays within pools and time advances', () => {
  const g = createGame(123);
  g.player.hp = g.player.maxHp = 1e9;
  for (let i = 0; i < 60 * 240; i++) {
    step(g, 1 / 60, Math.sin(i / 90), Math.cos(i / 70));
    if (g.state === 'choose') chooseBoon(g, 0);
  }
  assert.ok(g.time > 200);
  assert.ok(g.enemyCount <= MAX_ENEMIES && g.enemyCount >= 0);
  assert.equal(g.enemyCount, g.enemies.filter((e) => e.alive).length);
  assert.ok(g.level > 3, 'level ' + g.level);
});

console.log(`ok - ${passed} tests passed`);
