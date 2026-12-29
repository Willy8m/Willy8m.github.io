// Run: node tests/logic.test.mjs
import assert from 'node:assert/strict';
import { CFG, EV, createGame, reset, step, press, release, speedFor, ropesFor, multiplier, flyHit, simulateApex, ropeMidHeight } from '../logic.js';

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('ok -', name); }
const DT = 1 / 120;
function events(s) { return Array.from(s.ev.subarray(0, s.evN)); }

test('jump heights: hold floats higher than a tap', () => {
  const hi = simulateApex(true), lo = simulateApex(false);
  assert.ok(hi.apex > 8 && hi.apex < 12, 'full jump ' + hi.apex);
  assert.ok(lo.apex > 2 && lo.apex < 5, 'tap ' + lo.apex);
  assert.ok(lo.air < 0.3 && hi.air > 0.45);
  assert.ok(lo.apex > CFG.CLEAR);
});

test('standing still trips on the first pass and costs a life', () => {
  const s = createGame(3);
  let tripped = false;
  for (let i = 0; i < 240 && !tripped; i++) { step(s, DT); tripped = events(s).includes(EV.TRIP); }
  assert.ok(tripped);
  assert.equal(s.lives, CFG.LIVES - 1);
  assert.ok(s.stun > 0);
});

test('three trips end the game', () => {
  const s = createGame(3);
  let over = false;
  for (let i = 0; i < 120 * 20 && !over; i++) { step(s, DT); over = s.over; }
  assert.ok(over);
  assert.equal(s.lives, 0);
  const t = s.t; step(s, DT); assert.equal(s.t, t, 'no updates after game over');
});

// A bot that taps a fixed lead time before each rope pass.
function bot(s, lead, seconds) {
  let downFor = 0;
  for (let i = 0; i < seconds / DT && !s.over; i++) {
    const speed = speedFor(s.round, s.inRound);
    let soonest = Infinity;
    for (let k = 0; k < s.ropes; k++) {
      const ph = s.p + k * 0.5; const left = (Math.ceil(ph) - ph) / speed;
      if (left < soonest) soonest = left;
    }
    if (s.grounded && s.stun <= 0 && soonest <= lead && soonest > lead - DT * 1.5) { press(s); downFor = 0.02; }
    if (downFor > 0) { downFor -= DT; if (downFor <= 0) release(s); }
    step(s, DT);
  }
}

test('a well-timed bot scores perfects and builds a combo', () => {
  const s = createGame(7);
  bot(s, 0.12, 12);
  assert.equal(s.lives, CFG.LIVES, 'never tripped');
  assert.ok(s.clears >= 10, 'clears ' + s.clears);
  assert.equal(s.perfects, s.clears);
  assert.ok(s.score > s.clears * 2, 'multiplier applies');
});

test('late jumps still clear but are not perfect', () => {
  const s = createGame(7);
  bot(s, 0.04, 6);
  assert.ok(s.clears > 3);
  assert.equal(s.perfects, 0);
  assert.equal(s.combo, 0);
});

test('rounds alternate single and double ropes, speed rises', () => {
  assert.equal(ropesFor(0), 1); assert.equal(ropesFor(1), 2); assert.equal(ropesFor(2), 1);
  assert.ok(speedFor(2, 0) > speedFor(0, 0));
  assert.ok(speedFor(0, 11) > speedFor(0, 0));
  assert.ok(speedFor(99, 99) <= 2.0 && speedFor(99, 99) > 0);
  assert.ok(speedFor(1, 0) < speedFor(0, 0), 'double dutch starts slower');
});

test('bot survives into double dutch and the second rope activates safely', () => {
  const s = createGame(11);
  bot(s, 0.12, 30);
  assert.ok(s.round >= 1, 'round ' + s.round);
  assert.equal(s.lives, CFG.LIVES);
  if (s.round === 1) assert.equal(s.ropes, 2);
});

test('multiplier grows every four perfects and caps at 5', () => {
  assert.equal(multiplier(0), 1); assert.equal(multiplier(3), 1);
  assert.equal(multiplier(4), 2); assert.equal(multiplier(100), 5);
});

test('firefly hit box follows the jumper', () => {
  assert.ok(flyHit(0, 0, 10));
  assert.ok(!flyHit(0, 0, 18));
  assert.ok(flyHit(8, 1, 18));
  assert.ok(!flyHit(8, 6, 18));
});

test('rope middle touches the ground at whole turns and peaks at half turns', () => {
  assert.ok(Math.abs(ropeMidHeight(3, 20)) < 1e-9);
  assert.ok(Math.abs(ropeMidHeight(0.5, 20) - 40) < 1e-9);
});

test('reset is deterministic and restores everything', () => {
  const a = createGame(5); bot(a, 0.1, 8);
  reset(a, 5);
  const b = createGame(5);
  for (const k of ['score', 'lives', 'p', 'clears', 'round', 'h', 'combo']) assert.equal(a[k], b[k], k);
});

console.log(`\n${passed} tests passed`);
