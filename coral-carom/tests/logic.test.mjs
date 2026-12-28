// Run with: node tests/logic.test.mjs
import assert from 'node:assert/strict';
import {
  newGame, step, clearEvents, closestOnSeg, bounceCircle, levelUp, flipperTip,
  EV, FLIP, H, SAVE_TIME,
} from '../logic.js';

const DT = 1 / 240;
let passed = 0;
function test(name, fn) { fn(); passed++; console.log('ok -', name); }
const idle = { left: false, right: false, nudge: false };
function run(s, secs, inp = idle) { for (let i = 0; i < secs / DT; i++) { step(s, DT, inp); clearEvents(s); } }
function play(seed = 1) { const s = newGame(seed); run(s, 1); assert.equal(s.phase, 'play'); return s; }

test('closestOnSeg clamps to the segment', () => {
  const o = new Float64Array(2);
  assert.equal(closestOnSeg(5, 5, 0, 0, 10, 0, o), 0.5); assert.deepEqual([...o], [5, 0]);
  assert.equal(closestOnSeg(-5, 3, 0, 0, 10, 0, o), 0); assert.deepEqual([...o], [0, 0]);
  assert.equal(closestOnSeg(20, 3, 0, 0, 10, 0, o), 1);
});

test('bounceCircle reflects an approaching ball and ignores a separating one', () => {
  const b = { x: 0, y: -15, vx: 0, vy: 200 };
  const imp = bounceCircle(b, 0, 0, 10, 0.5);
  assert.ok(Math.abs(imp - 200) < 1e-9);
  assert.ok(Math.abs(b.vy + 100) < 1e-9);
  assert.equal(b.y, -19);
  const c = { x: 0, y: -15, vx: 0, vy: -50 };
  assert.equal(bounceCircle(c, 0, 0, 10, 0.5), 0);
  const far = { x: 0, y: -40, vx: 0, vy: 100 };
  assert.equal(bounceCircle(far, 0, 0, 10, 0.5), 0);
});

test('serve launches the ball after the delay with ball save', () => {
  const s = newGame(3);
  assert.equal(s.phase, 'serve');
  run(s, 1);
  assert.equal(s.phase, 'play');
  assert.ok(s.saveT > 0 && s.saveT <= SAVE_TIME);
});

test('ball bounces off the left wall', () => {
  const s = play();
  Object.assign(s.ball, { x: 40, y: 300, vx: -600, vy: 0 });
  run(s, 0.1);
  assert.ok(s.ball.vx > 0, 'moving right after hitting the wall');
  assert.ok(s.ball.x > 20);
});

test('pop bumper scores and kicks the ball away', () => {
  const s = play();
  const sc = s.score;
  Object.assign(s.ball, { x: 145, y: 200, vx: 0, vy: 200 });
  let hit = false;
  for (let i = 0; i < 60 && !hit; i++) { step(s, DT, idle); for (let k = 0; k < s.ev.n; k++) if (s.ev.type[k] === EV.BUMPER) hit = true; clearEvents(s); }
  assert.ok(hit);
  assert.ok(s.score >= sc + 100);
  assert.ok(s.ball.vy < -300, 'kicked upward');
});

test('lighting all five clams raises the level and resets them', () => {
  const s = play();
  for (let i = 0; i < 5; i++) {
    const c = s.t.clams[i];
    Object.assign(s.ball, { x: c.x, y: c.y + 30, vx: 0, vy: -400 });
    s.saveT = 99;
    for (let k = 0; k < 40 && !s.lit[i] && s.level === 1; k++) { step(s, DT, idle); clearEvents(s); }
  }
  assert.equal(s.level, 2);
  assert.ok(s.lit.every((x) => !x));
  assert.ok(s.score >= 5 * 400 + 2500);
  assert.ok(s.jellies[0].on);
  assert.ok(s.gravity > 950);
});

test('levelUp turns on the second jelly at level 4', () => {
  const s = newGame();
  levelUp(s); levelUp(s); assert.ok(!s.jellies[1].on);
  levelUp(s); assert.equal(s.level, 4); assert.ok(s.jellies[1].on);
});

test('drain during ball save keeps the ball', () => {
  const s = play();
  Object.assign(s.ball, { x: 200, y: H + 30, vx: 0, vy: 400 });
  run(s, 0.05);
  assert.equal(s.balls, 3);
  assert.equal(s.phase, 'serve');
});

test('three drains end the game', () => {
  const s = newGame(5);
  for (let n = 0; n < 3; n++) {
    run(s, 1.5);
    s.saveT = 0;
    Object.assign(s.ball, { x: 200, y: H + 30, vx: 0, vy: 400 });
    let over = false;
    for (let i = 0; i < 20; i++) { step(s, DT, idle); for (let k = 0; k < s.ev.n; k++) if (s.ev.type[k] === EV.OVER) over = true; clearEvents(s); }
    assert.equal(over, n === 2);
  }
  assert.equal(s.phase, 'over');
  assert.equal(s.balls, 0);
});

test('flipper swings up and launches a cradled ball', () => {
  for (const side of [0, 1]) {
    const s = play();
    const f = s.fl[side];
    const tip = flipperTip(f, new Float64Array(2));
    // rest the ball on the middle of the flipper
    const mx = (f.x + tip[0]) / 2, my = (f.y + tip[1]) / 2 - 19;
    Object.assign(s.ball, { x: mx, y: my, vx: 0, vy: 0 });
    const inp = side === 0 ? { left: true, right: false } : { left: false, right: true };
    run(s, 0.12, inp);
    assert.ok(Math.abs(f.a - FLIP.up) < 1e-9, 'flipper fully up');
    assert.ok(s.ball.vy < -500, 'ball launched upward: ' + s.ball.vy);
  }
});

test('an idle ball eventually drains and the simulation never leaves the table sideways', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const s = newGame(seed);
    for (let i = 0; i < 240 * 40 && s.phase !== 'over'; i++) {
      step(s, DT, idle); clearEvents(s);
      if (s.phase === 'play') {
        assert.ok(s.ball.x > 0 && s.ball.x < 400 && s.ball.y > 0, `ball escaped seed ${seed}: ${s.ball.x},${s.ball.y}`);
      }
    }
    assert.equal(s.phase, 'over', 'game ends with no input, seed ' + seed);
  }
});

test('simulation is deterministic for a seed', () => {
  const a = newGame(42), b = newGame(42);
  const inp = { left: false, right: false };
  for (let i = 0; i < 2400; i++) {
    inp.left = (i % 300) < 40; inp.right = (i % 270) < 30;
    step(a, DT, inp); step(b, DT, inp); clearEvents(a); clearEvents(b);
  }
  assert.equal(a.score, b.score);
  assert.equal(a.ball.x, b.ball.x);
});

console.log(`\n${passed} tests passed`);
