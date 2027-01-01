import assert from 'node:assert/strict';
import { createState, tick, takeShot, evaluateShot, moveLens, inLens, difficulty, makeRng, activeCount, MAX_CREATURES, START_FILM, MAX_FILM, SPECIES, unlockedSpecies, requestLabel } from '../logic.js';

const clearAll = (s) => s.creatures.forEach((c) => (c.active = false));
const place = (s, sp, x, y) => { const c = s.creatures.find((c) => !c.active); Object.assign(c, { active: true, sp, x, y, r: SPECIES[sp].r, vx: 1, vy: 0 }); return c; };

// rng determinism
{ const a = makeRng(42), b = makeRng(42); for (let i = 0; i < 5; i++) assert.equal(a(), b()); }

// initial state
{ const s = createState(1, 800, 480); assert.equal(s.film, START_FILM); assert.ok(activeCount(s, -1) > 0); assert.ok(s.request.sp < unlockedSpecies(0)); assert.equal(s.request.count, 1); }

// lens clamp
{ const s = createState(1, 800, 480); moveLens(s, -100, 9999); assert.ok(s.lens.x >= 0 && s.lens.y <= 480); }

// exact framing succeeds and scores, refunds film
{ const s = createState(2, 800, 480); clearAll(s); s.request.sp = 0; s.request.count = 1; moveLens(s, 400, 240);
  place(s, 0, 400, 240);
  const r = takeShot(s, {}); assert.ok(r.ok); assert.ok(r.perfect); assert.ok(r.points > 100);
  assert.equal(s.film, START_FILM + 1); assert.equal(s.level, 1); assert.equal(s.streak, 1); assert.equal(s.score, r.points); }

// wrong count fails and costs film
{ const s = createState(3, 800, 480); clearAll(s); s.request.sp = 1; s.request.count = 1; moveLens(s, 400, 240);
  place(s, 1, 400, 240); place(s, 1, 410, 245);
  const r = takeShot(s, {}); assert.equal(r.ok, false); assert.equal(r.targets, 2); assert.equal(s.film, START_FILM - 1); assert.equal(s.score, 0); }

// photobomb reduces points and is not perfect
{ const s = createState(4, 800, 480); clearAll(s); s.request.sp = 0; s.request.count = 1; moveLens(s, 400, 240);
  place(s, 0, 400, 240); const clean = evaluateShot(s, {}).points;
  place(s, 1, 405, 240); const e = evaluateShot(s, {});
  assert.ok(e.ok && !e.clean && !e.perfect); assert.ok(e.points < clean); }

// outside lens not counted
{ const s = createState(5, 800, 480); clearAll(s); moveLens(s, 400, 240); const c = place(s, 0, 400 + s.lens.r + 20, 240); assert.equal(inLens(s.lens, c), false); }

// timeout costs film; game ends at 0 film
{ const s = createState(6, 800, 480); let ev = null, n = 0;
  while (!s.over && n < 100000) { ev = tick(s, 0.05) || ev; n++; }
  assert.ok(s.over); assert.equal(s.film, 0); }

// film never exceeds max
{ const s = createState(7, 800, 480); for (let i = 0; i < 30; i++) { clearAll(s); moveLens(s, 400, 240); for (let k = 0; k < s.request.count; k++) place(s, s.request.sp, 400 + k * 3, 240); const r = takeShot(s, {}); assert.ok(r.ok, 'shot ' + i); }
  assert.ok(s.film <= MAX_FILM); assert.equal(s.level, 30); assert.ok(difficulty(30).lensR >= 54); }

// requested species kept available in the meadow over time
{ const s = createState(8, 900, 500); for (let i = 0; i < 400; i++) { tick(s, 1 / 60); s.reqLeft = s.reqTime; }
  assert.ok(activeCount(s, s.request.sp) >= s.request.count); assert.ok(activeCount(s, -1) <= MAX_CREATURES); }

assert.equal(requestLabel({ sp: 2, count: 2 }), '2 rose wisps');
console.log('all logic tests passed');
