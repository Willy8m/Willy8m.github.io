// Run: node tests/game.test.mjs
import assert from 'node:assert/strict';
import {
  W, H, SHEEP_R, PEN_W, PEN_H, CFG, createGame, startLevel, step, levelSpec, freeCount,
  pushOutOfPen, inRect, penSlot, mulberry32, nextLevel,
} from '../js/game.js';

const idle = { kx: 0, ky: 0, hasTarget: false, tx: 0, ty: 0, bark: false };
let passed = 0;
function test(name, fn) { fn(); passed++; console.log('ok -', name); }

test('rng is deterministic', () => {
  const a = mulberry32(7), b = mulberry32(7);
  for (let i = 0; i < 5; i++) assert.equal(a(), b());
});

test('level spec ramps up', () => {
  assert.equal(levelSpec(1).colors, 1);
  assert.equal(levelSpec(2).colors, 2);
  assert.equal(levelSpec(6).colors, 4);
  assert.ok(levelSpec(5).sheep > levelSpec(1).sheep);
  assert.ok(levelSpec(30).sheep <= 24);
  assert.equal(levelSpec(2).wolves, false);
  assert.equal(levelSpec(3).wolves, true);
  for (let l = 1; l < 20; l++) assert.ok(levelSpec(l).time > 20);
});

test('level setup: pens, sheep counts and spawn area', () => {
  for (let l = 1; l <= 8; l++) {
    const s = createGame(l * 99);
    startLevel(s, l);
    const spec = levelSpec(l);
    assert.equal(s.pens.length, spec.colors);
    assert.equal(s.sheep.length, spec.sheep);
    const total = s.pens.reduce((n, p) => n + p.need, 0);
    assert.equal(total, spec.sheep);
    for (const sh of s.sheep) {
      for (const p of s.pens) assert.ok(!inRect(sh.x, sh.y, p), 'sheep spawned inside a pen');
      assert.ok(sh.x > 0 && sh.x < W && sh.y > 0 && sh.y < H);
    }
    // pens are distinct slots
    const keys = new Set(s.pens.map(p => p.x + ',' + p.y));
    assert.equal(keys.size, s.pens.length);
  }
});

test('same seed + inputs => same simulation', () => {
  const a = createGame(42), b = createGame(42);
  for (let i = 0; i < 300; i++) {
    const inp = { ...idle, kx: Math.sin(i / 20), ky: Math.cos(i / 30), bark: i % 90 === 0 };
    step(a, 1 / 60, inp); step(b, 1 / 60, inp);
  }
  assert.deepEqual(a.sheep.map(s => [s.x, s.y]), b.sheep.map(s => [s.x, s.y]));
});

test('sheep flee the dog', () => {
  const s = createGame(1);
  const sh = s.sheep[0];
  for (const o of s.sheep) if (o !== sh) o.state = 2; // isolate
  sh.x = 240; sh.y = 360; sh.vx = sh.vy = 0;
  s.dog.x = 240; s.dog.y = 420;
  for (let i = 0; i < 20; i++) step(s, 1 / 60, idle);
  assert.ok(sh.y < 355, 'sheep should move away (up) from the dog, y=' + sh.y);
});

test('sheep stay inside the field', () => {
  const s = createGame(5);
  startLevel(s, 6);
  for (let i = 0; i < 1200; i++) step(s, 1 / 60, { ...idle, kx: Math.sin(i / 40), ky: Math.cos(i / 25), bark: i % 100 === 0 });
  for (const sh of s.sheep) if (sh.state === 0) {
    assert.ok(sh.x >= SHEEP_R - 0.01 && sh.x <= W - SHEEP_R + 0.01);
    assert.ok(sh.y >= SHEEP_R - 0.01 && sh.y <= H - SHEEP_R + 0.01);
  }
});

test('matching pen captures and scores with combo', () => {
  const s = createGame(3);
  startLevel(s, 1);
  const p = s.pens[0];
  const [a, b] = s.sheep;
  a.x = p.x + p.w / 2; a.y = p.y + p.h / 2;
  step(s, 1 / 60, idle);
  assert.equal(a.state, 1);
  assert.equal(s.score, 100);
  assert.equal(p.count, 1);
  b.x = p.x + p.w / 2; b.y = p.y + p.h / 2;
  step(s, 1 / 60, idle);
  assert.equal(b.state, 1);
  assert.equal(s.combo, 2);
  assert.equal(s.score, 300);
});

