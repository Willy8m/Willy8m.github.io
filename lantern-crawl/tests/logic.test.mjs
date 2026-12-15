import assert from 'node:assert/strict';
import { createGame, step, distanceMap, idx, COLS, ROWS, WALL, FLOOR, threatMap, chooseMove, enemyCount } from '../logic.js';

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('ok -', name); };
const blank = (s) => { s.grid = new Uint8Array(COLS * ROWS); s.enemies = []; s.items = []; s.player = { x: 3, y: 8 }; s.exit = { x: 3, y: 0 }; };

test('deterministic for a seed', () => {
  const a = createGame(42), b = createGame(42);
  assert.deepEqual([...a.grid], [...b.grid]);
  assert.deepEqual(a.enemies, b.enemies);
});

test('every floor has a path from player to exit, for many seeds', () => {
  for (let seed = 1; seed < 300; seed++) {
    const s = createGame(seed);
    for (let f = 0; f < 12; f++) {
      const d = distanceMap(s.grid, s.player.x, s.player.y);
      assert.notEqual(d[idx(s.exit.x, s.exit.y)], -1, `seed ${seed} floor ${s.floor}`);
      for (const e of s.enemies) assert.equal(s.grid[idx(e.x, e.y)], FLOOR);
      for (const it of s.items) assert.notEqual(d[idx(it.x, it.y)], -1);
      s.player.x = s.exit.x; s.player.y = s.exit.y + 1;
      if (s.player.y >= ROWS || s.grid[idx(s.player.x, s.player.y)] === WALL) { s.grid[idx(s.exit.x, 1)] = FLOOR; s.player.y = 1; }
      s.enemies = []; s.items = [];
      const ev = step(s, 'up');
      assert.ok(ev.some((e) => e.type === 'descend'));
    }
  }
});

test('walls block and do not consume a turn', () => {
  const s = createGame(1); blank(s);
  s.grid[idx(3, 7)] = WALL;
  const ev = step(s, 'up');
  assert.equal(ev[0].type, 'blocked');
  assert.equal(s.turn, 0);
  assert.deepEqual(s.player, { x: 3, y: 8 });
  assert.equal(step(s, 'down')[0].type, 'blocked');
});

test('bump attacks, kills crawler and scores', () => {
  const s = createGame(1); blank(s);
  s.enemies.push({ id: 99, type: 'crawler', x: 3, y: 7, hp: 1, ready: true });
  const ev = step(s, 'up');
  assert.ok(ev.some((e) => e.type === 'kill'));
  assert.equal(s.enemies.length, 0);
  assert.equal(s.score, 10);
  assert.deepEqual(s.player, { x: 3, y: 8 });
});

test('adjacent ready enemy hurts the player; brute alternates', () => {
  const s = createGame(1); blank(s);
  s.enemies.push({ id: 5, type: 'brute', x: 3, y: 7, hp: 2, ready: true });
  step(s, 'up'); // hit brute (hp 1), brute strikes back
  assert.equal(s.hp, 2);
  assert.equal(s.enemies[0].hp, 1);
  assert.equal(s.enemies[0].ready, false);
  assert.equal(threatMap(s)[idx(3, 8)], 0);
  step(s, 'up'); // kill it
  assert.equal(s.enemies.length, 0);
  assert.equal(s.hp, 2);
});

test('enemies approach and never stack', () => {
  const s = createGame(1); blank(s);
  s.enemies.push({ id: 1, type: 'crawler', x: 0, y: 0, hp: 1, ready: true }, { id: 2, type: 'crawler', x: 1, y: 0, hp: 1, ready: true });
  for (let i = 0; i < 12; i++) step(s, 'wait');
  const keys = new Set(s.enemies.map((e) => e.x + ',' + e.y));
  assert.equal(keys.size, 2);
  assert.ok(s.hp < 3);
});

test('wisp moves diagonally and hits diagonally', () => {
  const s = createGame(1); blank(s);
  const w = { id: 3, type: 'wisp', x: 1, y: 6, hp: 1, ready: true };
  s.enemies.push(w);
  assert.deepEqual(chooseMove(s, w), { x: 2, y: 7 });
  step(s, 'wait');
  step(s, 'wait');
  assert.equal(s.hp, 2);
});

test('flare clears the 8 neighbours and is limited', () => {
  const s = createGame(1); blank(s); s.flares = 1;
  s.enemies.push({ id: 1, type: 'crawler', x: 2, y: 7, hp: 1, ready: true }, { id: 2, type: 'crawler', x: 4, y: 8, hp: 1, ready: true });
  step(s, 'flare');
  assert.equal(s.enemies.length, 0);
  assert.equal(s.flares, 0);
  assert.equal(step(s, 'flare')[0].reason, 'noflare');
});

test('pickups and game over', () => {
  const s = createGame(1); blank(s); s.hp = 1;
  s.items.push({ id: 7, kind: 'gem', x: 3, y: 7 }, { id: 8, kind: 'heart', x: 3, y: 6 });
  step(s, 'up'); assert.equal(s.gems, 1); assert.equal(s.score, 25);
  step(s, 'up'); assert.equal(s.hp, 2);
  s.enemies.push({ id: 9, type: 'crawler', x: 4, y: 6, hp: 1, ready: true }, { id: 10, type: 'crawler', x: 2, y: 6, hp: 1, ready: true });
  const ev = step(s, 'wait');
  assert.ok(ev.some((e) => e.type === 'gameover'));
  assert.equal(s.over, true);
  assert.equal(step(s, 'up').length, 0);
});

test('difficulty rises', () => {
  assert.ok(enemyCount(1) < enemyCount(6));
  assert.ok(enemyCount(50) <= 12);
});

console.log(`${passed} tests passed`);
