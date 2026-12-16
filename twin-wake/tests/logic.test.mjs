// Run: node tests/logic.test.mjs
import assert from 'node:assert/strict';
import * as L from '../js/logic.js';

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('ok -', name); }

test('mirror and clamp', () => {
  assert.equal(L.mirrorX(100), L.W - 100);
  assert.equal(L.clampX(-50), L.PLAYER_R);
  assert.equal(L.clampX(9999), L.W - L.PLAYER_R);
});

test('rng is deterministic', () => {
  const a = L.mulberry32(42), b = L.mulberry32(42);
  for (let i = 0; i < 20; i++) assert.equal(a(), b());
});

test('difficulty curves are monotonic and bounded', () => {
  let pv = 0, pg = 9;
  for (let t = 0; t < 600; t += 5) {
    const v = L.fallSpeed(t), g = L.spawnGap(t);
    assert.ok(v >= pv && v <= 520); assert.ok(g <= pg && g >= 0.42);
    pv = v; pg = g;
  }
  assert.equal(L.levelAt(0), 1); assert.equal(L.levelAt(41), 3);
});

test('multiplier caps at 5', () => {
  assert.equal(L.multiplier(0), 1); assert.equal(L.multiplier(6), 2); assert.equal(L.multiplier(100), 5);
});

test('matching colour scores and builds streak', () => {
  const s = L.createState(1);
  const o = L.spawnObj(s, L.WARM, 50, 50, 0);
  L.resolveHit(s, o, L.WARM);
  assert.equal(s.score, 10); assert.equal(s.streak, 1); assert.equal(s.lives, L.START_LIVES);
  assert.equal(o.active, false);
});

test('wrong colour and thorns cost a life, with invulnerability', () => {
  const s = L.createState(1);
  L.resolveHit(s, L.spawnObj(s, L.COOL, 0, 0, 0), L.WARM);
  assert.equal(s.lives, L.START_LIVES - 1); assert.equal(s.streak, 0);
  L.resolveHit(s, L.spawnObj(s, L.THORN, 0, 0, 0), L.COOL);
  assert.equal(s.lives, L.START_LIVES - 1, 'invulnerable right after a hit');
  s.invuln = 0;
  L.resolveHit(s, L.spawnObj(s, L.THORN, 0, 0, 0), L.COOL);
  s.invuln = 0;
  L.resolveHit(s, L.spawnObj(s, L.THORN, 0, 0, 0), L.COOL);
  assert.equal(s.lives, 0); assert.equal(s.over, true);
});

test('heart heals up to max', () => {
  const s = L.createState(1);
  for (let i = 0; i < 6; i++) L.resolveHit(s, L.spawnObj(s, L.HEART, 0, 0, 0), L.WARM);
  assert.equal(s.lives, L.MAX_LIVES);
});

test('safe thorn never sits under either twin', () => {
  const r = L.mulberry32(7);
  for (let i = 0; i < 2000; i++) {
    const x = L.laneX(r());
    const tx = L.safeThornX(r, x);
    if (tx !== tx) continue;
    assert.ok(!L.circleHit(tx, 0, L.OBJ_R, x, 0, L.PLAYER_R));
    assert.ok(!L.circleHit(tx, 0, L.OBJ_R, L.mirrorX(x), 0, L.PLAYER_R));
  }
});

test('pool never overflows and step allocates nothing new', () => {
  const s = L.createState(3);
  const objs = s.objs;
  for (let i = 0; i < 60 * 300; i++) { L.step(s, 1 / 60, NaN); if (s.over) break; }
  assert.equal(s.objs, objs);
  assert.ok(L.activeCount(s) < L.MAX_OBJ);
});

// A simple bot: avoid danger near the twins, otherwise put the right twin under the lowest gem.
function botTarget(s) {
  let best = null;
  for (const o of s.objs) if (o.active && (o.kind === L.WARM || o.kind === L.COOL) && o.y < L.PLAYER_Y && (!best || o.y > best.y)) best = o;
  const want = best ? (best.kind === L.WARM ? best.x : L.mirrorX(best.x)) : s.x;
  let bx = s.x, bScore = Infinity;
  for (let x = L.PLAYER_R; x <= L.W - L.PLAYER_R; x += 4) {
    let danger = 0;
    for (const o of s.objs) {
      if (!o.active || o.y < L.PLAYER_Y - 140 || o.y > L.PLAYER_Y + 30) continue;
      const pad = 8;
      const nearW = Math.abs(o.x - x) < L.PLAYER_R + L.OBJ_R + pad;
      const nearC = Math.abs(o.x - L.mirrorX(x)) < L.PLAYER_R + L.OBJ_R + pad;
      if (o.kind === L.THORN && (nearW || nearC)) danger++;
      if (o.kind === L.WARM && nearC && !nearW) danger++;
      if (o.kind === L.COOL && nearW && !nearC) danger++;
      // sweeping across: anything bad close above the path of either twin
      if (o.y > L.PLAYER_Y - 70 && o.kind !== L.HEART) {
        const r = L.PLAYER_R + L.OBJ_R + pad;
        const lo = Math.min(s.x, x) - r, hi = Math.max(s.x, x) + r;
        const mlo = L.mirrorX(Math.max(s.x, x)) - r, mhi = L.mirrorX(Math.min(s.x, x)) + r;
        const inW = o.x > lo && o.x < hi, inC = o.x > mlo && o.x < mhi;
        if ((o.kind === L.THORN && (inW || inC)) || (o.kind === L.WARM && inC) || (o.kind === L.COOL && inW)) danger++;
      }
    }
    const sc = danger * 10000 + Math.abs(x - want) + Math.abs(x - s.x) * 0.3;
    if (sc < bScore) { bScore = sc; bx = x; }
  }
  return bx;
}

test('a careful bot survives a while and scores (game is fair)', () => {
  for (const seed of [11, 12, 13]) {
    const s = L.createState(seed);
    let frames = 0;
    while (!s.over && frames < 60 * 90) { L.step(s, 1 / 60, botTarget(s)); frames++; }
    assert.ok(frames >= 60 * 60, 'seed ' + seed + ' survived ' + (frames / 60).toFixed(1) + 's');
    assert.ok(s.score > 500, 'score ' + s.score);
  }
});

test('idle player eventually loses (game ends)', () => {
  const s = L.createState(5);
  let f = 0;
  while (!s.over && f < 60 * 600) { L.step(s, 1 / 60, NaN); f++; }
  assert.equal(s.over, true);
});

console.log(`\n${passed} tests passed`);
