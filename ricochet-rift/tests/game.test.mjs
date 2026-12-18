// Run: node tests/game.test.mjs
import assert from 'node:assert/strict';
import * as G from '../game.js';

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('ok -', name); };

test('rng is deterministic', () => {
  const a = G.mulberry32(42), b = G.mulberry32(42);
  for (let i = 0; i < 10; i++) assert.equal(a(), b());
});

test('levels are deterministic, in bounds, non-overlapping', () => {
  for (let lvl = 1; lvl <= 30; lvl++) {
    const p = G.levelParams(lvl);
    const a = G.generateLevel(lvl, 1234 + lvl), b = G.generateLevel(lvl, 1234 + lvl);
    assert.deepEqual(a, b);
    assert.ok(a.targets.length >= Math.min(3, p.targets));
    assert.ok(a.targets.length <= p.targets);
    for (const t of a.targets) {
      assert.ok(t.bx - t.amp - G.TARGET_R >= 0 && t.bx + t.amp + G.TARGET_R <= G.W, 'target x in bounds');
      assert.ok(t.y > 40 && t.y < G.H - 150);
      for (const w of a.walls) {
        const cx = Math.max(w.x, Math.min(t.bx, w.x + w.w)), cy = Math.max(w.y, Math.min(t.y, w.y + w.h));
        assert.ok(Math.hypot(t.bx - cx, t.y - cy) >= G.TARGET_R + t.amp, 'target clear of wall');
      }
    }
    for (const w of a.walls) assert.ok(w.x >= 0 && w.x + w.w <= G.W && w.y + w.h < a.shooter.y - 60);
  }
});

test('difficulty ramps', () => {
  const p1 = G.levelParams(1), p12 = G.levelParams(12);
  assert.ok(p12.targets > p1.targets);
  assert.ok(p12.maxBounces < p1.maxBounces);
  assert.ok(p12.previewBounces < p1.previewBounces);
  assert.equal(p1.walls, 0);
});

test('ball reflects off the side wall', () => {
  const lv = { shooter: { x: 100, y: 300 }, walls: [], bumpers: [], targets: [], maxBounces: 5 };
  const b = G.makeBall();
  G.launch(b, lv, Math.PI - 0.3); // up-left
  const ev = [];
  for (let i = 0; i < 60 && !ev.length; i++) G.stepBall(b, lv, 1 / 60, (t) => ev.push(t), false);
  assert.ok(ev.includes('bounce'));
  assert.ok(b.vx > 0, 'moving right after left wall');
});

test('ball reflects off a rect wall', () => {
  const lv = { shooter: { x: 180, y: 400 }, walls: [{ x: 100, y: 200, w: 160, h: 12, flash: 0 }], bumpers: [], targets: [], maxBounces: 5 };
  const b = G.makeBall();
  G.launch(b, lv, Math.PI / 2);
  for (let i = 0; i < 30 && b.vy < 0; i++) G.stepBall(b, lv, 1 / 60, null, false);
  assert.ok(b.vy > 0, 'bounced down');
  assert.ok(b.y > 212, 'stayed below the wall');
  assert.equal(lv.walls[0].flash, 1);
});

test('ball dies after exceeding max bounces', () => {
  const lv = { shooter: { x: 180, y: 600 }, walls: [], bumpers: [], targets: [], maxBounces: 0 };
  const b = G.makeBall();
  G.launch(b, lv, Math.PI / 2);
  let last = '';
  for (let i = 0; i < 120 && b.alive; i++) G.stepBall(b, lv, 1 / 60, (t) => { last = t; }, false);
  assert.equal(b.alive, false);
  assert.equal(last, 'spent');
});

test('hits score with combo and bank bonus', () => {
  assert.equal(G.scoreHit(1, 0), 50);
  assert.equal(G.scoreHit(2, 1), 125);
  assert.equal(G.clearBonus(3, 1), 550);
  assert.equal(G.clearShots(1), 2);
  assert.equal(G.clearShots(3), 1);
});

test('straight shot through a column clears the level with a sweep', () => {
  const g = G.createGame(7);
  g.lv = { level: 1, shooter: { x: 180, y: 600 }, walls: [], bumpers: [], maxBounces: 4, previewBounces: 2,
    targets: [{ x: 180, y: 300, bx: 180, amp: 0, freq: 0, phase: 0, alive: true }, { x: 180, y: 150, bx: 180, amp: 0, freq: 0, phase: 0, alive: true }] };
  assert.ok(G.fire(g, Math.PI / 2));
  assert.equal(g.shots, 2);
  const ev = [];
  for (let i = 0; i < 200 && g.phase === 'flying'; i++) G.update(g, 1 / 60, (t) => ev.push(t));
  assert.equal(g.phase, 'clear');
  assert.deepEqual(ev.filter((e) => e === 'hit').length, 2);
  assert.equal(g.score, 50 + 100 + G.clearBonus(1, 1));
  assert.equal(g.shots, 4);
  G.nextLevel(g);
  assert.equal(g.level, 2);
  assert.equal(g.phase, 'aim');
});

test('running out of shots ends the game', () => {
  const g = G.createGame(9);
  g.lv.targets.forEach((t) => { t.x = t.bx = 5000; }); // unreachable
  let over = false;
  for (let s = 0; s < 3; s++) {
    assert.ok(G.fire(g, 1.2));
    for (let i = 0; i < 1000 && g.phase === 'flying'; i++) G.update(g, 1 / 60, (t) => { if (t === 'over') over = true; });
  }
  assert.equal(g.phase, 'over');
  assert.ok(over);
  assert.equal(G.fire(g, 1.2), false);
});

test('random shots always terminate and stay in bounds', () => {
  for (let lvl = 1; lvl <= 20; lvl++) {
    const lv = G.generateLevel(lvl, lvl * 31);
    const rnd = G.mulberry32(lvl);
    for (let k = 0; k < 40; k++) {
      const b = G.makeBall();
      G.launch(b, lv, G.MIN_ANGLE + rnd() * (G.MAX_ANGLE - G.MIN_ANGLE));
      let steps = 0;
      while (b.alive && steps < 1000) {
        G.stepBall(b, lv, 1 / 60, null, false); steps++;
        assert.ok(b.x >= 0 && b.x <= G.W && b.y >= 0, 'in bounds');
      }
      assert.equal(b.alive, false);
    }
  }
});

test('preview path matches the real flight', () => {
  const lv = G.generateLevel(4, 99);
  const out = new Float32Array(1600);
  const n = G.previewPath(lv, 1.1, out);
  assert.ok(n > 41);
  const b = G.makeBall();
  G.launch(b, lv, 1.1);
  for (let i = 0; i < 40; i++) G.stepBall(b, lv, 1 / 240, null, true);
  assert.ok(Math.abs(out[80] - b.x) < 0.01 && Math.abs(out[81] - b.y) < 0.01);
  assert.equal(G.clampAngle(-1), G.MIN_ANGLE);
});

console.log(`\n${passed} tests passed`);
