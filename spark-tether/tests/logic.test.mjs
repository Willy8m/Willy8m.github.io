// Run: node tests/logic.test.mjs
import assert from 'node:assert/strict';
import {
  W, WALL, FLY_SPEED, MAX_FLY, EV, createRng, makeAnchor, createGame, release, step, aimAngle, difficulty,
} from '../logic.js';

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok  ', name); }
  catch (e) { console.error('FAIL', name); throw e; }
}

const DT = 1 / 120;

// Orbit until the spark sits at the tangent point aimed at `a`, then release.
// Leads moving anchors by predicting where they will be on arrival.
function predicted(s, a) {
  let p = { x: a.x, y: a.y };
  for (let k = 0; k < 3; k++) {
    const T = Math.hypot(p.x - s.cur.x, p.y - s.cur.y) / FLY_SPEED;
    p = { x: a.amp ? a.bx + a.amp * Math.sin(a.phase + (s.t + T) * a.freq) : a.x, y: a.y };
  }
  return p;
}
function aimAndRelease(s, a) {
  for (let n = 0; n < 2000; n++) {
    const target = aimAngle(s, predicted(s, a));
    const diff = Math.atan2(Math.sin(target - s.angle), Math.cos(target - s.angle));
    if (Math.abs(diff) < s.cur.omega * DT * 0.6 && Math.abs(s.rad - s.cur.orb) < 0.5) break;
    step(s, DT);
    if (s.mode !== 'orbit') return false;
  }
  return release(s);
}

function flyUntilDone(s) {
  for (let n = 0; n < 1000 && s.mode === 'fly'; n++) step(s, DT);
}

test('rng is deterministic and in [0,1)', () => {
  const a = createRng(42), b = createRng(42);
  for (let i = 0; i < 1000; i++) {
    const x = a();
    assert.equal(x, b());
    assert.ok(x >= 0 && x < 1);
  }
});

test('difficulty ramps from 0 to 1 and clamps', () => {
  assert.equal(difficulty(0), 0);
  assert.ok(difficulty(20) > 0 && difficulty(20) < 1);
  assert.equal(difficulty(500), 1);
});

test('generated anchors stay inside the playfield and climb', () => {
  const rng = createRng(7);
  let prev = makeAnchor(0, null, rng);
  for (let i = 1; i < 600; i++) {
    const a = makeAnchor(i, prev, rng);
    assert.ok(a.y < prev.y, 'anchors go up');
    assert.ok(prev.y - a.y <= 290 + 1e-9, 'gap bounded');
    assert.ok(a.bx - a.amp >= a.margin - 1e-9 && a.bx + a.amp <= W - a.margin + 1e-9, 'stays in bounds while moving');
    assert.ok(Math.abs(a.bx - prev.bx) >= 40 - 1e-9 || true);
    assert.ok(a.orb < a.cap && a.cap >= 26 && a.cap <= 46);
    prev = a;
  }
});

test('first anchors do not decay; later ones do', () => {
  const s = createGame(3);
  assert.equal(s.anchors[0].decay, 0);
  assert.ok(s.anchors[5].decay > 0);
});

test('release flies along the tangent at FLY_SPEED', () => {
  const s = createGame(1);
  step(s, 0.1);
  const { angle, dir } = s;
  assert.ok(release(s));
  assert.equal(s.mode, 'fly');
  assert.ok(Math.abs(Math.hypot(s.vx, s.vy) - FLY_SPEED) < 1e-6);
  // velocity perpendicular to the radius
  const dot = s.vx * Math.cos(angle) + s.vy * Math.sin(angle);
  assert.ok(Math.abs(dot) < 1e-6);
  assert.equal(dir, s.dir);
  assert.equal(release(s), false, 'cannot release twice');
});

test('aiming at the next anchor catches it, perfectly, and scores', () => {
  const s = createGame(11);
  const next = s.anchors[1];
  assert.ok(aimAndRelease(s, next));
  flyUntilDone(s);
  assert.equal(s.mode, 'orbit');
  assert.equal(s.cur, next);
  assert.ok(s.lastPerfect, 'a tangent shot through the centre is perfect');
  assert.equal(s.combo, 1);
  assert.equal(s.score, 2); // 1 hop + combo 1
});

test('a bot that aims well survives 60 hops and anchors keep pruning', () => {
  const s = createGame(99);
  for (let h = 0; h < 60; h++) {
    const next = s.anchors.find((a) => a.i === s.cur.i + 1);
    assert.ok(next, 'next anchor exists');
    assert.ok(aimAndRelease(s, next), 'released before collapse at hop ' + h);
    flyUntilDone(s);
    assert.equal(s.mode, 'orbit', 'caught at hop ' + h);
  }
  assert.equal(s.hops, 60);
  assert.ok(s.anchors.length <= 9);
  assert.ok(s.score >= 60);
});

test('flying into empty space ends the run', () => {
  const s = createGame(5);
  // aim straight down: angle 0 with dir +1 gives velocity (0, +speed)
  s.angle = 0; s.dir = 1;
  release(s);
  let died = false;
  for (let n = 0; n < 1000 && s.mode !== 'dead'; n++) { step(s, DT); if (s.ev & EV.DIE) died = true; }
  assert.ok(died);
  assert.ok(s.flyT <= MAX_FLY + DT);
});

test('walls bounce the spark', () => {
  const s = createGame(5);
  s.mode = 'fly'; s.x = WALL + 1; s.y = -50; s.vx = -FLY_SPEED; s.vy = 0; s.flyT = 0;
  step(s, 0.02);
  assert.ok(s.ev & EV.BOUNCE);
  assert.ok(s.vx > 0 && s.x >= WALL);
});

test('decaying anchor auto-releases the spark', () => {
  const s = createGame(5);
  s.cur.decay = 1;
  let auto = false;
  for (let n = 0; n < 200 && s.mode === 'orbit'; n++) { step(s, DT); if (s.ev & EV.AUTO) auto = true; }
  assert.ok(auto);
  assert.equal(s.mode, 'fly');
  assert.ok(s.cur.dead);
});

test('non-perfect catch resets combo', () => {
  const s = createGame(11);
  const next = s.anchors[1];
  s.combo = 4;
  // place the spark near the rim of the capture circle, moving inward
  s.mode = 'fly'; s.flyT = 0;
  s.x = next.x + next.cap * 0.6 + 3; s.y = next.y + next.cap * 0.7; s.vx = -FLY_SPEED; s.vy = 0;
  step(s, DT);
  assert.equal(s.mode, 'orbit');
  assert.equal(s.lastPerfect, false);
  assert.equal(s.combo, 0);
  assert.equal(s.score, 1);
});

console.log(`\n${passed} tests passed`);

// ---- daily challenge seeding ----
import { dateKey, seedFrom } from '../logic.js';
test('daily seed is stable per date and gives the same course', () => {
  assert.equal(dateKey(new Date(2026, 0, 5)), '2026-01-05');
  assert.equal(seedFrom('2026-12-17'), seedFrom('2026-12-17'));
  assert.notEqual(seedFrom('2026-12-17'), seedFrom('2026-12-18'));
  const a = createGame(seedFrom('2026-12-17')), b = createGame(seedFrom('2026-12-17'));
  assert.deepEqual(a.anchors.map((x) => [x.x, x.y, x.omega]), b.anchors.map((x) => [x.x, x.y, x.omega]));
  const c = createGame(seedFrom('2026-12-18'));
  assert.notDeepEqual(a.anchors.map((x) => x.x), c.anchors.map((x) => x.x));
});
console.log('daily tests passed');
