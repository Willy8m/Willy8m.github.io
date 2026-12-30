// Run with: node tests/logic.test.mjs
import assert from 'node:assert/strict';
import {
  createGame, step, echoState, roundTimeFor, gemPoints, placeGem, clearance,
  activeEchoCount, CFG, ARENA, MAX_SAMPLES, mulberry32, dailySeed, dayKey,
} from '../logic.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log('ok -', name);
}

// Steer straight toward the gem; returns number of steps used.
function chaseGem(g, maxSteps = 2000) {
  const startGems = g.gems;
  for (let i = 0; i < maxSteps && !g.over && g.gems === startGems; i++) {
    g.events.length = 0;
    step(g, g.gx - g.px, g.gy - g.py);
    if (g.gems !== startGems) return i + 1;
  }
  return -1;
}

test('rng is deterministic', () => {
  const a = mulberry32(42), b = mulberry32(42);
  for (let i = 0; i < 10; i++) assert.equal(a(), b());
});

test('new game is sane and gem respects distance and margins', () => {
  for (let s = 1; s < 50; s++) {
    const g = createGame(s);
    assert.equal(g.score, 0);
    assert.equal(g.over, false);
    const d = Math.hypot(g.gx - g.px, g.gy - g.py);
    assert.ok(d >= CFG.gemMinDist && d <= CFG.gemMaxDist, `seed ${s} dist ${d}`);
    assert.ok(g.gx >= CFG.gemMargin && g.gx <= ARENA - CFG.gemMargin);
    assert.ok(g.gy >= CFG.gemMargin && g.gy <= ARENA - CFG.gemMargin);
  }
});

test('round time shrinks to a floor', () => {
  assert.equal(roundTimeFor(0), CFG.maxRoundTime);
  assert.ok(roundTimeFor(5) < roundTimeFor(4));
  assert.equal(roundTimeFor(1000), CFG.minRoundTime);
});

test('gem points reward speed and streak', () => {
  assert.ok(gemPoints(5, 0) > gemPoints(1, 0));
  assert.ok(gemPoints(3, 10) > gemPoints(3, 0));
  assert.equal(gemPoints(-3, 0), 100);
});

test('walls clamp the player', () => {
  const g = createGame(3);
  g.invuln = 99;
  for (let i = 0; i < 300; i++) step(g, -1, -1);
  assert.equal(g.px, CFG.playerR);
  assert.equal(g.py, CFG.playerR);
});

test('diagonal input is normalised', () => {
  const g = createGame(3);
  for (let i = 0; i < 120; i++) step(g, 1, 1);
  assert.ok(Math.hypot(g.vx, g.vy) <= CFG.speed + 1e-6);
});

test('collecting a gem scores, records an echo and starts a new round', () => {
  const g = createGame(7);
  const start = { x: g.px, y: g.py };
  const steps = chaseGem(g);
  assert.ok(steps > 0);
  assert.equal(g.gems, 1);
  assert.equal(g.round, 1);
  assert.equal(g.frame, 0);
  assert.ok(g.score >= 100);
  assert.equal(activeEchoCount(g), 1);
  const e = g.echoes.find((x) => x.active);
  assert.equal(e.len, steps + 1);
  assert.equal(e.xs[0], Math.fround(start.x));
  assert.ok(g.events.some((ev) => ev.type === 'gem'));
  assert.equal(g.timeLeft, roundTimeFor(1));
});

test('echo replays the recorded path and loops with a gap', () => {
  const g = createGame(7);
  chaseGem(g);
  const e = g.echoes.find((x) => x.active);
  echoState(e, 0);
  assert.ok(e.visible);
  assert.equal(e.harmful, false); // harmless at loop start
  echoState(e, Math.floor(e.len / 2));
  assert.ok(e.visible && e.harmful);
  assert.equal(e.x, e.xs[Math.floor(e.len / 2)]);
  echoState(e, e.len + 1);
  assert.equal(e.visible, false);
  echoState(e, e.len + CFG.gapFrames + 5);
  assert.ok(e.visible);
  assert.equal(e.x, e.xs[5]);
});

test('touching a harmful echo ends the game', () => {
  const g = createGame(7);
  chaseGem(g);
  const e = g.echoes.find((x) => x.active);
  // put the player where the echo will be next frame, past invulnerability
  g.invuln = 0;
  const target = Math.floor(e.len / 2);
  g.frame = target - 1;
  g.px = e.xs[target]; g.py = e.ys[target]; g.vx = 0; g.vy = 0;
  g.events.length = 0;
  step(g, 0, 0);
  assert.equal(g.over, true);
  assert.equal(g.cause, 'echo');
  assert.ok(g.events.some((ev) => ev.type === 'death'));
});

