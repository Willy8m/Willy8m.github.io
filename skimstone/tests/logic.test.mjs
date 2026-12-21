// Run with: node tests/logic.test.mjs
import assert from 'node:assert/strict';
import * as L from '../js/logic.js';

let n = 0;
function test(name, fn) { fn(); n++; console.log('ok -', name); }

test('rng is deterministic', () => {
  const a = L.makeRng(42), b = L.makeRng(42);
  for (let i = 0; i < 10; i++) assert.equal(a(), b());
});

test('courses are deterministic and sorted', () => {
  const c1 = L.generateCourse(7, 2), c2 = L.generateCourse(7, 2);
  assert.deepEqual(c1, c2);
  for (let i = 1; i < c1.items.length; i++) assert.ok(c1.items[i].x >= c1.items[i - 1].x);
  assert.ok(c1.items.length > 20);
  assert.ok(c1.items[0].x >= 16, 'no obstacle right at the shore');
});

test('first stone has no wind, later stones do', () => {
  assert.equal(L.generateCourse(3, 0).wind, 0);
  assert.notEqual(L.generateCourse(3, 3).wind, 0);
});

test('power meter ping-pongs within 0..1', () => {
  assert.equal(L.powerFromHold(0), 0);
  assert.ok(Math.abs(L.powerFromHold(L.POWER_PERIOD / 2) - 1) < 1e-9);
  for (let t = 0; t < 5; t += 0.037) { const p = L.powerFromHold(t); assert.ok(p >= 0 && p <= 1); }
});

test('tap grading windows', () => {
  assert.equal(L.gradeTap(0.02), L.GRADE_PERFECT);
  assert.equal(L.gradeTap(0.12), L.GRADE_GOOD);
  assert.equal(L.gradeTap(0.5), L.GRADE_MISS);
  assert.equal(L.gradeTap(-0.1), L.GRADE_MISS);
});

test('waves stay bounded', () => {
  const c = L.generateCourse(1, 4);
  for (let x = 0; x < 600; x += 3.3) assert.ok(Math.abs(L.waveHeight(c, x, x * 0.1)) <= 0.46);
});

test('time to contact matches a free fall', () => {
  const s = L.createStone(); s.y = 4.9 + L.STONE_R; s.vy = 0;
  assert.ok(Math.abs(L.timeToContact(s, 0) - 1) < 1e-9);
});

test('a perfect skip keeps more speed than a miss', () => {
  const flat = { items: [], wind: 0, waveAmp: 0, p1: 0, p2: 0 };
  const mk = (tapBefore) => {
    const s = L.createStone(); L.launch(s, 1);
    let grade = -1;
    while (s.flying && grade < 0) {
      if (tapBefore >= 0 && s.vy < 0 && s.lastTap < 0 && L.timeToContact(s, 0) <= tapBefore) L.tap(s);
      L.step(s, flat, 1 / 240, (type, x, y, v) => { if (type === 'skip') grade = v; });
    }
    return { s, grade };
  };
  const p = mk(0.02), m = mk(-1);
  assert.equal(p.grade, L.GRADE_PERFECT);
  assert.equal(m.grade, L.GRADE_MISS);
  assert.ok(p.s.vx > m.s.vx && p.s.vy > m.s.vy);
  assert.equal(p.s.combo, 1);
});

test('rocks stop the stone, logs bounce it, fireflies are collected once', () => {
  const rockC = { items: [{ type: 'rock', x: 3, w: 1, h: 5, taken: false }], wind: 0, waveAmp: 0, p1: 0, p2: 0 };
  const s = L.createStone(); L.launch(s, 0.5);
  const ev = [];
  while (s.flying) L.step(s, rockC, 1 / 120, (t) => ev.push(t));
  assert.equal(s.endReason, 'rock'); assert.ok(ev.includes('rock'));

  const s2 = L.createStone(); L.launch(s2, 0.5);
  // where would it land? put a log there
  const flat = { items: [], wind: 0, waveAmp: 0, p1: 0, p2: 0 };
  const probe = L.createStone(); L.launch(probe, 0.5);
  while (probe.skips === 0 && probe.flying) L.step(probe, flat, 1 / 120, null);
  const logC = { items: [{ type: 'log', x: probe.x, w: 2, h: 0.12, taken: false }], wind: 0, waveAmp: 0, p1: 0, p2: 0 };
  let sawLog = false;
  while (s2.skips === 0 && s2.flying) L.step(s2, logC, 1 / 120, (t) => { if (t === 'log') sawLog = true; });
  assert.ok(sawLog); assert.ok(s2.vy >= 4.2); assert.equal(s2.bonus, 15);

  const flyC = { items: [{ type: 'fly', x: 1, w: 0, h: 1.8, taken: false }], wind: 0, waveAmp: 0, p1: 0, p2: 0 };
  const s3 = L.createStone(); L.launch(s3, 0.5);
  while (s3.flying) L.step(s3, flyC, 1 / 120, null);
  assert.equal(s3.flies, 1); assert.ok(flyC.items[0].taken);
});

test('pads catch the stone', () => {
  const flat = { items: [], wind: 0, waveAmp: 0, p1: 0, p2: 0 };
  const probe = L.createStone(); L.launch(probe, 0.3);
  while (probe.skips === 0 && probe.flying) L.step(probe, flat, 1 / 120, null);
  const padC = { items: [{ type: 'pad', x: probe.x, w: 2, h: 0, taken: false }], wind: 0, waveAmp: 0, p1: 0, p2: 0 };
  const s = L.createStone(); L.launch(s, 0.3);
  while (s.flying) L.step(s, padC, 1 / 120, null);
  assert.equal(s.endReason, 'pad');
});

test('every throw ends, and good timing beats no timing on average', () => {
  let good = 0, none = 0;
  for (let seed = 1; seed <= 30; seed++) {
    for (let si = 0; si < L.STONES_PER_GAME; si++) {
      const a = L.simulate(L.generateCourse(seed, si), 1, 0.03);
      const b = L.simulate(L.generateCourse(seed, si), 1, -1);
      assert.ok(!a.flying && !b.flying, 'throw ended');
      good += L.throwScore(a); none += L.throwScore(b);
    }
  }
  assert.ok(good > none * 2, `skill matters (${good} vs ${none})`);
});

console.log(`\n${n} tests passed`);
