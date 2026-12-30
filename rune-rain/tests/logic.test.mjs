import assert from 'node:assert/strict';
import * as L from '../logic.js';
import { WORDS } from '../words.js';

assert.ok(WORDS.length > 200, 'enough words');
assert.ok(WORDS.every(w => /^[a-z]+$/.test(w)));

// deterministic rng
const r1 = L.mulberry32(5), r2 = L.mulberry32(5);
for (let i = 0; i < 5; i++) assert.equal(r1(), r2());

// difficulty curves are monotonic
for (let l = 1; l < 20; l++) {
  assert.ok(L.fallSpeed(l + 1) >= L.fallSpeed(l));
  assert.ok(L.spawnInterval(l + 1) <= L.spawnInterval(l));
  const [lo, hi] = L.lengthRange(l); assert.ok(lo <= hi && lo >= 3);
}

// typing locks the lowest matching rune, completes it, scores
{
  const g = L.createGame(1, 100);
  const a = L.spawn(g, 'moss', 'plain'); g.words[a].y = 10;
  const b = L.spawn(g, 'moon', 'plain'); g.words[b].y = 30;
  assert.equal(L.typeKey(g, 'm'), 'lock');
  assert.equal(g.target, b, 'locks lowest');
  assert.equal(L.hintLetters(g), 'o');
  assert.equal(L.typeKey(g, 'o'), 'hit');
  assert.equal(L.typeKey(g, 'x'), 'miss');
  assert.equal(g.combo, 0);
  L.typeKey(g, 'o');
  assert.equal(L.typeKey(g, 'n'), 'clear');
  assert.equal(g.words[b].active, false);
  assert.equal(g.target, -1);
  assert.equal(g.score, L.wordScore(4, 1, 'plain'));
  assert.equal(g.cleared, 1);
  assert.equal(L.typeKey(g, 'z'), 'miss');
  assert.ok(L.accuracy(g) < 1);
  L.typeKey(g, 'm'); L.release(g);
  assert.equal(g.target, -1); assert.equal(g.words[a].progress, 0);
}

// gold scores triple, frost slows, nova clears
{
  assert.equal(L.wordScore(5, 0, 'gold'), 150);
  const g = L.createGame(2, 100);
  L.spawn(g, 'ice', 'frost');
  for (const c of 'ice') L.typeKey(g, c);
  assert.ok(g.frost > 0);
  L.spawn(g, 'ash', 'plain'); L.spawn(g, 'elm', 'plain');
  L.spawn(g, 'orb', 'nova');
  for (const c of 'orb') L.typeKey(g, c);
  assert.equal(g.words.filter(w => w.active).length, 0);
  assert.ok(g.events.some(e => e.type === 'shatter'));
}

// runes that reach the wall cost lives; game ends
{
  const g = L.createGame(3, 60);
  g.spawnTimer = 999;
  for (let i = 0; i < 3; i++) { const s = L.spawn(g, ['ash', 'elm', 'fen'][i], 'plain'); g.words[s].y = L.GROUND - 0.1; }
  L.step(g, 0.1);
  assert.equal(g.lives, 0); assert.equal(g.over, true);
}

// long simulation never overflows width and spawns keep coming
{
  const g = L.createGame(9, 56);
  let maxActive = 0;
  for (let t = 0; t < 600 && !g.over; t++) {
    L.step(g, 1 / 30);
    let n = 0;
    for (const w of g.words) if (w.active) { n++; assert.ok(w.x >= 1 && w.x + w.w <= 56.01, w.text + ' fits'); }
    maxActive = Math.max(maxActive, n);
  }
  assert.ok(maxActive >= 2);
  // pick words prefers unused initials
  const g2 = L.createGame(4, 100);
  for (let i = 0; i < 6; i++) L.spawn(g2);
  const init = g2.words.filter(w => w.active).map(w => w.text[0]);
  assert.ok(new Set(init).size >= 5, 'mostly distinct initials: ' + init);
}
console.log('logic tests passed');
