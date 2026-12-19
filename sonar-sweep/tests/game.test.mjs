// Run: node tests/game.test.mjs
import assert from 'node:assert/strict';
import {
  H, SEG, NSEG, SUB_R, MAX_ROCKS, MAX_CHARGE, MAX_HULL, PING_MAX, PING_SPEED,
  createGame, step, ping, topAt, botAt, collides, score, gapAt, speedAt, brightness,
  EV_PING, EV_HIT, EV_DEAD, EV_PEARL, EV_DRY,
} from '../game.js';

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('ok -', name); }
const evs = (s) => Array.from(s.ev.slice(0, s.evN));

test('deterministic generation from a seed', () => {
  const a = createGame(42), b = createGame(42), c = createGame(43);
  assert.deepEqual(Array.from(a.top), Array.from(b.top));
  assert.notDeepEqual(Array.from(a.top), Array.from(c.top));
});

test('starts safely in the middle of the cave', () => {
  for (let seed = 1; seed < 50; seed++) {
    const s = createGame(seed);
    assert.equal(collides(s), 0);
    assert.ok(s.y > topAt(s, 0) && s.y < botAt(s, 0));
  }
});

test('difficulty ramps: cave narrows and speed rises, within limits', () => {
  assert.ok(gapAt(0) > gapAt(2000));
  assert.equal(gapAt(1e6), 30);
  assert.ok(speedAt(3000) > speedAt(0));
  assert.equal(speedAt(1e6), 50);
});

test('cave stays inside the screen and always leaves a passage past rocks', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const s = createGame(seed);
    // fly a ghost sub (no collision handling) far down the cave, checking geometry as it is generated
    for (let n = 0; n < 4000; n++) {
      s.x += 2;
      step(s, 0, { dir: 0, targetY: NaN });
      s.hull = MAX_HULL; s.dead = false;
      const x = s.x + 300;
      const t = topAt(s, x), b = botAt(s, x);
      assert.ok(t >= 1 && b <= H - 1 && b - t > 20, `gap too small at seed ${seed} x ${x}: ${t}..${b}`);
      for (let j = 0; j < MAX_ROCKS; j++) {
        if (!s.ron[j]) continue;
        const rt = topAt(s, s.rx[j]), rb = botAt(s, s.rx[j]);
        const above = (s.ry[j] - s.rr[j]) - rt, below = rb - (s.ry[j] + s.rr[j]);
        assert.ok(Math.max(above, below) >= SUB_R * 2 + 1, `rock blocks the cave at seed ${seed}`);
      }
    }
  }
});

test('ping costs charge, reveals walls, then fades', () => {
  const s = createGame(7);
  const i = Math.round(s.x / SEG) % NSEG;
  assert.equal(brightness(s, s.litTop[i]), 0);
  assert.ok(ping(s));
  assert.deepEqual(evs(s), [EV_PING]);
  assert.equal(s.charge, MAX_CHARGE - 1);
  for (let n = 0; n < 30; n++) step(s, 1 / 60, { dir: 0, targetY: NaN });
  const k = Math.floor(s.x / SEG);
  assert.ok(brightness(s, s.litTop[k % NSEG]) > 0.5, 'nearby wall lit');
  for (let n = 0; n < 60 * 4; n++) step(s, 1 / 60, { dir: 0, targetY: s.y });
  assert.equal(brightness(s, s.litTop[k % NSEG]), 0, 'reveal fades');
  // ring expires
  assert.equal(s.gon.reduce((a, b) => a + b, 0), 0);
  assert.ok(PING_MAX / PING_SPEED < 4);
});

test('cannot ping without charge', () => {
  const s = createGame(3);
  s.charge = 0.5;
  assert.equal(ping(s), false);
  assert.deepEqual(evs(s), [EV_DRY]);
});

test('charge regenerates over time, capped', () => {
  const s = createGame(3);
  s.charge = 0;
  for (let n = 0; n < 60 * 30; n++) { step(s, 1 / 60, { dir: 0, targetY: (topAt(s, s.x) + botAt(s, s.x)) / 2 }); s.hull = MAX_HULL; }
  assert.equal(s.charge, MAX_CHARGE);
});

test('hitting a wall costs hull, grants invulnerability, and three hits end the run', () => {
  const s = createGame(11);
  for (let j = 0; j < MAX_ROCKS; j++) s.ron[j] = 0;
  s.y = topAt(s, s.x) + 0.5;
  step(s, 1 / 60, { dir: -1, targetY: NaN });
  assert.ok(evs(s).includes(EV_HIT));
  assert.equal(s.hull, MAX_HULL - 1);
  s.y = topAt(s, s.x) + 0.5;
  step(s, 1 / 60, { dir: -1, targetY: NaN });
  assert.equal(s.hull, MAX_HULL - 1, 'invulnerable right after a hit');
  let died = false;
  for (let n = 0; n < 600 && !died; n++) {
    s.y = topAt(s, s.x) + 0.5;
    step(s, 1 / 60, { dir: -1, targetY: NaN });
    if (evs(s).includes(EV_DEAD)) died = true;
  }
  assert.ok(died && s.dead && s.hull === 0);
  const x = s.x;
  step(s, 1, { dir: 0, targetY: NaN });
  assert.equal(s.x, x, 'nothing moves after death');
});

test('collecting a pearl scores and recharges', () => {
  const s = createGame(5);
  s.charge = 1;
  s.pon[0] = 1; s.px[0] = s.x + 1; s.py[0] = s.y;
  const before = score(s);
  step(s, 1 / 60, { dir: 0, targetY: s.y });
  assert.ok(evs(s).includes(EV_PEARL));
  assert.equal(s.pearls, 1);
  assert.ok(s.charge >= 2);
  assert.ok(score(s) >= before + 25);
});

test('a careful autopilot that pings and steers survives a good while', () => {
  // proves the cave is playable: steer to the middle of the free passage ahead
  let total = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const s = createGame(seed);
    let t = 0;
    while (!s.dead && t < 90) {
      const ax = s.x + 8;
      let tgt = (topAt(s, ax) + botAt(s, ax)) / 2;
      for (let j = 0; j < MAX_ROCKS; j++) {
        if (!s.ron[j] || s.rx[j] < s.x - 4 || s.rx[j] > s.x + 14) continue;
        const up = s.ry[j] - s.rr[j] - topAt(s, s.rx[j]), dn = botAt(s, s.rx[j]) - s.ry[j] - s.rr[j];
        tgt = up > dn ? (topAt(s, s.rx[j]) + s.ry[j] - s.rr[j]) / 2 : (botAt(s, s.rx[j]) + s.ry[j] + s.rr[j]) / 2;
      }
      step(s, 1 / 60, { dir: 0, targetY: tgt });
      t += 1 / 60;
    }
    total += t;
  }
  assert.ok(total / 10 > 45, `autopilot average survival ${total / 10}s`);
});

console.log(`\n${passed} tests passed`);
