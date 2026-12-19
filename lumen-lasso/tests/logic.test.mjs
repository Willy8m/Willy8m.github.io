import assert from 'node:assert/strict';
import { segIntersect, pointInPoly, polyArea, distSqToSeg, Trail, createGame, step, spawn, loopScore, MOTE, THORN, EV, rng, worldSize, UPGRADES, upgradeCost, normalizeSave, buyUpgrade, modsFromLevels, CFG } from '../logic.js';

const out = new Float32Array(2);
assert.ok(segIntersect(0, 0, 10, 10, 0, 10, 10, 0, out));
assert.equal(out[0], 5); assert.equal(out[1], 5);
assert.ok(!segIntersect(0, 0, 1, 1, 2, 2, 3, 3, out));
assert.ok(!segIntersect(0, 0, 10, 0, 0, 1, 10, 1, out));

const sq = { x: new Float32Array([0, 10, 10, 0]), y: new Float32Array([0, 0, 10, 10]) };
assert.ok(pointInPoly(5, 5, sq.x, sq.y, 4));
assert.ok(!pointInPoly(15, 5, sq.x, sq.y, 4));
assert.equal(polyArea(sq.x, sq.y, 4), 100);
assert.equal(distSqToSeg(5, 3, 0, 0, 10, 0), 9);
assert.equal(distSqToSeg(-3, 4, 0, 0, 10, 0), 25);

// Trail closes a square loop
const t = new Trail(50);
const pts = [[0, 0], [100, 0], [100, 100], [0, 100], [50, -20]];
let closed = false;
pts.forEach(([x, y], i) => { closed = t.add(x, y, i) || closed; });
assert.ok(closed, 'loop should close');
assert.ok(t.pn >= 4);
assert.ok(pointInPoly(50, 50, t.px, t.py, t.pn));
assert.ok(polyArea(t.px, t.py, t.pn) > 7000);
assert.equal(t.n, 2, 'trail restarts at crossing');

// expire & cap
const t2 = new Trail(5);
for (let i = 0; i < 10; i++) t2.add(i * 10, 0, i);
assert.equal(t2.n, 5);
t2.expire(9, 2.5);
assert.equal(t2.n, 3);
assert.ok(t2.touches(80, 3, 4));
assert.ok(!t2.touches(80, 30, 4));

// scoring
assert.equal(loopScore(1, 0, 0), 10);
assert.equal(loopScore(3, 0, 0), 90);
assert.ok(loopScore(4, 0, 0) > loopScore(2, 0, 0) * 2);

// rng determinism
const a = rng(7), b = rng(7);
for (let i = 0; i < 5; i++) assert.equal(a(), b());

// world size
const ws = worldSize(1200, 600); assert.equal(ws.h, 600); assert.equal(ws.w, 1200);

// Game: circling a mote captures it
{
  const g = createGame(800, 600, 3);
  for (const e of g.ents) e.on = false;
  const m = spawn(g, MOTE); m.x = 400; m.y = 300; m.vx = m.vy = 0;
  g.x = 300; g.y = 200; g.hx = 1; g.hy = 0;
  let captured = false;
  const plan = [[1, 0, 0.8], [0, 1, 0.6], [-1, 0, 0.55], [0, -1, 0.9]];
  const input = { dx: 0, dy: 0 };
  for (const [dx, dy, secs] of plan) {
    input.dx = dx; input.dy = dy;
    for (let i = 0; i < secs * 60; i++) {
      m.x = 410; m.y = 290; m.vx = m.vy = 0;
      step(g, 1 / 60, input);
      for (let k = 0; k < g.evN; k++) if (g.events[k].type === EV.MOTE) captured = true;
    }
  }
  assert.ok(captured, 'circling should capture the mote');
  assert.ok(g.score >= 10);
}

