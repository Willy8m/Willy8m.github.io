// Run with: node tests/day.test.mjs
import assert from 'node:assert/strict';
import * as W from '../weather.js';

const times = Array.from({ length: 48 }, (_, i) => `2026-12-0${4 + Math.floor(i / 24)}T${String(i % 24).padStart(2, '0')}:00`);
const hourly = { time: times, temperature_2m: times.map((_, i) => i), precipitation_probability: times.map(() => 10), weather_code: times.map(() => 3) };
const d = W.dayHours(hourly, '2026-12-05');
assert.equal(d.length, 24);
assert.equal(d[0].temp, 24);
assert.equal(d[0].isDay, 1);
assert.equal(W.dayHours(hourly, '2026-12-09').length, 0);
assert.equal(W.longDayName('2026-12-05'), 'Saturday 5 Dec');
console.log('All day tests passed.');
