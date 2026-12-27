// Run with: node tests/logic.test.mjs
import assert from 'node:assert/strict';
import {
  mulberry32, levelParams, arenaSize, createRun, createLevel, createEvents, resetEvents,
  maxRadius, canStart, startBubble, releaseBubble, step, advanceRun, bubblePoints, MIN_R, BIG_PCT, MAX_LIVES,
} from '../logic.js';

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok  ', name); }
  catch (e) { console.error('FAIL', name); throw e; }
}

test('rng is deterministic and in [0,1)', () => {
  const a = mulberry32(42), b = mulberry32(42);
  for (let i = 0; i < 100; i++) { const x = a(); assert.equal(x, b()); assert.ok(x >= 0 && x < 1); }
});

test('difficulty rises and caps', () => {
  const p1 = levelParams(1), p5 = levelParams(5), p99 = levelParams(99);
  assert.ok(p5.burrs > p1.burrs && p5.speed > p1.speed && p5.target > p1.target);
  assert.equal(p99.burrs, 9); assert.equal(p99.speed, 400); assert.equal(p99.target, 0.68);
});

test('arena shape follows aspect', () => {
  assert.deepEqual(arenaSize(16 / 9), { w: 1200, h: 800 });
  assert.deepEqual(arenaSize(9 / 19), { w: 800, h: 1200 });
  assert.deepEqual(arenaSize(1), { w: 980, h: 980 });
});

test('level spawns spaced burrs inside the jar, deterministically', () => {
  const run = createRun(); run.level = 6;
  const s = createLevel(run, 1200, 800, 7), t = createLevel(run, 1200, 800, 7);
  assert.equal(s.burrs.length, levelParams(6).burrs);
  for (const b of s.burrs) {
    assert.ok(b.x >= b.r && b.x <= 1200 - b.r && b.y >= b.r && b.y <= 800 - b.r);
    assert.ok(Math.abs(b.vx) > 1 && Math.abs(b.vy) > 1, 'never axis-aligned');
  }
  assert.deepEqual(s.burrs.map(b => b.x), t.burrs.map(b => b.x));
});

function emptyLevel() {
  const s = createLevel(createRun(), 1000, 1000, 1);
  s.burrs.length = 0;
  return s;
}

test('maxRadius respects walls and bubbles', () => {
  const s = emptyLevel();
  assert.equal(maxRadius(s, 100, 500), 100);
  s.bubbles.push({ x: 500, y: 500, r: 100 });
  assert.equal(maxRadius(s, 500, 300), 100);
  assert.ok(!canStart(s, 500, 500), 'cannot start inside a bubble');
  assert.ok(!canStart(s, 3, 500), 'cannot start in a wall');
  assert.ok(canStart(s, 800, 800));
});

test('bubble grows until it touches a wall, then settles and scores', () => {
  const s = emptyLevel(), ev = createEvents();
  assert.ok(startBubble(s, 200, 500));
  let settled = null;
  for (let i = 0; i < 600 && !settled; i++) { resetEvents(ev); step(s, 1 / 60, ev); settled = ev.frozen; }
  assert.ok(settled, 'bubble settled');
  assert.ok(Math.abs(settled.r - 200) < 1e-9);
  assert.ok(Math.abs(s.covered - Math.PI * 200 * 200 / 1e6) < 1e-9);
  assert.equal(s.run.score, ev.points);
  assert.ok(ev.big, '12.5% of the jar is huge');
});

test('releasing early keeps a smaller bubble; tiny ones fizzle', () => {
  const s = emptyLevel(), ev = createEvents();
  startBubble(s, 500, 500);
  step(s, 1 / 60, resetEvents(ev));
  releaseBubble(s, resetEvents(ev));
  assert.ok(ev.fizzled); assert.equal(s.bubbles.length, 0);
  startBubble(s, 500, 500);
  for (let i = 0; i < 30; i++) step(s, 1 / 60, resetEvents(ev));
  const b = releaseBubble(s, resetEvents(ev));
  assert.ok(b && b.r > MIN_R && b.r < 500);
});

