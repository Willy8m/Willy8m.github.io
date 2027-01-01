import {
  createGame, step, pickBee, addPathPoint, routeHome, steerBee, nextBee, resize,
  BEE_R, FLOWER_R, MAX_COMBO,
} from './game.js';

const $ = (id) => document.getElementById(id);
const canvas = $('c');
const ctx = canvas.getContext('2d');
const BEST_KEY = 'beeline-bloom.best';
const MUTE_KEY = 'beeline-bloom.muted';

const PETAL = ['#ff6b8b', '#4fb3ff', '#ffc53a', '#b38cff'];
const PETAL_DARK = ['#b8324f', '#1f6fb0', '#b57f00', '#6d48bf'];
const NAMES = ['rose', 'sky', 'sun', 'violet'];

let dark = matchMedia('(prefers-color-scheme: dark)').matches;
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => { dark = e.matches; buildBackdrop(); });

// ---------- sizing ----------
let cw = 0, ch = 0, dpr = 1, scale = 1, W = 800, H = 600;
const backdrop = document.createElement('canvas');
function fit() {
  cw = innerWidth; ch = innerHeight;
  dpr = Math.min(2, devicePixelRatio || 1);
  canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
  scale = Math.min(cw, ch) / 600;
  if (scale < 0.55) scale = 0.55;
  W = cw / scale; H = ch / scale;
  if (game) resize(game, W, H);
  buildBackdrop();
}
function buildBackdrop() {
  backdrop.width = canvas.width; backdrop.height = canvas.height;
  const b = backdrop.getContext('2d');
  const gr = b.createLinearGradient(0, 0, 0, backdrop.height);
  if (dark) { gr.addColorStop(0, '#173422'); gr.addColorStop(1, '#0d1d13'); }
  else { gr.addColorStop(0, '#bfe3a0'); gr.addColorStop(1, '#93c877'); }
  b.fillStyle = gr; b.fillRect(0, 0, backdrop.width, backdrop.height);
  // Seeded grass tufts and clover dots.
  let s = 7;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const n = Math.round((cw * ch) / 900);
  b.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const x = r() * backdrop.width, y = r() * backdrop.height, l = (4 + r() * 8) * dpr;
    b.strokeStyle = dark ? `rgba(120,190,120,${0.08 + r() * 0.12})` : `rgba(50,110,40,${0.10 + r() * 0.15})`;
    b.lineWidth = 1.5 * dpr;
    b.beginPath(); b.moveTo(x, y); b.lineTo(x - l * 0.3, y - l); b.moveTo(x, y); b.lineTo(x + l * 0.35, y - l * 0.9); b.stroke();
  }
  for (let i = 0; i < n / 8; i++) {
    b.fillStyle = dark ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.35)';
    b.beginPath(); b.arc(r() * backdrop.width, r() * backdrop.height, (1 + r() * 2) * dpr, 0, 7); b.fill();
  }
}

// ---------- audio ----------
let actx = null, muted = localStorage.getItem(MUTE_KEY) === '1', noiseBuf = null;
function audio() {
  if (!actx) {
    try {
      actx = new (window.AudioContext || window.webkitAudioContext)();
      noiseBuf = actx.createBuffer(1, actx.sampleRate * 0.4, actx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    } catch { actx = null; }
  }
  if (actx && actx.state === 'suspended') actx.resume();
  return actx;
}
function tone(freq, dur, type = 'sine', vol = 0.15, to = 0, delay = 0) {
  if (muted || !actx) return;
  const t = actx.currentTime + delay;
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(actx.destination);
  o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol = 0.3, freq = 900) {
  if (muted || !actx) return;
  const t = actx.currentTime;
  const s = actx.createBufferSource(), f = actx.createBiquadFilter(), g = actx.createGain();
  s.buffer = noiseBuf; f.type = 'lowpass'; f.frequency.value = freq;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(actx.destination); s.start(t); s.stop(t + dur);
}
const SCALE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];
const sfx = {
  grab: () => tone(420, 0.08, 'triangle', 0.08, 620),
  lock: () => tone(880, 0.09, 'sine', 0.08, 1320),
  land: (combo) => { const f = SCALE[Math.min(SCALE.length - 1, combo - 1)]; tone(f, 0.22, 'triangle', 0.16); tone(f * 1.5, 0.3, 'sine', 0.08, 0, 0.06); },
  spawn: () => tone(180, 0.18, 'sawtooth', 0.025, 240),
  warn: () => tone(300, 0.05, 'square', 0.02),
  crash: () => { noise(0.35, 0.35, 700); tone(160, 0.35, 'square', 0.08, 60); },
  newcolor: () => { [0, 0.09, 0.18].forEach((d, i) => tone(SCALE[i * 2], 0.25, 'triangle', 0.12, 0, d)); },
  over: () => { [0, 0.18, 0.36].forEach((d, i) => tone(440 / (i + 1), 0.4, 'triangle', 0.12, 0, d)); },
};
function setMuted(m) {
  muted = m; localStorage.setItem(MUTE_KEY, m ? '1' : '0');
  $('muteBtn').textContent = m ? '🔇 Sound off' : '🔊 Sound on';
  $('muteBtn2').textContent = m ? '🔇' : '🔊';
  $('muteBtn').setAttribute('aria-pressed', String(!m));
}

