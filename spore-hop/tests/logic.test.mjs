import assert from 'node:assert/strict';
import * as L from '../logic.js';

let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok -', name); };
const idle = { dir: 0, slam: false };

t('deterministic generation by seed', () => {
  const a = L.createGame(42), b = L.createGame(42);
  assert.deepEqual(a.caps.map(c => [c.x, c.y, c.type]), b.caps.map(c => [c.x, c.y, c.type]));
});

t('path caps are always reachable vertically and in bounds', () => {
  for (let s = 1; s < 30; s++) {
    const g = L.createGame(s);
    for (let k = 0; k < 30; k++) { g.caps.forEach(c => { if (c.y < g.topGen - 3000) c.active = false; }); L.generate(g, g.topGen + 1200); }
    const path = g.caps.filter(c => c.active && c.path).sort((a, b) => a.y - b.y);
    for (let i = 1; i < path.length; i++) {
      assert.ok(path[i].y - path[i - 1].y < L.MAX_JUMP * 0.9, 'gap too big');
      assert.ok(path[i].x - path[i].w / 2 >= 0 && path[i].x + path[i].w / 2 <= L.W);
    }
  }
});

t('player bounces on the starting ledge', () => {
  const g = L.createGame(3);
  let bounced = false;
  for (let i = 0; i < 240 && !bounced; i++) {
    L.clearEvents(g); L.step(g, 1 / 120, idle);
    for (let e = 0; e < g.evN; e++) if (g.events[e].type === L.EV_BOUNCE) bounced = true;
  }
  assert.ok(bounced); assert.equal(g.over, false);
  assert.ok(g.player.vy > 900);
});

t('brittle caps crack without bouncing', () => {
  const g = L.createGame(5);
  g.caps.forEach(c => c.active = false);
  const c = L.addCap(g, 200, 100, 80, L.CAP_BRITTLE, false);
  Object.assign(g.player, { x: 200, y: 100 + L.R + 2, vy: -300 });
  L.clearEvents(g); L.step(g, 1 / 60, idle);
  assert.equal(c.active, false);
  assert.ok(g.player.vy < 0);
  assert.equal(g.events[0].type, L.EV_CRACK);
});

t('slam landing gives a bigger bounce, puffball bigger still', () => {
  const g = L.createGame(5);
  g.caps.forEach(c => c.active = false);
  L.addCap(g, 200, 100, 80, L.CAP_NORMAL, true);
  Object.assign(g.player, { x: 200, y: 140, vy: -10 });
  for (let i = 0; i < 60 && g.player.vy < 0; i++) L.step(g, 1 / 120, { dir: 0, slam: i === 0 });
  assert.ok(Math.abs(g.player.vy - L.BOUNCE * L.SLAM_MULT) < 1e-6);
  const h = L.createGame(5);
  h.caps.forEach(c => c.active = false);
  L.addCap(h, 200, 100, 80, L.CAP_PUFF, true);
  Object.assign(h.player, { x: 200, y: 120, vy: -10 });
  for (let i = 0; i < 60 && h.player.vy < 0; i++) L.step(h, 1 / 120, idle);
  assert.ok(Math.abs(h.player.vy - L.BOUNCE * L.PUFF_MULT) < 1e-6);
});

t('slam can only be used once per jump', () => {
  const g = L.createGame(5);
  L.step(g, 1 / 120, { dir: 0, slam: true });
  assert.equal(g.player.slamUsed, true);
  L.clearEvents(g);
  L.step(g, 1 / 120, { dir: 0, slam: true });
  assert.equal(g.evN, 0);
});

t('stomping a wasp scores, touching from below kills', () => {
  const g = L.createGame(9);
  g.caps.forEach(c => c.active = false); g.dew.forEach(d => d.active = false);
  g.wasps[0].active = true; Object.assign(g.wasps[0], { x: 200, baseY: 300, y: 300, vx: 0, phase: 0 });
  Object.assign(g.player, { x: 200, y: 318, vy: -200 });
  L.step(g, 1 / 120, idle);
  assert.equal(g.stomps, 1); assert.equal(g.over, false);
  assert.equal(L.score(g), L.height(g) + L.STOMP_POINTS);
  const h = L.createGame(9);
  h.wasps[0].active = true; Object.assign(h.wasps[0], { x: 200, baseY: 300, y: 300, vx: 0, phase: 0 });
  Object.assign(h.player, { x: 200, y: 285, vy: 500 });
  L.step(h, 1 / 120, idle);
  assert.equal(h.over, true);
});

t('dew is collected', () => {
  const g = L.createGame(2);
  g.dew[0].active = true; g.dew[0].x = g.player.x; g.dew[0].y = g.player.y + 5;
  L.step(g, 1 / 120, idle);
  assert.equal(g.dewCount, 1);
});

t('fog eventually swallows an idle player who misses', () => {
  const g = L.createGame(7);
  g.caps.forEach(c => c.active = false);
  for (let i = 0; i < 120 * 30 && !g.over; i++) L.step(g, 1 / 120, idle);
  assert.equal(g.over, true);
});

t('wraps horizontally', () => {
  const g = L.createGame(7);
  Object.assign(g.player, { x: 1, vx: -300 });
  L.step(g, 1 / 60, { dir: -1, slam: false });
  assert.ok(g.player.x > L.W - 20);
});

t('a simple bot climbs far when wasps are ignored (path is playable)', () => {
  for (const seed of [11, 12, 13]) {
    const g = L.createGame(seed);
    for (let i = 0; i < 120 * 90 && !g.over; i++) {
      g.wasps.forEach(w => w.active = false);
      const p = g.player;
      const apex = p.y + (p.vy > 0 ? p.vy * p.vy / (2 * L.GRAVITY) : 0);
      let best = null, by = -1e9;
      for (const c of g.caps) if (c.active && c.type !== L.CAP_BRITTLE && c.y + L.R < apex - 20 && c.y > p.y - 300 && c.y > by) {
        if (p.vy <= 0 && c.y > p.y - L.R) continue;
        by = c.y; best = c;
      }
      let dir = 0;
      if (best) { let dx = best.x - p.x; if (dx > L.W / 2) dx -= L.W; if (dx < -L.W / 2) dx += L.W; dir = Math.abs(dx) < 8 ? 0 : dx > 0 ? 1 : -1; }
      L.step(g, 1 / 120, { dir, slam: false });
    }
    assert.ok(L.height(g) > 800, 'height ' + L.height(g));
    console.log('   seed', seed, 'bot height', L.height(g));
  }
});

console.log(n + ' tests passed');
