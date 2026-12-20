import assert from 'node:assert/strict';
import { createState, resetRound, step, segIntersect, aiTurn, makeAiMem, aiStats, applySoloResult, matchWinner, wrapAngle, GROUND, W } from '../game.js';

// geometry
const o = { x: 0, y: 0 };
assert.ok(segIntersect(0, 0, 10, 10, 0, 10, 10, 0, o) >= 0);
assert.ok(Math.abs(o.x - 5) < 1e-9 && Math.abs(o.y - 5) < 1e-9);
assert.equal(segIntersect(0, 0, 1, 0, 0, 1, 1, 1), -1);
assert.equal(segIntersect(0, 0, 1, 1, 5, 0, 6, 0), -1);
assert.ok(Math.abs(wrapAngle(7) - (7 - 2 * Math.PI)) < 1e-9);

// tether keeps kite within string length
{
  const s = createState(3);
  const k = s.kites[0];
  for (let i = 0; i < 600; i++) step(s, 0, 0, 1 / 120); // straight up
  for (let i = 0; i < 2000 && !s.over; i++) {
    step(s, 1, 0, 1 / 120);
    const d = Math.hypot(k.x - k.ax, k.y - k.ay);
    assert.ok(d <= k.len + 1e-6, 'within tether');
    assert.ok(k.x >= 0 && k.x <= W && k.y >= 0);
  }
}

// diving into the ground loses the round
{
  const s = createState(4);
  s.kites[0].a = Math.PI / 2;
  for (let i = 0; i < 2000 && !s.over; i++) step(s, 0, 0, 1 / 120);
  assert.ok(s.over); assert.equal(s.winner, 1); assert.equal(s.reason, 'crash');
}

// a kite flying through the rival string cuts it
{
  const s = createState(5);
  const a = s.kites[0], b = s.kites[1];
  b.x = 750; b.y = 300;              // string runs vertically x=750 from y=640 to 300
  a.x = 700; a.y = 450; a.a = 0;      // fly right across it
  b.a = -Math.PI / 2;
  for (let i = 0; i < 120 && !s.over; i++) step(s, 0, 0, 1 / 120);
  assert.ok(s.over, 'round ended'); assert.equal(s.winner, 0); assert.equal(s.reason, 'cut');
  assert.equal(b.alive, false);
  assert.ok(Math.abs(s.hit.x - 750) < 3);
}

// orb gives a boost
{
  const s = createState(6);
  s.orb.active = true; s.orb.x = s.kites[0].x; s.orb.y = s.kites[0].y - 10;
  step(s, 0, 0, 1 / 120);
  assert.equal(s.ev.orb, 0); assert.ok(s.kites[0].boost > 0);
}

// AI vs AI: rounds always end, both sides can win, no NaN
{
  const tally = [0, 0, 0];
  const m0 = makeAiMem(), m1 = makeAiMem();
  const s = createState(7);
  for (let r = 0; r < 200; r++) {
    resetRound(s, 1000 + r);
    let i = 0;
    for (; i < 120 * 90 && !s.over; i++) {
      step(s, aiTurn(s, 0, 0.7, m0, 1 / 120), aiTurn(s, 1, 0.7, m1, 1 / 120), 1 / 120);
      assert.ok(Number.isFinite(s.kites[0].x) && Number.isFinite(s.kites[1].y));
    }
    assert.ok(s.over, `round ${r} ended`);
    tally[s.winner]++;
  }
  console.log('AI vs AI tally', tally);
  assert.ok(tally[0] > 20 && tally[1] > 20);
}

// AI beats a player who does nothing, and difficulty rises
{
  const s = createState(9);
  const m = makeAiMem();
  let won = 0, total = 0;
  for (let r = 0; r < 40; r++) {
    resetRound(s, r);
    let i = 0;
    for (; i < 120 * 60 && !s.over; i++) step(s, 0, aiTurn(s, 1, aiStats(2).skill, m, 1 / 120), 1 / 120);
    if (s.winner === 1) won++;
    total += i;
  }
  console.log('AI vs idle player wins', won, 'avg s', (total / 40 / 120).toFixed(1));
  assert.ok(won >= 30);
  assert.ok(aiStats(8).speed > aiStats(0).speed && aiStats(8).skill > aiStats(0).skill);
}

// bookkeeping
{
  const run = { score: 0, lives: 3, level: 0 };
  applySoloResult(run, 0); applySoloResult(run, 1); applySoloResult(run, 2);
  assert.deepEqual(run, { score: 1, lives: 2, level: 1 });
  assert.equal(matchWinner([2, 3]), 1); assert.equal(matchWinner([2, 2]), -1);
}
void GROUND;
console.log('all tests passed');
