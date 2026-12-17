import assert from 'node:assert/strict';
import * as L from '../logic.js';

const sq = [0,0, 100,0, 100,100, 0,100];
assert.equal(L.polygonArea(sq), 10000);
const c = L.centroid(sq); assert.ok(Math.abs(c.x-50)<1e-9 && Math.abs(c.y-50)<1e-9);
assert.ok(L.pointInConvex(sq, 4, 50, 50));
assert.ok(!L.pointInConvex(sq, 4, 150, 50));
assert.ok(L.pointInConvex([0,0,0,100,100,100,100,0], 4, 10, 10), 'other winding');
assert.equal(L.segmentCrossCount(sq, 4, -10, 50, 110, 50), 2);
assert.equal(L.segmentCrossCount(sq, 4, -10, 50, 50, 50), 1);
assert.equal(L.segmentCrossCount(sq, 4, -10, 150, 110, 150), 0);

// vertical split in half
const parts = L.splitConvex(sq, 4, 50, -10, 50, 110);
assert.ok(parts);
const [a, b] = parts;
assert.ok(Math.abs(L.polygonArea(a) - 5000) < 1e-6);
assert.ok(Math.abs(L.polygonArea(b) - 5000) < 1e-6);
// diagonal through corners
const d = L.splitConvex(sq, 4, 0, 0, 100, 100);
assert.ok(d && Math.abs(L.polygonArea(d[0]) + L.polygonArea(d[1]) - 10000) < 1e-6);
// miss
assert.equal(L.splitConvex(sq, 4, 200, 0, 200, 100), null);
// sliver rejected
assert.equal(L.splitConvex(sq, 4, 0.01, 0, 0.01, 100), null);

// shapes: convex, centred, area conserved by random cuts
const rng = L.mulberry32(42);
for (let k = 0; k < 300; k++) {
  const s = L.makeShape(rng, 30 + rng()*40);
  const n = s.length/2;
  const cen = L.centroid(s);
  assert.ok(Math.abs(cen.x) < 1e-6 && Math.abs(cen.y) < 1e-6);
  assert.ok(L.pointInConvex(s, n, 0, 0));
  // convexity: all cross products same sign
  let sign = 0;
  for (let i=0;i<n;i++){const j=(i+1)%n, m=(i+2)%n;
    const cr=(s[2*j]-s[2*i])*(s[2*m+1]-s[2*j+1])-(s[2*j+1]-s[2*i+1])*(s[2*m]-s[2*j]);
    const sg=Math.sign(cr); if(!sign) sign=sg; else assert.equal(sg, sign);}
  const ang = rng()*Math.PI, off = (rng()-0.5)*20;
  const ax = off*Math.cos(ang+1.57), ay = off*Math.sin(ang+1.57);
  const r = L.splitConvex(s, n, ax, ay, ax+Math.cos(ang), ay+Math.sin(ang));
  if (r) assert.ok(Math.abs(L.polygonArea(r[0]) + L.polygonArea(r[1]) - L.polygonArea(s)) < 1e-6);
}

// difficulty rises
const d0 = L.difficulty(0), d1 = L.difficulty(200);
assert.ok(d1.spawnEvery < d0.spawnEvery && d1.speed > d0.speed && d1.radius > d0.radius);
assert.equal(d0.cinderChance, 0);
// first spawns never cinders, within field
const r2 = L.mulberry32(7);
for (let i=0;i<200;i++){const s=L.rollSpawn(r2, 5); assert.notEqual(s.kind,'cinder'); assert.ok(s.x - s.radius >= 0 && s.x + s.radius <= L.W);}
// glass crystals need cutting to dissolve
assert.ok(L.polygonArea(L.makeShape(L.mulberry32(1), 46)) > L.DISSOLVE_AREA * 2);
assert.equal(L.dissolveScore(1,false), 10);
assert.equal(L.dissolveScore(3,true), 90);
assert.equal(L.maxY(sq,4), 100);
console.log('logic tests passed');
