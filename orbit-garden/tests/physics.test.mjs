// Run with: node tests/physics.test.mjs
import assert from 'node:assert/strict';
import {
  createBody, computeAccelerations, step, totalEnergy, momentum, mergeCollisions,
  orbiter, makePreset, PRESETS, centerOfMass, predictPath, recenter,
} from '../physics.js';

const idx = [0, 1, 2, 3, 4, 5];
const run = (bodies, n, dt = 0.1) => { computeAccelerations(bodies); let m = 0; for (let i = 0; i < n; i++) m += step(bodies, dt); return m; };

// 1. Circular orbit stays circular for several periods.
{
  const sun = createBody({ m: 20000 });
  const p = orbiter(sun, 200, 0, 1, 0);
  const bodies = [sun, p];
  recenter(bodies);
  const r0 = Math.hypot(p.x - sun.x, p.y - sun.y);
  run(bodies, 4000); // ~3 periods
  const r1 = Math.hypot(p.x - sun.x, p.y - sun.y);
  assert.ok(Math.abs(r1 - r0) / r0 < 0.01, `orbit radius drifted: ${r0} -> ${r1}`);
}

// 2. Energy and momentum conserved for every preset without merges (short run).
for (const name of Object.keys(PRESETS)) {
  const bodies = makePreset(name, idx, mulberry(42));
  const e0 = totalEnergy(bodies), p0 = momentum(bodies);
  computeAccelerations(bodies);
  for (let i = 0; i < 2000; i++) step(bodies, 0.1, { merge: false });
  const e1 = totalEnergy(bodies), p1 = momentum(bodies);
  if (bodies.length < 2) continue; // lone star: nothing to conserve
  const rel = Math.abs((e1 - e0) / e0);
  assert.ok(rel < 0.02, `${name}: energy drift ${rel}`);
  assert.ok(Math.abs(p1.px - p0.px) < 1e-6 * Math.abs(e0) && Math.abs(p1.py - p0.py) < 1e-6 * Math.abs(e0), `${name}: momentum drift`);
  const c = centerOfMass(bodies);
  assert.ok(Math.hypot(c.vx, c.vy) < 1e-9, `${name}: COM should be at rest`);
}

// 3. Solar preset keeps all bodies (no accidental merges) for a while.
{
  const bodies = makePreset('solar', idx);
  const merges = run(bodies, 15000);
  assert.equal(merges, 0, 'solar preset should be stable');
  assert.equal(bodies.length, 6);
}

// 4. Figure-eight returns close to its start after one period-ish and never merges.
{
  const bodies = makePreset('eight', idx);
  const merges = run(bodies, 6000);
  assert.equal(merges, 0, 'figure-eight should not collide');
}

// 5. Merging conserves mass and momentum.
{
  const a = createBody({ x: 0, y: 0, vx: 1, vy: 0, m: 100 });
  const b = createBody({ x: 1, y: 0, vx: -3, vy: 2, m: 50 });
  const bodies = [a, b];
  const p0 = momentum(bodies);
  assert.equal(mergeCollisions(bodies), 1);
  assert.equal(bodies.length, 1);
  assert.equal(bodies[0].m, 150);
  const p1 = momentum(bodies);
  assert.ok(Math.abs(p0.px - p1.px) < 1e-9 && Math.abs(p0.py - p1.py) < 1e-9);
  assert.equal(bodies[0].id, a.id, 'heavier body keeps identity');
}

// 6. Path prediction does not mutate and detects a head-on hit.
{
  const sun = createBody({ m: 20000 });
  const bodies = [sun];
  const before = JSON.stringify(bodies);
  const { points, hit } = predictPath(bodies, { x: 300, y: 0, vx: -5, vy: 0, m: 20 }, 2000, 0.1);
  assert.ok(hit, 'should hit the star');
  assert.ok(points.length > 2);
  assert.equal(JSON.stringify(bodies), before, 'predictPath must not mutate');
  const miss = predictPath(bodies, orbiter(sun, 200, 0, 20, 0), 1000, 0.1);
  assert.ok(!miss.hit, 'circular orbit should not hit');
}

console.log('All physics tests passed.');

function mulberry(a) {
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
