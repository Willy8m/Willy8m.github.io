import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as G from '../game.js';

function bee(g, i, x, y, color, vx = 1, vy = 0) {
  const b = g.bees[i];
  Object.assign(b, { active: true, x, y, vx, vy, color, speed: 50, pathLen: 0, pathHead: 0, age: 0 });
  return b;
}
function quiet(g) { g.spawnTimer = 1e9; g.pending.active = false; }

test('rng is deterministic', () => {
  const a = G.mulberry32(5), b = G.mulberry32(5);
  for (let i = 0; i < 10; i++) assert.equal(a(), b());
});

test('flowers are placed apart and inside the field', () => {
  for (let s = 1; s < 60; s++) {
    for (const [w, h] of [[800, 600], [600, 1100], [1400, 600]]) {
      const g = G.createGame({ w, h, seed: s });
      assert.equal(g.flowers.length, G.FLOWER_COUNT);
      for (const f of g.flowers) { assert.ok(f.x > G.FLOWER_R && f.x < w - G.FLOWER_R && f.y > G.FLOWER_R && f.y < h - G.FLOWER_R); }
      for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) {
        const d = Math.hypot(g.flowers[i].x - g.flowers[j].x, g.flowers[i].y - g.flowers[j].y);
        assert.ok(d > G.FLOWER_R * 3, `gap ${d}`);
      }
    }
  }
});

test('difficulty ramps', () => {
  assert.ok(G.spawnInterval(30) < G.spawnInterval(0));
  assert.ok(G.spawnInterval(1000) >= 1.25);
  assert.ok(G.beeSpeed(50) > G.beeSpeed(0));
  assert.equal(G.colorsFor(0), 2); assert.equal(G.colorsFor(8), 3); assert.equal(G.colorsFor(22), 4);
});

test('bees spawn after a warning, with an active colour', () => {
  const g = G.createGame({ seed: 3 });
  for (let i = 0; i < 60 * 5; i++) G.step(g, 1 / 60);
  assert.ok(G.activeBees(g) >= 1);
  for (const b of g.bees) if (b.active) assert.ok(b.color < g.colorsActive);
  assert.equal(g.lives, 3);
});

test('a routed bee lands on its flower and scores with combo', () => {
  const g = G.createGame({ seed: 9 }); quiet(g);
  const f = g.flowers[0];
  bee(g, 0, f.x - 150, f.y, 0);
  assert.ok(G.routeHome(g, 0));
  for (let i = 0; i < 60 * 5 && g.bees[0].active; i++) G.step(g, 1 / 60);
  assert.equal(g.bees[0].active, false);
  assert.equal(g.landed, 1); assert.equal(g.score, 10); assert.equal(g.combo, 1);
  bee(g, 1, f.x + 60, f.y, 0, -1, 0);
  for (let i = 0; i < 60 && g.bees[1].active; i++) G.step(g, 1 / 60);
  assert.equal(g.combo, 2); assert.equal(g.score, 30);
});

test('wrong colour flower does not catch a bee', () => {
  const g = G.createGame({ seed: 9 }); quiet(g);
  const f = g.flowers[1];
  bee(g, 0, f.x, f.y, 0);
  G.step(g, 1 / 60);
  assert.equal(g.bees[0].active, true); assert.equal(g.landed, 0);
});

test('collision costs a life and ends the game at zero', () => {
  const g = G.createGame({ w: 800, h: 600, seed: 2 }); quiet(g);
  g.flowers.forEach((f, i) => { f.x = 60 + i * 10; f.y = 560; });
  for (let life = 3; life > 0; life--) {
    bee(g, 0, 380, 300, 0, 1, 0); bee(g, 1, 420, 300, 1, -1, 0);
    for (let i = 0; i < 60 && g.bees[0].active; i++) G.step(g, 1 / 60);
    assert.equal(g.lives, life - 1);
  }
  assert.equal(g.over, true);
  const types = g.events.slice(0, g.evCount).map((e) => e.type);
  assert.ok(types.includes('crash') && types.includes('over'));
});

