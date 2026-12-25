// Run: node tests/logic.test.mjs
import assert from 'node:assert/strict';
import * as L from '../js/logic.js';

let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok -', name); };
const place = (s, lane, y, value) => {
  const st = s.stones.find(x => !x.active);
  Object.assign(st, { active: true, lane, x: L.laneX(lane), y, value, orig: value, factors: L.factorCount(value), pulse: 0 });
  return st;
};

t('rng is deterministic', () => {
  const a = { seed: 42 }, b = { seed: 42 };
  for (let i = 0; i < 50; i++) { const x = L.rand(a); assert.equal(x, L.rand(b)); assert.ok(x >= 0 && x < 1); }
});

t('generated values factor only into unlocked primes', () => {
  const s = L.createGame(7), out = [0, 0];
  for (let level = 1; level <= 12; level++) {
    const allowed = L.PRIMES.slice(0, L.unlockedCount(level));
    for (let i = 0; i < 300; i++) {
      L.makeValue(s, level, out);
      let v = out[0];
      for (const p of allowed) while (v % p === 0) v /= p;
      assert.equal(v, 1, `level ${level} value ${out[0]}`);
      assert.equal(L.factorCount(out[0]), out[1]);
      assert.ok(out[0] >= 2 && out[0] <= 2310);
    }
  }
});

t('strike divides every divisible stone and shatters ones', () => {
  const s = L.createGame(1); s.level = 4;
  const a = place(s, 0, 100, 12), b = place(s, 1, 100, 2), c = place(s, 2, 100, 9);
  assert.equal(L.strike(s, 2), 2);
  assert.equal(a.value, 6); assert.equal(b.active, false); assert.equal(c.value, 9);
  assert.equal(s.broken, 1); assert.equal(s.combo, 1);
  assert.ok(s.score > 0);
});

t('fizzle resets combo and jolts stones down', () => {
  const s = L.createGame(1); s.level = 4; s.combo = 5;
  const a = place(s, 0, 100, 9);
  assert.equal(L.strike(s, 7), 0);
  assert.equal(s.combo, 0); assert.equal(a.y, 100 + L.JOLT);
});

t('locked primes are ignored', () => {
  const s = L.createGame(1); s.level = 1;
  place(s, 0, 100, 5);
  assert.equal(L.strike(s, 5), -1);
  assert.equal(L.strike(s, 4), -1);
});

t('stones reaching the ground cost lives and end the game', () => {
  const s = L.createGame(1); s.spawnTimer = 999;
  place(s, 0, L.GROUND - L.R - 1, 6);
  L.step(s, 0.1);
  assert.equal(s.lives, 2);
  s.lives = 1; place(s, 1, L.GROUND - L.R - 1, 6);
  L.step(s, 0.1);
  assert.equal(s.over, true);
  assert.ok(s.events.slice(0, s.evN).some(e => e.type === L.EV.OVER));
});

t('levels rise with broken stones and unlock primes', () => {
  const s = L.createGame(1);
  for (let i = 0; i < L.PER_LEVEL; i++) { place(s, i % 5, 50, 2); L.strike(s, 2); }
  assert.equal(s.level, 2);
  assert.equal(L.unlockedCount(2), 3);
  assert.ok(L.fallSpeed(10) > L.fallSpeed(1));
  assert.ok(L.spawnInterval(10) < L.spawnInterval(1));
});

t('multiplier grows with combo and caps', () => {
  assert.equal(L.multiplier(0), 1); assert.equal(L.multiplier(4), 2); assert.equal(L.multiplier(100), 5);
});

t('spawn never overlaps a lane top and a long sim stays sane', () => {
  const s = L.createGame(99);
  for (let f = 0; f < 60 * 120 && !s.over; f++) {
    L.step(s, 1 / 60); s.evN = 0;
    if (f % 20 === 0) { // naive bot: strike the smallest prime dividing the lowest stone
      let low = null;
      for (const st of s.stones) if (st.active && (!low || st.y > low.y)) low = st;
      if (low) for (const p of L.PRIMES) if (low.value % p === 0) { L.strike(s, p); break; }
    }
    const act = s.stones.filter(x => x.active);
    for (const a of act) for (const b of act) if (a !== b && a.lane === b.lane) assert.ok(Math.abs(a.y - b.y) >= L.R * 2, 'overlap');
  }
  assert.ok(s.level >= 3, 'bot should progress, level ' + s.level);
});

console.log(`\n${n} tests passed`);
