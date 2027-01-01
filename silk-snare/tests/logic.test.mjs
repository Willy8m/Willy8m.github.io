import assert from 'node:assert/strict';
import * as L from '../logic.js';

let n = 0;
function test(name, fn) { fn(); n++; console.log('ok -', name); }

test('segment intersection', () => {
  assert.ok(Math.abs(L.segIntersect(0, 0, 10, 0, 5, -5, 5, 5) - 0.5) < 1e-9);
  assert.equal(L.segIntersect(0, 0, 10, 0, 15, -5, 15, 5), -1);
  assert.equal(L.segIntersect(0, 0, 10, 0, 0, 1, 10, 1), -1); // parallel
});

test('closest param clamps', () => {
  assert.equal(L.closestParam(-5, 3, 0, 0, 10, 0), 0);
  assert.equal(L.closestParam(15, 3, 0, 0, 10, 0), 1);
  assert.ok(Math.abs(L.closestParam(4, 3, 0, 0, 10, 0) - 0.4) < 1e-9);
});

test('deterministic anchors per seed', () => {
  const a = L.createState(600, 900, 42), b = L.createState(600, 900, 42);
  assert.deepEqual(a.anchors, b.anchors);
  assert.ok(a.anchors.length > 12);
  for (const p of a.anchors) assert.ok(L.insideFrame(a, p.x, p.y));
});

test('snap to anchor, then to thread', () => {
  const s = L.createState(600, 900, 1);
  const out = { kind: 0, x: 0, y: 0 };
  const a = s.anchors[0];
  assert.equal(L.findSnap(s, a.x + 5, a.y + 5, 28, out), 1);
  assert.equal(out.x, a.x);
  assert.equal(L.findSnap(s, 300, 450, 10, out), 0);
  s.anchors.length = 0; // isolate thread snapping
  s.silk = 100;
  assert.ok(L.addThread(s, 100, 450, 500, 450) >= 0);
  assert.equal(L.findSnap(s, 300, 455, 28, out), 2);
  assert.equal(out.y, 450);
});

test('thread validity and silk cost', () => {
  const s = L.createState(600, 900, 1);
  assert.equal(L.checkThread(s, 100, 100, 110, 100), 1);
  assert.equal(L.checkThread(s, 5, 100, 300, 100), 3);
  s.silk = 10;
  assert.equal(L.checkThread(s, 100, 100, 500, 100), 2);
  s.silk = 100;
  const before = s.silk;
  L.clearEvents(s);
  assert.ok(L.addThread(s, 100, 100, 500, 100) >= 0);
  assert.ok(Math.abs(before - s.silk - 400 * L.COST_PER_UNIT) < 1e-9);
  assert.equal(s.events[0].type, L.EV_SPIN);
});

function flyAcross(s, kind, y) {
  const b = L.spawnBug(s, kind);
  b.sx = -20; b.sy = y; b.ex = 620; b.ey = y; b.amp = 0; b.dur = 2; b.x = b.px = -20; b.y = b.py = y;
  return b;
}

test('bug crossing a thread is caught and scores', () => {
  const s = L.createState(600, 900, 3);
  s.spawnT = 999;
  L.addThread(s, 300, 200, 300, 700);
  const b = flyAcross(s, L.MOTH, 400);
  const h0 = s.hunger;
  for (let i = 0; i < 60; i++) { L.clearEvents(s); L.step(s, 1 / 60); }
  assert.ok(b.stuck);
  assert.equal(s.score, 20);
  assert.equal(s.caught, 1);
  assert.ok(s.hunger > h0 - 5);
  assert.ok(Math.abs(b.x - 300) < 1e-6);
});

test('combo multiplies quick successive catches', () => {
  const s = L.createState(600, 900, 3);
  s.spawnT = 999;
  L.addThread(s, 300, 200, 300, 700);
  flyAcross(s, L.GNAT, 300);
  flyAcross(s, L.GNAT, 500);
  for (let i = 0; i < 90; i++) { L.clearEvents(s); L.step(s, 1 / 60); }
  assert.equal(s.caught, 2);
  assert.equal(s.score, 10 + 20);
});

test('wasp cuts the thread and is not caught', () => {
  const s = L.createState(600, 900, 3);
  s.spawnT = 999;
  const ti = L.addThread(s, 300, 200, 300, 700);
  const w = flyAcross(s, L.WASP, 400);
  let cut = false;
  for (let i = 0; i < 90; i++) {
    L.clearEvents(s); L.step(s, 1 / 60);
    for (let e = 0; e < s.evCount; e++) if (s.events[e].type === L.EV_CUT) cut = true;
  }
  assert.ok(cut);
  assert.equal(s.threads[ti].active, false);
  assert.equal(w.stuck, false);
  assert.equal(s.score, 0);
});

test('beetles wear threads out until they snap', () => {
  const s = L.createState(600, 900, 3);
  s.spawnT = 999;
  const ti = L.addThread(s, 300, 200, 300, 700);
  flyAcross(s, L.BEETLE, 300);
  flyAcross(s, L.BEETLE, 500);
  let snapped = false;
  for (let i = 0; i < 90; i++) {
    L.clearEvents(s); L.step(s, 1 / 60);
    for (let e = 0; e < s.evCount; e++) if (s.events[e].type === L.EV_SNAP) snapped = true;
  }
  assert.ok(snapped);
  assert.equal(s.threads[ti].active, false);
  assert.equal(s.caught, 2);
});

test('threads fade with age', () => {
  const s = L.createState(600, 900, 3);
  s.spawnT = 999; s.hunger = 1e9;
  const ti = L.addThread(s, 300, 200, 300, 700);
  for (let i = 0; i < L.THREAD_LIFE * 10 + 5; i++) { L.clearEvents(s); L.step(s, 0.1); }
  assert.equal(s.threads[ti].active, false);
});

test('hunger runs out -> game over, level rises', () => {
  const s = L.createState(600, 900, 9);
  let over = false, levels = 0;
  for (let i = 0; i < 60 * 120 && !over; i++) {
    L.clearEvents(s); L.step(s, 1 / 60);
    for (let e = 0; e < s.evCount; e++) {
      if (s.events[e].type === L.EV_OVER) over = true;
      if (s.events[e].type === L.EV_LEVEL) levels++;
    }
  }
  assert.ok(over && s.over);
  assert.ok(levels >= 1);
  const t = s.time; L.step(s, 1); assert.equal(s.time, t);
});

test('difficulty ramps', () => {
  const a = L.levelParams(1), b = L.levelParams(8);
  assert.ok(b.interval < a.interval && b.speedMul > a.speedMul && b.drain > a.drain);
  assert.equal(a.waspChance, 0);
  assert.ok(L.levelParams(50).interval >= 0.42);
});

test('thread pool recycles oldest when full', () => {
  const s = L.createState(600, 900, 3);
  for (let i = 0; i < L.MAX_THREADS + 3; i++) {
    s.silk = 100;
    assert.ok(L.addThread(s, 100, 60 + i * 10, 200, 60 + i * 10) >= 0);
    L.step(s, 0.01);
  }
  assert.equal(s.threads.filter(t => t.active).length, L.MAX_THREADS);
});

console.log(`\n${n} tests passed`);
