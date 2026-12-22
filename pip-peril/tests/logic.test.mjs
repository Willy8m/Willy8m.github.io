import assert from 'node:assert/strict';
import * as L from '../js/logic.js';

let passed = 0;
const t = (name, fn) => { fn(); passed++; console.log('ok -', name); };

t('rng is deterministic', () => {
  const a = L.mulberry32(7), b = L.mulberry32(7);
  for (let i = 0; i < 20; i++) assert.equal(a(), b());
});
t('dice are 1..6', () => {
  const r = L.mulberry32(1);
  for (let i = 0; i < 1000; i++) { const v = L.rollDie(r); assert.ok(v >= 1 && v <= 6); }
});
t('slotInfo sums, bonuses and doubles matches', () => {
  assert.deepEqual(L.slotInfo([], 2), { total: 0, match: false, n: 0 });
  assert.equal(L.slotInfo([3, 4], 0).total, 7);
  assert.equal(L.slotInfo([3, 4], 1).total, 9);
  const m = L.slotInfo([5, 5], 1);
  assert.equal(m.match, true); assert.equal(m.total, 24);
  assert.equal(L.slotInfo([6], 0).match, false);
});
t('new run state', () => {
  const r = L.newRun(42);
  assert.equal(r.dice.length, 3); assert.equal(r.floor, 1);
  assert.ok(r.enemy.hp > 0 && r.enemy.intent);
});
t('reroll only touches tray dice and spends a reroll', () => {
  const r = L.newRun(3);
  L.assign(r, 0, 'strike');
  const v0 = r.dice[0].value;
  const idx = L.reroll(r);
  assert.deepEqual(idx, [1, 2]); assert.equal(r.dice[0].value, v0); assert.equal(r.rerollsLeft, 0);
  assert.deepEqual(L.reroll(r), []);
});
t('strike damages enemy through armor, guard blocks attack', () => {
  const r = L.newRun(5);
  r.dice = [{ value: 6, slot: 'strike' }, { value: 2, slot: 'guard' }, { value: 1, slot: null }];
  r.enemy.armor = 2; r.enemy.hp = 50; r.enemy.intent = { kind: 'attack', value: 5 };
  const hp = r.hp;
  const ev = L.resolveTurn(r);
  assert.equal(r.enemy.hp, 46);
  assert.equal(r.hp, hp - 3);
  assert.equal(ev.find((e) => e.type === 'strike').soaked, 2);
  assert.equal(ev.find((e) => e.type === 'attack').blocked, 2);
});
t('mend heals half, capped at max', () => {
  const r = L.newRun(5);
  r.hp = 10;
  r.dice = [{ value: 3, slot: 'mend' }, { value: 4, slot: 'mend' }, { value: 1, slot: null }];
  r.enemy.intent = { kind: 'fortify', value: 3, hit: 0 };
  L.resolveTurn(r);
  assert.equal(r.hp, 13); assert.equal(r.enemy.armor, 3);
});
t('victory and defeat', () => {
  const r = L.newRun(9);
  r.enemy.hp = 3;
  r.dice = [{ value: 4, slot: 'strike' }];
  assert.equal(L.resolveTurn(r).at(-1).type, 'victory');
  const d = L.newRun(9);
  d.hp = 2; d.dice = []; d.enemy.intent = { kind: 'attack', value: 5 };
  assert.equal(L.resolveTurn(d).at(-1).type, 'defeat'); assert.ok(d.over);
});
t('rewards are distinct and apply', () => {
  const r = L.newRun(11);
  const c = L.rewardChoices(r);
  assert.equal(c.length, 3); assert.equal(new Set(c.map((x) => x.id)).size, 3);
  L.applyReward(r, 'die'); assert.equal(r.diceCount, 4);
  L.nextFloor(r); assert.equal(r.floor, 2); assert.equal(r.dice.length, 4);
});
t('boss every 5th floor is tougher', () => {
  assert.ok(L.enemyStats(5).hp > L.enemyStats(6).hp);
  assert.ok(L.makeEnemy(5, L.mulberry32(1)).name.startsWith('Pip Warden'));
});
t('balance: greedy bot gets somewhere but eventually dies', () => {
  const floors = [];
  for (let s = 1; s <= 300; s++) {
    const r = L.newRun(s);
    let turns = 0;
    while (!r.over && turns < 2000) {
      L.autoAssign(r);
      const ev = L.resolveTurn(r); turns++;
      if (ev.at(-1).type === 'victory') {
        const c = L.rewardChoices(r);
        L.applyReward(r, c[0].id); L.nextFloor(r);
      } else if (!r.over) L.startTurn(r);
    }
    floors.push(r.floor);
  }
  floors.sort((a, b) => a - b);
  const med = floors[150];
  console.log('   bot floors: min', floors[0], 'median', med, 'max', floors.at(-1));
  assert.ok(med >= 2 && med <= 20, 'median floor ' + med);
  assert.ok(floors.at(-1) < 60);
});
console.log(passed, 'tests passed');
