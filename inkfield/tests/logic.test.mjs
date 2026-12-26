import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  makeBoard, reachableCount, createGame, update, steer, splash, paintTile,
  cpuProfile, share, ROCK, PICKUP_SPLASH, PICKUP_BOLT, passable,
} from '../logic.js';

test('boards are symmetric, connected and keep starts clear', () => {
  for (let seed = 1; seed < 60; seed++) {
    const b = makeBoard(seed, 13, 13, 0.12);
    const { grid, cols, rows } = b;
    for (let i = 0; i < grid.length; i++) {
      assert.equal(grid[i], grid[grid.length - 1 - i], 'point symmetric');
    }
    assert.notEqual(grid[b.start1.y * cols + b.start1.x], ROCK);
    assert.notEqual(grid[b.start2.y * cols + b.start2.x], ROCK);
    assert.equal(reachableCount(grid, cols, rows, 1, 1), b.open);
    const rocks = grid.reduce((a, v) => a + (v === ROCK ? 1 : 0), 0);
    assert.equal(rocks + b.open, cols * rows);
    assert.ok(rocks > 6, 'has some rocks');
  }
});

test('same seed gives same board', () => {
  assert.deepEqual(makeBoard(42).grid, makeBoard(42).grid);
  assert.notDeepEqual(makeBoard(42).grid, makeBoard(43).grid);
});

test('players start on their own ink', () => {
  const g = createGame({ seed: 5, twoPlayer: true });
  assert.equal(g.counts[1], 1);
  assert.equal(g.counts[2], 1);
  assert.equal(g.events.length, 0);
});

test('moving paints tiles and buffered turns apply', () => {
  const g = createGame({ seed: 7, twoPlayer: true, rockRatio: 0 });
  steer(g, 0, 1); // right
  for (let i = 0; i < 60; i++) update(g, 1 / 60); // 1s at 5 tiles/s
  const p = g.players[0];
  assert.equal(p.y, 1);
  assert.ok(p.x >= 5 && p.x <= 6, 'moved ~5 tiles, at ' + p.x);
  assert.ok(g.counts[1] >= 5);
  steer(g, 0, 2); // down
  for (let i = 0; i < 30; i++) update(g, 1 / 60);
  assert.ok(p.y > 1, 'turned down');
});

test('players stop at walls and never overlap', () => {
  const g = createGame({ seed: 9, twoPlayer: true, rockRatio: 0 });
  steer(g, 0, 3); // left into wall after 1 tile
  for (let i = 0; i < 120; i++) update(g, 1 / 60);
  assert.equal(g.players[0].x, 0);
  // drive into each other on a row
  const h = createGame({ seed: 9, twoPlayer: true, rockRatio: 0 });
  steer(h, 0, 2); steer(h, 1, 0);
  for (let i = 0; i < 600; i++) {
    update(h, 1 / 60);
    const [a, b] = h.players;
    assert.ok(!(a.x === b.x && a.y === b.y), 'never share a tile');
  }
});

test('splash paints a diamond and steals', () => {
  const g = createGame({ seed: 3, twoPlayer: true, rockRatio: 0 });
  const [a, b] = g.players;
  paintTile(g, b, 6, 6);
  const before = g.counts[2];
  const c = splash(g, a, 6, 6, 2);
  assert.equal(c, 13);
  assert.equal(g.counts[2], before - 1);
  assert.equal(g.counts[1], 14);
});

test('pickups are collected', () => {
  const g = createGame({ seed: 11, twoPlayer: true, rockRatio: 0 });
  g.spawnTimer = 999;
  g.pickups.push({ x: 2, y: 1, type: PICKUP_BOLT });
  g.pickups.push({ x: 3, y: 1, type: PICKUP_SPLASH });
  steer(g, 0, 1);
  for (let i = 0; i < 40; i++) update(g, 1 / 60);
  assert.equal(g.pickups.length, 0);
  assert.ok(g.players[0].boost > 0);
  assert.ok(g.events.some((e) => e.type === 'splash'));
});

test('round ends with a winner by tile count', () => {
  const g = createGame({ seed: 2, twoPlayer: false, level: 3, duration: 10 });
  for (let i = 0; i < 700; i++) update(g, 1 / 60);
  assert.ok(g.over);
  assert.ok(g.counts[2] > 10, 'cpu painted plenty: ' + g.counts[2]);
  assert.equal(g.winner, 2, 'idle human loses');
  assert.ok(share(g, 2) > 0 && share(g, 2) <= 1);
  let total = 0;
  for (let i = 0; i < g.n; i++) if (g.grid[i] > 0) total++;
  assert.equal(total, g.counts[1] + g.counts[2]);
});

test('cpu gets tougher with level', () => {
  const a = cpuProfile(1), b = cpuProfile(8);
  assert.ok(b.speed > a.speed && b.noise < a.noise);
  assert.ok(cpuProfile(50).speed <= 6.1);
});

test('cpu never walks into rocks over long play', () => {
  for (let seed = 1; seed < 8; seed++) {
    const g = createGame({ seed, level: seed, duration: 45 });
    while (!g.over) {
      update(g, 1 / 60);
      for (const p of g.players) assert.ok(passable(g, p.x, p.y));
    }
  }
});