// ---------- effects (preallocated pools) ----------
const PMAX = 320;
const px = new Float32Array(PMAX), py = new Float32Array(PMAX), pvx = new Float32Array(PMAX), pvy = new Float32Array(PMAX);
const plife = new Float32Array(PMAX), pmax = new Float32Array(PMAX), psize = new Float32Array(PMAX);
const pcol = new Uint8Array(PMAX); // 0-3 petal colours, 4 white, 5 smoke
let pNext = 0;
function burst(x, y, n, col, speed, size = 4) {
  for (let i = 0; i < n; i++) {
    const k = pNext; pNext = (pNext + 1) % PMAX;
    const a = Math.random() * Math.PI * 2, v = speed * (0.35 + Math.random() * 0.65);
    px[k] = x; py[k] = y; pvx[k] = Math.cos(a) * v; pvy[k] = Math.sin(a) * v;
    plife[k] = pmax[k] = 0.5 + Math.random() * 0.5; psize[k] = size * (0.6 + Math.random() * 0.8); pcol[k] = col;
  }
}
const TMAX = 12;
const texts = Array.from({ length: TMAX }, () => ({ life: 0, x: 0, y: 0, s: '', col: 0 }));
let tNext = 0;
function floatText(x, y, s, col) {
  const t = texts[tNext]; tNext = (tNext + 1) % TMAX;
  t.x = x; t.y = y; t.s = s; t.col = col; t.life = 1;
}
let shake = 0;

// ---------- state ----------
let game = null, state = 'title', sel = -1, drag = null, best = +localStorage.getItem(BEST_KEY) || 0;
let lastTime = 0, warnBeep = 0;
$('bestTitle').textContent = best;

function newGame() {
  game = createGame({ w: W, h: H, seed: (Math.random() * 2 ** 32) >>> 0 });
  sel = -1; drag = null; shake = 0;
  for (let i = 0; i < PMAX; i++) plife[i] = 0;
  for (const t of texts) t.life = 0;
  updateHud(true);
}
function show(id) {
  for (const o of ['title', 'paused', 'over']) $(o).hidden = o !== id;
  $('hud').hidden = id === 'title';
  const focusBtn = { title: 'playBtn', paused: 'resumeBtn', over: 'againBtn' }[id];
  if (focusBtn) setTimeout(() => $(focusBtn).focus(), 30);
}
function start() {
  audio(); newGame(); state = 'play'; show(null);
  canvas.focus?.();
}
function pause() { if (state !== 'play') return; state = 'paused'; drag = null; show('paused'); }
function resume() { if (state !== 'paused') return; state = 'play'; show(null); lastTime = performance.now(); }
function toTitle() { state = 'title'; newGame(); show('title'); $('bestTitle').textContent = best; }
function gameOver() {
  state = 'over';
  const s = game.score, isBest = s > best;
  if (isBest) { best = s; localStorage.setItem(BEST_KEY, String(best)); }
  $('finalScore').textContent = s;
  $('overSub').textContent = isBest && s > 0
    ? `New best! ${game.landed} bees made it home.`
    : `${game.landed} bees made it home · best ${best}`;
  setTimeout(() => { if (state === 'over') show('over'); }, 700);
}

let hudScore = -1, hudLives = -1, hudCombo = -1;
function updateHud(force) {
  if (force || hudScore !== game.score) { hudScore = game.score; $('score').textContent = game.score; }
  if (force || hudLives !== game.lives) { hudLives = game.lives; $('lives').textContent = '♥'.repeat(game.lives) + '♡'.repeat(3 - game.lives); }
  if (force || hudCombo !== game.combo) {
    const c = Math.max(1, game.combo);
    if (!force && game.combo > hudCombo && game.combo > 1) { const b = $('comboBox'); b.classList.add('bump'); setTimeout(() => b.classList.remove('bump'), 140); }
    hudCombo = game.combo; $('combo').textContent = '×' + c;
  }
}

