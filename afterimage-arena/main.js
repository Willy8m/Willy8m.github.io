// Afterimage Arena — rendering, input and game flow. Rules live in logic.js.
import { createGame, step, echoState, activeEchoCount, dailySeed, dayKey, ARENA, CFG, DT } from './logic.js';
import { sfx, unlock, isMuted, setMuted } from './audio.js';

const BEST_KEY = 'afterimage-arena:best';
const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');
const stage = $('stage');
const ui = {
  score: $('score'), echoes: $('echoes'), best: $('best'),
  overlay: $('overlay'), title: $('ovTitle'), text: $('ovText'), stats: $('ovStats'),
  play: $('playBtn'), restart: $('restartBtn'), keys: $('ovKeys'),
  pause: $('pauseBtn'), mute: $('muteBtn'),
  daily: $('dailyBtn'), dailyNote: $('dailyNote'), bestLabel: $('bestLabel'),
};

let best = 0;
try { best = parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0; } catch { /* ignore */ }

// Daily run: one shared seed per calendar day, with its own best score.
const DAILY_KEY = 'afterimage-arena:daily';
let daily = false;
let dailyDay = dayKey();
let dailyBest = 0;
let dailyTries = 0;
function loadDaily() {
  dailyDay = dayKey();
  dailyBest = 0; dailyTries = 0;
  try {
    const d = JSON.parse(localStorage.getItem(DAILY_KEY) || 'null');
    if (d && d.day === dailyDay) { dailyBest = d.best | 0; dailyTries = d.tries | 0; }
  } catch { /* ignore */ }
}
function saveDaily() {
  try { localStorage.setItem(DAILY_KEY, JSON.stringify({ day: dailyDay, best: dailyBest, tries: dailyTries })); } catch { /* ignore */ }
}
loadDaily();
const modeBest = () => (daily ? dailyBest : best);

// ---------- state ----------
let game = createGame((Math.random() * 1e9) | 0);
let mode = 'title'; // title | play | paused | dying | over
let dyingT = 0;
let acc = 0;
let lastT = 0;
let shake = 0;
let flash = 0;
let time = 0;
let newBest = false;

// ---------- colours ----------
const col = {};
function readColours() {
  const cs = getComputedStyle(document.documentElement);
  for (const k of ['arena', 'grid', 'ink', 'muted', 'player', 'echo', 'gem', 'line']) col[k] = cs.getPropertyValue('--' + k).trim();
}
readColours();
matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', readColours);

// ---------- layout ----------
let W = 0, H = 0, dpr = 1, scale = 1, offX = 0, offY = 0;
function resize() {
  const r = stage.getBoundingClientRect();
  dpr = Math.min(2, window.devicePixelRatio || 1);
  W = r.width; H = r.height;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  scale = (Math.min(W, H) - 8) / ARENA;
  offX = (W - ARENA * scale) / 2;
  offY = (H - ARENA * scale) / 2;
}
new ResizeObserver(resize).observe(stage);
resize();

const gridPath = new Path2D();
for (let i = 100; i < ARENA; i += 100) {
  gridPath.moveTo(i, 0); gridPath.lineTo(i, ARENA);
  gridPath.moveTo(0, i); gridPath.lineTo(ARENA, i);
}

// Path2D per echo slot, rebuilt only when a slot is (re)filled.
const echoPaths = new Array(CFG.maxEchoes).fill(null);
const echoBorn = new Array(CFG.maxEchoes).fill(-2);
function syncEchoPaths() {
  for (let i = 0; i < game.echoes.length; i++) {
    const e = game.echoes[i];
    if (!e.active) { echoPaths[i] = null; echoBorn[i] = -2; continue; }
    if (echoBorn[i] === e.born) continue;
    const p = new Path2D();
    p.moveTo(e.xs[0], e.ys[0]);
    for (let k = 2; k < e.len; k += 2) p.lineTo(e.xs[k], e.ys[k]);
    p.lineTo(e.xs[e.len - 1], e.ys[e.len - 1]);
    echoPaths[i] = p;
    echoBorn[i] = e.born;
  }
}

