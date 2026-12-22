// Pip & Peril — pure game logic (no DOM). Tested in tests/logic.test.mjs.

export const SLOTS = ['strike', 'guard', 'mend'];
export const MAX_DICE = 6;
export const MAX_FLOOR_BONUS = 4;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const rollDie = (rng) => 1 + Math.floor(rng() * 6);

const ENEMY_TYPES = [
  { kind: 'slime', name: 'Moss Slime', hue: 110, eyes: 2, horns: 0, weights: { attack: 6, fortify: 2, drain: 0, heavy: 1 } },
  { kind: 'imp', name: 'Ember Imp', hue: 14, eyes: 2, horns: 2, weights: { attack: 5, fortify: 0, drain: 1, heavy: 3 } },
  { kind: 'shell', name: 'Shell Golem', hue: 200, eyes: 1, horns: 0, weights: { attack: 3, fortify: 5, drain: 0, heavy: 2 } },
  { kind: 'wisp', name: 'Hollow Wisp', hue: 270, eyes: 3, horns: 0, weights: { attack: 4, fortify: 1, drain: 4, heavy: 0 } },
  { kind: 'beetle', name: 'Brass Beetle', hue: 45, eyes: 2, horns: 1, weights: { attack: 4, fortify: 3, drain: 0, heavy: 2 } },
];
const BOSS = { kind: 'warden', name: 'Pip Warden', hue: 340, eyes: 4, horns: 3, weights: { attack: 4, fortify: 2, drain: 2, heavy: 3 } };

export const isBossFloor = (floor) => floor % 5 === 0;

export function enemyStats(floor) {
  const f = floor - 1;
  let hp = Math.round(11 + f * 5.5 + f * f * 0.5);
  let atk = Math.round(3 + f * 1.3);
  if (isBossFloor(floor)) { hp = Math.round(hp * 1.6); atk += 1; }
  return { hp, atk };
}

export function makeEnemy(floor, rng) {
  const type = isBossFloor(floor) ? BOSS : ENEMY_TYPES[Math.floor(rng() * ENEMY_TYPES.length)];
  const { hp, atk } = enemyStats(floor);
  const enemy = {
    kind: type.kind, name: isBossFloor(floor) ? `${type.name} ${Math.floor(floor / 5) > 1 ? toRoman(floor / 5) : ''}`.trim() : type.name,
    hue: type.hue, eyes: type.eyes, horns: type.horns, weights: type.weights,
    hp, maxHp: hp, atk, armor: 0, intent: null,
  };
  enemy.intent = pickIntent(enemy, rng);
  return enemy;
}

