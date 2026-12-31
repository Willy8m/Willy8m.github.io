// Run: node tests/logic.test.mjs
import assert from 'node:assert/strict';
import * as L from '../logic.js';

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('ok -', name); }

test('levels are deterministic, mirrored and in bounds', () => {
  for (let lv = 1; lv <= 12; lv++) {
    const a = L.makeLevel(lv, 42), b = L.makeLevel(lv, 42);
    assert.deepEqual(a, b);
    assert.ok(a.length >= 8);
    for (const br of a) {
      assert.ok(br.x >= 0 && br.x + br.w <= L.W);
      assert.ok(br.y + br.h < L.BREACH_Y);
      if (br.row > 0 || a.length >= 8) {
        const twin = a.find(o => o.row === br.row && o.col === L.COLS - 1 - br.col);
        assert.ok(twin, 'mirror twin exists');
      }
    }
  }
});

test('circleRect detects overlap and normal', () => {
  const n = { x: 0, y: 0 };
  assert.equal(L.circleRect(0, 0, 5, 20, 20, 10, 10, n), 0);
  const pen = L.circleRect(15, 25, 7, 20, 20, 10, 10, n);
  assert.ok(pen > 0);
  assert.deepEqual(n, { x: -1, y: 0 });
  const pen2 = L.circleRect(25, 21, 7, 20, 20, 10, 10, n); // centre inside
  assert.ok(pen2 > 0);
  assert.deepEqual(n, { x: 0, y: -1 });
});

test('reflect only when moving into the surface', () => {
  const v = { vx: 3, vy: 4 };
  assert.equal(L.reflect(v, { x: 0, y: -1 }), true);
  assert.deepEqual(v, { vx: 3, vy: -4 });
  assert.equal(L.reflect(v, { x: 0, y: -1 }), false);
});

test('serve then launch sends the ball upward at base speed', () => {
  const s = L.createState(7);
  L.step(s, { move: 0, targetX: null, pulse: false, launch: false }, 1 / 60);
  assert.equal(s.mode, 'serve');
  L.step(s, { move: 0, targetX: null, pulse: false, launch: true }, 1 / 60);
  assert.equal(s.mode, 'play');
  assert.ok(s.ball.vy < 0);
  assert.ok(Math.abs(Math.hypot(s.ball.vx, s.ball.vy) - L.baseSpeed(1)) < 1);
});

test('halo is clamped to the arena', () => {
  const s = L.createState(1);
  for (let i = 0; i < 200; i++) L.step(s, { move: -1, targetX: null, pulse: false, launch: false }, 1 / 60);
  assert.equal(s.haloX, L.CORE_R);
  L.step(s, { move: 0, targetX: 9999, pulse: false, launch: false }, 0.05);
  assert.ok(s.haloX > L.CORE_R);
});

test('bombs chain and score with combo multiplier', () => {
  const s = L.createState(3);
  for (const b of s.bricks) { b.kind = 'normal'; b.hp = b.maxHp = 1; }
  const bomb = s.bricks.find(b => b.row === 0 && b.col === 3) || s.bricks[0];
  bomb.kind = 'bomb';
  const before = s.alive;
  L.damageBrick(s, bomb);
  assert.ok(before - s.alive >= 2, 'neighbours destroyed');
  assert.ok(s.score > 0);
  assert.equal(L.comboMultiplier(0), 1);
  assert.equal(L.comboMultiplier(6), 3);
  assert.equal(L.comboMultiplier(100), 8);
});

test('armored bricks need multiple hits', () => {
  const s = L.createState(3);
  const b = s.bricks[0];
  b.kind = 'armor'; b.hp = b.maxHp = 2;
  L.damageBrick(s, b);
  assert.equal(b.alive, true);
  L.damageBrick(s, b);
  assert.equal(b.alive, false);
});

test('ball falling below the arena costs a life, then game over', () => {
  const s = L.createState(5);
  const idle = { move: 0, targetX: null, pulse: false, launch: false };
  for (let life = 3; life > 0; life--) {
    s.mode = 'play';
    s.haloX = L.CORE_R; // move halo away
    s.ball.x = L.W - 20; s.ball.y = L.H - 5; s.ball.vx = 0; s.ball.vy = 300;
    for (let i = 0; i < 30 && s.mode === 'play'; i++) L.step(s, idle, 1 / 60);
    assert.equal(s.lives, life - 1);
  }
  assert.equal(s.mode, 'over');
  assert.equal(s.overReason, 'lives');
});

test('clearing all bricks advances the level', () => {
  const s = L.createState(9);
  s.mode = 'play';
  s.ball.x = 100; s.ball.y = 400; s.ball.vx = 0; s.ball.vy = -300;
  for (const b of s.bricks) b.alive = false;
  s.alive = 1; s.bricks[0].alive = true; s.bricks[0].hp = 1;
  L.damageBrick(s, s.bricks[0]);
  L.step(s, { move: 0, targetX: null, pulse: false, launch: false }, 1 / 60);
  assert.equal(s.mode, 'clear');
  for (let i = 0; i < 100; i++) L.step(s, { move: 0, targetX: null, pulse: false, launch: false }, 1 / 60);
  assert.equal(s.level, 2);
  assert.equal(s.mode, 'serve');
});