test('near miss sets warn flags', () => {
  const g = G.createGame({ seed: 2 }); quiet(g);
  g.flowers.forEach((f) => { f.x = 10; f.y = 10; });
  bee(g, 0, 300, 300, 0, 0, -1); bee(g, 1, 350, 300, 1, 0, -1);
  G.step(g, 1 / 60);
  assert.ok(g.bees[0].warn && g.bees[1].warn);
});

test('path drawing: pick, add points, lock on matching flower', () => {
  const g = G.createGame({ seed: 4 }); quiet(g);
  g.flowers.forEach((q, i) => { q.x = 100 + i * 150; q.y = 500; });
  const f = g.flowers[1]; f.x = 600; f.y = 300;
  const b = bee(g, 3, 300, 300, 1);
  assert.equal(G.pickBee(g, b.x + 5, b.y + 5), 3);
  assert.equal(G.pickBee(g, b.x + 300, b.y + 300), -1);
  assert.equal(G.addPathPoint(g, 3, b.x + 2, b.y), false); // too close, skipped
  assert.equal(b.pathLen, 0);
  let locked = false;
  for (let x = b.x + 10; x <= f.x && !locked; x += 10) locked = G.addPathPoint(g, 3, x, f.y);
  assert.ok(locked);
  assert.equal(b.path[(b.pathLen - 1) * 2], f.x);
  for (let i = 0; i < 60 * 8 && b.active; i++) G.step(g, 1 / 60);
  assert.equal(b.active, false); assert.equal(g.landed, 1);
});

test('path points are clamped and capped', () => {
  const g = G.createGame({ seed: 4 }); quiet(g);
  g.flowers.forEach((f) => { f.x = 5000; f.y = 5000; });
  const b = bee(g, 0, 100, 100, 0);
  G.addPathPoint(g, 0, -50, -50);
  assert.equal(b.path[0], G.BEE_R);
  for (let k = 0; k < G.PATH_CAP + 50; k++) G.addPathPoint(g, 0, (k % 2) * 300 + 20, 20 + k);
  assert.ok(b.pathLen <= G.PATH_CAP);
});

test('bees bounce off walls', () => {
  const g = G.createGame({ seed: 4 }); quiet(g);
  g.flowers.forEach((f) => { f.x = 400; f.y = 300; });
  const b = bee(g, 0, G.BEE_R + 1, 100, 0, -1, 0);
  G.step(g, 0.05);
  assert.ok(b.vx > 0 && b.x >= G.BEE_R);
});

test('colours unlock as bees land', () => {
  const g = G.createGame({ seed: 4 }); quiet(g);
  const f = g.flowers[0];
  for (let n = 0; n < 8; n++) { bee(g, 0, f.x, f.y, 0); G.step(g, 1 / 60); }
  assert.equal(g.landed, 8); assert.equal(g.colorsActive, 3);
});

test('nextBee cycles and steer / resize work', () => {
  const g = G.createGame({ w: 800, h: 600, seed: 4 }); quiet(g);
  assert.equal(G.nextBee(g, -1), -1);
  bee(g, 2, 100, 100, 0); bee(g, 7, 200, 200, 0);
  assert.equal(G.nextBee(g, -1), 2); assert.equal(G.nextBee(g, 2), 7); assert.equal(G.nextBee(g, 7), 2);
  assert.equal(G.nextBee(g, 2, -1), 7);
  G.steerBee(g, 2, Math.PI / 2);
  assert.ok(Math.abs(g.bees[2].vy - 1) < 1e-9);
  G.resize(g, 1600, 300);
  assert.equal(g.bees[7].x, 400); assert.equal(g.bees[7].y, 100);
});

test('long simulated game with auto-routing stays consistent', () => {
  const g = G.createGame({ w: 900, h: 600, seed: 11 });
  for (let i = 0; i < 60 * 120 && !g.over; i++) {
    for (const b of g.bees) if (b.active && b.pathLen === 0 && b.age > 0.3) G.routeHome(g, b.id);
    G.step(g, 1 / 60); g.evCount = 0;
  }
  assert.ok(g.landed > 5, 'landed ' + g.landed);
  assert.ok(g.score >= g.landed * 10);
});