test('wrong pen pushes the sheep out through an open side', () => {
  const p = { x: 0, y: 0, w: PEN_W, h: PEN_H };
  const o = { x: 60, y: PEN_H - 3, vx: 0, vy: -50 };
  assert.equal(pushOutOfPen(o, p, SHEEP_R), 1);
  assert.equal(o.y, PEN_H + SHEEP_R);
  assert.ok(o.vy > 0);
  const far = { x: 300, y: 300, vx: 0, vy: 0 };
  assert.equal(pushOutOfPen(far, p, SHEEP_R), 0);
  // a pen on the right edge never pushes through the wall side
  const pr = { x: W - PEN_W, y: 0, w: PEN_W, h: PEN_H };
  const o2 = { x: W - 13, y: 50, vx: 0, vy: 0 };
  pushOutOfPen(o2, pr, SHEEP_R);
  assert.ok(o2.x < W - PEN_W || o2.y > PEN_H, 'should exit via open side');
});

test('wrong pen in-sim rejects', () => {
  const s = createGame(11);
  startLevel(s, 2);
  const sh = s.sheep.find(x => x.color === 0);
  const wrong = s.pens.find(p => p.color !== 0);
  sh.x = wrong.x + wrong.w / 2; sh.y = wrong.y === 0 ? wrong.h - 2 : wrong.y + 2;
  step(s, 1 / 60, idle);
  assert.equal(sh.state, 0);
  assert.ok(!inRect(sh.x, sh.y, wrong));
  assert.ok(s.events.some(e => e.type === 'reject'));
});

test('clearing the level awards a time bonus', () => {
  const s = createGame(8);
  for (const sh of s.sheep) { const p = s.pens[sh.color]; sh.x = p.x + 40; sh.y = p.y + 40; }
  step(s, 1 / 60, idle);
  assert.equal(s.status, 'cleared');
  assert.ok(s.lastBonus >= 250);
  nextLevel(s);
  assert.equal(s.level, 2);
  assert.equal(s.status, 'playing');
});

test('time out ends the game', () => {
  const s = createGame(9);
  s.timeLeft = 0.01;
  step(s, 1 / 60, idle);
  assert.equal(s.status, 'over');
});

test('wolf catches an undefended sheep and costs time; dog scares wolf', () => {
  const s = createGame(4);
  startLevel(s, 3);
  s.wolfTimer = 0;
  s.dog.x = 240; s.dog.y = 30;
  const t0 = s.timeLeft;
  let caught = false;
  for (let i = 0; i < 60 * 20 && !caught; i++) {
    step(s, 1 / 60, { ...idle, hasTarget: true, tx: 240, ty: 30 });
    caught = s.sheep.some(x => x.state === 2);
  }
  assert.ok(caught, 'wolf should eventually catch a sheep');
  assert.ok(s.timeLeft < t0 - CFG.lostPenalty + 0.01);
  // scare
  const s2 = createGame(4);
  startLevel(s2, 3);
  s2.wolfTimer = 0;
  step(s2, 1 / 60, idle);
  s2.wolf.x = 200; s2.wolf.y = 300; s2.dog.x = 230; s2.dog.y = 300;
  step(s2, 1 / 60, idle);
  assert.equal(s2.wolf.mode, 1);
});

test('bark has a cooldown', () => {
  const s = createGame(2);
  step(s, 1 / 60, { ...idle, bark: true });
  assert.ok(s.events.some(e => e.type === 'bark'));
  s.events.length = 0;
  step(s, 1 / 60, { ...idle, bark: true });
  assert.ok(!s.events.some(e => e.type === 'bark'));
});

test('a simple herding bot can clear level 1', () => {
  const s = createGame(123);
  const p = s.pens[0];
  const gx = p.x + p.w / 2, gy = p.y + p.h / 2;
  let frames = 0;
  while (s.status === 'playing' && frames < 60 * 60) {
    // target the free sheep farthest from the pen; stand behind it
    let far = null, fd = -1;
    for (const sh of s.sheep) if (sh.state === 0) {
      const q = Math.hypot(sh.x - gx, sh.y - gy);
      if (q > fd) { fd = q; far = sh; }
    }
    const dx = far.x - gx, dy = far.y - gy, m = Math.hypot(dx, dy) || 1;
    step(s, 1 / 60, { ...idle, hasTarget: true, tx: far.x + dx / m * 45, ty: far.y + dy / m * 45 });
    s.events.length = 0;
    frames++;
  }
  assert.equal(s.status, 'cleared', 'bot failed; free=' + freeCount(s));
  console.log('   bot cleared level 1 in', (frames / 60).toFixed(1), 's of', s.timeMax);
});

test('pen slots stay inside their pen', () => {
  const p = { x: 0, y: H - PEN_H, w: PEN_W, h: PEN_H };
  for (let i = 0; i < 12; i++) { const q = penSlot(p, i); assert.ok(inRect(q.x, q.y, p)); }
});

console.log(`\n${passed} tests passed`);