function landColor(x, y) {
  for (const f of game.flowers) if (f.x === x && f.y === y) return f.color;
  return 4;
}
function anyWarn() {
  for (const b of game.bees) if (b.active && b.warn) return true;
  return false;
}
function drainEvents() {
  for (let i = 0; i < game.evCount; i++) {
    const e = game.events[i];
    switch (e.type) {
      case 'land':
        burst(e.x, e.y, 14 + e.a * 4, landColor(e.x, e.y), 120 + e.a * 20, 4);
        burst(e.x, e.y, 6, 4, 80, 3);
        floatText(e.x, e.y - FLOWER_R, '+' + 10 * e.a + (e.a > 1 ? ` ×${e.a}` : ''), e.a >= MAX_COMBO ? 2 : 4);
        sfx.land(e.a); break;
      case 'crash':
        burst(e.x, e.y, 26, 5, 160, 6); burst(e.x, e.y, 12, 2, 220, 3);
        shake = 14; sfx.crash(); drag = null; if (navigator.vibrate) navigator.vibrate(60); break;
      case 'grab': sfx.grab(); break;
      case 'lock': sfx.lock(); burst(e.x, e.y, 8, e.a, 70, 3); break;
      case 'spawn': sfx.spawn(); break;
      case 'warn': sfx.warn(); break;
      case 'newcolor':
        burst(e.x, e.y, 30, e.a, 180, 5); floatText(e.x, e.y - FLOWER_R - 8, `New ${NAMES[e.a]} flower!`, e.a);
        sfx.newcolor(); break;
      case 'over': sfx.over(); gameOver(); break;
    }
  }
  game.evCount = 0;
}

// ---------- input ----------
function toWorld(ev) { return [ev.clientX / scale, ev.clientY / scale]; }
canvas.addEventListener('pointerdown', (ev) => {
  if (state !== 'play') return;
  audio();
  const [x, y] = toWorld(ev);
  const i = pickBee(game, x, y, BEE_R * (ev.pointerType === 'touch' ? 3.4 : 2.6));
  if (i >= 0) {
    drag = { i, id: ev.pointerId }; sel = i;
    canvas.setPointerCapture(ev.pointerId);
  }
});
canvas.addEventListener('pointermove', (ev) => {
  if (!drag || ev.pointerId !== drag.id || state !== 'play') return;
  const list = ev.getCoalescedEvents ? ev.getCoalescedEvents() : null;
  if (list && list.length) {
    for (const e of list) { const [x, y] = toWorld(e); if (addPathPoint(game, drag.i, x, y)) { drag = null; return; } }
  } else {
    const [x, y] = toWorld(ev);
    if (addPathPoint(game, drag.i, x, y)) drag = null;
  }
});
const endDrag = (ev) => { if (drag && ev.pointerId === drag.id) drag = null; };
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

addEventListener('keydown', (ev) => {
  const k = ev.key;
  if (k === 'm' || k === 'M') { setMuted(!muted); return; }
  if (state === 'title') { if (k === 'Enter' || k === ' ') { if (document.activeElement?.tagName !== 'BUTTON') { ev.preventDefault(); start(); } } return; }
  if (state === 'over') { if (k === 'r' || k === 'R') start(); return; }
  if (state === 'paused') {
    if (k === 'p' || k === 'P' || k === 'Escape') resume();
    else if (k === 'r' || k === 'R') start();
    return;
  }
  // playing
  if (k === 'p' || k === 'P' || k === 'Escape') { pause(); return; }
  if (k === 'r' || k === 'R') { start(); return; }
  if (sel < 0 || !game.bees[sel].active) sel = nextBee(game, sel < 0 ? -1 : sel);
  if (k === 'Tab') { ev.preventDefault(); sel = nextBee(game, sel, ev.shiftKey ? -1 : 1); if (sel >= 0) sfx.grab(); return; }
  if (sel < 0) return;
  if (k === 'Enter' || k === ' ') { ev.preventDefault(); routeHome(game, sel); }
  else if (k === 'ArrowLeft' || k === 'a' || k === 'A') { ev.preventDefault(); steerBee(game, sel, -0.4); }
  else if (k === 'ArrowRight' || k === 'd' || k === 'D') { ev.preventDefault(); steerBee(game, sel, 0.4); }
  else if (k === 'ArrowUp' || k === 'ArrowDown') { ev.preventDefault(); sel = nextBee(game, sel, k === 'ArrowUp' ? -1 : 1); }
});

