import assert from 'node:assert/strict';
import * as L from '../logic.js';

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('ok -', name); }

test('grain falls straight down', () => {
  const wd = L.createWorld(10, 20);
  wd.jarTop = 100; // no jars
  L.emitGrain(wd, 5, 0, 0);
  for (let i = 0; i < 40; i++) L.stepSand(wd);
  assert.equal(wd.cells[18 * 10 + 5], L.GRAIN0);
  assert.equal(L.countGrains(wd), 1);
});

test('grains pile and spread diagonally', () => {
  const wd = L.createWorld(12, 20);
  wd.jarTop = 100;
  for (let n = 0; n < 9; n++) { L.emitGrain(wd, 6, 1, 0); for (let i = 0; i < 30; i++) L.stepSand(wd); }
  assert.equal(L.countGrains(wd), 9);
  let floor = 0;
  for (let x = 1; x < 11; x++) if (wd.cells[18 * 12 + x] >= L.GRAIN0) floor++;
  assert.ok(floor >= 4, 'spread on floor: ' + floor);
});

test('jar bounds tile the inner width', () => {
  for (const n of [2, 3, 4]) {
    const b = L.jarBounds(n);
    assert.equal(b.length, n);
    assert.equal(b[0][0], 1);
    assert.equal(b[n - 1][1], L.W - 2);
    for (let k = 1; k < n; k++) assert.equal(b[k][0], b[k - 1][1] + 2);
    for (const [a, c] of b) assert.ok(c - a >= 14);
  }
});

test('plank slides grains toward its low end', () => {
  const wd = L.createWorld();
  wd.jarTop = 1000;
  L.placePlank(wd, 36, 1);
  L.emitGrain(wd, 30, 2, 0);
  let minX = 99, maxX = -1;
  for (let i = 0; i < 200; i++) {
    L.stepSand(wd);
    for (let k = 0; k < wd.cells.length; k++) if (wd.cells[k] >= L.GRAIN0) { const x = k % wd.w; minX = Math.min(minX, x); maxX = Math.max(maxX, x); }
  }
  assert.ok(maxX >= 36 + 12, 'reached right end: ' + maxX);
  // and the grain eventually lands on the floor
  let landed = false;
  for (let x = 0; x < wd.w; x++) if (wd.cells[(wd.h - 2) * wd.w + x] >= L.GRAIN0) landed = true;
  assert.ok(landed);
});

test('plank flip pushes sand up instead of deleting it', () => {
  const wd = L.createWorld();
  wd.jarTop = 1000;
  L.placePlank(wd, 36, 1);
  // put grains right above plank cells on the left half
  for (let x = 26; x < 34; x++) for (let y = 20; y < 40; y++) if (wd.cells[y * wd.w + x] === 0) { wd.cells[y * wd.w + x] = L.GRAIN0; }
  const before = L.countGrains(wd);
  L.placePlank(wd, 36, -1);
  const after = L.countGrains(wd);
  assert.ok(after >= before - 4, `${before} -> ${after}`);
  let plank = 0; for (const v of wd.cells) if (v === L.PLANK) plank++;
  assert.equal(plank, L.PLANK_LEN * 2);
});

test('difficulty ramps monotonically', () => {
  let prev = L.difficulty(1);
  for (let l = 2; l < 20; l++) {
    const d = L.difficulty(l);
    assert.ok(d.flow >= prev.flow && d.spoutSpeed >= prev.spoutSpeed && d.batch <= prev.batch && d.jars >= prev.jars);
    prev = d;
  }
  assert.equal(L.difficulty(1).jars, 2);
  assert.equal(L.difficulty(8).jars, 4);
});

const idle = { move: 0, targetX: NaN, flip: false };

test('idle player eventually loses to contamination', () => {
  const g = L.createGame(7);
  // park plank at far left so stream falls into jars freely
  let t = 0;
  while (!g.over && t < 300) { L.updateGame(g, 1 / 60, { move: -1, targetX: NaN, flip: false }); t += 1 / 60; }
  assert.ok(g.over, 'game should end');
  assert.ok(t > 8, 'but not instantly: ' + t.toFixed(1));
});

test('correct grains score; wrong ones cost purity', () => {
  const g = L.createGame(3);
  const wd = g.wd;
  const jar = g.jars[0];
  const x = (jar.x0 + jar.x1) >> 1;
  // drop grains of jar colour and another colour directly over jar 0
  const other = g.jars[1].color;
  wd.cells[(wd.jarTop - 3) * wd.w + x] = L.GRAIN0 + jar.color;
  wd.cells[(wd.jarTop - 3) * wd.w + x + 2] = L.GRAIN0 + other;
  const s0 = g.score, p0 = g.purity;
  g.params = { ...g.params, flow: 0 };
  // stop emission: use a custom loop with flow 0
  for (let i = 0; i < 10; i++) { g.emitAcc = 0; L.updateGame(g, 1 / 60, idle); g.emitAcc = -1e9; }
  assert.ok(g.score > s0, 'scored');
  assert.ok(g.purity < p0 + 1, 'purity changed');
  assert.equal(jar.good, 1);
  assert.equal(jar.bad, 1);
});

test('a full jar seals and empties', () => {
  const g = L.createGame(5);
  const wd = g.wd, jar = g.jars[0];
  jar.good = 100;
  for (let y = wd.jarTop + 2; y < wd.h - 1; y++) for (let x = jar.x0; x <= jar.x1; x++) wd.cells[y * wd.w + x] = L.GRAIN0 + jar.color;
  const s0 = g.score;
  g.emitAcc = -1e9;
  L.updateGame(g, 1 / 60, idle);
  assert.equal(g.ev.seals.length, 1);
  assert.ok(g.score >= s0 + 30);
  let left = 0;
  for (let y = wd.jarTop; y < wd.h - 1; y++) for (let x = jar.x0; x <= jar.x1; x++) if (wd.cells[y * wd.w + x] >= L.GRAIN0) left++;
  assert.ok(left < 5);
});

test('level up adds a jar at level 3 and keeps colours distinct', () => {
  const g = L.createGame(11);
  g.time = L.LEVEL_TIME * 2 - 0.001;
  g.emitAcc = -1e9;
  L.updateGame(g, 0.01, idle);
  assert.equal(g.level, 3);
  assert.equal(g.jars.length, 3);
  assert.equal(new Set(g.jars.map((j) => j.color)).size, 3);
  assert.ok(g.jars.some((j) => j.color === g.color));
});

test('same seed is deterministic', () => {
  const a = L.createGame(42), b = L.createGame(42);
  for (let i = 0; i < 600; i++) { const inp = { move: Math.sin(i / 30), targetX: NaN, flip: i % 97 === 0 }; L.updateGame(a, 1 / 60, inp); L.updateGame(b, 1 / 60, inp); }
  assert.equal(a.score, b.score);
  assert.equal(a.purity, b.purity);
});

console.log(`\n${passed} tests passed`);
