import assert from 'node:assert/strict';
import * as L from '../js/logic.js';

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('ok -', name); }

test('rng is deterministic', () => {
  const a = L.mulberry32(7), b = L.mulberry32(7);
  for (let i = 0; i < 10; i++) assert.equal(a(), b());
});

test('waves get harder', () => {
  const a = L.waveConfig(1), b = L.waveConfig(8);
  assert.ok(b.count > a.count && b.speed > a.speed && b.interval < a.interval);
  assert.equal(a.splitChance, 0);
  assert.ok(L.waveConfig(30).speed <= 150 && L.waveConfig(30).interval >= 0.32);
});

test('bloom radius curve', () => {
  assert.equal(L.bloomRadius(0, 60), 0);
  assert.equal(L.bloomRadius(L.GROW + 0.1, 60), 60);
  assert.equal(L.bloomRadius(L.BLOOM_LIFE, 60), 0);
  assert.ok(L.bloomRadius(L.GROW / 2, 60) > 30);
  assert.ok(L.chainRadius(1) < L.BASE_R && L.chainRadius(50) === 28);
});

test('planting costs sap and is refused when empty', () => {
  const g = L.createGame(1);
  for (let i = 0; i < L.MAX_SAP; i++) assert.equal(L.plant(g, 100, 100), true);
  assert.equal(L.plant(g, 100, 100), false);
  assert.equal(g.events.type[g.events.n - 1], L.EV_NOSAP);
});

test('wave starts after intermission', () => {
  const g = L.createGame(2);
  for (let i = 0; i < 70; i++) L.step(g, 1 / 60);
  assert.equal(g.state, 'wave');
  assert.equal(g.wave, 1);
});

test('bloom pops a spore and chains', () => {
  const g = L.createGame(3);
  g.state = 'wave'; g.toSpawn = 0;
  const a = L.spawnSpore(g, L.KIND_SPORE, 340, 300); a.vx = 0; a.vy = 0;
  const b = L.spawnSpore(g, L.KIND_SPORE, 395, 300); b.vx = 0; b.vy = 0; // outside planted bloom, inside chain bloom
  L.plant(g, 300, 300);
  for (let i = 0; i < 60; i++) L.step(g, 1 / 60);
  assert.equal(a.active, false);
  assert.equal(b.active, false);
  assert.equal(g.popped, 2);
  assert.equal(g.bestChain, 2);
  assert.ok(g.score >= L.popScore(0) + L.popScore(1));
});

test('spore hitting a bed damages it, wave clears and heals', () => {
  const g = L.createGame(4);
  g.state = 'wave'; g.wave = 1; g.toSpawn = 0;
  const s = L.spawnSpore(g, L.KIND_SPORE, L.BED_X[2], L.GROUND - 10); s.vx = 0; s.vy = 200;
  L.step(g, 0.1);
  assert.equal(g.beds[2], L.BED_HP); // healed back by wave clear
  assert.equal(g.state, 'intermission');
  let sawHit = false;
  for (let i = 0; i < g.events.n; i++) if (g.events.type[i] === L.EV_HIT_BED) sawHit = true;
  assert.ok(sawHit);
});

test('losing every bed ends the game', () => {
  const g = L.createGame(5);
  g.state = 'wave'; g.toSpawn = 5;
  g.beds.fill(0); g.beds[0] = 1;
  const s = L.spawnSpore(g, L.KIND_SPORE, L.BED_X[0], L.GROUND - 5); s.vx = 0; s.vy = 300;
  L.step(g, 0.1);
  assert.equal(g.state, 'over');
  assert.equal(L.plant(g, 10, 10), false);
});

test('splitter splits into three', () => {
  const g = L.createGame(6);
  g.state = 'wave'; g.toSpawn = 0;
  const s = L.spawnSpore(g, L.KIND_SPLITTER, 300, 100); s.splitY = 101; s.vx = 0; s.vy = 100;
  L.step(g, 0.05);
  let n = 0; for (const sp of g.spores) if (sp.active) n++;
  assert.equal(n, 3);
});

test('moth refills sap', () => {
  const g = L.createGame(7);
  g.state = 'wave'; g.toSpawn = 1; g.spawnTimer = 99;
  g.sap = 2;
  const m = L.spawnSpore(g, L.KIND_MOTH, 0, 0); m.x = 300; m.vx = 0;
  L.plant(g, 300, m.y);
  for (let i = 0; i < 20; i++) L.step(g, 1 / 60);
  assert.equal(m.active, false);
  assert.equal(g.sap, L.MAX_SAP);
});

test('long autoplay run stays within pools and ends', () => {
  const g = L.createGame(9);
  let frames = 0;
  while (g.state !== 'over' && frames < 60 * 60 * 20) {
    L.clearEvents(g);
    L.step(g, 1 / 60);
    if (frames % 50 === 0) {
      for (const s of g.spores) if (s.active && s.kind !== L.KIND_MOTH && s.y > 400) { L.plant(g, s.x, s.y + 20); break; }
    }
    frames++;
  }
  assert.equal(g.state, 'over');
  assert.ok(g.wave >= 2, 'wave ' + g.wave);
  console.log('   autoplay reached wave', g.wave, 'score', g.score);
});

console.log(`${passed} tests passed`);