// ---------- particles (pooled) ----------
const PMAX = 360;
const P = {
  x: new Float32Array(PMAX), y: new Float32Array(PMAX), vx: new Float32Array(PMAX), vy: new Float32Array(PMAX),
  life: new Float32Array(PMAX), max: new Float32Array(PMAX), size: new Float32Array(PMAX), c: new Uint8Array(PMAX),
};
let pNext = 0;
const PCOL = ['player', 'echo', 'gem', 'ink'];
function burst(x, y, n, colourIdx, speed = 300, size = 5, life = 0.7) {
  for (let i = 0; i < n; i++) {
    const j = pNext; pNext = (pNext + 1) % PMAX;
    const a = Math.random() * Math.PI * 2;
    const s = speed * (0.3 + Math.random() * 0.7);
    P.x[j] = x; P.y[j] = y;
    P.vx[j] = Math.cos(a) * s; P.vy[j] = Math.sin(a) * s;
    P.max[j] = P.life[j] = life * (0.6 + Math.random() * 0.6);
    P.size[j] = size * (0.5 + Math.random());
    P.c[j] = colourIdx;
  }
}
function updateParticles(dt) {
  const drag = Math.pow(0.04, dt);
  for (let i = 0; i < PMAX; i++) {
    if (P.life[i] <= 0) continue;
    P.life[i] -= dt;
    P.vx[i] *= drag; P.vy[i] *= drag;
    P.x[i] += P.vx[i] * dt; P.y[i] += P.vy[i] * dt;
  }
}
function drawParticles() {
  for (let c = 0; c < PCOL.length; c++) {
    ctx.fillStyle = col[PCOL[c]];
    for (let i = 0; i < PMAX; i++) {
      if (P.life[i] <= 0 || P.c[i] !== c) continue;
      const t = P.life[i] / P.max[i];
      ctx.globalAlpha = t;
      const s = P.size[i] * (0.4 + t * 0.6);
      ctx.fillRect(P.x[i] - s / 2, P.y[i] - s / 2, s, s);
    }
  }
  ctx.globalAlpha = 1;
}

// shockwave rings + floating texts (pooled)
const rings = Array.from({ length: 8 }, () => ({ x: 0, y: 0, t: 0, c: 'gem' }));
let ringNext = 0;
function ring(x, y, c) { const r = rings[ringNext]; ringNext = (ringNext + 1) % rings.length; r.x = x; r.y = y; r.t = 1; r.c = c; }
const floats = Array.from({ length: 12 }, () => ({ x: 0, y: 0, t: 0, text: '', c: 'ink', size: 30 }));
let floatNext = 0;
function floatText(x, y, text, c, size = 30) {
  const f = floats[floatNext]; floatNext = (floatNext + 1) % floats.length;
  f.x = x; f.y = y; f.t = 1; f.text = text; f.c = c; f.size = size;
}

// ---------- input ----------
const keys = { l: 0, r: 0, u: 0, d: 0 };
const KEYMAP = {
  ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', ArrowUp: 'u', KeyW: 'u', ArrowDown: 'd', KeyS: 'd',
};
const stick = { on: false, id: -1, ox: 0, oy: 0, x: 0, y: 0 };

addEventListener('keydown', (e) => {
  const k = KEYMAP[e.code];
  if (k) { keys[k] = 1; if (mode === 'play') e.preventDefault(); return; }
  if (e.repeat) return;
  if (e.code === 'KeyP' || e.code === 'Escape') { togglePause(); e.preventDefault(); }
  else if (e.code === 'KeyR') { if (mode !== 'title') startGame(); }
  else if (e.code === 'KeyM') toggleMute();
  else if ((e.code === 'Space' || e.code === 'Enter') && (mode === 'title' || mode === 'over') && document.activeElement === document.body) {
    e.preventDefault(); startGame();
  }
});
addEventListener('keyup', (e) => { const k = KEYMAP[e.code]; if (k) keys[k] = 0; });
addEventListener('blur', () => { keys.l = keys.r = keys.u = keys.d = 0; stick.on = false; });

