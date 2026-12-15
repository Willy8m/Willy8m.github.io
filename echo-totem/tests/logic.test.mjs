import assert from 'node:assert/strict';
import {
  SLOTS, roundConfig, generatePattern, patternKey, mulberry32, roundTimes, slotDuration,
  gradeOffset, matchTap, createRun, applyHit, applyMiss, applyExtra, endRound, accuracy, MAX_LIVES,
} from '../js/logic.js';

let n = 0; const test = (name, fn) => { fn(); n++; };

test('difficulty rises', () => {
  const a = roundConfig(1), b = roundConfig(12), c = roundConfig(100);
  assert.equal(a.pads, 1); assert.equal(b.pads, 2);
  assert.ok(b.bpm > a.bpm && c.bpm <= 156);
  assert.ok(b.noteCount > a.noteCount && c.noteCount <= 8);
  assert.equal(a.ghost, 1); assert.equal(c.ghost, 0);
});

test('patterns valid for many rounds', () => {
  const rng = mulberry32(42);
  let prev = '';
  for (let r = 1; r <= 40; r++) {
    for (let k = 0; k < 30; k++) {
      const cfg = roundConfig(r);
      const p = generatePattern(r, rng, prev);
      assert.ok(p.length >= 2 && p.length <= cfg.noteCount, 'count');
      const slots = p.map((x) => x.slot);
      assert.deepEqual(slots, [...new Set(slots)].sort((x, y) => x - y), 'sorted unique');
      for (const x of p) {
        assert.ok(x.slot >= 0 && x.slot < SLOTS);
        if (cfg.step > 1) assert.equal(x.slot % cfg.step, 0);
        if (cfg.pads === 1) assert.equal(x.pad, 0);
      }
      if (cfg.pads === 2) assert.ok(p.some((x) => x.pad === 0) && p.some((x) => x.pad === 1), 'both pads');
      if (r <= 3) assert.equal(p[0].slot, 0);
      prev = patternKey(p);
    }
  }
});

test('consecutive patterns differ', () => {
  const rng = mulberry32(7);
  let prev = patternKey(generatePattern(5, rng));
  for (let i = 0; i < 200; i++) { const k = patternKey(generatePattern(5, rng, prev)); assert.notEqual(k, prev); prev = k; }
});

test('timing', () => {
  const tm = roundTimes(10, 120);
  assert.equal(tm.bar, 2); assert.equal(tm.echoStart, 12); assert.equal(tm.echoEnd, 14);
  assert.equal(slotDuration(120), 0.125);
});

test('grading and matching', () => {
  assert.equal(gradeOffset(0.01), 'perfect'); assert.equal(gradeOffset(-0.07), 'good');
  assert.equal(gradeOffset(0.12), 'ok'); assert.equal(gradeOffset(0.2), null);
  const times = new Float64Array([1, 1.25, 1.5]), pads = new Int8Array([0, 1, 0]), st = new Uint8Array(3);
  assert.equal(matchTap(times, pads, st, 3, 0, 1.02), 0);
  assert.equal(matchTap(times, pads, st, 3, 1, 1.02), -1, 'wrong pad');
  assert.equal(matchTap(times, pads, st, 3, 0, 1.4), 2);
  st[0] = 1;
  assert.equal(matchTap(times, pads, st, 3, 0, 1.0), -1, 'already hit');
  assert.equal(matchTap(times, pads, st, 3, 0, 2), -1, 'too late');
});

test('run scoring, lives, healing, game over', () => {
  const run = createRun();
  assert.equal(applyHit(run, 'perfect'), 100);
  assert.equal(applyHit(run, 'perfect'), 110);
  let res = endRound(run);
  assert.ok(res.clean); assert.equal(run.score, 260); assert.equal(run.round, 2);
  applyHit(run, 'ok'); applyMiss(run);
  assert.equal(run.streak, 0);
  res = endRound(run);
  assert.ok(res.lostLife); assert.equal(run.lives, MAX_LIVES - 1);
  for (let i = 0; i < 4; i++) assert.equal(endRound(run).healed, false);
  assert.equal(endRound(run).healed, true); assert.equal(run.lives, MAX_LIVES);
  applyExtra(run); endRound(run); applyExtra(run); endRound(run);
  assert.equal(run.over, false); applyExtra(run); endRound(run);
  assert.equal(run.over, true);
  assert.ok(accuracy(run) > 0 && accuracy(run) < 1);
});

console.log(`ok - ${n} tests passed`);
