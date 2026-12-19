import assert from 'node:assert/strict';
import { createState, step, gust, H, W, puffTarget, gravityFor, hitPoints, LEVEL_TIME, mulberry32 } from '../logic.js';

// rng deterministic
const a = mulberry32(5), b = mulberry32(5);
assert.equal(a(), b());

// initial state
let s = createState(1);
assert.equal(s.lives, 3);
assert.equal(s.puffs.filter((p) => p.alive).length, 1);
assert.equal(puffTarget(1), 1); assert.equal(puffTarget(2), 2); assert.equal(puffTarget(4), 3); assert.equal(puffTarget(9), 4);
assert.ok(gravityFor(5) > gravityFor(1));
assert.equal(hitPoints(1), 1); assert.equal(hitPoints(5), 2);

// gust below a puff lifts it and scores
s = createState(2);
const p = s.puffs[0];
p.x = 180; p.y = 400; p.vy = 200; p.vx = 0;
assert.equal(gust(s, 180, 440), 1);
assert.ok(p.vy < -200, 'puff should move up, vy=' + p.vy);
assert.equal(s.combo, 1);
assert.equal(s.score, 1);
// gust from left pushes right
p.vx = 0;
gust(s, 140, 420);
assert.ok(p.vx > 0);
assert.equal(s.combo, 2);
// miss resets combo
assert.equal(gust(s, 20, 20), 0);
assert.equal(s.combo, 0);

// falling puff loses a life and respawns
s = createState(3);
let steps = 0;
while (s.lives === 3 && steps < 2000) { step(s, 1 / 60); steps++; }
assert.equal(s.lives, 2);
assert.ok(s.events.some((e) => e.type === 'drop'));
s.events.length = 0;
for (let i = 0; i < 120; i++) step(s, 1 / 60);
assert.ok(s.puffs[0].alive, 'puff respawned');

// game over after 3 drops; step does nothing afterwards
s = createState(4);
steps = 0;
while (!s.over && steps < 20000) { step(s, 1 / 60); steps++; }
assert.ok(s.over);
assert.equal(s.lives, 0);
const t = s.time; step(s, 1); assert.equal(s.time, t);
assert.equal(gust(s, 0, 0), 0);

// walls keep puffs in bounds
s = createState(5);
s.puffs[0].x = 10; s.puffs[0].vx = -500;
step(s, 1 / 60);
assert.ok(s.puffs[0].x >= s.puffs[0].r);

// a perfect juggler survives & levels up, more puffs join
s = createState(6);
for (let i = 0; i < 60 * LEVEL_TIME * 2.2; i++) {
  for (const q of s.puffs) if (q.alive && q.y > H * 0.6 && q.vy > 0) gust(s, q.x, q.y + 30);
  // remove thorns to isolate the juggling check
  for (const th of s.thorns) th.alive = false;
  step(s, 1 / 60);
  s.events.length = 0;
}
assert.equal(s.level, 3);
assert.equal(s.lives, 3, 'perfect juggler should not drop');
assert.equal(s.puffs.filter((q) => q.alive).length, 2);
assert.ok(s.score > 20);

// star pickup
s = createState(7);
const st = s.stars[0];
st.alive = true; st.life = 5; st.x = s.puffs[0].x; st.y = s.puffs[0].y;
const before = s.score;
step(s, 1 / 60);
assert.ok(s.score >= before + 5);
assert.ok(!st.alive);

// thorn pops a puff
s = createState(8);
s.level = 3; s.time = LEVEL_TIME * 2;
const q = s.puffs[0]; q.y = 300; q.vy = 0;
const th = s.thorns[0]; th.alive = true; th.x = q.x; th.y = 300; th.vx = 0; th.phase = 0;
step(s, 1 / 60);
assert.equal(s.lives, 2);
assert.ok(s.events.some((e) => e.type === 'pop'));
assert.ok(W > 0);
console.log('all logic tests passed');
