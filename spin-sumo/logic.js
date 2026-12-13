// Spin Sumo — pure game logic (no DOM). Units: arena starts at radius 100.

export const CFG = {
  R0: 100,            // starting arena radius
  RMIN: 24,           // arena never shrinks below this
  SHRINK_DELAY: 4,    // seconds before the edge starts closing in
  SHRINK_RATE: 2.4,   // units per second
  RAD: 9,             // player radius
  SPIN: 3.6,          // rad/s while not boosting
  THRUST: 290,        // acceleration while boosting
  KICK: 55,           // instant impulse when a boost starts
  DRAG: 1.7,          // exponential velocity damping per second
  MAXV: 165,          // speed cap from your own thrust
  RESTITUTION: 1.3,   // >1 = bumps add energy (juicy knockbacks)
  STAM_DRAIN: 0.9,    // stamina per second while boosting
  STAM_REGEN: 0.5,    // stamina per second while spinning
  STAM_MIN: 0.25,     // stamina needed to recover from exhaustion
  WIN_ROUNDS: 3,
  COUNTDOWN: 1.6,
  ROUND_END: 1.5,
};

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function wrapAngle(a) {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}

export function arenaRadius(t) {
  const shrink = Math.max(0, t - CFG.SHRINK_DELAY) * CFG.SHRINK_RATE;
  return Math.max(CFG.RMIN, CFG.R0 - shrink);
}

export function cpuSkill(level) {
  const s = Math.min(1, Math.max(0, (level - 1) / 7));
  return {
    s,
    tol: 0.55 - 0.42 * s,        // aim tolerance (rad) before committing to a boost
    react: 0.3 - 0.24 * s,       // seconds between decisions
    lead: 0.1 + 0.35 * s,        // how far ahead it predicts the opponent
    edgeSense: 0.6 + 0.2 * s,    // fraction of arena radius at which it retreats
  };
}

function makePlayer(id) {
  return {
    id, x: 0, y: 0, vx: 0, vy: 0, a: 0, spin: 1,
    input: false, hold: false, stam: 1, tired: false,
    out: false, fall: 0, squash: 0,
  };
}

export function createMatch({ mode = 'solo', level = 1, seed = 1 } = {}) {
  const events = [];
  for (let i = 0; i < 24; i++) events.push({ type: '', p: 0, x: 0, y: 0, s: 0 });
  const m = {
    mode, level, rng: mulberry32(seed),
    players: [makePlayer(0), makePlayer(1)],
    score: [0, 0], round: 0,
    phase: 'countdown', t: 0, roundT: 0, radius: CFG.R0,
    roundWinner: -1, matchWinner: -1,
    events, evN: 0,
    cpu: { timer: 0, press: false },
  };
  startRound(m);
  return m;
}

export function startRound(m) {
  m.round++;
  m.phase = 'countdown';
  m.t = CFG.COUNTDOWN;
  m.roundT = 0;
  m.radius = CFG.R0;
  m.roundWinner = -1;
  const off = (m.rng() - 0.5) * 1.2;
  for (let i = 0; i < 2; i++) {
    const p = m.players[i];
    const side = i === 0 ? -1 : 1;
    const ang = off + (i === 0 ? Math.PI : 0);
    p.x = Math.cos(ang) * 48; p.y = Math.sin(ang) * 48;
    p.vx = 0; p.vy = 0;
    p.a = Math.atan2(-p.y, -p.x) + side * 1.2 + (m.rng() - 0.5);
    p.spin = side;
    p.input = false; p.hold = false; p.stam = 1; p.tired = false;
    p.out = false; p.fall = 0; p.squash = 0;
  }
  m.cpu.timer = 0; m.cpu.press = false;
}

function emit(m, type, p, x, y, s) {
  if (m.evN >= m.events.length) return;
  const e = m.events[m.evN++];
  e.type = type; e.p = p; e.x = x; e.y = y; e.s = s;
}

export function updatePlayer(m, p, input, dt, canAct) {
  const wasInput = p.input;
  p.input = input;
  if (wasInput && !input) p.spin = -p.spin; // release reverses spin direction
  const boost = canAct && input && !p.tired;
  if (boost && !p.hold) {
    p.vx += Math.cos(p.a) * CFG.KICK;
    p.vy += Math.sin(p.a) * CFG.KICK;
    emit(m, 'boost', p.id, p.x, p.y, 1);
  }
  p.hold = boost;
  if (boost) {
    p.vx += Math.cos(p.a) * CFG.THRUST * dt;
    p.vy += Math.sin(p.a) * CFG.THRUST * dt;
    p.stam -= CFG.STAM_DRAIN * dt;
    if (p.stam <= 0) { p.stam = 0; p.tired = true; p.hold = false; emit(m, 'tired', p.id, p.x, p.y, 0); }
  } else {
    p.a = wrapAngle(p.a + p.spin * CFG.SPIN * dt);
    p.stam = Math.min(1, p.stam + CFG.STAM_REGEN * dt);
    if (p.tired && p.stam >= CFG.STAM_MIN) p.tired = false;
  }
  const sp = Math.hypot(p.vx, p.vy);
  if (sp > CFG.MAXV && boost) { p.vx *= CFG.MAXV / sp; p.vy *= CFG.MAXV / sp; }
  const damp = Math.exp(-CFG.DRAG * dt);
  p.vx *= damp; p.vy *= damp;
  p.x += p.vx * dt; p.y += p.vy * dt;
  p.squash *= Math.exp(-10 * dt);
}

