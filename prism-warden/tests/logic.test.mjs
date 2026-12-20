// Run: node tests/logic.test.mjs
import assert from 'node:assert/strict';
import {
  createGame, resetGame, step, rotate, segmentColor, rotationFor, turnsBetween, gapFor,
  speedFor, intervalFor, comboMultiplier, resolve, MAX_PULSES, MAX_LIVES, SPARK, HIT_DIST,
  EV_HIT, EV_MISS, EV_OVER, EV_LEVEL, HITS_PER_LEVEL, dateKey, dailySeed,
} from '../js/logic.js';

let n = 0;
const test = (name, fn) => { fn(); n++; console.log('ok -', name); };

test('segment colour and required rotation are inverses', () => {
  for (let c = 0; c < 4; c++) for (let d = 0; d < 4; d++) {
    assert.equal(segmentColor(rotationFor(c, d), d), c);
  }
});
test('rotate wraps both ways', () => {
  const g = createGame(1);
  rotate(g, -1); assert.equal(g.rot, 3);
  rotate(g, 1); rotate(g, 1); assert.equal(g.rot, 1);
});
test('turnsBetween is shortest path', () => {
  assert.equal(turnsBetween(0, 3), 1);
  assert.equal(turnsBetween(0, 2), 2);
  assert.equal(turnsBetween(1, 1), 0);
});
test('difficulty rises then plateaus', () => {
  assert.ok(speedFor(5) > speedFor(1));
  assert.ok(intervalFor(5) < intervalFor(1));
  assert.equal(speedFor(100), speedFor(200));
  assert.ok(intervalFor(100) >= 0.36);
  assert.ok(gapFor(1, 2) > gapFor(1, 0));
});
test('combo multiplier steps every 5, capped', () => {
  assert.equal(comboMultiplier(0), 1);
  assert.equal(comboMultiplier(5), 2);
  assert.equal(comboMultiplier(999), 8);
});
test('matching hit scores, mismatch costs a life, three misses end the game', () => {
  const g = createGame(2);
  const p = g.pulses[0];
  Object.assign(p, { active: true, dir: 1, color: segmentColor(g.rot, 1) });
  assert.equal(resolve(g, p), true);
  assert.equal(g.score, 10); assert.equal(g.combo, 1);
  for (let i = 0; i < MAX_LIVES; i++) {
    Object.assign(p, { active: true, dir: 0, color: (segmentColor(g.rot, 0) + 1) % 4 });
    assert.equal(resolve(g, p), false);
  }
  assert.equal(g.lives, 0); assert.equal(g.over, true); assert.equal(g.combo, 0);
  const types = g.events.slice(0, g.eventCount).map((e) => e.type);
  assert.ok(types.includes(EV_OVER) && types.includes(EV_MISS) && types.includes(EV_HIT));
});
test('spark heals and matches any rotation', () => {
  const g = createGame(3);
  g.lives = 1;
  const p = g.pulses[0];
  Object.assign(p, { active: true, dir: 2, color: SPARK });
  assert.equal(resolve(g, p), true);
  assert.equal(g.lives, 2);
});
test('level up every HITS_PER_LEVEL hits', () => {
  const g = createGame(4);
  const p = g.pulses[0];
  for (let i = 0; i < HITS_PER_LEVEL; i++) {
    Object.assign(p, { active: true, dir: 0, color: segmentColor(g.rot, 0) });
    resolve(g, p);
  }
  assert.equal(g.level, 2);
  assert.ok(g.events.slice(0, g.eventCount).some((e) => e.type === EV_LEVEL));
});

// Simulate a perfect player who always turns towards the next arriving pulse,
// limited to one turn per `turnTime` seconds. Fairness gaps should make this beatable.
function autoplay(seed, seconds, turnTime) {
  const g = createGame(seed);
  let cool = 0;
  const dt = 1 / 60;
  for (let t = 0; t < seconds && !g.over; t += dt) {
    cool -= dt;
    let next = null;
    for (const p of g.pulses) if (p.active && p.color !== SPARK && (!next || p.arrival < next.arrival)) next = p;
    if (next && cool <= 0) {
      const want = rotationFor(next.color, next.dir);
      if (want !== g.rot) {
        const cw = (want - g.rot + 4) % 4;
        rotate(g, cw <= 2 ? 1 : -1);
        cool = turnTime;
      }
    }
    step(g, dt);
  }
  return g;
}
test('a quick perfect player survives several levels (fair spawns)', () => {
  for (let s = 1; s <= 20; s++) {
    const g = autoplay(s, 150, 0.09);
    assert.equal(g.lives, MAX_LIVES, `seed ${s} lost a life at level ${g.level}`);
    assert.ok(g.level >= 5, `seed ${s} only reached level ${g.level}`);
  }
});
test('an idle player loses', () => {
  const g = createGame(9);
  for (let i = 0; i < 60 * 120 && !g.over; i++) step(g, 1 / 60);
  assert.equal(g.over, true);
});
test('pool never overflows and reset clears it', () => {
  const g = autoplay(42, 60, 0.09);
  assert.ok(g.pulses.filter((p) => p.active).length <= MAX_PULSES);
  resetGame(g, 7);
  assert.equal(g.pulses.filter((p) => p.active).length, 0);
  assert.equal(g.score, 0); assert.equal(g.lives, MAX_LIVES);
});
test('arrivals are ordered and pulses never pass the ring', () => {
  const g = createGame(5);
  for (let i = 0; i < 60 * 30; i++) {
    step(g, 1 / 60);
    for (const p of g.pulses) if (p.active) assert.ok(p.dist > HIT_DIST);
    if (g.over) break;
  }
});
test('daily key and seed are stable and differ by day', () => {
  assert.equal(dateKey(new Date(2026, 0, 5)), '2026-01-05');
  assert.equal(dateKey(new Date(2026, 11, 31)), '2026-12-31');
  assert.equal(dailySeed('2026-12-20'), dailySeed('2026-12-20'));
  assert.notEqual(dailySeed('2026-12-20'), dailySeed('2026-12-21'));
  assert.ok(Number.isInteger(dailySeed('2026-12-20')));
});
test('same seed gives the same pulse sequence even with different play', () => {
  const seq = (turnEvery) => {
    const g = createGame(dailySeed('2026-12-20'));
    const out = [];
    let spawned = 0;
    for (let i = 0; i < 60 * 20 && out.length < 12; i++) {
      if (turnEvery && i % turnEvery === 0) rotate(g, 1);
      step(g, 1 / 60);
      if (g.spawned !== spawned) {
        spawned = g.spawned;
        const p = g.pulses.reduce((a, b) => (b.active && (!a || b.arrival > a.arrival) ? b : a), null);
        out.push(p.dir + ':' + (p.color === SPARK ? 'S' : p.color));
      }
      if (g.over) break;
    }
    return out.slice(0, 6).join(',');
  };
  assert.equal(seq(0), seq(37));
});
console.log(`\n${n} tests passed`);
