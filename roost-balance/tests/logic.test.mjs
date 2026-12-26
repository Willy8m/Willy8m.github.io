// Run: node tests/logic.test.mjs
import assert from 'node:assert/strict';
import { resolvePerch, birdRadius, KNOT, createGame, step, drop, setAim, moment, equilibrium, CONFIG, KINDS, EV, clearEvents, rand, pickKind, waitTime, spawnGap } from '../logic.js';

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('ok -', name); }
function run(s, secs, dt = 1 / 60) { for (let t = 0; t < secs; t += dt) { step(s, dt); clearEvents(s); } }
function waitSpawn(s) { let n = 0; while (!s.pending.active && n++ < 1000) { step(s, 1 / 60); clearEvents(s); } assert.ok(s.pending.active); }

test('rng is deterministic', () => {
  const a = { seed: 42 }, b = { seed: 42 };
  for (let i = 0; i < 10; i++) { const x = rand(a); assert.equal(x, rand(b)); assert.ok(x >= 0 && x < 1); }
});

test('empty branch stays level', () => {
  const s = createGame(1);
  for (let i = 0; i < 20; i++) { step(s, 1 / 60); }
  assert.equal(s.angle, 0);
});

test('a bird spawns and auto-drops at aim', () => {
  const s = createGame(3);
  waitSpawn(s);
  setAim(s, 0.1);
  run(s, waitTime(1) + 0.1);
  assert.equal(s.landed, 1);
  assert.ok(s.score > 0);
});

test('aim is clamped', () => {
  const s = createGame(1);
  setAim(s, 5); assert.equal(s.aimX, CONFIG.AIM_LIMIT);
  setAim(s, -5); assert.equal(s.aimX, -CONFIG.AIM_LIMIT);
});

test('off-center bird tilts the branch toward it and settles near equilibrium', () => {
  const s = createGame(5);
  waitSpawn(s); s.pending.kind = 0; setAim(s, 0.4); drop(s);
  s.birds.forEach(b => (b.stay = 99));
  s.spawnTimer = 999;
  run(s, 6);
  assert.ok(s.angle > 0, 'right side down');
  assert.ok(Math.abs(s.angle - equilibrium(moment(s))) < 0.03, `angle ${s.angle}`);
});

test('balanced pair keeps level and earns calm bonus', () => {
  const s = createGame(7);
  waitSpawn(s); s.pending.kind = 1; setAim(s, 0.5); drop(s);
  waitSpawn(s); s.pending.kind = 1; setAim(s, -0.5);
  const before = s.score; drop(s);
  assert.ok(s.score > before + 10, 'nice-placement bonus');
  s.birds.forEach(b => (b.stay = 99));
  s.spawnTimer = 999;
  const sc = s.score;
  run(s, 3.5);
  assert.ok(Math.abs(s.angle) < 0.05);
  assert.ok(s.score >= sc + 4, 'calm bonus accrues');
});

test('a heavy bird at the tip slides off and costs a life', () => {
  const s = createGame(9);
  waitSpawn(s); s.pending.kind = 2; setAim(s, 0.9); drop(s);
  s.birds.forEach(b => (b.stay = 99));
  s.spawnTimer = 999;
  let fell = false;
  for (let i = 0; i < 600 && !fell; i++) {
    step(s, 1 / 60);
    for (let e = 0; e < s.ev.n; e++) if (s.ev.type[e] === EV.FALL) fell = true;
    clearEvents(s);
  }
  assert.ok(fell);
  assert.equal(s.lives, CONFIG.LIVES - 1);
});

test('massive imbalance snaps the branch', () => {
  const s = createGame(11);
  for (let i = 0; i < 4; i++) { s.birds[i].active = true; s.birds[i].x = 0.7; s.birds[i].w = 2.3; s.birds[i].stay = 99; s.birds[i].kind = 4; }
  s.count = 4; s.spawnTimer = 999;
  run(s, 3);
  assert.ok(s.over);
});

test('losing all lives ends the game', () => {
  const s = createGame(2);
  s.lives = 1;
  s.birds[0].active = true; s.birds[0].x = 0.99; s.birds[0].w = 1; s.birds[0].stay = 99; s.count = 1; s.angle = 0.3;
  s.spawnTimer = 999;
  run(s, 2);
  assert.ok(s.over);
  assert.equal(s.reason, 'fell');
});

test('birds leave after their stay', () => {
  const s = createGame(4);
  waitSpawn(s); s.pending.kind = 0; setAim(s, 0); drop(s);
  s.spawnTimer = 999;
  run(s, 12);
  assert.equal(s.count, 0);
});

test('level rises with landings and unlocks kinds', () => {
  const s = createGame(8);
  for (let i = 0; i < CONFIG.LEVEL_EVERY * 3; i++) {
    waitSpawn(s); setAim(s, 0); s.pending.kind = 0; drop(s);
    s.birds.forEach(b => b.active && (b.stay = 0.01));
  }
  assert.equal(s.level, 4);
  const seen = new Set();
  for (let i = 0; i < 400; i++) seen.add(pickKind(s));
  assert.ok(seen.has(4), 'owl unlocked at level 4');
  const t = createGame(8); const seen1 = new Set();
  for (let i = 0; i < 400; i++) seen1.add(pickKind(t));
  assert.ok(!seen1.has(2) && !seen1.has(4));
});

test('timers tighten with level', () => {
  assert.ok(waitTime(6) < waitTime(1));
  assert.ok(spawnGap(6) < spawnGap(1));
  assert.ok(waitTime(50) >= 1.5 && spawnGap(50) >= 0.35);
});

test('gusts only from level 3 and push the branch', () => {
  const s = createGame(13);
  s.level = 3; s.spawnTimer = 999; s.gust.timer = 0.01;
  let max = 0;
  for (let i = 0; i < 360; i++) { step(s, 1 / 60); clearEvents(s); max = Math.max(max, Math.abs(s.angle)); }
  assert.ok(max > 0.05, 'wind tilted the branch');
});

test('simple centering bot survives a while (playable difficulty)', () => {
  const s = createGame(21);
  let t = 0;
  while (!s.over && t < 90) {
    if (s.pending.active) {
      const w = KINDS[s.pending.kind].w;
      setAim(s, Math.max(-0.9, Math.min(0.9, -moment(s) / w)));
      drop(s);
    }
    step(s, 1 / 60); clearEvents(s); t += 1 / 60;
  }
  assert.ok(t > 60, `bot survived ${t.toFixed(1)}s`);
});

test('birds never overlap and avoid the knot', () => {
  const s = createGame(31);
  for (let i = 0; i < 6; i++) { waitSpawn(s); s.pending.kind = 1; setAim(s, 0); drop(s); }
  const xs = s.birds.filter(b => b.active).map(b => b.x).sort((a, b) => a - b);
  assert.equal(xs.length, 6);
  for (const x of xs) assert.ok(Math.abs(x) >= KNOT);
  for (let i = 1; i < xs.length; i++) assert.ok(xs[i] - xs[i - 1] >= 2 * birdRadius(1) - 1e-9);
});

test('an idle player eventually loses', () => {
  const s = createGame(17);
  let t = 0;
  while (!s.over && t < 600) { step(s, 1 / 60); clearEvents(s); t += 1 / 60; }
  assert.ok(s.over, 'idle play should not last forever');
  console.log('   idle survived', t.toFixed(1), 's, score', s.score);
});

console.log(`\n${passed} tests passed`);