canvas.addEventListener('pointerdown', (e) => {
  if (mode !== 'play' || stick.on) return;
  const r = canvas.getBoundingClientRect();
  stick.on = true; stick.id = e.pointerId;
  stick.ox = stick.x = e.clientX - r.left;
  stick.oy = stick.y = e.clientY - r.top;
  canvas.setPointerCapture?.(e.pointerId);
  e.preventDefault();
});
canvas.addEventListener('pointermove', (e) => {
  if (!stick.on || e.pointerId !== stick.id) return;
  const r = canvas.getBoundingClientRect();
  stick.x = e.clientX - r.left; stick.y = e.clientY - r.top;
  // drag the origin along so reversing direction is always quick
  const dx = stick.x - stick.ox, dy = stick.y - stick.oy, d = Math.hypot(dx, dy), max = 70;
  if (d > max) { stick.ox = stick.x - (dx / d) * max; stick.oy = stick.y - (dy / d) * max; }
});
function endStick(e) { if (e.pointerId === stick.id) stick.on = false; }
canvas.addEventListener('pointerup', endStick);
canvas.addEventListener('pointercancel', endStick);

let inX = 0, inY = 0;
function readInput() {
  inX = keys.r - keys.l; inY = keys.d - keys.u;
  if (stick.on) {
    const dx = stick.x - stick.ox, dy = stick.y - stick.oy, d = Math.hypot(dx, dy);
    if (d > 6) { const m = Math.min(1, d / 45); inX += (dx / d) * m; inY += (dy / d) * m; }
  }
}

// ---------- flow ----------
function fmtDay(key) {
  const [y, mo, d] = key.split('-').map(Number);
  return new Date(y, mo - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
function setOverlay(kind) {
  const o = ui.overlay;
  if (kind === null) { o.hidden = true; return; }
  o.hidden = false;
  ui.stats.hidden = kind !== 'over';
  ui.restart.hidden = kind !== 'paused';
  ui.daily.hidden = kind === 'paused';
  ui.dailyNote.hidden = kind === 'paused';
  if (dayKey() !== dailyDay) loadDaily();
  const dailyInfo = `Daily run · ${fmtDay(dailyDay)} — same gems for everyone today. ` +
    (dailyTries ? `Your best: ${dailyBest} in ${dailyTries} ${dailyTries === 1 ? 'try' : 'tries'}.` : 'Not played yet.');
  ui.dailyNote.textContent = dailyInfo;
  ui.daily.textContent = 'Daily run';
  if (kind === 'title') {
    ui.title.textContent = 'Afterimage Arena';
    ui.text.textContent = "Grab each gem — but the path you took comes back as an echo. Don't touch your past.";
    ui.play.textContent = 'Play';
  } else if (kind === 'paused') {
    ui.title.textContent = 'Paused';
    ui.text.textContent = `${game.gems} ${game.gems === 1 ? 'gem' : 'gems'} so far${daily ? ' in the daily run' : ''}. Your echoes are waiting.`;
    ui.play.textContent = 'Resume';
  } else {
    ui.title.textContent = newBest ? (daily ? 'New daily best!' : 'New best!') : (game.cause === 'time' ? 'Out of time' : 'Caught by an echo');
    let why;
    if (game.cause === 'time') {
      why = 'The gem faded before you reached it. Shorter paths leave smaller echoes.';
    } else {
      const k = game.echoes[game.killer];
      const ago = k ? game.round - k.born : 0;
      why = ago === 1
        ? 'Your very last route caught you — the highlighted path. Every route becomes a hazard: plan it.'
        : `The route you took to gem #${k ? k.born + 1 : '?'} (${ago} gems ago) caught you — it's highlighted. Plan around your past.`;
    }
    ui.text.textContent = why;
    const cell = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
    ui.stats.innerHTML = cell(game.score, 'Score') + cell(game.gems, 'Gems') + cell(game.nearMisses, 'Close calls') + cell(modeBest(), daily ? 'Daily best' : 'Best');
    ui.play.textContent = daily ? 'Retry daily' : 'Play again';
    if (daily) ui.daily.textContent = 'Endless';
  }
  ui.play.focus();
}

function startGame(asDaily = daily) {
  unlock();
  daily = asDaily;
  if (daily) {
    if (dayKey() !== dailyDay) loadDaily();
    dailyTries++;
    saveDaily();
  }
  game = createGame(daily ? dailySeed() : (Math.random() * 1e9) | 0);
  ui.bestLabel.textContent = daily ? 'Daily best' : 'Best';
  syncEchoPaths();
  newBest = false;
  mode = 'play';
  acc = 0;
  shake = 0;
  stick.on = false;
  setOverlay(null);
  sfx.start();
  ring(game.px, game.py, 'player');
  updateHud(true);
}

function togglePause() {
  if (mode === 'play') { mode = 'paused'; stick.on = false; setOverlay('paused'); }
  else if (mode === 'paused') { unlock(); mode = 'play'; lastT = performance.now(); setOverlay(null); }
}

function toggleMute() {
  unlock();
  setMuted(!isMuted());
  ui.mute.setAttribute('aria-pressed', String(isMuted()));
  sfx.click();
}
ui.mute.setAttribute('aria-pressed', String(isMuted()));
ui.mute.addEventListener('click', toggleMute);
ui.pause.addEventListener('click', () => { if (mode === 'play' || mode === 'paused') togglePause(); });
ui.play.addEventListener('click', () => { if (mode === 'paused') togglePause(); else startGame(mode === 'over' ? daily : false); });
ui.restart.addEventListener('click', () => startGame());
ui.daily.addEventListener('click', () => startGame(!(mode === 'over' && daily)));
document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'play') togglePause(); });