test('a burr touching a growing bubble pops it and costs a life', () => {
  const s = emptyLevel(), ev = createEvents();
  s.burrs.push({ x: 600, y: 500, vx: -200, vy: 0, r: 15, spin: 0 });
  startBubble(s, 500, 500);
  let popped = false;
  for (let i = 0; i < 60 && !popped; i++) { resetEvents(ev); step(s, 1 / 60, ev); popped = ev.popped; }
  assert.ok(popped);
  assert.equal(s.run.lives, 2);
  assert.equal(s.bubbles.length, 0);
  assert.ok(!s.growing.active);
});

test('losing the last life ends the run', () => {
  const s = emptyLevel(), ev = createEvents();
  s.run.lives = 1;
  s.burrs.push({ x: 512, y: 500, vx: 0, vy: 1, r: 15, spin: 0 });
  startBubble(s, 500, 500);
  step(s, 1 / 60, resetEvents(ev));
  assert.ok(ev.popped && ev.over && s.over);
});

test('burrs bounce off walls and settled bubbles', () => {
  const s = emptyLevel(), ev = createEvents();
  s.burrs.push({ x: 16, y: 500, vx: -300, vy: 50, r: 15, spin: 0 });
  step(s, 1 / 60, resetEvents(ev));
  assert.ok(s.burrs[0].vx > 0 && ev.bounces > 0);
  s.bubbles.push({ x: 700, y: 500, r: 100, hit: 0 });
  s.burrs[0] = { x: 584, y: 500, vx: 300, vy: 0, r: 15, spin: 0 };
  step(s, 1 / 60, resetEvents(ev));
  assert.ok(s.burrs[0].vx < 0, 'reflected');
  assert.ok(Math.hypot(s.burrs[0].x - 700, s.burrs[0].y - 500) >= 115 - 1e-9, 'pushed out');
  assert.equal(s.bubbles[0].hit, 1);
});

test('reaching the target clears the level with a time bonus', () => {
  const s = emptyLevel(), ev = createEvents();
  s.target = 0.1;
  startBubble(s, 500, 500);
  for (let i = 0; i < 600 && !ev.cleared; i++) step(s, 1 / 60, resetEvents(ev));
  assert.ok(s.cleared && ev.cleared && ev.bonus > 0);
  const before = s.run.score;
  step(s, 1, resetEvents(ev));
  assert.equal(s.run.score, before, 'cleared level is frozen');
});

test('time running out ends the run', () => {
  const s = emptyLevel(), ev = createEvents();
  for (let i = 0; i < 61 * 20 && !s.over; i++) step(s, 0.05, resetEvents(ev));
  assert.ok(s.over && ev.timeUp);
});

test('points reward big bubbles and advancing restores a life', () => {
  assert.equal(bubblePoints(0.01), 10);
  assert.equal(bubblePoints(BIG_PCT), Math.round(BIG_PCT * 1000) * 2);
  const run = createRun(); run.lives = MAX_LIVES;
  advanceRun(run);
  assert.equal(run.level, 2); assert.equal(run.lives, MAX_LIVES);
});

test('long random simulation keeps burrs in bounds and out of bubbles', () => {
  const run = createRun(); run.level = 8; run.lives = 999;
  const s = createLevel(run, 1200, 800, 99), ev = createEvents();
  const rng = mulberry32(5);
  for (let i = 0; i < 3000 && !s.over && !s.cleared; i++) {
    if (!s.growing.active && rng() < 0.05) startBubble(s, rng() * 1200, rng() * 800);
    else if (s.growing.active && rng() < 0.02) releaseBubble(s, ev);
    step(s, 1 / 60, resetEvents(ev));
    for (const b of s.burrs) {
      assert.ok(b.x >= b.r - 1e-6 && b.x <= 1200 - b.r + 1e-6 && b.y >= b.r - 1e-6 && b.y <= 800 - b.r + 1e-6);
    }
  }
  for (const a of s.bubbles) for (const b of s.bubbles) {
    if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r - 1e-6, 'bubbles never overlap');
  }
});

console.log(`\n${passed} tests passed`);