// Game: thorn hits player -> lose heart; game ends eventually by light drain
{
  const g = createGame(800, 600, 5);
  for (const e of g.ents) e.on = false;
  const th = spawn(g, THORN); th.age = 5; th.x = g.x; th.y = g.y; th.vx = th.vy = 0;
  step(g, 1 / 60, null);
  assert.equal(g.hearts, 2);
  let n = 0;
  while (!g.over && n++ < 60 * 120) step(g, 1 / 60, { dx: 0, dy: 0 });
  assert.ok(g.over, 'game ends');
}
// Upgrades
{
  const s = normalizeSave(null);
  assert.equal(s.bank, 0);
  for (const u of UPGRADES) assert.equal(s.levels[u.id], 0);
  const junk = normalizeSave({ bank: -5, levels: { heart: 99, trail: 'x' } });
  assert.equal(junk.bank, 0); assert.equal(junk.levels.heart, 2); assert.equal(junk.levels.trail, 0);
  const u = UPGRADES.find((x) => x.id === 'trail');
  assert.ok(upgradeCost(u, 1) > upgradeCost(u, 0));
  assert.equal(upgradeCost(u, u.max), Infinity);
  assert.ok(!buyUpgrade(s, 'trail'), 'cannot afford with empty bank');
  s.bank = 100000;
  const c0 = upgradeCost(u, 0);
  assert.ok(buyUpgrade(s, 'trail'));
  assert.equal(s.bank, 100000 - c0); assert.equal(s.levels.trail, 1);
  for (let i = 0; i < 10; i++) buyUpgrade(s, 'trail');
  assert.equal(s.levels.trail, u.max, 'capped at max');
  assert.ok(!buyUpgrade(s, 'nope'));
  const base = modsFromLevels();
  assert.equal(base.hearts, CFG.hearts); assert.equal(base.scoreMul, 1); assert.equal(base.drainMul, 1);
  const m = modsFromLevels({ heart: 2, score: 5, drain: 4, trail: 4 });
  assert.equal(m.hearts, CFG.hearts + 2); assert.ok(Math.abs(m.scoreMul - 1.5) < 1e-9);
  assert.ok(m.drainMul < 0.75); assert.ok(m.trailLife > CFG.trailLife + 1.5);
  // mods take effect in a game: more hearts, slower drain
  const g1 = createGame(800, 600, 9), g2 = createGame(800, 600, 9, m);
  assert.equal(g2.hearts, CFG.hearts + 2); assert.equal(g2.maxHearts, CFG.hearts + 2);
  for (const g of [g1, g2]) { for (const e of g.ents) e.on = false; for (let i = 0; i < 120; i++) step(g, 1 / 60, null); }
  assert.ok(g2.light > g1.light, 'slow burn drains less');
}
console.log('all logic tests passed');

// daily challenge helpers
import { dayKey, dailySeed, normalizeDaily } from '../logic.js';
assert.equal(dayKey(new Date(2026, 0, 5)), '2026-01-05');
assert.equal(dailySeed('2026-12-19'), dailySeed('2026-12-19'));
assert.notEqual(dailySeed('2026-12-19'), dailySeed('2026-12-20'));
assert.ok(dailySeed('') > 0);
assert.deepEqual(normalizeDaily({ day: '2026-12-18', best: 500, tries: 3 }, '2026-12-19'), { day: '2026-12-19', best: 0, tries: 0 });
assert.deepEqual(normalizeDaily({ day: '2026-12-19', best: '500', tries: -2 }, '2026-12-19'), { day: '2026-12-19', best: 500, tries: 0 });
assert.deepEqual(normalizeDaily(null, 'x'), { day: 'x', best: 0, tries: 0 });
{ // same daily seed -> identical opening layout
  const a = createGame(800, 600, dailySeed('2026-12-19')), b = createGame(800, 600, dailySeed('2026-12-19'));
  assert.deepEqual(a.ents.map((e) => [e.x, e.y]), b.ents.map((e) => [e.x, e.y]));
}
console.log('daily tests passed');