let shownScore = -1, shownEchoes = -1, shownBest = -1;
function updateHud(force) {
  if (force || shownScore !== game.score) { shownScore = game.score; ui.score.textContent = game.score; }
  const n = activeEchoCount(game);
  if (force || shownEchoes !== n) { shownEchoes = n; ui.echoes.textContent = n; }
  const b = modeBest();
  if (force || shownBest !== b) { shownBest = b; ui.best.textContent = b; }
}

function handleEvents() {
  const evs = game.events;
  for (let i = 0; i < evs.length; i++) {
    const ev = evs[i];
    if (ev.type === 'gem') {
      burst(ev.x, ev.y, 28, 2, 420, 9);
      burst(ev.x, ev.y, 10, 3, 200, 6);
      ring(ev.x, ev.y, 'gem');
      floatText(ev.x, ev.y - 30, '+' + ev.value, 'gem', 34);
      shake = Math.max(shake, 5);
      flash = Math.max(flash, 0.12);
      sfx.gem(game.gems - 1);
      syncEchoPaths();
      // new echo is born where this round began
      const e = game.echoes.find((x) => x.active && x.born === game.round - 1);
      if (e) burst(e.xs[0], e.ys[0], 14, 1, 160, 6);
    } else if (ev.type === 'near') {
      floatText(ev.x, ev.y - 20, 'close +' + ev.value, 'echo', 24);
      burst(ev.x, ev.y, 6, 1, 160, 4, 0.4);
      sfx.near();
    } else if (ev.type === 'retire') {
      burst(ev.x, ev.y, 30, 1, 260, 7, 1);
      floatText(ev.x, ev.y - 26, 'oldest echo fades', 'muted', 22);
      sfx.retire();
    } else if (ev.type === 'bump') {
      shake = Math.max(shake, 3);
      burst(ev.x, ev.y, 5, 0, 140, 4, 0.35);
      sfx.bump();
    } else if (ev.type === 'death') {
      shake = 24;
      flash = 0.45;
      burst(ev.x, ev.y, 70, 0, 560, 10, 1.1);
      burst(ev.x, ev.y, 40, 1, 420, 8, 1.1);
      ring(ev.x, ev.y, 'player');
      if (game.cause === 'time') sfx.timeout(); else sfx.death();
      if (daily) {
        if (game.score > dailyBest) { dailyBest = game.score; newBest = game.score > 0; saveDaily(); }
      } else if (game.score > best) {
        best = game.score; newBest = true;
        try { localStorage.setItem(BEST_KEY, String(best)); } catch { /* ignore */ }
      }
      mode = 'dying';
      dyingT = game.cause === 'echo' ? 1.7 : 1.0; // time to see the highlighted route
      stick.on = false;
    }
  }
  evs.length = 0;
}

