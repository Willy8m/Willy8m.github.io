import assert from 'node:assert/strict';
import * as L from '../logic.js';

let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok -', name); };
const idle = { dir: 0, targetX: NaN, cast: false };
const clearSea = (g) => g.fish.forEach((f) => (f.active = false));
const place = (g, kind, x, y, vx = 0) => {
  const f = g.fish.find((f) => !f.active);
  Object.assign(f, { active: true, kind, x, y, baseY: y, vx, r: L.KINDS[kind].r, phase: 0 });
  return f;
};
const run = (g, secs, inp = idle) => { for (let i = 0; i < secs * 120; i++) { L.step(g, 1 / 120, inp); L.clearEvents(g); g.spawnTimer = 99; } };

t('rng is deterministic', () => {
  const a = L.rng(7), b = L.rng(7);
  for (let i = 0; i < 20; i++) assert.equal(a(), b());
});

t('createGame seeds a population deterministically', () => {
  const a = L.createGame(5), b = L.createGame(5);
  assert.deepEqual(a.fish.map((f) => [f.active, f.kind, f.x, f.y]), b.fish.map((f) => [f.active, f.kind, f.x, f.y]));
  assert.ok(L.countActive(a, false) >= 8);
});

t('haul score multiplies by fish count and ignores clock fish', () => {
  assert.equal(L.haulScore([L.MINNOW], 1), 10);
  assert.equal(L.haulScore([L.MINNOW, L.PERCH, L.LANTERN], 3), (10 + 25 + 60) * 3);
  assert.equal(L.haulScore([L.CLOCK, L.MINNOW], 2), 10);
  assert.equal(L.haulTime([L.CLOCK, L.MINNOW, L.CLOCK], 3), 10);
});

t('casting drops the hook and hitting the floor reels it back', () => {
  const g = L.createGame(1); clearSea(g); g.spawnTimer = 99;
  L.step(g, 1 / 120, { ...idle, cast: true });
  assert.equal(g.hookState, L.HOOK_DROP);
  run(g, 5);
  assert.equal(g.hookState, L.HOOK_IDLE);
  assert.equal(g.score, 0);
});

t('hooking a fish reels up and banks the score', () => {
  const g = L.createGame(2); clearSea(g); g.spawnTimer = 99;
  place(g, L.PERCH, g.boatX, 300);
  L.step(g, 1 / 120, { ...idle, cast: true });
  run(g, 1.2);
  assert.ok(g.catchN === 1 || g.score === 25);
  run(g, 2);
  assert.equal(g.score, 25);
  assert.equal(g.caught, 1);
});

t('fish snagged on the way up chain into a multiplier', () => {
  const g = L.createGame(3); clearSea(g); g.spawnTimer = 99;
  place(g, L.MINNOW, g.boatX, 400);
  L.step(g, 1 / 120, { ...idle, cast: true });
  for (let i = 0; i < 600 && g.catchN === 0; i++) { L.step(g, 1 / 120, idle); L.clearEvents(g); }
  assert.equal(g.hookState, L.HOOK_REEL);
  place(g, L.MINNOW, g.boatX, 250);
  place(g, L.LANTERN, g.boatX, 180);
  run(g, 4);
  assert.equal(g.score, (10 + 10 + 60) * 3);
  assert.equal(g.bestHaul, 3);
});

t('a jelly snaps the line, loses the catch and costs time', () => {
  const g = L.createGame(4); clearSea(g); g.spawnTimer = 99;
  place(g, L.LANTERN, g.boatX, 450);
  place(g, L.JELLY, g.boatX, 250);
  const before = g.timeLeft;
  L.step(g, 1 / 120, { ...idle, cast: true });
  run(g, 4);
  assert.equal(g.score, 0);
  assert.equal(g.snaps, 1);
  assert.ok(before - g.timeLeft > L.SNAP_PENALTY + 3.5);
});

t('clock fish extend the round when banked', () => {
  const g = L.createGame(6); clearSea(g); g.spawnTimer = 99;
  place(g, L.CLOCK, g.boatX, 200);
  L.step(g, 1 / 120, { ...idle, cast: true });
  const t0 = g.timeLeft;
  run(g, 2);
  assert.ok(g.timeLeft > t0 - 2 + 4.9);
});

t('pressing cast while dropping reels in early', () => {
  const g = L.createGame(8); clearSea(g); g.spawnTimer = 99;
  L.step(g, 1 / 120, { ...idle, cast: true });
  run(g, 0.3);
  L.step(g, 1 / 120, { ...idle, cast: true });
  assert.equal(g.hookState, L.HOOK_REEL);
});

t('boat stays in bounds and follows a drag target', () => {
  const g = L.createGame(9); g.spawnTimer = 99;
  run(g, 3, { dir: -1, targetX: NaN, cast: false });
  assert.ok(g.boatX >= 22);
  run(g, 3, { dir: 0, targetX: 300, cast: false });
  assert.ok(Math.abs(g.boatX - 300) < 4);
});

t('round ends when time runs out and difficulty ramps', () => {
  const g = L.createGame(10);
  let over = false;
  for (let i = 0; i < 120 * 70 && !g.over; i++) {
    L.step(g, 1 / 120, idle);
    for (let e = 0; e < g.evN; e++) if (g.events[e].type === L.EV_OVER) over = true;
    L.clearEvents(g);
  }
  assert.ok(g.over && over);
  assert.ok(L.difficulty(g) > 0.7);
  assert.ok(L.countActive(g, true) >= 3, 'more jellies late');
});

t('pool never overflows during a long random session', () => {
  const g = L.createGame(11); const R = L.rng(99);
  for (let i = 0; i < 120 * 60 && !g.over; i++) {
    L.step(g, 1 / 120, { dir: R() < 0.5 ? -1 : 1, targetX: NaN, cast: R() < 0.01 });
    assert.ok(g.evN <= 32); L.clearEvents(g);
    assert.ok(g.catchN <= L.MAX_CATCH && g.hookY >= L.SURFACE && g.hookY <= L.FLOOR);
  }
});

console.log(`\n${n} tests passed`);
