import assert from 'node:assert/strict';
import * as L from '../logic.js';

let n = 0;
const test = (name, fn) => { fn(); n++; console.log('ok -', name); };

test('rng is deterministic', () => {
  const a = L.rng(42), b = L.rng(42);
  for (let i = 0; i < 5; i++) assert.equal(a(), b());
});

test('levels are connected, have gems and guards, across many seeds', () => {
  for (let floor = 1; floor <= 12; floor++) for (let s = 0; s < 40; s++) {
    const lv = s % 2 ? L.generateLevel(floor, s * 7919 + floor) : L.generateLevel(floor, s * 7919 + floor, L.ROWS, L.COLS);
    const d = L.bfs(lv, lv.start.x, lv.start.y);
    for (let i = 0; i < d.length; i++) if (lv.tiles[i] !== L.WALL) assert.ok(d[i] >= 0, 'unreachable tile');
    assert.ok(d[lv.exit.y * lv.w + lv.exit.x] > 0);
    const p = L.floorParams(floor);
    assert.equal(lv.gems.length, p.gems);
    for (const g of lv.gems) assert.notEqual(L.tileAt(lv, g.x, g.y), L.WALL);
    assert.ok(lv.guards.length >= 1, 'at least one guard');
    for (const g of lv.guards) {
      assert.ok(g.wps.length >= 2);
      for (const w of g.wps) assert.notEqual(L.tileAt(lv, w.x, w.y), L.WALL);
      const dx = g.x - (lv.start.x + 0.5), dy = g.y - (lv.start.y + 0.5);
      assert.ok(Math.hypot(dx, dy) > 2.5, 'guard spawns away from player');
    }
  }
});

test('same seed gives same level', () => {
  const a = L.generateLevel(3, 99), b = L.generateLevel(3, 99);
  assert.deepEqual([...a.tiles], [...b.tiles]);
});

function emptyLevel() {
  const w = 10, h = 10, tiles = new Uint8Array(w * h);
  for (let i = 0; i < w; i++) { tiles[i] = 1; tiles[(h - 1) * w + i] = 1; tiles[i * w] = 1; tiles[i * w + w - 1] = 1; }
  return { w, h, tiles };
}

test('visibility: cone, range, walls and grass', () => {
  const lv = emptyLevel();
  const g = { x: 2.5, y: 5.5, angle: 0, fov: 1.2, range: 5 };
  assert.ok(L.visibility(lv, g, 4.5, 5.5) > 0.5);
  assert.equal(L.visibility(lv, g, 1.5, 5.5), 0, 'behind');
  assert.equal(L.visibility(lv, g, 2.5, 8.5), 0, 'outside cone');
  assert.equal(L.visibility(lv, g, 8.6, 5.5), 0, 'out of range');
  lv.tiles[5 * 10 + 4] = L.WALL;
  assert.equal(L.visibility(lv, g, 6.5, 5.5), 0, 'behind wall');
  lv.tiles[5 * 10 + 4] = L.FLOOR;
  lv.tiles[5 * 10 + 6] = L.GRASS;
  assert.equal(L.visibility(lv, g, 6.5, 5.5), 0, 'hidden in grass at distance');
  lv.tiles[5 * 10 + 3] = L.GRASS;
  assert.ok(L.visibility(lv, g, 3.3, 5.5) > 0, 'grass does not hide up close');
});

test('moveCircle slides along walls and never enters them', () => {
  const lv = emptyLevel();
  const pos = { x: 1.5, y: 1.5 };
  L.moveCircle(lv, pos, -1, -1, 0.3);
  assert.ok(pos.x >= 1.3 && pos.y >= 1.3);
  for (let i = 0; i < 100; i++) L.moveCircle(lv, pos, 0.2, 0.13, 0.3);
  assert.ok(pos.x <= 8.7 && pos.y <= 8.7);
  assert.ok(!L.isWall(lv, pos.x, pos.y));
});

test('guard patrol ping-pongs between waypoints', () => {
  const lv = emptyLevel();
  const g = L.makeGuard([{ x: 2.5, y: 2.5 }, { x: 6.5, y: 2.5 }], L.floorParams(1));
  let maxX = 0;
  for (let i = 0; i < 600; i++) { L.updateGuard(lv, g, 1 / 60); maxX = Math.max(maxX, g.x); }
  assert.equal(maxX, 6.5);
  for (let i = 0; i < 600; i++) L.updateGuard(lv, g, 1 / 60);
  assert.ok(g.x < 6.5);
  assert.ok(g.x >= 2.5);
});

test('noise turns guards in earshot only', () => {
  const lv = emptyLevel();
  const near = L.makeGuard([{ x: 2.5, y: 2.5 }, { x: 4.5, y: 2.5 }], L.floorParams(1));
  const far = L.makeGuard([{ x: 8.5, y: 8.5 }, { x: 8.5, y: 6.5 }], L.floorParams(1));
  assert.equal(L.hearNoise(lv, [near, far], 2.5, 6.5, 5), 1);
  for (let i = 0; i < 60; i++) L.updateGuard(lv, near, 1 / 60);
  assert.ok(Math.abs(L.angleDiff(near.angle, Math.PI / 2)) < 0.05);
});

test('pebble lands before walls', () => {
  const lv = emptyLevel();
  const p = L.pebbleLanding(lv, 2.5, 2.5, 0, 20);
  assert.ok(p.x < 9 && !L.isWall(lv, p.x, p.y));
});

test('suspicion rises in sight and decays out of sight', () => {
  let s = 0;
  for (let i = 0; i < 30; i++) s = L.suspicionStep(s, 1, 1 / 60, 1);
  assert.ok(s > 0.5 && s <= 1);
  for (let i = 0; i < 600; i++) s = L.suspicionStep(s, 0, 1 / 60, 1);
  assert.equal(s, 0);
});

test('floor score rewards speed and stealth', () => {
  const a = L.floorScore({ floor: 1, seconds: 10, unseen: true, pebblesLeft: 2 });
  const b = L.floorScore({ floor: 1, seconds: 60, unseen: false, pebblesLeft: 0 });
  assert.ok(a.total > b.total);
  assert.equal(b.time, 0);
  assert.equal(a.total, a.clear + a.time + a.ghost + a.stash);
});

test('compressPath keeps only corners', () => {
  const p = [{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 3, y: 1 }, { x: 3, y: 2 }, { x: 3, y: 3 }];
  assert.deepEqual(L.compressPath(p), [{ x: 1.5, y: 1.5 }, { x: 3.5, y: 1.5 }, { x: 3.5, y: 3.5 }]);
});

console.log(`\n${n} tests passed`);