// ---------- render ----------
const TAU = Math.PI * 2;
function render(dt) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  let sx = 0, sy = 0;
  if (shake > 0.1) { sx = (Math.random() * 2 - 1) * shake; sy = (Math.random() * 2 - 1) * shake; }
  const k = dpr * scale;
  ctx.setTransform(k, 0, 0, k, (offX + sx) * dpr, (offY + sy) * dpr);

  // arena
  ctx.fillStyle = col.arena;
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(0, 0, ARENA, ARENA, 24) : ctx.rect(0, 0, ARENA, ARENA);
  ctx.fill();
  ctx.strokeStyle = col.grid; ctx.lineWidth = 2;
  ctx.stroke(gridPath);
  ctx.strokeStyle = col.line; ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(0, 0, ARENA, ARENA, 24) : ctx.rect(0, 0, ARENA, ARENA);
  ctx.stroke();

  const g = game;
  // echo paths (faint memory lines)
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.strokeStyle = col.echo;
  ctx.lineWidth = 3;
  for (let i = 0; i < echoPaths.length; i++) {
    const p = echoPaths[i];
    if (!p) continue;
    ctx.globalAlpha = 0.07 + 0.08 * ((g.echoes[i].born - g.round + CFG.maxEchoes) / CFG.maxEchoes);
    ctx.stroke(p);
  }
  ctx.globalAlpha = 1;

  // after a fatal hit, light up the whole route of the echo that caught you
  if ((mode === 'dying' || mode === 'over') && g.cause === 'echo' && echoPaths[g.killer]) {
    const ke = g.echoes[g.killer];
    ctx.strokeStyle = col.gem;
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = 6;
    ctx.setLineDash([2, 12]);
    ctx.lineDashOffset = -time * 40;
    ctx.stroke(echoPaths[g.killer]);
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
    ctx.fillStyle = col.gem;
    ctx.beginPath(); ctx.arc(ke.xs[0], ke.ys[0], 9, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;
  }

  // current route (what will become the next echo)
  const rec = g.rec;
  if (mode !== 'title' && rec.len > 1) {
    ctx.strokeStyle = col.player;
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 10]);
    ctx.beginPath();
    ctx.moveTo(rec.xs[0], rec.ys[0]);
    for (let i = 3; i < rec.len; i += 3) ctx.lineTo(rec.xs[i], rec.ys[i]);
    ctx.lineTo(g.px, g.py);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  // gem with timer ring
  const frac = g.timeLeft / g.roundTime;
  const pulse = 1 + Math.sin(time * 7) * 0.08;
  ctx.save();
  ctx.translate(g.gx, g.gy);
  ctx.globalAlpha = 0.18;
  ctx.fillStyle = col.gem;
  ctx.beginPath(); ctx.arc(0, 0, CFG.gemR * 2.2 * pulse, 0, TAU); ctx.fill();
  ctx.globalAlpha = 1;
  ctx.rotate(time * 1.6);
  ctx.scale(pulse, pulse);
  ctx.beginPath();
  ctx.moveTo(0, -CFG.gemR); ctx.lineTo(CFG.gemR * 0.75, 0); ctx.lineTo(0, CFG.gemR); ctx.lineTo(-CFG.gemR * 0.75, 0);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  if (mode !== 'title') {
    const urgent = g.timeLeft < 2;
    ctx.strokeStyle = urgent && (time * 6) % 1 < 0.5 ? col.ink : col.gem;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(g.gx, g.gy, CFG.gemR + 16, -Math.PI / 2, -Math.PI / 2 + TAU * Math.max(0, frac));
    ctx.stroke();
  }

  // echoes
  for (let i = 0; i < g.echoes.length; i++) {
    const e = g.echoes[i];
    if (!e.active) continue;
    echoState(e, g.frame);
    if (!e.visible) continue;
    const idx = g.frame % (e.len + CFG.gapFrames);
    ctx.fillStyle = col.echo;
    for (let t = 10; t >= 1; t -= 1) {
      const j = idx - t * 2;
      if (j < 0) continue;
      ctx.globalAlpha = (1 - t / 11) * 0.35 * e.fade;
      ctx.beginPath(); ctx.arc(e.xs[j], e.ys[j], CFG.echoR * (1 - t / 14), 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 0.25 * e.fade;
    ctx.beginPath(); ctx.arc(e.x, e.y, CFG.echoR * 1.9, 0, TAU); ctx.fill();
    if (e.harmful) {
      ctx.globalAlpha = 1;
      ctx.beginPath(); ctx.arc(e.x, e.y, CFG.echoR, 0, TAU); ctx.fill();
      ctx.fillStyle = col.arena;
      ctx.beginPath(); ctx.arc(e.x, e.y, CFG.echoR * 0.4, 0, TAU); ctx.fill();
    } else {
      ctx.globalAlpha = 0.7 * e.fade;
      ctx.strokeStyle = col.echo; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(e.x, e.y, CFG.echoR, 0, TAU); ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;

  // player
  if (mode !== 'dying' && mode !== 'over') {
    const blink = g.invuln > 0 && mode === 'play' && (time * 14) % 1 < 0.5;
    // trail
    ctx.fillStyle = col.player;
    for (let t = 8; t >= 1; t--) {
      const j = rec.len - 1 - t * 2;
      if (j < 0) continue;
      ctx.globalAlpha = (1 - t / 9) * 0.3;
      ctx.beginPath(); ctx.arc(rec.xs[j], rec.ys[j], CFG.playerR * (1 - t / 12), 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = blink ? 0.4 : 1;
    const sp = Math.hypot(g.vx, g.vy) / CFG.speed;
    const st = Math.min(0.28, sp * 0.28);
    ctx.save();
    ctx.translate(g.px, g.py);
    ctx.rotate(Math.atan2(g.vy, g.vx));
    ctx.scale(1 + st, 1 - st * 0.7);
    ctx.globalAlpha *= 0.25;
    ctx.beginPath(); ctx.arc(0, 0, CFG.playerR * 1.8, 0, TAU); ctx.fill();
    ctx.globalAlpha = blink ? 0.4 : 1;
    ctx.beginPath(); ctx.arc(0, 0, CFG.playerR, 0, TAU); ctx.fill();
    ctx.fillStyle = col.arena;
    ctx.beginPath(); ctx.arc(CFG.playerR * 0.35, 0, CFG.playerR * 0.3, 0, TAU); ctx.fill();
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // rings
  for (const r of rings) {
    if (r.t <= 0) continue;
    r.t -= dt * 1.8;
    if (r.t <= 0) continue;
    ctx.globalAlpha = r.t;
    ctx.strokeStyle = col[r.c];
    ctx.lineWidth = 6 * r.t;
    ctx.beginPath(); ctx.arc(r.x, r.y, 20 + (1 - r.t) * 110, 0, TAU); ctx.stroke();
  }
  ctx.globalAlpha = 1;

  drawParticles();

  // floating text
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const f of floats) {
    if (f.t <= 0) continue;
    f.t -= dt * 1.1;
    f.y -= dt * 50;
    if (f.t <= 0) continue;
    ctx.globalAlpha = Math.min(1, f.t * 2);
    ctx.fillStyle = col[f.c];
    ctx.font = `800 ${f.size}px ui-rounded, system-ui, sans-serif`;
    ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;

  // flash
  if (flash > 0.005) {
    ctx.globalAlpha = flash;
    ctx.fillStyle = col.ink;
    ctx.fillRect(-50, -50, ARENA + 100, ARENA + 100);
    ctx.globalAlpha = 1;
  }

  // joystick in screen space
  if (stick.on && mode === 'play') {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = col.ink; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(stick.ox, stick.oy, 45, 0, TAU); ctx.stroke();
    ctx.fillStyle = col.ink;
    const dx = stick.x - stick.ox, dy = stick.y - stick.oy, d = Math.hypot(dx, dy), m = d > 45 ? 45 / d : 1;
    ctx.beginPath(); ctx.arc(stick.ox + dx * m, stick.oy + dy * m, 18, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;
  }
}

// ---------- loop ----------
let lastSec = 99;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - (lastT || now)) / 1000);
  lastT = now;
  if (mode === 'paused') return; // frozen frame stays on screen
  time += dt;

  if (mode === 'play') {
    readInput();
    acc += dt;
    let n = 0;
    while (acc >= DT && n < 6 && mode === 'play') {
      step(game, inX, inY);
      acc -= DT; n++;
      if (game.events.length) handleEvents();
    }
    if (n >= 6) acc = 0;
    const sec = Math.ceil(game.timeLeft);
    if (mode === 'play' && sec !== lastSec && sec <= 3 && sec > 0) sfx.tick(sec <= 1);
    lastSec = sec;
    updateHud(false);
  } else if (mode === 'dying') {
    dyingT -= dt;
    if (dyingT <= 0) { mode = 'over'; updateHud(true); setOverlay('over'); }
  }

  shake *= Math.pow(0.0015, dt);
  flash *= Math.pow(0.002, dt);
  updateParticles(dt);
  render(dt);
}

updateHud(true);
setOverlay('title');
requestAnimationFrame(frame);
