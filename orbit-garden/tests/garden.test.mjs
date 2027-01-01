import assert from 'node:assert/strict';
import { encodeGarden, decodeGarden, edgeMarker } from '../garden.js';
import { makePreset, PRESETS } from '../physics.js';

for (const k of Object.keys(PRESETS)) {
  const bodies = makePreset(k, [0, 1, 2, 3, 4, 5]);
  const s = encodeGarden(bodies);
  assert.match(s, /^[A-Za-z0-9_-]+$/);
  const back = decodeGarden(s);
  assert.equal(back.length, bodies.length);
  back.forEach((b, i) => {
    assert.ok(Math.abs(b.x - bodies[i].x) < 0.01);
    assert.ok(Math.abs(b.vx - bodies[i].vx) < 1e-4);
    assert.equal(b.color, bodies[i].color);
  });
}
assert.equal(decodeGarden('not-valid!!'), null);
assert.equal(decodeGarden(''), null);
assert.equal(decodeGarden(Buffer.from('{"v":1,"b":[[1,2,3,4,-5,0]]}').toString('base64')), null);
const junk = decodeGarden(Buffer.from('{"v":1,"b":[[1,2,0,0,10,"<img>"],"x",[NaN]]}'.replace('NaN', 'null')).toString('base64'));
assert.equal(junk.length, 1); assert.equal(junk[0].color, 0);

assert.equal(edgeMarker(50, 50, 100, 100), null);
const m = edgeMarker(300, 50, 100, 100, 10);
assert.ok(Math.abs(m.x - 90) < 1e-9 && Math.abs(m.y - 50) < 1e-9 && m.angle === 0);
const m2 = edgeMarker(50, -1000, 100, 100, 10);
assert.ok(Math.abs(m2.y - 10) < 1e-9);
console.log('All garden tests passed.');
