// Run with: node tests/logic.test.mjs
import assert from 'node:assert/strict';
import {
  COLS, RING, T, EV, MAX_FUEL, BREAK_TICKS, createState, getCell, setCell, move, tick, clearEvents,
  tickInterval, multiplierFor, difficulty, layerOf, mulberry32,
} from '../logic.js';
import { playBot } from './bot.mjs';

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('ok -', name); }

test('rng is deterministic', () => {
  const a = mulberry32(42), b = mulberry32(42);
  for (let i = 0; i < 50; i++) assert.equal(a(), b());
});

test('same seed builds the same world', () => {
  const a = createState(7), b = createState(7);
  assert.deepEqual([...a.grid], [...b.grid]);
});

test('surface rows are open and drillable', () => {
  const s = createState(3);
  for (let c = 0; c < COLS; c++) assert.equal(getCell(s, 0, c), T.EMPTY);
  for (let r = 1; r < 4; r++) for (let c = 0; c < COLS; c++) assert.equal(getCell(s, r, c), T.DIRT);
});

test('a safe path always exists: no row is all bedrock/lava over a long run', () => {
  const s = createState(11);
  for (let i = 0; i < 3000; i++) {
    let open = 0;
    for (let c = 0; c < COLS; c++) { const t = getCell(s, s.depth + 1, c); if (t !== T.BED && t !== T.LAVA) open++; }
    assert.ok(open >= 1);
    s.fuel = MAX_FUEL; // keep it alive
    if (getCell(s, s.depth + 1, s.col) === T.BED) setCell(s, s.depth + 1, s.col, T.DIRT);
    tick(s, false); clearEvents(s);
  }
  assert.equal(s.depth, 3000);
});

test('walls of the shaft block sideways moves', () => {
  const s = createState(1);
  s.col = 0;
  assert.equal(move(s, -1), false);
  assert.equal(s.col, 0);
  assert.equal(s.evType[s.evCount - 1], EV.BUMP);
});

test('gems score with a growing multiplier and give fuel', () => {
  const s = createState(1);
  s.fuel = 50;
  for (let i = 1; i <= 6; i++) setCell(s, i, s.col, T.GEM);
  for (let i = 0; i < 6; i++) tick(s, false);
  // chain 1..6 -> mult 1,1,2,2,2,3 -> 10+10+20+20+20+30 = 110, plus 6 depth points
  assert.equal(s.gems, 6);
  assert.equal(s.score, 116);
  assert.equal(s.mult, 3);
  assert.ok(s.fuel > 50);
  assert.equal(multiplierFor(100), 5);
});

test('lava burns fuel and breaks the chain', () => {
  const s = createState(1);
  setCell(s, 1, s.col, T.GEM); setCell(s, 2, s.col, T.LAVA);
  tick(s, false); tick(s, false);
  assert.equal(s.chain, 0);
  assert.equal(s.mult, 1);
  assert.ok(s.fuel < MAX_FUEL - 20);
});

test('bedrock stalls the drill until it grinds through', () => {
  const s = createState(1);
  setCell(s, 1, s.col, T.BED);
  for (let i = 0; i < BREAK_TICKS; i++) assert.equal(tick(s, false), false);
  assert.equal(s.depth, 0);
  assert.equal(getCell(s, 1, s.col), T.ROCK);
  assert.equal(tick(s, false), true);
  assert.equal(s.depth, 1);
});

test('fuel pickups cap at the maximum', () => {
  const s = createState(1);
  setCell(s, 1, s.col, T.FUEL);
  tick(s, false);
  assert.equal(s.fuel, MAX_FUEL);
});

test('running out of fuel ends the run', () => {
  const s = createState(1);
  s.fuel = 1;
  tick(s, false);
  assert.equal(s.alive, false);
  assert.equal(tick(s, false), false);
  assert.equal(move(s, 1), false);
});

test('dashing doubles depth points and speeds up ticks', () => {
  const s = createState(1);
  tick(s, true);
  assert.equal(s.score, 2);
  assert.ok(tickInterval(0, true) < tickInterval(0, false));
  assert.ok(tickInterval(1000, false) >= 95);
});

test('event queue never overflows', () => {
  const s = createState(1);
  for (let i = 0; i < 200; i++) move(s, 1);
  assert.ok(s.evCount <= 32);
});

test('difficulty and layers ramp with depth', () => {
  assert.equal(difficulty(0), 0);
  assert.equal(difficulty(10000), 1);
  assert.equal(layerOf(99), 0);
  assert.equal(layerOf(100), 1);
});

test('ring buffer keeps rows above and ahead valid', () => {
  const s = createState(5);
  for (let i = 0; i < 100; i++) { s.fuel = MAX_FUEL; setCell(s, s.depth + 1, s.col, T.DIRT); tick(s, false); }
  assert.ok(s.generated >= s.depth + 20);
  assert.ok(s.generated - (s.depth - 3) < RING);
});

test('balance: a careful bot survives a few hundred rows, an idle drill does not', () => {
  const deep = [], idle = [];
  for (let seed = 1; seed <= 20; seed++) {
    deep.push(playBot(createState(seed), 20000, 1).depth);
    idle.push(playBot(createState(seed), 20000, 0).depth);
  }
  const med = (a) => a.sort((x, y) => x - y)[a.length >> 1];
  assert.ok(med(deep) > 300, 'bot median ' + med(deep));
  assert.ok(med(deep) < 3000, 'too easy: ' + med(deep));
  assert.ok(med(idle) < 250, 'idle median ' + med(idle));
});

console.log(`\n${passed} tests passed`);
