// Run with: node tests/share.test.mjs
import assert from 'node:assert/strict';
import * as W from '../weather.js';

const p = { name: 'Lisbon, Portugal', lat: 38.71667, lon: -9.13333 };
const h = W.placeHash(p);
assert.equal(h, '#38.7167,-9.1333,Lisbon%2C%20Portugal');
assert.deepEqual(W.parsePlaceHash(h), { name: 'Lisbon, Portugal', lat: 38.7167, lon: -9.1333 });
assert.deepEqual(W.parsePlaceHash('#-33.87,151.21'), { name: '-33.87, 151.21', lat: -33.87, lon: 151.21 });
assert.equal(W.parsePlaceHash('#95,10,X'), null);
assert.equal(W.parsePlaceHash('#10,190'), null);
assert.equal(W.parsePlaceHash(''), null);
assert.equal(W.parsePlaceHash('#main'), null);
assert.equal(W.parsePlaceHash('#1,2,%E0%A4%A').name, '1.00, 2.00'); // malformed escape
assert.equal(W.parsePlaceHash('#1,2,S%C3%A3o%20Paulo').name, 'São Paulo');

assert.equal(W.aqiLabel(10), 'Good');
assert.equal(W.aqiLabel(20), 'Good');
assert.equal(W.aqiLabel(55), 'Moderate');
assert.equal(W.aqiLabel(120), 'Extremely poor');
assert.equal(W.aqiLabel(null), '');
assert.ok(W.airQualityUrl(1, 2).includes('european_aqi'));
console.log('All share/air tests passed.');
