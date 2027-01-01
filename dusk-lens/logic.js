// Dusk Lens — pure game logic (no DOM). Safe to import from node tests.

export const MAX_CREATURES = 24;
export const MAX_FILM = 12;
export const START_FILM = 8;

export const SPECIES = [
  { id: 'moth', name: 'amber moth', plural: 'amber moths', color: '#ffbf47', speed: 55, r: 15, unlock: 0 },
  { id: 'beetle', name: 'jade beetle', plural: 'jade beetles', color: '#3fe0b0', speed: 38, r: 14, unlock: 0 },
  { id: 'wisp', name: 'rose wisp', plural: 'rose wisps', color: '#ff7ab8', speed: 48, r: 16, unlock: 2 },
  { id: 'swift', name: 'azure swift', plural: 'azure swifts', color: '#6fb0ff', speed: 95, r: 14, unlock: 5 },
];

/** Small deterministic PRNG (mulberry32). Returns a function -> [0,1). */
export function makeRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function difficulty(level) {
  return {
    speedMul: Math.min(2.2, 1 + level * 0.07),
    lensR: Math.max(54, 84 - level * 2.5),
    reqTime: Math.max(5.5, 11 - level * 0.4),
    population: Math.min(18, 7 + level),
    maxCount: level < 2 ? 1 : level < 5 ? 2 : 3,
  };
}

export function unlockedSpecies(level) {
  let n = 0;
  for (let i = 0; i < SPECIES.length; i++) if (SPECIES[i].unlock <= level) n++;
  return n;
}

export function createState(seed, w, h) {
  const creatures = new Array(MAX_CREATURES);
  for (let i = 0; i < MAX_CREATURES; i++) {
    creatures[i] = { active: false, sp: 0, x: 0, y: 0, vx: 0, vy: 0, heading: 0, t: 0, phase: 0, baseY: 0, r: 14 };
  }
  const s = {
    rng: makeRng(seed),
    w, h,
    creatures,
    level: 0,
    score: 0,
    film: START_FILM,
    streak: 0,
    shots: 0,
    hits: 0,
    over: false,
    time: 0,
    spawnTimer: 0,
    lens: { x: w / 2, y: h / 2, r: difficulty(0).lensR },
    request: { sp: 0, count: 1 },
    reqTime: difficulty(0).reqTime,
    reqLeft: difficulty(0).reqTime,
  };
  newRequest(s);
  // Pre-populate the meadow so the first frame is alive.
  const d = difficulty(0);
  for (let i = 0; i < d.population; i++) spawn(s, pickSpawnSpecies(s), true);
  return s;
}

export function activeCount(s, sp) {
  let n = 0;
  for (let i = 0; i < MAX_CREATURES; i++) {
    const c = s.creatures[i];
    if (c.active && (sp < 0 || c.sp === sp)) n++;
  }
  return n;
}

function pickSpawnSpecies(s) {
  const need = s.request.count + 1;
  if (activeCount(s, s.request.sp) < need) return s.request.sp;
  return Math.floor(s.rng() * unlockedSpecies(s.level));
}

/** Spawn a creature. If `inside`, place it anywhere in the meadow; else enter from an edge. */
export function spawn(s, sp, inside) {
  let c = null;
  for (let i = 0; i < MAX_CREATURES; i++) {
    if (!s.creatures[i].active) { c = s.creatures[i]; break; }
  }
  if (!c) return null;
  const def = SPECIES[sp];
  const rng = s.rng;
  const top = s.h * 0.14, bottom = s.h * 0.86;
  c.active = true;
  c.sp = sp;
  c.r = def.r;
  c.t = 0;
  c.phase = rng() * Math.PI * 2;
  const fromLeft = rng() < 0.5;
  c.y = top + rng() * (bottom - top);
  c.baseY = c.y;
  c.x = inside ? s.w * (0.08 + rng() * 0.84) : fromLeft ? -def.r * 2 : s.w + def.r * 2;
  const dir = inside ? (rng() < 0.5 ? 1 : -1) : fromLeft ? 1 : -1;
  c.heading = dir > 0 ? (rng() - 0.5) * 0.8 : Math.PI + (rng() - 0.5) * 0.8;
  c.vx = Math.cos(c.heading);
  c.vy = Math.sin(c.heading);
  return c;
}

export function newRequest(s) {
  const d = difficulty(s.level);
  const n = unlockedSpecies(s.level);
  let sp = Math.floor(s.rng() * n);
  if (sp === s.request.sp && n > 1 && s.rng() < 0.6) sp = (sp + 1 + Math.floor(s.rng() * (n - 1))) % n;
  s.request.sp = sp;
  s.request.count = 1 + Math.floor(s.rng() * d.maxCount);
  s.reqTime = d.reqTime;
  s.reqLeft = d.reqTime;
  s.lens.r = d.lensR;
}

export function moveLens(s, x, y) {
  const m = s.lens.r * 0.5;
  s.lens.x = x < m ? m : x > s.w - m ? s.w - m : x;
  s.lens.y = y < m ? m : y > s.h - m ? s.h - m : y;
}

