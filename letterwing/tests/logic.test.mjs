// Run: node tests/logic.test.mjs
import assert from 'node:assert/strict';
import * as L from '../js/logic.js';

let n = 0;
const test = (name, fn) => { fn(); n++; console.log('ok -', name); };

test('generation is deterministic per seed', () => {
  const a = L.createWorld(42), b = L.createWorld(42);
  L.extend(a, 2000); L.extend(b, 2000);
  assert.deepEqual(a.buildings, b.buildings);
  assert.deepEqual(a.letters, b.letters);
  const c = L.createWorld(7); L.extend(c, 2000);
  assert.notDeepEqual(a.buildings, c.buildings);
});

test('buildings are contiguous or separated by canals, sorted', () => {
  const w = L.createWorld(3); L.extend(w, 5000);
  for (let i = 1; i < w.buildings.length; i++) assert.ok(w.buildings[i].x0 >= w.buildings[i - 1].x1 - 1e-9);
  assert.ok(w.nextX >= 5000);
});

test('an updraft is never too far away', () => {
  for (let seed = 1; seed < 20; seed++) {
    const w = L.createWorld(seed); L.extend(w, 6000);
    let lastX = -40;
    for (const b of w.buildings) if (b.cw) { assert.ok(b.cx - lastX < 160, `gap ${b.cx - lastX} seed ${seed}`); lastX = b.cx; }
  }
});

test('roofAt and draftAt', () => {
  const w = L.createWorld(1);
  const b = w.buildings[2];
  assert.equal(L.roofAt(w, (b.x0 + b.x1) / 2 + (Math.abs((b.x0 + b.x1) / 2 - b.cx) < 3 ? 4 : 0)), b.h);
  assert.equal(L.roofAt(w, b.cx), b.h + 4);
  assert.equal(L.roofAt(w, 99999), L.WORLD.canal);
  assert.ok(L.draftAt(w, b.cx, b.h + 20) > 20);
  assert.equal(L.draftAt(w, b.cx, b.top + 1), 0);
  assert.equal(L.draftAt(w, w.buildings[0].x0 + 5, 30), 0);
});

test('gliding loses height, pulling up trades speed for height, then stalls', () => {
  const w = { buildings: [], crows: [], letters: [] };
  const p = L.createPlane(); p.y = 60;
  for (let i = 0; i < 120; i++) L.stepPlane(p, w, false, 1 / 60, 0);
  assert.ok(p.y < 60, 'glide sinks');
  const v0 = p.speed;
  let stalled = false;
  for (let i = 0; i < 240 && !stalled; i++) stalled = !!(L.stepPlane(p, w, true, 1 / 60, 0) & L.EV_STALL);
  assert.ok(stalled, 'eventually stalls');
  assert.ok(p.speed < v0);
  assert.ok(p.x > 0, 'always moves forward');
});

test('updraft lifts the plane', () => {
  const w = L.createWorld(1);
  const b = w.buildings[2];
  const p = L.createPlane(); p.x = b.cx - 2; p.y = b.h + 15;
  const y0 = p.y;
  for (let i = 0; i < 10; i++) L.stepPlane(p, w, false, 1 / 60, 0);
  assert.ok(p.y > y0);
});

test('hitting a roof crashes', () => {
  const w = { buildings: [{ x0: -10, x1: 100, h: 30, cx: 0, cw: 0, lift: 0, top: 0 }], crows: [], letters: [] };
  const p = L.createPlane(); p.y = 31;
  let ev = 0;
  for (let i = 0; i < 120 && p.alive; i++) ev |= L.stepPlane(p, w, false, 1 / 60, 0);
  assert.ok(ev & L.EV_CRASH); assert.equal(p.alive, false);
  assert.equal(L.stepPlane(p, w, false, 1 / 60, 0), 0, 'dead planes do nothing');
});

test('crows crash, letters are collected once', () => {
  const w = { buildings: [], crows: [], letters: [{ x: 2, y: 34, taken: false }] };
  const p = L.createPlane(); const out = { letters: 0 };
  const ev = L.stepPlane(p, w, false, 0.05, 0, out);
  assert.ok(ev & L.EV_LETTER); assert.equal(out.letters, 1); assert.ok(w.letters[0].taken);
  assert.equal(L.stepPlane(p, w, false, 0.01, 0, out) & L.EV_LETTER, 0);
  w.crows.push({ x: p.x + 1, y0: p.y, amp: 0, freq: 1, phase: 0 });
  const ev2 = L.stepPlane(p, w, false, 0.01, 0, out);
  assert.ok(ev2 & L.EV_CROW && ev2 & L.EV_CRASH);
});

test('chain scoring', () => {
  const s = L.createScore();
  assert.equal(L.addLetter(s), 25);
  assert.equal(L.addLetter(s), 50);
  for (let i = 0; i < 10; i++) L.addLetter(s);
  assert.equal(L.addLetter(s), 200, 'multiplier caps at 8');
  L.tickScore(s, L.CHAIN_WINDOW + 0.1, 100);
  assert.equal(s.chain, 0);
  assert.equal(L.addLetter(s), 25);
  assert.equal(s.dist, 50);
  assert.equal(L.total(s), s.dist + s.bonus);
  assert.equal(s.best, 13);
});

test('prune drops old things', () => {
  const w = L.createWorld(9); L.extend(w, 3000);
  const before = w.buildings.length;
  L.prune(w, 1500);
  assert.ok(w.buildings.length < before);
  assert.ok(w.buildings[0].x1 >= 1500);
  assert.ok(w.letters.every(l => l.x + 5 >= 1500));
});

test('difficulty ramps from 0 to 1', () => {
  assert.equal(L.difficulty(-5), 0); assert.equal(L.difficulty(1600), 0.5); assert.equal(L.difficulty(1e6), 1);
});

console.log(`\n${n} tests passed`);
