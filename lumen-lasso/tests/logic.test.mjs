import assert from 'node:assert/strict';
import { segIntersect, pointInPoly, polyArea, distSqToSeg, Trail, createGame, step, spawn, loopScore, MOTE, THORN, EV, rng, worldSize } from '../logic.js';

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
console.log('all logic tests passed');
