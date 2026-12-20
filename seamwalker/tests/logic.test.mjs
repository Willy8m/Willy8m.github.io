import assert from 'node:assert/strict';
import {
  createState, step, flip, effectiveSide, playerLift, speedAt, reactGap, multFor, score,
  FLIP_TIME, PLAYER_W, genPattern, BASE_SPEED, MAX_SPEED, DRIFTER_R, drifterY, mulberry32,
} from '../logic.js';

const DT = 1 / 60;

// rng deterministic
{ const a = mulberry32(9), b = mulberry32(9); assert.equal(a(), b()); }

// speed ramps and caps
assert.equal(speedAt(0), BASE_SPEED);
assert.ok(speedAt(30) > speedAt(10));
assert.equal(speedAt(1e6), MAX_SPEED);
assert.equal(multFor(0), 1); assert.equal(multFor(5), 2); assert.equal(multFor(100), 5);

// flipping: hitbox switches halfway, visual lift eases
{
  const s = createState(1);
  s.obstacles.length = 0; s.pickups.length = 0; s.drifters.length = 0; s.genX = 1e9;
  assert.equal(flip(s, 1), false, 'already on top');
  assert.equal(flip(s), true);
  assert.equal(s.side, -1);
  assert.equal(effectiveSide(s), 1);
  step(s, FLIP_TIME * 0.6);
  assert.equal(effectiveSide(s), -1);
  assert.ok(playerLift(s) < 0.5 && playerLift(s) > -1);
  // buffered input while mid-flip
  flip(s, 1);
  assert.equal(s.queued, 1);
  step(s, FLIP_TIME);
  assert.equal(s.side, 1);
  assert.ok(s.flipT >= 0, 'queued flip started');
  step(s, FLIP_TIME); step(s, DT);
  assert.equal(s.flipT, -1);
  assert.equal(s.ev.flips, 2);
}

// collision kills only on the same side
{
  const s = createState(2);
  s.obstacles.length = 0; s.pickups.length = 0; s.drifters.length = 0; s.genX = 1e9;
  s.obstacles.push({ x: 20, w: 40, side: -1, h: 40, passed: false, seed: 0 });
  for (let i = 0; i < 20; i++) step(s, DT);
  assert.ok(s.alive, 'block below does not hurt a runner above');
  s.obstacles.push({ x: s.x + 30, w: 40, side: 1, h: 40, passed: false, seed: 0 });
  for (let i = 0; i < 20 && s.alive; i++) step(s, DT);
  assert.equal(s.alive, false);
  assert.equal(s.ev.dead, 1);
  const x = s.x; step(s, DT); assert.equal(s.x, x, 'dead state is frozen');
}

// pickups score, multiply, and missing one breaks the combo
{
  const s = createState(3);
  s.obstacles.length = 0; s.pickups.length = 0; s.drifters.length = 0; s.genX = 1e9;
  for (let i = 0; i < 6; i++) s.pickups.push({ x: 30 + i * 30, side: 1, taken: false, done: false });
  s.pickups.push({ x: 260, side: -1, taken: false, done: false });
  for (let i = 0; i < 70; i++) step(s, DT);
  assert.equal(s.shards, 6);
  assert.equal(s.bestCombo, 6);
  assert.equal(s.bonus, 10 * 4 + 20 * 2);
  assert.equal(s.combo, 0, 'missed shard resets combo');
  assert.equal(s.mult, 1);
  assert.ok(score(s) >= s.bonus);
}

// close call: flip away just before a block
{
  const s = createState(4);
  s.obstacles.length = 0; s.pickups.length = 0; s.drifters.length = 0; s.genX = 1e9;
  s.obstacles.push({ x: 60, w: 30, side: 1, h: 40, passed: false, seed: 0 });
  while (s.x + PLAYER_W / 2 < 60 - speedAt(s.t) * FLIP_TIME * 0.55) step(s, DT);
  flip(s);
  for (let i = 0; i < 30; i++) step(s, DT);
  assert.ok(s.alive);
  assert.equal(s.closeCalls, 1);
}

