// Run with: node tests/weather.test.mjs
import assert from 'node:assert/strict';
import * as W from '../weather.js';
import { iconSvg } from '../icons.js';

assert.equal(W.describeCode(0).kind, 'clear');
assert.equal(W.describeCode(95).label, 'Thunderstorm');
assert.equal(W.describeCode(1234).label, 'Unknown');

assert.equal(W.fmtTemp(0, 'C'), '0°');
assert.equal(W.fmtTemp(0, 'F'), '32°');
assert.equal(W.fmtTemp(-40, 'F'), '-40°');
assert.equal(W.fmtTemp(null, 'C'), '–');
assert.equal(W.fmtWind(100, 'F'), '62 mph');
assert.equal(W.fmtPrecip(25.4, 'F'), '1.00 in');

assert.equal(W.compass(0), 'N');
assert.equal(W.compass(359), 'N');
assert.equal(W.compass(225), 'SW');
assert.equal(W.compass(-90), 'W');
assert.equal(W.uvLabel(7), 'High');

assert.equal(W.dayName('2026-12-04', 0), 'Today');
assert.equal(W.dayName('2026-12-05', 1), 'Sat');
assert.equal(W.fmtLongDate('2026-12-04T20:15'), 'Fri 4 Dec, 20:15');

const times = Array.from({ length: 48 }, (_, i) => `2026-12-0${4 + Math.floor(i / 24)}T${String(i % 24).padStart(2, '0')}:00`);
assert.equal(W.startHourIndex(times, '2026-12-04T20:15'), 20);
const hourly = { time: times, temperature_2m: times.map((_, i) => i), precipitation_probability: times.map(() => 10), weather_code: times.map(() => 3), is_day: times.map(() => 0) };
const next = W.nextHours(hourly, '2026-12-04T20:15', 24);
assert.equal(next.length, 24);
assert.equal(next[0].temp, 20);
assert.equal(W.nextHours(hourly, '2026-12-05T10:00', 24).length, 14); // truncated at end

const rows = W.dailyRows({ time: ['2026-12-04', '2026-12-05'], weather_code: [0, 61], temperature_2m_min: [0, 5], temperature_2m_max: [10, 20], precipitation_probability_max: [0, 80] });
assert.equal(rows[0].from, 0);
assert.equal(rows[1].to, 1);
assert.equal(rows[1].from, 0.25);

const g = W.lineGeometry([0, 10], { width: 100, height: 50, padTop: 10, padBottom: 0 });
assert.deepEqual(g.points, [{ x: 0, y: 50 }, { x: 100, y: 10 }]);
assert.equal(W.pathFrom(g.points), 'M0 50 L100 10');
const flat = W.lineGeometry([5, 5, 5], { width: 10, height: 10 });
assert.ok(flat.points.every((p) => Number.isFinite(p.y)));

assert.ok(W.forecastUrl(1, 2).includes('latitude=1.0000'));
assert.ok(W.geocodeUrl('São Paulo').includes('S%C3%A3o'));
assert.equal(W.placeLabel({ name: 'Paris', admin1: 'Île-de-France', country: 'France' }), 'Paris, Île-de-France, France');
assert.equal(W.placeLabel({ name: 'Monaco', admin1: 'Monaco', country: 'Monaco' }), 'Monaco, Monaco');

for (const k of ['clear', 'partly', 'cloud', 'fog', 'drizzle', 'rain', 'snow', 'storm']) assert.ok(iconSvg(k, 0).startsWith('<svg'));

console.log('All weather tests passed.');
