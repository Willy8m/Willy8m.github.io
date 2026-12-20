import assert from 'node:assert/strict';
import { baseRate, probabilityBy, predict, measure, severityAt, timelineAges, verdict } from '../logic.js';

const base = { sex: 'm', age: 25, father: 'unknown', grandpa: 'unknown', siblings: 'unknown', stage: 0, smoker: false, stress: false };
assert.equal(baseRate('m', 50), 0.5);
assert.ok(Math.abs(baseRate('m', 35) - 0.325) < 1e-9);
const avg = probabilityBy(60, base);
const risky = probabilityBy(60, { ...base, father: 'bald', grandpa: 'bald', siblings: 'yes', stage: 1 });
const safe = probabilityBy(60, { ...base, father: 'none', grandpa: 'none', siblings: 'no' });
assert.ok(safe < avg && avg < risky, `${safe} ${avg} ${risky}`);
assert.ok(probabilityBy(60, { ...base, sex: 'f' }) < avg);
assert.equal(probabilityBy(60, { ...base, stage: 3 }), 0.98);
// monotone over age
const r = predict(base);
for (let i = 1; i < r.timeline.length; i++) assert.ok(r.timeline[i].p >= r.timeline[i - 1].p);
assert.deepEqual(timelineAges(25), [30, 40, 50, 60]);
assert.deepEqual(timelineAges(78), [80]);
assert.deepEqual(timelineAges(85), [90]);
// measurement
const m = measure({ hairline: { x: 100, y: 100 }, temple: { x: 60, y: 80 }, brow: { x: 100, y: 160 }, chin: { x: 100, y: 300 } });
assert.ok(Math.abs(m.foreheadRatio - 60 / 140) < 1e-9);
assert.ok(Math.abs(m.templeDepth - 0.1) < 1e-9);
assert.equal(measure({ hairline: { x: 0, y: 200 }, brow: { x: 0, y: 100 }, chin: { x: 0, y: 300 } }), null);
assert.ok(probabilityBy(60, base, m) > avg);
// severity
assert.equal(severityAt(25, base), 0);
assert.ok(severityAt(70, base) > severityAt(40, base));
assert.ok(severityAt(70, { ...base, sex: 'f' }) < severityAt(70, base));
assert.ok(severityAt(80, { ...base, stage: 3 }) <= 1);
assert.equal(verdict(0.1).title, 'Hair for keeps');
assert.equal(verdict(0.99).title, 'Embrace the bold');
for (const age of [15, 30, 50, 70, 80]) for (const sex of ['m', 'f', 'x']) {
  const p = predict({ ...base, age, sex });
  assert.ok(p.p > 0 && p.p < 1 && Number.isFinite(p.p));
}
console.log('ok', { safe, avg, risky, keyAge: r.keyAge });