test('invulnerability protects at round start', () => {
  const g = createGame(7);
  chaseGem(g);
  const e = g.echoes.find((x) => x.active);
  const target = Math.floor(e.len / 2);
  g.frame = target - 1;
  g.invuln = 0.5;
  g.px = e.xs[target]; g.py = e.ys[target]; g.vx = 0; g.vy = 0;
  step(g, 0, 0);
  assert.equal(g.over, false);
});

test('near miss awards points once per cooldown', () => {
  const g = createGame(11);
  chaseGem(g);
  const e = g.echoes.find((x) => x.active);
  g.invuln = 0;
  const target = Math.floor(e.len / 2);
  g.frame = target - 1;
  g.px = e.xs[target] + 40; g.py = e.ys[target]; g.vx = 0; g.vy = 0;
  // keep within bounds
  if (g.px > ARENA - CFG.playerR) g.px = e.xs[target] - 40;
  const before = g.score;
  g.events.length = 0;
  step(g, 0, 0);
  assert.equal(g.over, false);
  assert.equal(g.score, before + CFG.nearPoints);
  assert.equal(g.nearMisses, 1);
  step(g, 0, 0);
  assert.equal(g.nearMisses, 1);
});

test('running out of time ends the game', () => {
  const g = createGame(5);
  let n = 0;
  while (!g.over && n < 2000) { step(g, 0, 0); n++; }
  assert.equal(g.cause, 'time');
  assert.equal(n, Math.round(CFG.maxRoundTime * 60));
});

test('echo count is capped and the oldest retires', () => {
  const g = createGame(9);
  let retired = 0;
  for (let i = 0; i < CFG.maxEchoes + 3 && !g.over; i++) {
    g.invuln = 99; // ignore hazards for this structural test
    const startGems = g.gems;
    for (let s = 0; s < 3000 && g.gems === startGems; s++) {
      g.events.length = 0;
      g.invuln = 99;
      step(g, g.gx - g.px, g.gy - g.py);
      for (const ev of g.events) if (ev.type === 'retire') retired++;
    }
  }
  assert.equal(g.gems, CFG.maxEchoes + 3);
  assert.equal(activeEchoCount(g), CFG.maxEchoes);
  assert.equal(retired, 3);
  const borns = g.echoes.map((e) => e.born).sort((a, b) => a - b);
  assert.equal(borns[0], 3);
});

test('recording never overflows its buffer', () => {
  const g = createGame(2);
  g.invuln = 99;
  for (let i = 0; i < 5000 && !g.over; i++) step(g, Math.sin(i / 20), Math.cos(i / 31));
  assert.ok(g.rec.len <= MAX_SAMPLES);
});

test('gem placement prefers open space away from echoes', () => {
  const g = createGame(13);
  for (let i = 0; i < 6; i++) { g.invuln = 99; chaseGem(g); g.invuln = 99; }
  let total = 0;
  const rng = mulberry32(99);
  for (let i = 0; i < 40; i++) total += clearance(g, 70 + rng() * 860, 70 + rng() * 860);
  const avgRandom = total / 40;
  let placed = 0;
  for (let i = 0; i < 40; i++) { placeGem(g); placed += clearance(g, g.gx, g.gy); }
  assert.ok(placed / 40 > avgRandom, `${placed / 40} vs ${avgRandom}`);
});

test('daily seed is stable within a day and differs across days', () => {
  const a = new Date(2026, 11, 30, 1, 0), b = new Date(2026, 11, 30, 23, 0), c = new Date(2026, 11, 31, 9, 0);
  assert.equal(dailySeed(a), dailySeed(b));
  assert.notEqual(dailySeed(a), dailySeed(c));
  assert.equal(dayKey(a), '2026-12-30');
  const g1 = createGame(dailySeed(a)), g2 = createGame(dailySeed(b));
  assert.equal(g1.gx, g2.gx);
  assert.equal(g1.gy, g2.gy);
});

test('death by echo records which echo slot was responsible', () => {
  const g = createGame(9);
  assert.equal(g.killer, -1);
  assert.ok(chaseGem(g) > 0);
  // walk back along the echo path by standing still at its mid point
  const e = g.echoes.find((x) => x.active);
  const mid = e.len >> 1;
  g.px = e.xs[mid]; g.py = e.ys[mid]; g.vx = g.vy = 0; g.invuln = 0;
  for (let i = 0; i < 2000 && !g.over; i++) { g.events.length = 0; g.timeLeft = 5; step(g, 0, 0); }
  assert.equal(g.cause, 'echo');
  assert.equal(g.echoes[g.killer], e);
});

console.log(`\n${passed} tests passed`);
