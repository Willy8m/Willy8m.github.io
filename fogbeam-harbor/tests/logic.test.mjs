// Run: node tests/logic.test.mjs
import assert from 'node:assert/strict';
import * as L from '../logic.js';

let n = 0;
function t(name, fn) { fn(); n++; console.log('ok -', name); }

t('clampAim keeps the lamp pointing to sea', () => {
  assert.equal(L.clampAim(-Math.PI / 2), -Math.PI / 2);
  assert.equal(L.clampAim(0.3), L.BEAM_MAX);
  assert.equal(L.clampAim(Math.PI - 0.2), L.BEAM_MIN);
  assert.equal(L.clampAim(-0.01), L.BEAM_MAX);
  assert.ok(Math.abs(L.clampAim(-Math.PI / 2 + 2 * Math.PI) + Math.PI / 2) < 1e-9);
});

t('inBeam detects ships inside the wedge', () => {
  const up = -Math.PI / 2;
  assert.ok(L.inBeam(0, 0, up, 0.1, 1000, 0, -500, 10));
  assert.ok(!L.inBeam(0, 0, up, 0.1, 1000, 200, -500, 10));
  assert.ok(L.inBeam(0, 0, up, 0.1, 1000, 55, -500, 10)); // edge + radius
  assert.ok(!L.inBeam(0, 0, up, 0.1, 400, 0, -500, 10)); // out of range
});

t('spawned ships never aim at the harbour', () => {
  const g = L.createGame(7);
  for (let k = 0; k < 400; k++) {
    g.t = k * 0.5;
    const s = L.spawnShip(g);
    // project to coast
    const ty = L.COAST - s.y;
    const tx = s.x + Math.cos(s.hd) / Math.sin(s.hd) * ty;
    assert.ok(Math.abs(tx - L.MOUTH_X) > L.MOUTH_HALF + 40, 'target ' + tx);
    s.alive = false;
  }
});

t('pool caps the number of ships', () => {
  const g = L.createGame(3);
  for (let k = 0; k < 50; k++) L.spawnShip(g);
  assert.equal(L.shipCount(g), L.MAX_SHIPS);
  assert.equal(L.spawnShip(g), null);
});

t('docking merchants scores with a growing combo', () => {
  const g = L.createGame(1);
  for (let k = 0; k < 3; k++) {
    const s = L.spawnShip(g, L.MERCHANT);
    s.x = L.MOUTH_X; s.y = L.COAST;
    assert.equal(L.landShip(g, s), 'dock');
  }
  assert.equal(g.score, 10 + 20 + 30);
  assert.equal(g.combo, 4);
  assert.equal(g.docked, 3);
});

t('wrecks and raids cost lives and reset combo; game ends at zero', () => {
  const g = L.createGame(1);
  g.combo = 5;
  let s = L.spawnShip(g, L.MERCHANT); s.x = 50;
  assert.equal(L.landShip(g, s), 'wreck');
  assert.equal(g.lives, 2); assert.equal(g.combo, 1);
  s = L.spawnShip(g, L.PIRATE); s.x = L.MOUTH_X;
  assert.equal(L.landShip(g, s), 'raid');
  assert.equal(g.lives, 1);
  s = L.spawnShip(g, L.PIRATE); s.x = 600;
  assert.equal(L.landShip(g, s), 'sink');
  assert.equal(g.score, 5); assert.equal(g.lives, 1);
  s = L.spawnShip(g, L.MERCHANT); s.x = 680;
  L.landShip(g, s);
  assert.equal(g.over, true);
  assert.ok(g.events.some(e => e.type === 'over'));
});

t('an unlit ship wrecks; a lit ship is steered into the harbour', () => {
  for (const lit of [false, true]) {
    const g = L.createGame(11);
    g.spawnT = 999;
    const s = L.spawnShip(g, L.MERCHANT);
    s.x = 150; s.y = 100; s.hd = Math.atan2(L.COAST - 100, 120 - 150); s.spd = 60;
    let result = null;
    for (let i = 0; i < 60 * 40 && s.alive; i++) {
      const target = lit ? Math.atan2(s.y - L.LH_Y, s.x - L.LH_X) : -0.2;
      L.step(g, 1 / 60, { target, flare: false });
    }
    result = g.events.find(e => e.type === 'dock' || e.type === 'wreck').type;
    assert.equal(result, lit ? 'dock' : 'wreck');
  }
});

t('lamp turns at limited speed and flare has a cooldown', () => {
  const g = L.createGame(2);
  g.spawnT = 999;
  L.step(g, 0.1, { target: L.BEAM_MAX, flare: true });
  assert.ok(Math.abs(g.aim - (-Math.PI / 2 + L.BEAM_SPEED * 0.1)) < 1e-9);
  assert.equal(g.flareT, L.FLARE_TIME);
  L.step(g, 0.1, { target: L.BEAM_MAX, flare: true });
  assert.equal(g.events.filter(e => e.type === 'flare').length, 1);
});

t('difficulty ramps', () => {
  const a = L.difficulty(0), b = L.difficulty(120);
  assert.ok(b.interval < a.interval && b.speed > a.speed && b.pirate > a.pirate);
  assert.equal(a.pirate, 0);
});

t('same seed gives the same game', () => {
  const run = () => {
    const g = L.createGame(42);
    for (let i = 0; i < 60 * 30; i++) L.step(g, 1 / 60, { target: -1.2, flare: i % 400 === 0 });
    return g.score + ':' + g.lives + ':' + L.shipCount(g) + ':' + g.nextId;
  };
  assert.equal(run(), run());
});

t('loadBest tolerates junk', () => {
  assert.equal(L.loadBest({ getItem: () => '120' }, 'k'), 120);
  assert.equal(L.loadBest({ getItem: () => 'x' }, 'k'), 0);
  assert.equal(L.loadBest({ getItem: () => { throw new Error(); } }, 'k'), 0);
});

console.log(`\n${n} tests passed`);