// Elastic-plus bump between two equal-mass discs. Returns impact strength (0 if none).
export function collide(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  const min = CFG.RAD * 2;
  if (d >= min || d === 0) return 0;
  const nx = dx / d, ny = dy / d;
  const overlap = (min - d) / 2;
  a.x -= nx * overlap; a.y -= ny * overlap;
  b.x += nx * overlap; b.y += ny * overlap;
  const vn = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
  if (vn <= 0) return 0;
  // the disc that is actively boosting is "heavier" and gets pushed less
  const wa = a.hold ? 0.35 : 0.5, wb = b.hold ? 0.35 : 0.5;
  const sum = wa + wb;
  const j = (1 + CFG.RESTITUTION) * vn;
  a.vx -= nx * j * (wa / sum); a.vy -= ny * j * (wa / sum);
  b.vx += nx * j * (wb / sum); b.vy += ny * j * (wb / sum);
  const s = Math.min(1, vn / 180);
  a.squash = b.squash = 0.25 + s * 0.35;
  return vn;
}

export function isOut(p, radius) {
  return Math.hypot(p.x, p.y) > radius + CFG.RAD * 0.2;
}

export function step(m, dt, in0, in1) {
  m.evN = 0;
  const [p0, p1] = m.players;
  if (m.phase === 'matchover') return;
  if (m.phase === 'countdown') {
    // you can already flip your spin during the countdown, but not move
    updatePlayer(m, p0, in0, dt, false);
    updatePlayer(m, p1, in1, dt, false);
    m.t -= dt;
    if (m.t <= 0) { m.phase = 'play'; emit(m, 'go', -1, 0, 0, 0); }
    return;
  }
  const playing = m.phase === 'play';
  if (playing) {
    m.roundT += dt;
    const r = arenaRadius(m.roundT);
    if (r < m.radius && Math.floor(r / 10) !== Math.floor(m.radius / 10)) emit(m, 'shrink', -1, 0, 0, r);
    m.radius = r;
  }
  updatePlayer(m, p0, playing && !p0.out && in0, dt, playing && !p0.out);
  updatePlayer(m, p1, playing && !p1.out && in1, dt, playing && !p1.out);
  if (!p0.out && !p1.out) {
    const s = collide(p0, p1);
    if (s > 0) emit(m, 'hit', -1, (p0.x + p1.x) / 2, (p0.y + p1.y) / 2, s);
  }
  for (let i = 0; i < 2; i++) {
    const p = m.players[i];
    if (p.out) { p.fall += dt; continue; }
    if (isOut(p, m.radius)) { p.out = true; emit(m, 'out', i, p.x, p.y, 0); }
  }
  if (playing && (p0.out || p1.out)) {
    m.phase = 'roundover';
    m.t = CFG.ROUND_END;
    if (p0.out && p1.out) m.roundWinner = -1;
    else {
      m.roundWinner = p0.out ? 1 : 0;
      m.score[m.roundWinner]++;
      if (m.score[m.roundWinner] >= CFG.WIN_ROUNDS) m.matchWinner = m.roundWinner;
    }
    emit(m, 'round', m.roundWinner, 0, 0, 0);
  } else if (m.phase === 'roundover') {
    m.t -= dt;
    if (m.t <= 0) {
      if (m.matchWinner >= 0) { m.phase = 'matchover'; emit(m, 'match', m.matchWinner, 0, 0, 0); }
      else startRound(m);
    }
  }
}

// CPU opponent: decides whether player `i` should hold its button this frame.
export function cpuInput(m, i, dt, level = m.level, mem = m.cpu) {
  const me = m.players[i], op = m.players[1 - i];
  if (m.phase !== 'play' || me.out) { mem.press = false; return false; }
  mem.timer -= dt;
  if (mem.timer > 0) return mem.press;
  const k = cpuSkill(level);
  mem.timer = k.react * (0.6 + 0.8 * m.rng());
  const dm = Math.hypot(me.x, me.y);
  const outward = dm > 0 ? (me.vx * me.x + me.vy * me.y) / dm : 0;
  let tx, ty;
  if (dm > m.radius * k.edgeSense && outward > -10) {
    tx = -me.x; ty = -me.y; // retreat to the centre
  } else {
    const ox = op.x + op.vx * k.lead, oy = op.y + op.vy * k.lead;
    const od = Math.hypot(ox, oy) || 1;
    tx = ox + (ox / od) * 6 * k.s - me.x;
    ty = oy + (oy / od) * 6 * k.s - me.y;
  }
  const diff = Math.abs(wrapAngle(Math.atan2(ty, tx) - me.a));
  if (me.tired) mem.press = false;
  else if (mem.press) mem.press = diff < k.tol * 1.6 && me.stam > 0.08 * (1 - k.s);
  else mem.press = diff < k.tol && (k.s > 0.3 || m.rng() < 0.8);
  return mem.press;
}
