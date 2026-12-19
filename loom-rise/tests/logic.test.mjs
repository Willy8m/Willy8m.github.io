import assert from 'node:assert/strict';
import { createGame, step, drop, top, scoreFor, speedFor, colorPeriod, WORLD_W, START_W } from '../logic.js';

let g = createGame(7);
assert.equal(g.rows.length, 1);
assert.equal(top(g).w, START_W);

// perfect drop
g.x = top(g).x + 1; g.color = g.target;
let r = drop(g);
assert.equal(r.kind, 'perfect'); assert.ok(r.match);
assert.equal(g.rows.length, 2); assert.equal(top(g).w, START_W);
assert.equal(r.gained, 3); // (1+2)*1
// cut drop
const t = top(g);
g.x = t.x + 10; g.color = (g.target + 1) % g.colors;
r = drop(g);
assert.equal(r.kind, 'cut'); assert.equal(r.match, false);
assert.ok(Math.abs(top(g).w - (START_W - 10)) < 1e-9);
assert.ok(Math.abs(r.cutW - 10) < 1e-9);
assert.equal(g.combo, 0); assert.equal(g.streak, 0);
// miss ends game
g.x = top(g).x + top(g).w + 5;
r = drop(g);
assert.equal(r.kind, 'miss'); assert.ok(g.over);
assert.equal(drop(g).kind, 'over');

// growth after 3 perfects
g = createGame(3);
const narrow = top(g); narrow.w = 30; g.w = 30;
for (let i = 0; i < 3; i++) { g.x = top(g).x; drop(g); }
assert.equal(g.combo, 3); assert.equal(top(g).w, 34);
assert.ok(top(g).x >= 0 && top(g).x + top(g).w <= WORLD_W);

// streak multiplier
assert.equal(scoreFor(false, true, 0), 1);
assert.equal(scoreFor(false, true, 2), 3);
assert.equal(scoreFor(true, true, 9), 15);
assert.equal(scoreFor(false, false, 3), 1);

// step keeps shuttle in bounds and cycles colour
g = createGame(1);
for (let i = 0; i < 2000; i++) step(g, 1 / 60);
assert.ok(g.x >= -g.w * 0.6 - 1e-6 && g.x <= WORLD_W - g.w * 0.4 + 1e-6);
assert.ok(g.color >= 0 && g.color < g.colors);
assert.ok(speedFor(100) <= 130 && colorPeriod(100) >= 0.42);

// determinism
const a = createGame(42), b = createGame(42);
assert.equal(a.target, b.target); assert.equal(a.color, b.color);
console.log('logic tests passed');
