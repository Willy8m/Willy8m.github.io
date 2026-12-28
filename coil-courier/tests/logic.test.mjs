import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGame, step, turn, WILD, MAX_STAMINA, DELIVERIES_PER_LEVEL, colorsForLevel, tickMs, mulberry32 } from '../logic.js';

function blank(seed = 1) {
  const s = createGame({ seed });
  s.parcels.length = 0; s.depots.length = 0; s.rocks.length = 0;
  s.fillParcels = null;
  return s;
}
const head = (s) => s.segs[0];

test('deterministic per seed', () => {
  const a = createGame({ seed: 42 }), b = createGame({ seed: 42 });
  assert.deepEqual(a.depots, b.depots);
  assert.deepEqual(a.parcels, b.parcels);
  const r = mulberry32(7); for (let i = 0; i < 1000; i++) { const v = r(); assert.ok(v >= 0 && v < 1); }
});

test('initial layout: one depot per colour, no overlaps', () => {
  for (let seed = 1; seed < 200; seed++) {
    const s = createGame({ seed });
    assert.equal(s.depots.length, colorsForLevel(1));
    const keys = new Set();
    for (const o of [...s.segs, ...s.parcels, ...s.depots]) {
      const k = o.x + ',' + o.y; assert.ok(!keys.has(k), 'overlap ' + k); keys.add(k);
    }
  }
});

test('turn rejects reversal and repeats, buffers max 3', () => {
  const s = blank();
  assert.equal(turn(s, 2), false); // reverse of up
  assert.equal(turn(s, 0), false);
  assert.equal(turn(s, 1), true);
  assert.equal(turn(s, 3), false); // reverse of queued right
  assert.equal(turn(s, 0), true);
  assert.equal(turn(s, 1), true);
  assert.equal(turn(s, 0), false); // full
});

test('moving forward and hitting the wall', () => {
  const s = blank();
  const y0 = head(s).y;
  step(s);
  assert.equal(head(s).y, y0 - 1);
  for (let i = 0; i < 30 && !s.dead; i++) step(s);
  assert.equal(s.dead, true);
  assert.equal(s.deathReason, 'wall');
});

test('pickup grows behind head; tail delivers FIFO with chain scoring', () => {
  const s = blank();
  const h = head(s);
  s.parcels.push({ x: h.x, y: h.y - 1, c: 0 }, { x: h.x, y: h.y - 2, c: 1 }, { x: h.x, y: h.y - 3, c: 0 });
  step(s); step(s); step(s);
  assert.deepEqual(s.segs.map((g) => g.c), [-1, 0, 1, 0]); // newest right behind the head, first-loaded at the tail
  // depot of colour 1 does nothing: tail is colour 0
  s.depots.push({ x: head(s).x, y: head(s).y - 1, c: 1 });
  let ev = step(s);
  assert.ok(ev.some((e) => e.type === 'bump'));
  assert.equal(s.segs.length, 4);
  // depot of colour 0 unloads the tail only (next is colour 1)
  s.depots.push({ x: head(s).x, y: head(s).y - 1, c: 0 });
  const before = s.score;
  ev = step(s);
  assert.equal(ev.filter((e) => e.type === 'deliver').length, 1);
  assert.equal(s.score - before, 10);
  assert.deepEqual(s.segs.map((g) => g.c), [-1, 0, 1]);
});

test('consecutive matching tail crates chain together, wild counts', () => {
  const s = blank();
  const h = head(s);
  s.parcels.push({ x: h.x, y: h.y - 1, c: 2 }, { x: h.x, y: h.y - 2, c: WILD }, { x: h.x, y: h.y - 3, c: 0 });
  step(s); step(s); step(s);
  s.depots.push({ x: head(s).x, y: head(s).y - 1, c: 0 });
  // tail is colour 2 first-loaded -> nothing
  let ev = step(s);
  assert.equal(ev.filter((e) => e.type === 'deliver').length, 0);
  const s2 = blank();
  const h2 = head(s2);
  s2.parcels.push({ x: h2.x, y: h2.y - 1, c: 0 }, { x: h2.x, y: h2.y - 2, c: WILD }, { x: h2.x, y: h2.y - 3, c: 0 });
  step(s2); step(s2); step(s2);
  s2.depots.push({ x: head(s2).x, y: head(s2).y - 1, c: 0 });
  const b = s2.score;
  ev = step(s2);
  assert.equal(ev.filter((e) => e.type === 'deliver').length, 3);
  assert.equal(s2.score - b, 10 + 20 + 30);
  assert.equal(s2.segs.length, 1);
  assert.equal(s2.bestChain, 3);
});

test('self collision, but chasing your own tail is allowed', () => {
  const s = blank();
  const h = head(s);
  // load 4 crates going up then loop back into the body
  for (let i = 1; i <= 4; i++) s.parcels.push({ x: h.x, y: h.y - i, c: 0 });
  for (let i = 0; i < 4; i++) step(s);
  turn(s, 1); step(s); turn(s, 2); step(s); turn(s, 3); step(s);
  assert.equal(s.dead, true);
  assert.equal(s.deathReason, 'self');

  const t = blank();
  const th = head(t);
  for (let i = 1; i <= 3; i++) t.parcels.push({ x: th.x, y: th.y - i, c: 0 });
  for (let i = 0; i < 3; i++) step(t); // length 4 in a column
  turn(t, 1); step(t); turn(t, 2); step(t); turn(t, 3); step(t);
  assert.equal(t.dead, false, 'tail moves away in time');
});

test('rocks kill, stamina runs out', () => {
  const s = blank();
  s.rocks.push({ x: head(s).x, y: head(s).y - 1 });
  step(s);
  assert.equal(s.deathReason, 'rock');
  const t = blank();
  t.stamina = 0.1;
  step(t);
  assert.equal(t.deathReason, 'stamina');
});

test('levelling adds a depot colour and rocks; speed rises', () => {
  const s = blank();
  s.depots.push({ x: 0, y: 0, c: 0 });
  s.delivered = DELIVERIES_PER_LEVEL - 1;
  const h = head(s);
  s.parcels.push({ x: h.x, y: h.y - 1, c: 0 });
  s.depots.push({ x: h.x, y: h.y - 2, c: 0 });
  step(s); const ev = step(s);
  assert.ok(ev.some((e) => e.type === 'level' && e.level === 2));
  assert.equal(s.level, 2);
  assert.ok(s.depots.some((d) => d.c === 2));
  assert.ok(s.rocks.length >= 1);
  assert.ok(tickMs(5) < tickMs(1));
  assert.ok(s.stamina <= MAX_STAMINA);
});

test('random play never overlaps objects', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const s = createGame({ seed });
    const r = mulberry32(seed * 3);
    for (let i = 0; i < 400 && !s.dead; i++) {
      if (r() < 0.3) turn(s, Math.floor(r() * 4));
      // steer away from walls
      step(s);
      const keys = new Set();
      for (const o of [...s.parcels, ...s.depots, ...s.rocks]) {
        const k = o.x + ',' + o.y; assert.ok(!keys.has(k)); keys.add(k);
      }
    }
  }
});