function updateCreature(s, c, dt, speedMul) {
  const def = SPECIES[c.sp];
  c.t += dt;
  const sp = def.speed * speedMul;
  const top = s.h * 0.1, bottom = s.h * 0.9;
  switch (def.id) {
    case 'moth': { // flutter: random-walk heading
      c.heading += (s.rng() - 0.5) * 6 * dt;
      if (c.y < top && Math.sin(c.heading) < 0) c.heading = -c.heading;
      if (c.y > bottom && Math.sin(c.heading) > 0) c.heading = -c.heading;
      c.vx = Math.cos(c.heading) * sp;
      c.vy = Math.sin(c.heading) * sp + Math.sin(c.t * 9 + c.phase) * 30;
      break;
    }
    case 'beetle': { // steady line
      if (c.y < top || c.y > bottom) c.heading = -c.heading;
      c.vx = Math.cos(c.heading) * sp;
      c.vy = Math.sin(c.heading) * sp;
      break;
    }
    case 'wisp': { // sine float
      c.vx = (Math.cos(c.heading) >= 0 ? 1 : -1) * sp;
      c.vy = Math.cos(c.t * 1.8 + c.phase) * 55;
      break;
    }
    default: { // swift: bursts
      const burst = Math.sin(c.t * 2.6 + c.phase);
      const k = burst > 0 ? 0.25 + burst * burst * 1.9 : 0.25;
      if (burst < -0.95) c.heading += (s.rng() - 0.5) * 3 * dt;
      if (c.y < top && Math.sin(c.heading) < 0) c.heading = -c.heading;
      if (c.y > bottom && Math.sin(c.heading) > 0) c.heading = -c.heading;
      c.vx = Math.cos(c.heading) * sp * k;
      c.vy = Math.sin(c.heading) * sp * k;
    }
  }
  c.x += c.vx * dt;
  c.y += c.vy * dt;
  const m = c.r * 3;
  if (c.x < -m || c.x > s.w + m || c.y < -m || c.y > s.h + m) c.active = false;
}

/**
 * Advance the world. Returns 'timeout' when the request timer ran out
 * (one film lost), 'over' when that ended the game, otherwise null.
 */
export function tick(s, dt) {
  if (s.over) return null;
  s.time += dt;
  const d = difficulty(s.level);
  for (let i = 0; i < MAX_CREATURES; i++) {
    const c = s.creatures[i];
    if (c.active) updateCreature(s, c, dt, d.speedMul);
  }
  s.spawnTimer -= dt;
  if (s.spawnTimer <= 0) {
    s.spawnTimer = 0.35;
    if (activeCount(s, -1) < d.population || activeCount(s, s.request.sp) < s.request.count + 1) {
      spawn(s, pickSpawnSpecies(s), false);
    }
  }
  s.reqLeft -= dt;
  if (s.reqLeft <= 0) {
    s.film -= 1;
    s.streak = 0;
    if (s.film <= 0) { s.film = 0; s.over = true; return 'over'; }
    newRequest(s);
    return 'timeout';
  }
  return null;
}

/** Is a creature framed by the lens? Mostly-inside counts. */
export function inLens(lens, c) {
  const dx = c.x - lens.x, dy = c.y - lens.y;
  const lim = lens.r - c.r * 0.35;
  return dx * dx + dy * dy <= lim * lim;
}

/** Evaluate the current frame without changing state. Writes into `out` (reused object). */
export function evaluateShot(s, out) {
  const o = out || {};
  const lens = s.lens;
  let targets = 0, others = 0, distSum = 0;
  for (let i = 0; i < MAX_CREATURES; i++) {
    const c = s.creatures[i];
    if (!c.active || !inLens(lens, c)) continue;
    if (c.sp === s.request.sp) {
      targets++;
      distSum += Math.hypot(c.x - lens.x, c.y - lens.y);
    } else others++;
  }
  o.targets = targets;
  o.others = others;
  o.ok = targets === s.request.count;
  o.centering = targets > 0 ? Math.max(0, 1 - distSum / targets / lens.r) : 0;
  o.timeFrac = Math.max(0, s.reqLeft / s.reqTime);
  o.clean = others === 0;
  o.perfect = o.ok && o.clean && o.centering >= 0.55;
  o.points = 0;
  if (o.ok) {
    const base = 100 * s.request.count + 100 * o.centering + 80 * o.timeFrac;
    const mult = 1 + 0.25 * Math.min(s.streak, 8);
    o.points = Math.round(base * (o.clean ? 1 : 0.6) * mult);
  }
  return o;
}

/** Take the photo: applies score/film/streak and moves to the next request. */
export function takeShot(s, out) {
  const r = evaluateShot(s, out);
  if (s.over) return r;
  s.shots++;
  s.film -= 1;
  if (r.ok) {
    s.hits++;
    s.score += r.points;
    s.streak++;
    s.level++;
    // A successful shot refunds its film; a perfect one earns an extra frame.
    s.film += 1 + (r.perfect ? 1 : 0);
    if (s.film > MAX_FILM) s.film = MAX_FILM;
    newRequest(s);
  } else {
    s.streak = 0;
  }
  if (s.film <= 0) { s.film = 0; s.over = true; }
  r.over = s.over;
  return r;
}

export function requestLabel(req) {
  const def = SPECIES[req.sp];
  return req.count + ' ' + (req.count === 1 ? def.name : def.plural);
}
