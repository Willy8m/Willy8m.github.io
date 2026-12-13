import assert from 'node:assert/strict';
import { CFG, createMatch, step, collide, arenaRadius, wrapAngle, cpuInput, isOut, startRound } from '../logic.js';

let n = 0;
const test = (name, fn) => { fn(); n++; console.log('ok -', name); };

test('wrapAngle stays in [-pi, pi)', () => {
  for (const a of [0, 4, -4, 10, -10, Math.PI * 7]) {
    const w = wrapAngle(a);
    assert.ok(w >= -Math.PI && w < Math.PI);
    assert.ok(Math.abs(Math.sin(w) - Math.sin(a)) < 1e-9);
  }
});

test('arena shrinks after delay and clamps', () => {
  assert.equal(arenaRadius(0), CFG.R0);
  assert.equal(arenaRadius(CFG.SHRINK_DELAY), CFG.R0);
  assert.ok(arenaRadius(CFG.SHRINK_DELAY + 5) < CFG.R0);
  assert.equal(arenaRadius(1000), CFG.RMIN);
});

test('collision separates discs and transfers momentum', () => {
  const a = { x: 0, y: 0, vx: 100, vy: 0, hold: false, squash: 0 };
  const b = { x: 15, y: 0, vx: 0, vy: 0, hold: false, squash: 0 };
  const s = collide(a, b);
  assert.ok(s > 0);
  assert.ok(Math.hypot(b.x - a.x, b.y - a.y) >= CFG.RAD * 2 - 1e-9);
  assert.ok(b.vx > a.vx, 'struck disc moves faster');
  assert.ok(b.vx > 100, 'restitution > 1 gives a juicy knock');
  const c = { x: 0, y: 0, vx: -10, vy: 0, hold: false, squash: 0 };
  const d = { x: 15, y: 0, vx: 0, vy: 0, hold: false, squash: 0 };
  assert.equal(collide(c, d), 0, 'separating discs do not bounce');
});

test('countdown then play; held input does not move during countdown', () => {
  const m = createMatch({ seed: 3 });
  const x0 = m.players[0].x;
  for (let i = 0; i < 60; i++) step(m, 1 / 60, true, false);
  assert.equal(m.players[0].x, x0);
  for (let i = 0; i < 60; i++) step(m, 1 / 60, true, false);
  assert.equal(m.phase, 'play');
});

test('boosting drains stamina and exhausts', () => {
  const m = createMatch({ seed: 4 });
  m.phase = 'play';
  const p = m.players[0];
  for (let i = 0; i < 120 && !p.tired; i++) step(m, 1 / 60, true, false);
  assert.ok(p.tired || p.out);
  const a = p.a;
  step(m, 1 / 60, true, false);
  if (!p.out) assert.notEqual(p.a, a, 'exhausted player spins instead of boosting');
});

test('release reverses spin direction', () => {
  const m = createMatch({ seed: 5 });
  m.phase = 'play';
  const s = m.players[1].spin;
  step(m, 1 / 60, false, true);
  step(m, 1 / 60, false, false);
  assert.equal(m.players[1].spin, -s);
});

test('ring-out awards the round to the other player', () => {
  const m = createMatch({ seed: 6 });
  m.phase = 'play';
  m.players[1].x = CFG.R0 + 20; m.players[1].y = 0;
  step(m, 1 / 60, false, false);
  assert.equal(m.phase, 'roundover');
  assert.deepEqual(m.score, [1, 0]);
  assert.ok(isOut(m.players[1], m.radius));
  for (let i = 0; i < 200 && m.phase === 'roundover'; i++) step(m, 1 / 60, false, false);
  assert.equal(m.phase, 'countdown');
  assert.equal(m.round, 2);
  assert.equal(m.players[1].out, false);
});

test('match ends at WIN_ROUNDS', () => {
  const m = createMatch({ seed: 7 });
  for (let r = 0; r < CFG.WIN_ROUNDS; r++) {
    m.phase = 'play'; m.players[0].x = -500;
    step(m, 1 / 60, false, false);
    for (let i = 0; i < 200 && m.phase === 'roundover'; i++) step(m, 1 / 60, false, false);
  }
  assert.equal(m.matchWinner, 1);
  assert.equal(m.phase, 'matchover');
});

function cpuDuel(levelA, levelB, seed) {
  const m = createMatch({ seed });
  const memA = { timer: 0, press: false }, memB = { timer: 0, press: false };
  let frames = 0;
  while (m.phase !== 'matchover' && frames < 60 * 600) {
    if (m.phase === 'countdown') { memA.timer = memB.timer = 0; }
    const a = cpuInput(m, 0, 1 / 60, levelA, memA);
    const b = cpuInput(m, 1, 1 / 60, levelB, memB);
    step(m, 1 / 60, a, b);
    frames++;
  }
  return { winner: m.matchWinner, frames, rounds: m.round };
}

test('CPU matches always finish within a few minutes', () => {
  for (let s = 1; s <= 30; s++) {
    const r = cpuDuel(1 + (s % 8), 1 + ((s * 3) % 8), s);
    assert.ok(r.winner >= 0, 'match finished');
    assert.ok(r.frames < 60 * 300, 'under 5 minutes, got ' + (r.frames / 60).toFixed(0) + 's');
  }
});

test('higher CPU level beats a low one most of the time', () => {
  let wins = 0;
  for (let s = 1; s <= 40; s++) {
    const swap = s % 2 === 0;
    const r = cpuDuel(swap ? 1 : 8, swap ? 8 : 1, 100 + s);
    if (r.winner === (swap ? 1 : 0)) wins++;
  }
  console.log('   level 8 vs 1 wins:', wins, '/ 40');
  assert.ok(wins >= 26);
});

console.log(n, 'tests passed');
