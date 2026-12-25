// Run: node tests/logic.test.mjs
import assert from 'node:assert/strict';
import * as L from '../logic.js';

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('ok -', name); };

test('rng is deterministic', () => {
  const a = L.makeRng(42), b = L.makeRng(42);
  for (let i = 0; i < 50; i++) assert.equal(a(), b());
});

test('terrain stays inside bounds and spawns are flat', () => {
  for (let seed = 1; seed < 60; seed++) {
    const t = L.generateTerrain(L.makeRng(seed), 1.5);
    assert.equal(t.length, L.COLS + 1);
    for (const y of t) assert.ok(y >= L.H * 0.28 - 1e-6 && y <= L.FLOOR, 'height ' + y);
    for (const idx of [0, 1]) {
      const x = L.spawnX(idx);
      assert.ok(Math.abs(L.heightAt(t, x - 12) - L.heightAt(t, x + 12)) < 1e-3);
    }
  }
});

test('heightAt interpolates and clamps', () => {
  const t = new Float32Array(L.COLS + 1).fill(300);
  t[1] = 400;
  assert.equal(L.heightAt(t, L.COL_W * 0.5), 350);
  assert.equal(L.heightAt(t, -50), 300);
  assert.equal(L.heightAt(t, 5000), 300);
});

test('carve lowers ground only inside the blast and never below bedrock', () => {
  const t = new Float32Array(L.COLS + 1).fill(400);
  const removed = L.carve(t, 500, 400, 30);
  assert.ok(removed > 0);
  assert.ok(Math.abs(L.heightAt(t, 500) - 430) < 0.5);
  assert.equal(L.heightAt(t, 560), 400);
  L.carve(t, 500, L.FLOOR, 80);
  for (const y of t) assert.ok(y <= L.FLOOR);
});

test('direct hit damages, far blast does not', () => {
  const s = L.createDuel(7);
  const out = [0, 0];
  const p = s.players[1];
  L.explode(s, p.x, p.y - 12, 'pebble', out);
  assert.equal(out[1], L.AMMO.pebble.damage);
  assert.equal(p.hp, L.MAX_HP - L.AMMO.pebble.damage);
  assert.equal(out[0], 0);
  L.explode(s, 500, 100, 'pebble', out);
  assert.deepEqual(out, [0, 0]);
});

test('players fall into craters with fall damage', () => {
  const s = L.createDuel(3);
  const p = s.players[0];
  L.carve(s.terrain, p.x, p.y + 40, 60);
  const out = [0, 0];
  L.settlePlayers(s, out);
  assert.ok(p.y > L.heightAt(s.terrain, p.x) - 0.01 - 100);
  assert.ok(out[0] > 0);
});

test('shells fly, split once at apex and land', () => {
  const s = L.createDuel(11);
  s.wind = 0;
  const sh = L.launch(L.makeShell(), s.players[0], 'cluster');
  let splits = 0, ev = 0;
  for (let i = 0; i < 2000 && ev !== L.EV_GROUND && ev !== L.EV_PLAYER && ev !== L.EV_OUT; i++) {
    ev = L.stepShell(s, sh, 1 / 120);
    if (ev === L.EV_SPLIT) {
      splits++;
      const a = L.makeShell(), b = L.makeShell();
      L.splitInto(sh, a, b);
      assert.ok(a.active && b.active && a.vx < b.vx);
    }
  }
  assert.equal(splits, 1);
  assert.ok(ev === L.EV_GROUND || ev === L.EV_PLAYER || ev === L.EV_OUT);
});

test('wind pushes shells downwind', () => {
  const s = L.createDuel(5);
  const p = s.players[0];
  const calm = L.simulate(s, p, 60, 0.5, 0);
  const tail = L.simulate(s, p, 60, 0.5, 1);
  const head = L.simulate(s, p, 60, 0.5, -1);
  assert.ok(tail > calm && calm > head, `${head} ${calm} ${tail}`);
});

test('simulate does not mutate player aim or wind', () => {
  const s = L.createDuel(9);
  const p = s.players[0];
  const w = s.wind;
  const pts = new Float32Array(200);
  L.simulate(s, p, 70, 0.9, 0.5, 8, pts);
  assert.equal(p.angle, 50); assert.equal(p.power, 0.55); assert.equal(s.wind, w);
  assert.ok(pts.count > 3);
});

test('perfect CPU shot lands near the foe', () => {
  let close = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const s = L.createDuel(seed, { windMax: 0.8 });
    const shot = L.cpuChooseShot(s, 1, 99, 50);
    if (shot.ideal < 20) close++;
  }
  assert.ok(close >= 18, 'close ' + close);
});

test('dragToAim: pull back-left launches up-right', () => {
  const a = L.dragToAim(-100, 100);  // pulled left and down (screen y down)
  assert.ok(Math.abs(a.angle - 45) < 1e-6);
  assert.ok(a.power > 0.8);
  assert.equal(L.dragToAim(50, -50).angle, 175); // pulling up clamps
  assert.equal(L.dragToAim(-50, -50).angle, 5);
});

function playDuel(seed, lvlA, lvlB) {
  const s = L.createDuel(seed, { windMax: 0.7 });
  const shells = [L.makeShell(), L.makeShell(), L.makeShell()];
  const out = [0, 0], taken = [0, 0];
  for (let turn = 0; turn < 80; turn++) {
    const idx = s.turn, p = s.players[idx];
    const shot = L.cpuChooseShot(s, idx, idx === 0 ? lvlA : lvlB, taken[idx]++);
    p.angle = shot.angle; p.power = shot.power;
    if (shot.kind === 'cluster') p.cluster--;
    L.launch(shells[0], p, shot.kind);
    for (let i = 0; i < 3000; i++) {
      let any = false;
      for (let k = 0; k < 3; k++) {
        const sh = shells[k];
        if (!sh.active) continue;
        any = true;
        const ev = L.stepShell(s, sh, 1 / 120);
        if (ev === L.EV_GROUND || ev === L.EV_PLAYER) { L.explode(s, sh.x, sh.y, sh.kind, out); sh.active = false; }
        else if (ev === L.EV_SPLIT) L.splitInto(sh, shells[1], shells[2]);
      }
      if (!any) break;
    }
    L.settlePlayers(s, out);
    if (L.winner(s) >= 0) return { w: L.winner(s), turns: turn + 1 };
    L.nextTurn(s);
  }
  return { w: -1, turns: 80 };
}

test('CPU duels finish and stronger CPU wins more', () => {
  let strong = 0, unfinished = 0, totalTurns = 0;
  for (let seed = 1; seed <= 24; seed++) {
    const r = playDuel(seed, 0, 8);
    if (r.w === 1) strong++;
    if (r.w === -1) unfinished++;
    totalTurns += r.turns;
  }
  console.log(`   strong won ${strong}/24, unfinished ${unfinished}, avg turns ${(totalTurns / 24).toFixed(1)}`);
  assert.ok(unfinished <= 2);
  assert.ok(strong >= 14);
});

test('score rewards stage, hp and few shots', () => {
  assert.ok(L.duelScore(3, 80, 3) > L.duelScore(1, 80, 3));
  assert.ok(L.duelScore(1, 80, 3) > L.duelScore(1, 20, 3));
  assert.ok(L.duelScore(1, 80, 2) > L.duelScore(1, 80, 9));
});

console.log(`\n${passed} tests passed`);
