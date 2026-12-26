import assert from 'node:assert/strict';
import * as L from '../logic.js';

let n = 0;
const test = (name, fn) => { fn(); n++; console.log('ok -', name); };

test('generation is deterministic', () => {
  assert.deepEqual(L.generateHole(42, 3), L.generateHole(42, 3));
});

test('every hole in many courses is playable', () => {
  for (let seed = 1; seed <= 150; seed++) {
    const c = L.generateCourse(seed);
    assert.equal(c.length, L.HOLES);
    for (const h of c) {
      assert.ok(L.pathLength(h) > 0, `seed ${seed} hole ${h.index}`);
      assert.ok(h.par >= 2 && h.par <= 5);
      for (const w of h.water) assert.ok(Math.hypot(w.x - h.tee.x, w.y - h.tee.y) > w.r + L.BALL_R);
    }
  }
});

test('difficulty rises: later holes have more stuff', () => {
  let early = 0, late = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const c = L.generateCourse(seed);
    const count = (h) => h.walls.length + h.bumpers.length + h.sand.length + h.water.length + h.movers.length * 2;
    early += count(c[0]) + count(c[1]);
    late += count(c[7]) + count(c[8]);
  }
  assert.ok(late > early * 1.5, `${early} vs ${late}`);
});

function simulate(h, b, maxT = 10) {
  const ev = L.createEvents();
  let t = 0;
  while (t < maxT) {
    const moving = L.stepBall(h, b, t, 1 / 240, ev);
    t += 1 / 240;
    if (!moving) break;
  }
  return ev;
}

const empty = () => ({ walls: [], bumpers: [], sand: [], water: [], movers: [], tee: { x: 50, y: 146 }, cup: { x: 50, y: 22 } });

test('ball slows and stops on grass', () => {
  const h = empty(); h.cup = { x: 5, y: 5 };
  const b = L.createBall(50, 150);
  Object.assign(b, L.shotVelocity(-Math.PI / 2, 0.5));
  simulate(h, b);
  assert.equal(b.vx, 0); assert.equal(b.vy, 0);
  assert.ok(b.y < 150 && b.y > 50, String(b.y));
});

test('full power roughly crosses the field', () => {
  const h = empty(); h.cup = { x: 5, y: 5 };
  const b = L.createBall(50, 155);
  Object.assign(b, L.shotVelocity(-Math.PI / 2, 1));
  simulate(h, b);
  assert.ok(b.y < 40, String(b.y));
});

test('gentle putt toward cup sinks', () => {
  const h = empty();
  const b = L.createBall(50, 40);
  Object.assign(b, L.shotVelocity(-Math.PI / 2, 0.35));
  const ev = simulate(h, b);
  assert.ok(ev.sunk);
});

test('ball never escapes the field or walls', () => {
  const h = empty(); h.cup = { x: -50, y: -50 };
  h.walls.push({ x: 20, y: 60, w: 60, h: 5 });
  for (let a = 0; a < 32; a++) {
    const b = L.createBall(50, 100);
    Object.assign(b, L.shotVelocity((a / 32) * Math.PI * 2, 1));
    simulate(h, b);
    assert.ok(b.x >= 0 && b.x <= L.W && b.y >= 0 && b.y <= L.H);
    assert.ok(L.distToRect(b.x, b.y, h.walls[0]) >= L.BALL_R - 1e-6);
  }
});

test('water splashes, sand flags', () => {
  const h = empty(); h.cup = { x: -50, y: -50 };
  h.water.push({ x: 50, y: 80, r: 10 });
  const b = L.createBall(50, 140);
  Object.assign(b, L.shotVelocity(-Math.PI / 2, 0.9));
  assert.ok(simulate(h, b).splash);
  const h2 = empty(); h2.cup = { x: -50, y: -50 };
  h2.sand.push({ x: 50, y: 120, r: 10 });
  const b2 = L.createBall(50, 140);
  Object.assign(b2, L.shotVelocity(-Math.PI / 2, 0.9));
  assert.ok(simulate(h2, b2).sand);
});

test('bumper kicks the ball back', () => {
  const h = empty(); h.cup = { x: -50, y: -50 };
  h.bumpers.push({ x: 50, y: 100, r: 4 });
  const b = L.createBall(50, 130);
  Object.assign(b, L.shotVelocity(-Math.PI / 2, 0.4));
  const ev = simulate(h, b);
  assert.equal(ev.bumper, 0);
  assert.ok(b.y > 104);
});

test('scoring helpers', () => {
  assert.equal(L.scoreName(1, 3), 'Hole in one!');
  assert.equal(L.scoreName(2, 3), 'Birdie!');
  assert.equal(L.scoreName(3, 3), 'Par');
  assert.equal(L.scoreName(6, 3), '+3');
  assert.equal(L.formatRelative(0), 'E');
  assert.equal(L.formatRelative(-2), '-2');
  assert.equal(L.relativeTotal([{ strokes: 2, par: 3 }, { strokes: 5, par: 3 }]), 1);
  assert.ok(L.isNewBest(-1, null));
  assert.ok(L.isNewBest(-1, 0));
  assert.ok(!L.isNewBest(2, 0));
});

test('obstacles never overlap: movers sweep clear, ponds and sand stay apart', () => {
  for (let seed = 1; seed <= 200; seed++) {
    for (const h of L.generateCourse(seed)) {
      for (let i = 0; i < h.movers.length; i++) {
        const track = L.moverTrack(h.movers[i]);
        assert.ok(track.x >= 0 && track.x + track.w <= L.W, 'mover leaves the course');
        const rest = { ...h, movers: h.movers.filter((_, j) => j !== i) };
        assert.ok(L.isClear(rest, track, L.BALL_R * 2, 0.4), `seed ${seed} hole ${h.index} mover hits something`);
      }
      for (const s of h.sand) for (const w of h.water) assert.ok(Math.hypot(s.x - w.x, s.y - w.y) > s.r + w.r, 'sand overlaps water');
    }
  }
});

test('course codes round-trip and the daily seed is stable', () => {
  for (const seed of [0, 1, 7, 123456789, 999999999, 0xffffffff]) assert.equal(L.codeToSeed(L.seedToCode(seed)), seed);
  assert.equal(L.codeToSeed(' abc '), parseInt('ABC', 36));
  for (const bad of ['', 'ab-c', 'ZZZZZZZZ', null, 42, 'é']) assert.equal(L.codeToSeed(bad), null);
  assert.equal(L.dateKey(new Date(2026, 0, 5)), '2026-01-05');
  assert.equal(L.dailySeed('2026-12-26'), L.dailySeed('2026-12-26'));
  assert.notEqual(L.dailySeed('2026-12-26'), L.dailySeed('2026-12-27'));
  assert.ok(L.dailySeed('2026-12-26') < 1e9);
});

console.log(`\n${n} tests passed`);

// Regression: a slow ball pressed against a wall next to the cup must still come to rest.
{
  const h = { walls: [{ x: 40, y: 26, w: 20, h: 3 }], bumpers: [], sand: [], water: [], movers: [], tee: { x: 50, y: 146 }, cup: { x: 50, y: 22 } };
  const b = L.createBall(50, 31.3); b.vy = -10;
  const ev = L.createEvents();
  let t = 0, moving = true;
  while (moving && t < 20) { moving = L.stepBall(h, b, t, 1 / 240, ev); t += 1 / 240; }
  assert.ok(!moving, 'ball keeps creeping against a wall near the cup');
  console.log('ok - ball near cup behind a wall stops');
}