// drifters: deadly only on the side they are on
{
  const s = createState(5);
  s.obstacles.length = 0; s.pickups.length = 0; s.drifters.length = 0; s.genX = 1e9;
  s.drifters.push({ x: 100, phase: -Math.PI / 2, freq: 0, passed: false }); // always below
  for (let i = 0; i < 40; i++) step(s, DT);
  assert.ok(s.alive);
  s.drifters.push({ x: s.x + 40, phase: Math.PI / 2, freq: 0, passed: false }); // always above
  for (let i = 0; i < 40 && s.alive; i++) step(s, DT);
  assert.equal(s.alive, false);
}

// generator invariants: generate a long course directly
for (let seed = 1; seed <= 60; seed++) {
  const s = createState(seed);
  s.x = 0;
  const blocks = [];
  const drifters = [];
  for (let n = 0; n < 400; n++) {
    s.t = n * 0.3; // pretend time keeps up
    const ob = s.obstacles.length, dr = s.drifters.length;
    genPattern(s);
    for (let i = ob; i < s.obstacles.length; i++) blocks.push({ ...s.obstacles[i] });
    for (let i = dr; i < s.drifters.length; i++) drifters.push({ x: s.drifters[i].x });
  }
  const minGap = reactGap(BASE_SPEED);
  const items = blocks.map((b) => ({ a: b.x, b: b.x + b.w, side: b.side }))
    .concat(drifters.map((d) => ({ a: d.x - DRIFTER_R, b: d.x + DRIFTER_R, side: 0 })))
    .sort((p, q) => p.a - q.a);
  for (let i = 1; i < items.length; i++) {
    const p = items[i - 1], q = items[i];
    assert.ok(q.a >= p.b - 1e-6, `seed ${seed}: items overlap`);
    if (p.side !== q.side || p.side === 0) {
      assert.ok(q.a - p.b >= minGap - 1e-6, `seed ${seed}: side switch gap ${q.a - p.b} < ${minGap}`);
    }
  }
  // shards never sit inside a block on their own side
  for (const p of s.pickups) {
    for (const b of blocks) {
      if (b.side === p.side) assert.ok(p.x + 10 <= b.x || p.x - 10 >= b.x + b.w, `seed ${seed}: shard inside block`);
    }
  }
}

// an autopilot that looks ahead survives a long run => course is fair
function autopilot(s) {
  const v = speedAt(s.t);
  const horizon = v * (FLIP_TIME + 0.06) + PLAYER_W;
  const pl = s.x - PLAYER_W / 2;
  const danger = (side, from, to) => {
    for (const o of s.obstacles) if (o.side === side && o.x < s.x + to && o.x + o.w > pl + from) return true;
    for (const d of s.drifters) {
      if (d.x + DRIFTER_R > pl && d.x - DRIFTER_R < s.x + to) {
        const dtA = Math.max(0, (d.x - DRIFTER_R - s.x - PLAYER_W / 2) / v);
        const dtB = (d.x + DRIFTER_R - pl) / v;
        for (let k = 0; k <= 8; k++) {
          const y = drifterY(d, s.t + dtA + ((dtB - dtA) * k) / 8);
          if (Math.abs(y) > 0.1 && (y > 0 ? 1 : -1) === side) return true;
        }
      }
    }
    return false;
  };
  if (s.flipT >= 0) return;
  if (danger(s.side, 0, horizon) && !danger(-s.side, 0, horizon)) flip(s);
}
let survived = 0;
for (let seed = 1; seed <= 25; seed++) {
  const s = createState(seed * 7919);
  while (s.alive && s.t < 120) { autopilot(s); step(s, DT); }
  if (s.alive) survived++;
  assert.ok(s.obstacles.length < 200 && s.pickups.length < 300, 'entities are recycled');
}
assert.ok(survived >= 20, `autopilot survived ${survived}/25`);

console.log(`all logic tests passed (autopilot survived ${survived}/25 two-minute runs)`);
