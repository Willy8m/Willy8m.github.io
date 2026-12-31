// Run with: node tests/logic.test.mjs
import assert from 'node:assert/strict';
import {
  W, TOP, GROUND, LAYERS, LAYER_H, BASKET_DY, FUEL_MAX,
  createGame, step, windAt, genWinds, wrapX, wrapDx, layerOf, levelFor, mulberry32, deliveryPoints,
} from '../logic.js';

let n = 0;
const test = (name, fn) => { fn(); n++; console.log('ok -', name); };
const idle = { burn: false, vent: false };

test('wrap helpers', () => {
  assert.equal(wrapX(-10), W - 10);
  assert.equal(wrapX(W + 5), 5);
  assert.equal(wrapDx(390, 10), 20);
  assert.equal(wrapDx(10, 390), -20);
});

test('layers and wind interpolation', () => {
  assert.equal(layerOf(TOP + 1), 0);
  assert.equal(layerOf(GROUND - 1), LAYERS - 1);
  const winds = [10, 20, 30, 40, 50];
  assert.equal(windAt(winds, TOP + LAYER_H / 2), 10);
  assert.equal(windAt(winds, TOP + LAYER_H), 15);
  assert.equal(windAt(winds, 0), 10);
  assert.equal(windAt(winds, 10000), 50);
});

test('generated winds always blow both ways', () => {
  const rng = mulberry32(7);
  const out = new Array(LAYERS);
  for (let i = 0; i < 500; i++) {
    genWinds(rng, 1 + (i % 12), out);
    assert.ok(out.some((w) => w > 0) && out.some((w) => w < 0));
    assert.ok(out.every((w) => Math.abs(w) <= 110));
  }
});

test('burning rises, idle sinks, ground stops the fall', () => {
  const g = createGame(1);
  const y0 = g.b.y;
  for (let i = 0; i < 60; i++) step(g, 1 / 60, { burn: true, vent: false });
  assert.ok(g.b.y < y0, 'rises');
  for (let i = 0; i < 600; i++) step(g, 1 / 60, idle);
  assert.ok(g.b.y + BASKET_DY <= GROUND + 0.001, 'rests on ground');
});

test('burning drains more fuel', () => {
  const a = createGame(2), b = createGame(2);
  for (let i = 0; i < 120; i++) { step(a, 1 / 60, idle); step(b, 1 / 60, { burn: true }); }
  assert.ok(b.fuel < a.fuel);
});

test('pickup then delivery scores and refuels', () => {
  const g = createGame(3);
  g.birds.forEach((b) => (b.alive = false)); g.birdTimer = 999;
  g.parcel.x = g.b.x; g.parcel.y = g.b.y + 20;
  step(g, 1 / 60, idle);
  assert.ok(g.carrying && g.ev.pickup && g.target >= 0);
  const h = g.houses[g.target];
  g.fuel = 50;
  g.b.x = h.x; g.b.y = GROUND - h.h - BASKET_DY + 1; g.b.vx = 0;
  g.winds.fill(0); g.windTarget.fill(0);
  step(g, 1 / 60, idle);
  assert.ok(g.ev.deliver > 0);
  assert.equal(g.deliveries, 1);
  assert.equal(g.score, g.ev.deliver);
  assert.ok(g.fuel > 80);
  assert.ok(g.parcel.active && !g.carrying);
});

test('bird hit drops parcel and costs fuel', () => {
  const g = createGame(4);
  g.carrying = true; g.target = 0; g.parcel.active = false;
  const bd = g.birds[0];
  bd.alive = true; bd.x = g.b.x; bd.y = g.b.y; bd.vx = 60;
  const f = g.fuel;
  step(g, 1 / 60, idle);
  assert.ok(g.ev.hit);
  assert.ok(!g.carrying && g.parcel.active);
  assert.ok(g.fuel < f - 10);
  assert.ok(g.b.invuln > 0);
});

test('out of fuel on the ground ends the game', () => {
  const g = createGame(5);
  g.fuel = 0.01;
  let steps = 0;
  while (!g.over && steps < 60 * 60) { step(g, 1 / 60, { burn: true }); steps++; }
  assert.ok(g.over);
});

test('levels and points scale', () => {
  assert.equal(levelFor(0), 1);
  assert.equal(levelFor(3), 2);
  assert.ok(deliveryPoints(1, 1, 0) > deliveryPoints(1, 20, 0));
  assert.ok(deliveryPoints(1, 1, 3) > deliveryPoints(1, 1, 0));
});

test('deterministic for a seed', () => {
  const a = createGame(42), b = createGame(42);
  for (let i = 0; i < 3000; i++) {
    const inp = { burn: i % 90 < 40, vent: false };
    step(a, 1 / 60, inp); step(b, 1 / 60, inp);
  }
  assert.equal(a.score, b.score);
  assert.equal(a.b.x, b.b.x);
});

test('a simple autopilot can make deliveries (the game is playable)', () => {
  let total = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const g = createGame(seed);
    for (let i = 0; i < 60 * 240 && !g.over; i++) {
      const tx = g.carrying ? g.houses[g.target].x : g.parcel.x;
      const ty = g.carrying ? GROUND - 30 : g.parcel.y - 20;
      const dx = wrapDx(g.b.x, tx);
      let wantY = ty;
      if (Math.abs(dx) > 25) {
        // find the layer whose wind blows toward the target, nearest to current height
        let bestY = g.b.y, bestScore = -Infinity;
        for (let y = TOP + 20; y < GROUND - 45; y += 10) {
          const w = windAt(g.winds, y);
          const sc = w * Math.sign(dx) - Math.abs(y - g.b.y) * 0.15;
          if (sc > bestScore) { bestScore = sc; bestY = y; }
        }
        wantY = bestY;
      }
      const burn = g.b.y > wantY && g.b.vy > -60 || g.b.vy > 80;
      step(g, 1 / 60, { burn, vent: g.b.y < wantY - 40 });
    }
    total += g.deliveries;
  }
  console.log('   autopilot deliveries over 10 runs:', total);
  assert.ok(total >= 10);
});

console.log(`\n${n} tests passed`);