function toRoman(n) {
  const map = [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let out = '';
  for (const [v, s] of map) while (n >= v) { out += s; n -= v; }
  return out;
}

export function pickIntent(enemy, rng) {
  const w = enemy.weights;
  const total = w.attack + w.fortify + w.drain + w.heavy;
  let r = rng() * total;
  let kind = 'attack';
  for (const k of ['attack', 'fortify', 'drain', 'heavy']) {
    if (r < w[k]) { kind = k; break; }
    r -= w[k];
  }
  const a = enemy.atk;
  const jitter = Math.floor(rng() * 3) - 1; // -1..1
  switch (kind) {
    case 'heavy': return { kind, value: Math.max(1, Math.round(a * 1.7) + jitter) };
    case 'fortify': return { kind, value: Math.max(2, Math.round(a * 1.4) + jitter), hit: Math.max(1, Math.round(a * 0.4)) };
    case 'drain': return { kind, value: Math.max(1, Math.round(a * 0.9) + jitter) };
    default: return { kind: 'attack', value: Math.max(1, a + jitter) };
  }
}

export function newRun(seed) {
  const rng = mulberry32(seed);
  const run = {
    seed, rng, floor: 1, hp: 24, maxHp: 24, score: 0, turn: 0,
    diceCount: 3, rerollsPerTurn: 1, rerollsLeft: 1,
    bonus: { strike: 0, guard: 0, mend: 0 },
    thorns: 0,
    dice: [], // {value, slot: null|'strike'|'guard'|'mend'}
    enemy: null, over: false,
  };
  run.enemy = makeEnemy(1, rng);
  startTurn(run);
  return run;
}

export function startTurn(run) {
  run.turn++;
  run.rerollsLeft = run.rerollsPerTurn;
  run.dice.length = 0;
  for (let i = 0; i < run.diceCount; i++) run.dice.push({ value: rollDie(run.rng), slot: null });
}

/** Reroll every die still in the tray. Returns indexes rerolled. */
export function reroll(run) {
  if (run.rerollsLeft <= 0) return [];
  const idx = [];
  run.dice.forEach((d, i) => { if (d.slot === null) { d.value = rollDie(run.rng); idx.push(i); } });
  if (idx.length) run.rerollsLeft--;
  return idx;
}

export function assign(run, i, slot) {
  if (!run.dice[i]) return false;
  if (slot !== null && !SLOTS.includes(slot)) return false;
  run.dice[i].slot = slot;
  return true;
}

/** Value of a slot: sum + per-die bonus; all-matching (2+) dice double it. */
export function slotInfo(values, bonusPerDie) {
  const n = values.length;
  if (!n) return { total: 0, match: false, n: 0 };
  let sum = 0;
  let same = true;
  for (let i = 0; i < n; i++) { sum += values[i]; if (values[i] !== values[0]) same = false; }
  const match = n >= 2 && same;
  let total = sum + bonusPerDie * n;
  if (match) total *= 2;
  return { total, match, n };
}

export function slotValues(run, slot) {
  const out = [];
  for (const d of run.dice) if (d.slot === slot) out.push(d.value);
  return out;
}

export function preview(run) {
  const s = slotInfo(slotValues(run, 'strike'), run.bonus.strike);
  const g = slotInfo(slotValues(run, 'guard'), run.bonus.guard);
  const m = slotInfo(slotValues(run, 'mend'), run.bonus.mend);
  return { strike: s, guard: g, mend: { ...m, total: Math.floor(m.total / 2) } };
}

/**
 * Resolve the player's turn. Returns an ordered list of events for the UI to animate.
 * Order: mend, strike (enemy armor soaks first), enemy action (player guard soaks), next intent.
 */
export function resolveTurn(run) {
  const ev = [];
  const p = preview(run);
  const e = run.enemy;
  if (p.mend.total > 0) {
    const healed = Math.min(p.mend.total, run.maxHp - run.hp);
    run.hp += healed;
    ev.push({ type: 'mend', amount: healed, match: p.mend.match });
  }
  if (p.strike.total > 0) {
    const soak = Math.min(e.armor, p.strike.total);
    e.armor -= soak;
    const dmg = p.strike.total - soak;
    e.hp = Math.max(0, e.hp - dmg);
    run.score += dmg;
    ev.push({ type: 'strike', dmg, soaked: soak, match: p.strike.match });
  }
  if (e.hp <= 0) {
    const bonus = 25 * run.floor + Math.max(0, 20 - run.turn) * 2;
    run.score += bonus;
    ev.push({ type: 'victory', bonus });
    return ev;
  }
  const it = e.intent;
  let guard = p.guard.total;
  const hitPlayer = (raw) => {
    const blocked = Math.min(guard, raw);
    guard -= blocked;
    const dmg = raw - blocked;
    run.hp = Math.max(0, run.hp - dmg);
    return { blocked, dmg };
  };
  if (it.kind === 'fortify') {
    e.armor += it.value;
    const r = hitPlayer(it.hit);
    ev.push({ type: 'fortify', armor: it.value, ...r });
  } else if (it.kind === 'drain') {
    const r = hitPlayer(it.value);
    const healed = Math.min(r.dmg, e.maxHp - e.hp);
    e.hp += healed;
    ev.push({ type: 'drain', healed, ...r });
  } else {
    const r = hitPlayer(it.value);
    ev.push({ type: it.kind, ...r });
  }
  if (run.thorns > 0 && guard < p.guard.total) {
    // thorns: any guard used reflects damage
    const back = Math.min(e.hp, run.thorns);
    e.hp -= back;
    run.score += back;
    if (back > 0) ev.push({ type: 'thorns', dmg: back });
    if (e.hp <= 0) {
      const bonus = 25 * run.floor;
      run.score += bonus;
      ev.push({ type: 'victory', bonus });
      return ev;
    }
  }
  if (run.hp <= 0) {
    run.over = true;
    ev.push({ type: 'defeat' });
    return ev;
  }
  e.intent = pickIntent(e, run.rng);
  ev.push({ type: 'intent', intent: e.intent });
  return ev;
}

export const REWARDS = [
  { id: 'die', title: 'Extra die', text: 'Roll one more die every turn.', ok: (r) => r.diceCount < MAX_DICE },
  { id: 'strike', title: 'Whetstone', text: '+1 Strike per die placed there.', ok: (r) => r.bonus.strike < MAX_FLOOR_BONUS },
  { id: 'guard', title: 'Iron rim', text: '+1 Guard per die placed there.', ok: (r) => r.bonus.guard < MAX_FLOOR_BONUS },
  { id: 'mend', title: 'Herb pouch', text: '+2 Mend per die placed there.', ok: (r) => r.bonus.mend < MAX_FLOOR_BONUS * 2 },
  { id: 'reroll', title: 'Loaded cup', text: 'One more reroll each turn.', ok: (r) => r.rerollsPerTurn < 3 },
  { id: 'vital', title: 'Hearty stew', text: '+6 max HP and heal 6.', ok: () => true },
  { id: 'thorns', title: 'Bramble mail', text: 'When you block, deal 3 back.', ok: (r) => r.thorns < 9 },
  { id: 'rest', title: 'Campfire', text: 'Heal to full health.', ok: (r) => r.hp < r.maxHp },
];

export function rewardChoices(run, n = 3) {
  const pool = REWARDS.filter((w) => w.ok(run));
  const out = [];
  while (out.length < n && pool.length) {
    const i = Math.floor(run.rng() * pool.length);
    out.push(pool.splice(i, 1)[0]);
  }
  return out;
}

export function applyReward(run, id) {
  switch (id) {
    case 'die': run.diceCount = Math.min(MAX_DICE, run.diceCount + 1); break;
    case 'strike': run.bonus.strike++; break;
    case 'guard': run.bonus.guard++; break;
    case 'mend': run.bonus.mend += 2; break;
    case 'reroll': run.rerollsPerTurn++; break;
    case 'vital': run.maxHp += 6; run.hp = Math.min(run.maxHp, run.hp + 6); break;
    case 'thorns': run.thorns += 3; break;
    case 'rest': run.hp = run.maxHp; break;
    default: return false;
  }
  return true;
}

/** Advance to the next floor after a victory (call after applying a reward). */
export function nextFloor(run) {
  run.floor++;
  run.turn = 0;
  run.hp = Math.min(run.maxHp, run.hp + 3); // small breather between fights
  run.enemy = makeEnemy(run.floor, run.rng);
  startTurn(run);
}

/** A simple greedy strategy, used by tests to sanity-check balance. */
export function autoAssign(run) {
  const e = run.enemy;
  const incoming = e.intent.kind === 'fortify' ? e.intent.hit : e.intent.value;
  const order = run.dice.map((d, i) => i).sort((a, b) => run.dice[b].value - run.dice[a].value);
  let guard = 0;
  for (const i of order) {
    const d = run.dice[i];
    if (guard < incoming && run.hp <= incoming * 2) { d.slot = 'guard'; guard += d.value + run.bonus.guard; }
    else if (run.hp < run.maxHp * 0.35) d.slot = 'mend';
    else d.slot = 'strike';
  }
}