test('bricks reaching the breach line end the game', () => {
  const s = L.createState(2);
  s.mode = 'play';
  s.bricks[0].y = L.BREACH_Y;
  L.step(s, { move: 0, targetX: null, pulse: false, launch: false }, 1 / 60);
  assert.equal(s.mode, 'over');
  assert.equal(s.overReason, 'breach');
});

test('long simulation stays stable (no NaN, ball stays in arena or is lost)', () => {
  for (const seed of [1, 2, 3, 4]) {
    const s = L.createState(seed);
    let t = 0;
    for (let i = 0; i < 60 * 180; i++) {
      // simple AI: track the ball, pulse when close
      const inp = { move: 0, targetX: s.ball.x, pulse: s.ball.vy > 0 && s.ball.y > L.HALO_Y - 140, launch: true };
      L.step(s, inp, 1 / 60);
      assert.ok(Number.isFinite(s.ball.x) && Number.isFinite(s.ball.y) && Number.isFinite(s.score));
      assert.ok(s.ball.x >= 0 && s.ball.x <= L.W);
      assert.ok(s.ball.y >= 0);
      if (s.mode === 'over') break;
      t++;
    }
    console.log(`   seed ${seed}: level ${s.level}, score ${s.score}, lives ${s.lives}, mode ${s.mode}, frames ${t}`);
  }
});

test('pickPower covers every power and respects weights', () => {
  const seen = new Array(L.POWERS.length).fill(0);
  for (let i = 0; i < 1000; i++) seen[L.pickPower(i / 1000)]++;
  assert.ok(seen.every(n => n > 0));
  assert.equal(L.pickPower(0), 0);
  assert.equal(L.pickPower(0.99999), L.POWERS.length - 1);
  const life = L.POWERS.findIndex(p => p.kind === 'life');
  assert.ok(seen[life] < seen[0]);
});

test('capsules fall, get caught by the halo and apply their power', () => {
  const s = L.createState(5);
  s.mode = 'play';
  s.ball.x = 20; s.ball.y = 300; s.ball.vx = 0; s.ball.vy = -300;
  const wide = L.POWERS.findIndex(p => p.kind === 'wide');
  assert.ok(L.spawnDrop(s, s.haloX, L.HALO_Y - 100, wide));
  let caught = false;
  for (let i = 0; i < 240 && !caught; i++) {
    L.step(s, { move: 0, targetX: null, pulse: false, launch: false }, 1 / 120);
    for (let k = 0; k < s.eventCount; k++) if (s.events[k].type === 'catch') caught = true;
  }
  assert.ok(caught, 'capsule caught');
  assert.ok(s.power.wide > 0);
  assert.ok(L.fieldRadius(s) > L.FIELD_R);
  assert.ok(s.drops.every(d => !d.active));
});

test('missed capsules disappear, slots are bounded', () => {
  const s = L.createState(6);
  s.mode = 'play';
  s.ball.x = 20; s.ball.y = 300; s.ball.vy = -300;
  let n = 0;
  while (L.spawnDrop(s, 10, L.H - 20, 0)) n++;
  assert.equal(n, L.MAX_DROPS);
  for (let i = 0; i < 60; i++) L.step(s, { move: 0, targetX: L.W - 30, pulse: false, launch: false }, 1 / 120);
  assert.ok(s.drops.every(d => !d.active));
  assert.equal(s.power.charge, 0);
});

test('life capsule caps lives, freeze halts the wall, charge keeps energy full', () => {
  const s = L.createState(7);
  const life = L.POWERS.findIndex(p => p.kind === 'life');
  for (let i = 0; i < 4; i++) L.applyPower(s, life);
  assert.equal(s.lives, L.MAX_LIVES);
  const before = s.score;
  L.applyPower(s, life);
  assert.equal(s.lives, L.MAX_LIVES);
  assert.ok(s.score > before, 'overflow life pays points');

  s.mode = 'play';
  s.ball.x = 20; s.ball.y = 300; s.ball.vy = -300;
  L.applyPower(s, L.POWERS.findIndex(p => p.kind === 'freeze'));
  L.applyPower(s, L.POWERS.findIndex(p => p.kind === 'charge'));
  const y0 = s.bricks[0].y;
  for (let i = 0; i < 120; i++) L.step(s, { move: 0, targetX: null, pulse: true, launch: false }, 1 / 120);
  assert.equal(s.bricks[0].y, y0, 'wall frozen');
  assert.equal(s.energy, 1, 'charge keeps energy full');
  assert.ok(s.power.freeze > 0 && s.power.freeze < 8);
});

test('losing a life clears capsules and powers', () => {
  const s = L.createState(8);
  s.mode = 'play';
  L.applyPower(s, 1);
  L.spawnDrop(s, 100, 100, 0);
  s.ball.x = 20; s.ball.y = L.H + 30; s.ball.vy = 300;
  L.step(s, { move: 0, targetX: null, pulse: false, launch: false }, 1 / 120);
  assert.equal(s.mode, 'serve');
  assert.equal(s.power.wide, 0);
  assert.ok(s.drops.every(d => !d.active));
});

console.log(`\n${passed} tests passed`);
