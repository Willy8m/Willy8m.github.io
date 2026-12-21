import assert from 'node:assert/strict';
import {
  createState, step, switchRing, angleDiff, wrapAngle, multiplierFor, levelParams, countKind, touchesPlayer,
  KIND_LAMP, KIND_SHADE, KIND_FLARE, RING_COUNT, START_LIVES, EV_LAMP, EV_HIT, EV_OVER, MAX_ENTITIES,
} from '../logic.js';

let n = 0;
const test = (name, fn) => { fn(); n++; console.log('ok -', name); };
const place = (s, kind, ring, angle, speed = 0) => {
  const e = s.entities.find((x) => !x.active);
  Object.assign(e, { active: true, kind, ring, angle, speed, age: 1, life: 99 });
  return e;
};
const clearAll = (s) => { s.entities.forEach((e) => (e.active = false)); s.shadeTimer = s.lampTimer = s.flareTimer = 1e9; };

test('angle helpers', () => {
  assert.ok(Math.abs(angleDiff(0.1, Math.PI * 2 - 0.1) - 0.2) < 1e-9);
  assert.ok(Math.abs(wrapAngle(-0.5) - (Math.PI * 2 - 0.5)) < 1e-9);
});

test('multiplier grows every 3 lamps and caps at 5', () => {
  assert.equal(multiplierFor(0), 1); assert.equal(multiplierFor(2), 1); assert.equal(multiplierFor(3), 2);
  assert.equal(multiplierFor(100), 5);
});

test('difficulty rises with level', () => {
  const a = levelParams(0), b = levelParams(6);
  assert.ok(b.shadeSpeed > a.shadeSpeed && b.shadeInterval < a.shadeInterval && b.maxShades > a.maxShades);
});

test('ring switching is bounded', () => {
  const s = createState(3);
  assert.equal(switchRing(s, 1), true); assert.equal(s.player.target, 2);
  assert.equal(switchRing(s, 1), false);
  switchRing(s, -1); switchRing(s, -1); assert.equal(s.player.target, 0);
  assert.equal(switchRing(s, -1), false);
  for (let i = 0; i < 60; i++) step(s, 1 / 120);
  assert.equal(s.player.ringPos, 0); assert.equal(s.player.ring, 0);
});

test('collecting lamps scores with combo', () => {
  const s = createState(5); clearAll(s);
  const a = s.player.angle;
  place(s, KIND_LAMP, 1, a + 0.05);
  step(s, 1 / 120);
  assert.equal(s.score, 10); assert.equal(s.combo, 1);
  assert.equal(s.events[0].type, EV_LAMP);
  for (let i = 0; i < 5; i++) { place(s, KIND_LAMP, 1, s.player.angle + 0.02); step(s, 1 / 120); }
  assert.equal(s.combo, 6);
  assert.equal(s.score, 10 + 10 + 20 + 20 + 20 + 30);
});

test('combo expires after the window', () => {
  const s = createState(5); clearAll(s);
  place(s, KIND_LAMP, 1, s.player.angle + 0.02); step(s, 1 / 120);
  for (let i = 0; i < 120 * 4; i++) step(s, 1 / 120);
  assert.equal(s.combo, 0); assert.equal(s.bestCombo, 1);
});

test('lamps on another ring are not collected', () => {
  const s = createState(5); clearAll(s);
  place(s, KIND_LAMP, 2, s.player.angle + 0.02); step(s, 1 / 120);
  assert.equal(s.score, 0);
});

test('shade hit costs a life, grants invulnerability, and ends the game at zero', () => {
  const s = createState(9); clearAll(s);
  place(s, KIND_SHADE, 1, s.player.angle + 0.03); step(s, 1 / 120);
  assert.equal(s.lives, START_LIVES - 1); assert.ok(s.invuln > 0);
  assert.equal(s.events[0].type, EV_HIT);
  place(s, KIND_SHADE, 1, s.player.angle + 0.03); step(s, 1 / 120);
  assert.equal(s.lives, START_LIVES - 1, 'invulnerable');
  s.entities.forEach((e) => (e.active = false));
  for (let k = 0; k < 2; k++) { s.invuln = 0; place(s, KIND_SHADE, 1, s.player.angle + 0.03); step(s, 1 / 120); }
  assert.equal(s.lives, 0); assert.equal(s.over, true);
  assert.ok([...s.events].slice(0, s.eventCount).some((e) => e.type === EV_OVER));
  const t = s.time; step(s, 1); assert.equal(s.time, t, 'no updates after game over');
});

test('fresh shades are harmless while fading in', () => {
  const s = createState(9); clearAll(s);
  const e = place(s, KIND_SHADE, 1, s.player.angle + 0.03); e.age = 0;
  step(s, 1 / 120); assert.equal(s.lives, START_LIVES);
});

test('flare clears every shade and scores', () => {
  const s = createState(2); clearAll(s);
  place(s, KIND_SHADE, 0, 1); place(s, KIND_SHADE, 2, 2); place(s, KIND_SHADE, 0, 3);
  place(s, KIND_FLARE, 1, s.player.angle + 0.02);
  step(s, 1 / 120);
  assert.equal(countKind(s, KIND_SHADE), 0); assert.equal(countKind(s, KIND_FLARE), 0);
  assert.equal(s.score, 25 + 15);
});

test('touch test respects ring distance', () => {
  const s = createState(1);
  assert.ok(touchesPlayer(s, 1, s.player.angle, 0.05));
  assert.ok(!touchesPlayer(s, 0, s.player.angle, 0.05));
  assert.ok(!touchesPlayer(s, 1, s.player.angle + 1, 0.05));
});

test('deterministic with a seed and spawns within pool limits', () => {
  const run = (seed) => { const s = createState(seed); for (let i = 0; i < 120 * 40; i++) step(s, 1 / 120); return s; };
  const a = run(42), b = run(42);
  assert.equal(a.score, b.score); assert.equal(a.lives, b.lives); assert.equal(a.time, b.time);
  assert.ok(a.entities.length === MAX_ENTITIES);
});

test('a simple dodging bot survives a while and scores (game is fair)', () => {
  let total = 0, longest = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const s = createState(seed);
    for (let i = 0; i < 120 * 180 && !s.over; i++) {
      if (i % 6 === 0 && s.player.ringPos === s.player.target) {
        // look ahead: find threat on current ring, choose the safest ring, prefer one with a lamp
        let bestRing = s.player.target, bestScore = -1e9;
        for (let r = Math.max(0, s.player.target - 1); r <= Math.min(RING_COUNT - 1, s.player.target + 1); r++) {
          let sc = r === s.player.target ? 0.5 : 0;
          for (const e of s.entities) {
            if (!e.active || e.ring !== r) continue;
            const ahead = wrapAngle(e.angle - s.player.angle);
            if (e.kind === KIND_SHADE && (ahead < 1.0 || ahead > Math.PI * 2 - 0.25)) sc -= 10;
            if (e.kind !== KIND_SHADE && ahead < 1.5) sc += 1;
          }
          if (sc > bestScore) { bestScore = sc; bestRing = r; }
        }
        if (bestRing !== s.player.target) switchRing(s, bestRing - s.player.target);
      }
      step(s, 1 / 120);
    }
    total += s.score; longest = Math.max(longest, s.time);
  }
  console.log('   bot avg score', (total / 20).toFixed(0), 'longest run', longest.toFixed(0), 's');
  assert.ok(total / 20 > 100); assert.ok(longest > 45);
});

console.log(`\n${n} tests passed`);