$('playBtn').onclick = start;
$('againBtn').onclick = start;
$('restartBtn').onclick = start;
$('resumeBtn').onclick = resume;
$('menuBtn').onclick = toTitle;
$('menuBtn2').onclick = toTitle;
$('pauseBtn').onclick = () => (state === 'play' ? pause() : resume());
$('muteBtn').onclick = () => { audio(); setMuted(!muted); };
$('muteBtn2').onclick = () => { audio(); setMuted(!muted); };
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
addEventListener('blur', () => pause());
addEventListener('resize', fit);

// ---------- drawing ----------
function glyph(c, x, y, r) {
  ctx.beginPath();
  if (c === 0) ctx.arc(x, y, r, 0, Math.PI * 2);
  else if (c === 1) { ctx.moveTo(x, y - r * 1.1); ctx.lineTo(x + r, y + r * 0.8); ctx.lineTo(x - r, y + r * 0.8); ctx.closePath(); }
  else if (c === 2) ctx.rect(x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7);
  else { ctx.moveTo(x, y - r * 1.15); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r * 1.15); ctx.lineTo(x - r, y); ctx.closePath(); }
  ctx.fill();
}

function drawFlower(f, t) {
  const active = f.color < game.colorsActive;
  const sc = 1 + f.pulse * 0.35;
  const sway = Math.sin(t * 1.3 + f.x) * 0.06;
  ctx.save();
  ctx.translate(f.x, f.y); ctx.rotate(sway); ctx.scale(sc, sc);
  // soft landing halo
  ctx.fillStyle = active ? (dark ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.25)') : 'rgba(0,0,0,0.05)';
  ctx.beginPath(); ctx.arc(0, 0, FLOWER_R * 1.15, 0, Math.PI * 2); ctx.fill();
  const petals = 6, pr = active ? FLOWER_R * 0.62 : FLOWER_R * 0.35;
  ctx.fillStyle = active ? PETAL[f.color] : (dark ? '#3d5a44' : '#7aa866');
  ctx.strokeStyle = active ? PETAL_DARK[f.color] : 'rgba(0,0,0,0.2)';
  ctx.lineWidth = 2;
  for (let i = 0; i < petals; i++) {
    const a = (i / petals) * Math.PI * 2 + t * 0.15;
    ctx.beginPath();
    ctx.ellipse(Math.cos(a) * pr * 0.75, Math.sin(a) * pr * 0.75, pr * 0.62, pr * 0.38, a, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
  }
  ctx.fillStyle = active ? '#fff3c4' : (dark ? '#5a7a60' : '#9cc487');
  ctx.beginPath(); ctx.arc(0, 0, FLOWER_R * 0.34, 0, Math.PI * 2); ctx.fill();
  if (active) { ctx.fillStyle = PETAL_DARK[f.color]; glyph(f.color, 0, 0, FLOWER_R * 0.16); }
  ctx.restore();
}

function drawBee(b, t, isSel) {
  const c = b.color;
  // path
  if (b.pathLen > b.pathHead) {
    ctx.strokeStyle = PETAL[c]; ctx.globalAlpha = 0.75; ctx.lineWidth = 4;
    ctx.setLineDash([2, 9]); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(b.x, b.y);
    for (let k = b.pathHead; k < b.pathLen; k++) ctx.lineTo(b.path[k * 2], b.path[k * 2 + 1]);
    ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
  }
  if (b.warn) {
    ctx.strokeStyle = `rgba(230,40,60,${0.5 + 0.4 * Math.sin(t * 20)})`; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(b.x, b.y, BEE_R * 1.9, 0, Math.PI * 2); ctx.stroke();
  }
  if (isSel) {
    ctx.strokeStyle = dark ? '#fff' : '#1f2a1d'; ctx.lineWidth = 2; ctx.setLineDash([5, 5]);
    ctx.beginPath(); ctx.arc(b.x, b.y, BEE_R * 2.3, t * 2, t * 2 + Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
  }
  const grow = Math.min(1, b.age * 4);
  ctx.save();
  ctx.translate(b.x, b.y); ctx.rotate(Math.atan2(b.vy, b.vx)); ctx.scale(grow, grow);
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.15)';
  ctx.beginPath(); ctx.ellipse(4, 8, BEE_R, BEE_R * 0.6, 0, 0, Math.PI * 2); ctx.fill();
  // wings
  const flap = 0.55 + 0.45 * Math.sin(t * 45 + b.id);
  ctx.fillStyle = dark ? 'rgba(220,240,255,0.55)' : 'rgba(255,255,255,0.8)';
  ctx.beginPath(); ctx.ellipse(-2, -BEE_R * 0.8, BEE_R * 0.75, BEE_R * 0.45 * flap, -0.5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(-2, BEE_R * 0.8, BEE_R * 0.75, BEE_R * 0.45 * flap, 0.5, 0, Math.PI * 2); ctx.fill();
  // body
  ctx.fillStyle = PETAL[c];
  ctx.beginPath(); ctx.ellipse(0, 0, BEE_R * 1.1, BEE_R * 0.78, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#2b2418';
  ctx.fillRect(-BEE_R * 0.45, -BEE_R * 0.74, BEE_R * 0.28, BEE_R * 1.48);
  ctx.fillRect(BEE_R * 0.05, -BEE_R * 0.78, BEE_R * 0.28, BEE_R * 1.56);
  ctx.beginPath(); ctx.arc(BEE_R * 0.9, 0, BEE_R * 0.42, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff';
  glyph(c, -BEE_R * 0.78, 0, BEE_R * 0.22);
  ctx.restore();
}

function render(t) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(backdrop, 0, 0);
  let sx = 0, sy = 0;
  if (shake > 0.2) { sx = (Math.random() - 0.5) * shake; sy = (Math.random() - 0.5) * shake; }
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, sx * dpr, sy * dpr);
  if (!game) return;
  for (const f of game.flowers) drawFlower(f, t);
  const p = game.pending;
  if (p.active) {
    const k = 1 - p.t / 1.3;
    ctx.strokeStyle = PETAL[p.color]; ctx.lineWidth = 3;
    ctx.globalAlpha = 0.4 + 0.5 * Math.abs(Math.sin(t * 8));
    ctx.beginPath(); ctx.arc(p.x, p.y, BEE_R * (2.6 - k * 1.4), 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + p.vx * 40, p.y + p.vy * 40); ctx.stroke();
    ctx.globalAlpha = 1;
  }
  for (const b of game.bees) if (b.active) drawBee(b, t, state === 'play' && b.id === sel && !drag);
  // particles
  for (let i = 0; i < PMAX; i++) {
    if (plife[i] <= 0) continue;
    const a = plife[i] / pmax[i];
    ctx.globalAlpha = a;
    ctx.fillStyle = pcol[i] < 4 ? PETAL[pcol[i]] : pcol[i] === 4 ? '#fffbe8' : (dark ? '#c9d6c0' : '#6b6050');
    ctx.beginPath(); ctx.arc(px[i], py[i], psize[i] * (0.4 + a * 0.6), 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center'; ctx.font = 'bold 20px "Trebuchet MS", system-ui, sans-serif';
  for (const tx of texts) {
    if (tx.life <= 0) continue;
    ctx.globalAlpha = Math.min(1, tx.life * 2);
    ctx.lineWidth = 4; ctx.strokeStyle = dark ? 'rgba(0,0,0,0.6)' : 'rgba(255,255,255,0.8)';
    ctx.strokeText(tx.s, tx.x, tx.y - (1 - tx.life) * 30);
    ctx.fillStyle = tx.col < 4 ? PETAL_DARK[tx.col] : (dark ? '#fff' : '#2b2418');
    if (dark && tx.col < 4) ctx.fillStyle = PETAL[tx.col];
    ctx.fillText(tx.s, tx.x, tx.y - (1 - tx.life) * 30);
  }
  ctx.globalAlpha = 1;
}

function tickFx(dt) {
  for (let i = 0; i < PMAX; i++) {
    if (plife[i] <= 0) continue;
    plife[i] -= dt; px[i] += pvx[i] * dt; py[i] += pvy[i] * dt;
    pvx[i] *= 0.92; pvy[i] = pvy[i] * 0.92 + 30 * dt;
  }
  for (const t of texts) if (t.life > 0) t.life -= dt * 0.9;
  shake *= Math.pow(0.02, dt);
}

function frame(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000 || 0);
  lastTime = now;
  if (state === 'play') {
    step(game, dt);
    drainEvents();
    updateHud(false);
    // low buzz tick while bees are on a collision course
    warnBeep -= dt;
    if (warnBeep <= 0 && anyWarn()) { tone(240, 0.05, 'square', 0.025); warnBeep = 0.35; }
  } else if (state === 'over') {
    drainEvents();
  }
  if (state !== 'paused') tickFx(dt);
  render(now / 1000);
  requestAnimationFrame(frame);
}

fit();
newGame();
setMuted(muted);
show('title');
requestAnimationFrame((t) => { lastTime = t; frame(t); });
