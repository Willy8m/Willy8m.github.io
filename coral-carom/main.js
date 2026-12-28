// Coral Carom — rendering, input, audio glue. Game rules live in logic.js.
import { newGame, step, clearEvents, flipperTip, EV, FLIP, W, H, BALL_R } from './logic.js';
import { sfx, unlock, isMuted, setMuted } from './sfx.js';

const $ = (id) => document.getElementById(id);
const canvas = $('c');
const ctx = canvas.getContext('2d');
const stage = $('stage');
const BEST_KEY = 'coral-carom.best';
const SUB = 1 / 240;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

let best = 0;
try { best = +localStorage.getItem(BEST_KEY) || 0; } catch { /* ignore */ }

let mode = 'title'; // title | play | paused | over
let s = newGame((Math.random() * 1e9) | 0);
const input = { left: false, right: false, nudge: false };
const keys = { left: 0, right: 0 };
const pointers = new Map();
let acc = 0, last = performance.now();
let shake = 0, flash = 0, bankFlash = 0, overTimer = -1;
let banner = '', bannerT = 0;

// ---------- palettes ----------
const dark = matchMedia('(prefers-color-scheme: dark)');
let P;
function makePalette() {
  P = dark.matches ? {
    bg: '#06141d', fieldTop: '#0d3446', fieldBot: '#071d2a', drain: '#041018', wall: '#5fe0d0', wallGlow: 'rgba(95,224,208,0.18)',
    sling: '#ff9f6b', slingLit: '#fff1c9', bumper: '#ff6f7d', bumperCore: '#ffd0d5', tent: '#ff97a2',
    clam: '#7fc8c0', clamLit: '#fff4d6', clamGlow: 'rgba(255,236,190,0.35)', flipper: '#f4f1ea', flipperEdge: '#ff9f6b',
    ball: '#fdfcf7', ballShade: '#b9c7cf', trail: 'rgba(200,240,255,', jelly: 'rgba(190,140,255,0.75)', jellyLit: '#f1e3ff',
    text: '#e8f4f2', muted: 'rgba(232,244,242,0.4)', bubble: 'rgba(180,240,255,0.16)', ray: 'rgba(120,220,230,0.05)',
  } : {
    bg: '#e9f3f2', fieldTop: '#7fd3d1', fieldBot: '#2f98a6', drain: '#1d6e7b', wall: '#0f5560', wallGlow: 'rgba(15,85,96,0.15)',
    sling: '#f4813f', slingLit: '#fff4d6', bumper: '#e8505b', bumperCore: '#ffe0e2', tent: '#f27a83',
    clam: '#2a6f77', clamLit: '#fff4d6', clamGlow: 'rgba(255,250,220,0.5)', flipper: '#fffdf6', flipperEdge: '#e8505b',
    ball: '#ffffff', ballShade: '#a9bcc4', trail: 'rgba(255,255,255,', jelly: 'rgba(150,90,230,0.7)', jellyLit: '#efe2ff',
    text: '#0b2a33', muted: 'rgba(11,42,51,0.45)', bubble: 'rgba(255,255,255,0.25)', ray: 'rgba(255,255,255,0.08)',
  };
  buildGradients();
}
let fieldGrad, rayGrad, drainGrad;
const trailCols = [];
function buildGradients() {
  fieldGrad = ctx.createLinearGradient(0, 0, 0, H);
  fieldGrad.addColorStop(0, P.fieldTop);
  fieldGrad.addColorStop(1, P.fieldBot);
  rayGrad = ctx.createLinearGradient(0, 0, 0, H * 0.8);
  rayGrad.addColorStop(0, P.ray);
  rayGrad.addColorStop(1, 'rgba(0,0,0,0)');
  drainGrad = ctx.createLinearGradient(0, 600, 0, H);
  drainGrad.addColorStop(0, 'rgba(0,0,0,0)');
  drainGrad.addColorStop(1, P.drain);
  for (let i = 0; i < TRAIL; i++) trailCols[i] = P.trail + ((1 - i / TRAIL) * 0.35).toFixed(3) + ')';
}
dark.addEventListener?.('change', () => { makePalette(); });

// ---------- sizing ----------
let k = 1, ox = 0, oy = 0, dpr = 1, cw = 0, ch = 0;
function resize() {
  const r = stage.getBoundingClientRect();
  dpr = Math.min(2, window.devicePixelRatio || 1);
  cw = r.width; ch = r.height;
  canvas.width = Math.round(cw * dpr);
  canvas.height = Math.round(ch * dpr);
  k = Math.min(cw / W, ch / H);
  ox = (cw - W * k) / 2;
  oy = (ch - H * k) / 2;
  makePalette();
}
addEventListener('resize', resize);

// ---------- pooled effects ----------
const PN = 220;
const px = new Float32Array(PN), py = new Float32Array(PN), pvx = new Float32Array(PN), pvy = new Float32Array(PN);
const plife = new Float32Array(PN), pmax = new Float32Array(PN), psize = new Float32Array(PN);
const pcol = new Array(PN).fill('#fff');
let pNext = 0;
function burst(x, y, n, col, speed = 160, size = 3) {
  for (let i = 0; i < n; i++) {
    const j = pNext; pNext = (pNext + 1) % PN;
    const a = Math.random() * Math.PI * 2, v = speed * (0.35 + Math.random() * 0.8);
    px[j] = x; py[j] = y; pvx[j] = Math.cos(a) * v; pvy[j] = Math.sin(a) * v;
    pmax[j] = plife[j] = 0.35 + Math.random() * 0.45; psize[j] = size * (0.6 + Math.random() * 0.8); pcol[j] = col;
  }
}
const POPN = 14;
const pops = Array.from({ length: POPN }, () => ({ x: 0, y: 0, t: 0, text: '', big: false }));
let popNext = 0;
function popup(x, y, text, big = false) {
  const p = pops[popNext]; popNext = (popNext + 1) % POPN;
  p.x = x; p.y = y; p.t = 1; p.text = text; p.big = big;
}
const TRAIL = 12;
const tx = new Float32Array(TRAIL), ty = new Float32Array(TRAIL);
let tHead = 0, tCount = 0;
const BUB = 26;
const bx = new Float32Array(BUB), by = new Float32Array(BUB), br = new Float32Array(BUB), bs = new Float32Array(BUB);
for (let i = 0; i < BUB; i++) { bx[i] = Math.random() * W; by[i] = Math.random() * H; br[i] = 1 + Math.random() * 3; bs[i] = 8 + Math.random() * 22; }
const bumpScale = new Float32Array(3);
const TIPV = new Float64Array(2);

function addShake(v) { if (!reduceMotion) shake = Math.min(14, shake + v); }

// ---------- events from logic ----------
function handleEvents() {
  const e = s.ev;
  for (let i = 0; i < e.n; i++) {
    const t = e.type[i], x = e.x[i], y = e.y[i], v = e.v[i];
    switch (t) {
      case EV.FLIP: sfx.flip(); break;
      case EV.BUMPER: {
        sfx.bumper(); addShake(3);
        const bi = s.t.bumpers.findIndex((b) => b.x === x && b.y === y);
        if (bi >= 0) bumpScale[bi] = 1;
        burst(s.ball.x, s.ball.y, 10, P.bumper, 200, 3); popup(x, y - 30, '+' + v); break;
      }
      case EV.SLING: sfx.sling(); addShake(2); burst(x, y, 6, P.sling, 140, 2.5); popup(x, y - 16, '+' + v); break;
      case EV.CLAM: {
        const lit = v >= 400; sfx.clam(lit);
        burst(x, y, lit ? 16 : 5, P.clamLit, lit ? 190 : 100, lit ? 3 : 2); popup(x, y - 22, '+' + v); break;
      }
      case EV.BANK:
        sfx.bank(); addShake(9); bankFlash = 1;
        for (const c of s.t.clams) burst(c.x, c.y, 14, P.clamLit, 240, 3.5);
        banner = 'Tide ' + s.level + '!  +' + v; bannerT = 2.2;
        say('Tide rises to ' + s.level);
        break;
      case EV.JELLY: sfx.jelly(); addShake(3); burst(s.ball.x, s.ball.y, 10, P.jellyLit, 170, 3); popup(x, y - 26, '+' + v); break;
      case EV.WALL: sfx.wall(v); if (v > 500) burst(x, y, 3, P.wall, 80, 2); break;
      case EV.SERVE: sfx.serve(); burst(s.ball.x, s.ball.y, 12, P.ball, 120, 2.5); tCount = 0; break;
      case EV.SAVE: sfx.save(); banner = 'Pearl saved!'; bannerT = 1.4; break;
      case EV.DRAIN:
        sfx.drain(); addShake(8); flash = 1;
        banner = v === 1 ? 'Last pearl!' : v + ' pearls left'; bannerT = 1.4; say(banner); break;
      case EV.OVER: sfx.drain(); sfx.over(); addShake(10); flash = 1; overTimer = 1.1; break;
      case EV.NUDGE: sfx.nudge(); addShake(6); break;
    }
  }
  clearEvents(s);
}

// ---------- HUD ----------
const elScore = $('score'), elLevel = $('level'), elBalls = $('balls'), elBest = $('best');
let shownScore = -1, shownLevel = -1, shownBalls = -1;
function updateHud() {
  if (s.score !== shownScore) { shownScore = s.score; elScore.textContent = s.score.toLocaleString(); }
  if (s.level !== shownLevel) { shownLevel = s.level; elLevel.textContent = s.level; }
  const balls = s.balls;
  if (balls !== shownBalls) {
    shownBalls = balls;
    elBalls.textContent = '●'.repeat(balls) + '○'.repeat(Math.max(0, 3 - balls));
    elBalls.setAttribute('aria-label', balls + ' pearls left');
  }
}
function showBest() { elBest.textContent = best.toLocaleString(); $('bestTitle').textContent = best.toLocaleString(); }
function say(msg) { $('live').textContent = msg; }

// ---------- modes ----------
function show(id, on) { $(id).hidden = !on; }
function startGame() {
  unlock();
  s = newGame((Math.random() * 1e9) | 0);
  shownScore = shownLevel = shownBalls = -1;
  overTimer = -1; banner = ''; bannerT = 0; tCount = 0;
  mode = 'play';
  show('title', false); show('paused', false); show('over', false);
  canvas.focus?.();
  say('Game started');
}
function pause() {
  if (mode !== 'play') return;
  mode = 'paused'; show('paused', true); $('resumeBtn').focus();
}
function resume() {
  if (mode !== 'paused') return;
  unlock(); mode = 'play'; show('paused', false); last = performance.now(); acc = 0;
  document.activeElement?.blur?.();
}
function gameOver() {
  mode = 'over';
  const isBest = s.score > best;
  if (isBest) { best = s.score; try { localStorage.setItem(BEST_KEY, String(best)); } catch { /* ignore */ } }
  showBest();
  $('finalScore').textContent = s.score.toLocaleString();
  $('finalNote').textContent = isBest && s.score > 0 ? 'New best! Reached tide ' + s.level + '.' : 'Reached tide ' + s.level + ' · best ' + best.toLocaleString();
  show('over', true);
  $('againBtn').focus();
  say('Game over. Score ' + s.score);
}

// ---------- input ----------
const LEFT = new Set(['ArrowLeft', 'KeyZ', 'KeyA', 'ShiftLeft']);
const RIGHT = new Set(['ArrowRight', 'Slash', 'KeyL', 'ShiftRight', 'KeyX']);
addEventListener('keydown', (e) => {
  const c = e.code;
  if (c === 'KeyM') { toggleMute(); return; }
  if (mode === 'play') {
    if (LEFT.has(c)) { keys.left |= 1 << [...LEFT].indexOf(c); e.preventDefault(); }
    else if (RIGHT.has(c)) { keys.right |= 1 << [...RIGHT].indexOf(c); e.preventDefault(); }
    else if (c === 'Space' || c === 'ArrowUp') { if (!e.repeat) input.nudge = true; e.preventDefault(); }
    else if (c === 'KeyP' || c === 'Escape') { pause(); e.preventDefault(); }
    else if (c === 'KeyR') startGame();
  } else if (mode === 'paused') {
    if (c === 'KeyP' || c === 'Escape') { resume(); e.preventDefault(); }
    else if (c === 'KeyR') startGame();
  } else if (mode === 'title' || (mode === 'over' && overTimer < 0)) {
    if ((c === 'Enter' || c === 'Space') && document.activeElement?.tagName !== 'BUTTON') { startGame(); e.preventDefault(); }
  }
});
addEventListener('keyup', (e) => {
  const c = e.code;
  if (LEFT.has(c)) keys.left &= ~(1 << [...LEFT].indexOf(c));
  if (RIGHT.has(c)) keys.right &= ~(1 << [...RIGHT].indexOf(c));
});
addEventListener('blur', () => { keys.left = keys.right = 0; pointers.clear(); });

stage.addEventListener('pointerdown', (e) => {
  if (e.target.closest('button, .overlay')) return;
  if (mode !== 'play') return;
  unlock();
  const r = stage.getBoundingClientRect();
  pointers.set(e.pointerId, e.clientX - r.left < r.width / 2 ? 'L' : 'R');
  stage.setPointerCapture?.(e.pointerId);
  e.preventDefault();
});
function lift(e) { pointers.delete(e.pointerId); }
stage.addEventListener('pointerup', lift);
stage.addEventListener('pointercancel', lift);
stage.addEventListener('contextmenu', (e) => e.preventDefault());

function readInput() {
  let pl = false, pr = false;
  for (const v of pointers.values()) { if (v === 'L') pl = true; else pr = true; }
  input.left = pl || keys.left !== 0;
  input.right = pr || keys.right !== 0;
}

function toggleMute() {
  setMuted(!isMuted());
  $('muteBtn').setAttribute('aria-pressed', String(isMuted()));
  $('muteBtn').setAttribute('aria-label', isMuted() ? 'Unmute sound' : 'Mute sound');
  if (!isMuted()) { unlock(); sfx.click(); }
}
$('muteBtn').setAttribute('aria-pressed', String(isMuted()));
$('muteBtn').addEventListener('click', (e) => { toggleMute(); e.currentTarget.blur(); });
$('pauseBtn').addEventListener('click', (e) => { e.currentTarget.blur(); mode === 'paused' ? resume() : pause(); });
$('startBtn').addEventListener('click', startGame);
$('againBtn').addEventListener('click', startGame);
$('resumeBtn').addEventListener('click', resume);
$('restartBtn').addEventListener('click', startGame);
$('nudgeBtn').addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); if (mode === 'play') input.nudge = true; });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

const coarse = matchMedia('(pointer: coarse)').matches;
if (coarse) { $('howTouch').hidden = false; $('howKeys').hidden = true; $('nudgeBtn').hidden = false; }

// ---------- drawing ----------
function fieldPath() {
  ctx.beginPath();
  ctx.moveTo(20, 200);
  ctx.arc(200, 200, 180, Math.PI, Math.PI * 2);
  ctx.lineTo(380, 560); ctx.lineTo(288, 616.4); ctx.lineTo(262, H + 40); ctx.lineTo(138, H + 40); ctx.lineTo(112, 616.4); ctx.lineTo(20, 560);
  ctx.closePath();
}

function drawField(time) {
  ctx.fillStyle = P.bg;
  ctx.fillRect(-W, -H, W * 3, H * 3);
  fieldPath();
  ctx.fillStyle = fieldGrad;
  ctx.fill();
  ctx.save();
  ctx.clip();
  // light rays
  ctx.fillStyle = rayGrad;
  for (let i = 0; i < 4; i++) {
    const x = 60 + i * 95 + Math.sin(time * 0.3 + i * 1.7) * 30;
    ctx.beginPath(); ctx.moveTo(x - 18, 0); ctx.lineTo(x + 18, 0); ctx.lineTo(x + 70, H * 0.8); ctx.lineTo(x + 10, H * 0.8); ctx.fill();
  }
  // bubbles
  ctx.fillStyle = P.bubble;
  for (let i = 0; i < BUB; i++) {
    ctx.beginPath(); ctx.arc(bx[i] + Math.sin(time * 1.3 + i) * 3, by[i], br[i], 0, Math.PI * 2); ctx.fill();
  }
  // drain shadow
  ctx.fillStyle = drainGrad; ctx.fillRect(0, 600, W, H - 600);
  // clam progress arc guide
  ctx.strokeStyle = P.muted; ctx.lineWidth = 1; ctx.setLineDash([3, 7]);
  ctx.beginPath(); ctx.arc(200, 200, 112, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // walls
  const sg = s.t.segs;
  ctx.lineCap = 'round';
  ctx.strokeStyle = P.wallGlow; ctx.lineWidth = 10;
  strokeSegs(sg, false);
  ctx.strokeStyle = P.wall; ctx.lineWidth = 3.5;
  strokeSegs(sg, false);
}
function strokeSegs(sg, slingOnly) {
  ctx.beginPath();
  for (let o = 0; o < sg.length; o += 5) {
    if (o >= s.t.nSegs * 5 - 30 && !slingOnly) continue; // slings are drawn separately
    ctx.moveTo(sg[o], sg[o + 1]); ctx.lineTo(sg[o + 2], sg[o + 3]);
  }
  ctx.stroke();
}

function drawSlings() {
  for (let m = 0; m < 2; m++) {
    const X = (x) => (m === 0 ? x : W - x);
    const f = s.slingFlash[m];
    ctx.beginPath(); ctx.moveTo(X(64), 478); ctx.lineTo(X(64), 556); ctx.lineTo(X(106), 580); ctx.closePath();
    ctx.fillStyle = P.sling; ctx.globalAlpha = 0.35 + 0.4 * f; ctx.fill(); ctx.globalAlpha = 1;
    ctx.strokeStyle = P.sling; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(X(64), 478); ctx.lineTo(X(106), 580);
    ctx.strokeStyle = f > 0 ? P.slingLit : P.sling; ctx.lineWidth = 4 + 3 * f; ctx.stroke();
  }
}

function drawBumpers(time) {
  const bu = s.t.bumpers;
  for (let i = 0; i < bu.length; i++) {
    const b = bu[i], f = s.bumpFlash[i];
    const sc = 1 + 0.22 * bumpScale[i];
    const r = b.r * sc;
    if (f > 0) { ctx.globalAlpha = f * 0.5; ctx.fillStyle = P.bumper; ctx.beginPath(); ctx.arc(b.x, b.y, r + 14 * f, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1; }
    // tentacles
    ctx.strokeStyle = P.tent; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath();
    for (let t = 0; t < 10; t++) {
      const a = (t / 10) * Math.PI * 2 + i;
      const wig = Math.sin(time * 3 + t * 1.3 + i) * 0.18;
      const r2 = r + 7 + 3 * f;
      ctx.moveTo(b.x + Math.cos(a) * (r - 3), b.y + Math.sin(a) * (r - 3));
      ctx.lineTo(b.x + Math.cos(a + wig) * r2, b.y + Math.sin(a + wig) * r2);
    }
    ctx.stroke();
    ctx.fillStyle = P.bumper; ctx.beginPath(); ctx.arc(b.x, b.y, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = f > 0.3 ? '#fff' : P.bumperCore;
    ctx.beginPath(); ctx.arc(b.x, b.y, r * (0.42 + 0.2 * f), 0, Math.PI * 2); ctx.fill();
  }
}

function drawClams(time) {
  const cl = s.t.clams;
  for (let i = 0; i < cl.length; i++) {
    const c = cl[i], lit = s.lit[i], f = s.clamFlash[i];
    const pulse = lit ? 1 + Math.sin(time * 4 + i) * 0.08 : 1;
    if (lit || bankFlash > 0) {
      ctx.fillStyle = P.clamGlow; ctx.beginPath(); ctx.arc(c.x, c.y, (c.r + 9) * pulse + bankFlash * 8, 0, Math.PI * 2); ctx.fill();
    }
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.scale(1 + 0.2 * f, 1 + 0.2 * f);
    // shell fan
    ctx.fillStyle = lit ? P.clamLit : P.clam;
    ctx.beginPath(); ctx.arc(0, 2, c.r + 1, Math.PI, Math.PI * 2); ctx.lineTo(c.r * 0.5, c.r * 0.6); ctx.lineTo(-c.r * 0.5, c.r * 0.6); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = lit ? P.sling : P.bg; ctx.globalAlpha = 0.5; ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let r = -2; r <= 2; r++) { ctx.moveTo(0, c.r * 0.55); ctx.lineTo(Math.sin(r * 0.55) * (c.r + 1), 2 - Math.cos(r * 0.55) * (c.r + 1)); }
    ctx.stroke(); ctx.globalAlpha = 1;
    ctx.restore();
  }
}

function drawJellies(time) {
  for (let i = 0; i < 2; i++) {
    const j = s.jellies[i];
    if (!j.on) continue;
    const f = s.jellyFlash[i];
    const bob = Math.sin(time * 2.4 + i) * 2;
    ctx.strokeStyle = P.jelly; ctx.lineWidth = 2;
    ctx.beginPath();
    for (let t = -2; t <= 2; t++) {
      const x0 = j.x + t * 5;
      ctx.moveTo(x0, j.y + 4 + bob);
      ctx.quadraticCurveTo(x0 + Math.sin(time * 5 + t) * 5, j.y + 14 + bob, x0 + Math.sin(time * 4 + t * 2) * 3, j.y + 24 + bob);
    }
    ctx.stroke();
    ctx.fillStyle = f > 0.2 ? P.jellyLit : P.jelly;
    const sq = 1 + 0.25 * f;
    ctx.beginPath(); ctx.ellipse(j.x, j.y + bob, j.r * sq, j.r / sq, 0, Math.PI, Math.PI * 2); ctx.lineTo(j.x + j.r * sq, j.y + 5 + bob); ctx.lineTo(j.x - j.r * sq, j.y + 5 + bob); ctx.closePath(); ctx.fill();
  }
}

function flipperShape(f, grow) {
  const dx = TIPV[0] - f.x, dy = TIPV[1] - f.y, L = Math.hypot(dx, dy);
  const nx = -dy / L, ny = dx / L;
  const r0 = FLIP.r0 + grow, r1 = FLIP.r1 + grow;
  ctx.beginPath(); ctx.arc(f.x, f.y, r0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(TIPV[0], TIPV[1], r1, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(f.x + nx * r0, f.y + ny * r0);
  ctx.lineTo(TIPV[0] + nx * r1, TIPV[1] + ny * r1);
  ctx.lineTo(TIPV[0] - nx * r1, TIPV[1] - ny * r1);
  ctx.lineTo(f.x - nx * r0, f.y - ny * r0);
  ctx.closePath();
  ctx.fill();
}
function drawFlippers() {
  for (let i = 0; i < 2; i++) {
    const f = s.fl[i];
    flipperTip(f, TIPV);
    ctx.fillStyle = P.flipperEdge; flipperShape(f, f.up ? 3 : 2);
    ctx.fillStyle = P.flipper; flipperShape(f, 0);
    ctx.fillStyle = P.flipperEdge; ctx.beginPath(); ctx.arc(f.x, f.y, 3.5, 0, Math.PI * 2); ctx.fill();
  }
}

function drawBall() {
  if (s.phase !== 'play') return;
  const b = s.ball;
  // trail
  for (let i = 0; i < tCount; i++) {
    const idx = (tHead - 1 - i + TRAIL) % TRAIL;
    ctx.fillStyle = trailCols[i];
    ctx.beginPath(); ctx.arc(tx[idx], ty[idx], BALL_R * (1 - i / (TRAIL * 1.4)), 0, Math.PI * 2); ctx.fill();
  }
  const sp = Math.hypot(b.vx, b.vy);
  const st = Math.min(0.25, sp / 6000);
  const ang = Math.atan2(b.vy, b.vx);
  ctx.save();
  ctx.translate(b.x, b.y); ctx.rotate(ang); ctx.scale(1 + st, 1 - st);
  ctx.fillStyle = P.ballShade; ctx.beginPath(); ctx.arc(0, 0, BALL_R, 0, Math.PI * 2); ctx.fill();
  ctx.rotate(-ang);
  ctx.fillStyle = P.ball; ctx.beginPath(); ctx.arc(-1.2, -1.2, BALL_R - 1.6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(-3, -3.5, 2.4, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawServeHint(time) {
  if (s.phase !== 'serve' || mode !== 'play') return;
  ctx.globalAlpha = 0.5 + 0.5 * Math.sin(time * 10);
  ctx.fillStyle = P.ball; ctx.beginPath(); ctx.arc(200, 62, BALL_R * 0.8, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
}

function drawFx(dt) {
  for (let i = 0; i < PN; i++) {
    if (plife[i] <= 0) continue;
    plife[i] -= dt;
    px[i] += pvx[i] * dt; py[i] += pvy[i] * dt; pvx[i] *= 0.96; pvy[i] = pvy[i] * 0.96 + 140 * dt;
    const a = Math.max(0, plife[i] / pmax[i]);
    ctx.globalAlpha = a; ctx.fillStyle = pcol[i];
    ctx.beginPath(); ctx.arc(px[i], py[i], psize[i] * a + 0.5, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (let i = 0; i < POPN; i++) {
    const p = pops[i];
    if (p.t <= 0) continue;
    p.t -= dt * 1.4; p.y -= 30 * dt;
    ctx.globalAlpha = Math.max(0, Math.min(1, p.t * 2));
    ctx.font = '800 15px ui-rounded, system-ui, sans-serif';
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.strokeText(p.text, p.x, p.y);
    ctx.fillStyle = P.text; ctx.fillText(p.text, p.x, p.y);
  }
  ctx.globalAlpha = 1;
  if (bannerT > 0) {
    bannerT -= dt;
    const a = Math.min(1, bannerT * 2.5);
    const sc = 1 + Math.max(0, bannerT - 1.8) * 0.8;
    ctx.save(); ctx.translate(200, 420); ctx.scale(sc, sc);
    ctx.globalAlpha = a;
    ctx.font = '900 30px ui-rounded, system-ui, sans-serif';
    ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.strokeText(banner, 0, 0);
    ctx.fillStyle = P.slingLit; ctx.fillText(banner, 0, 0);
    ctx.restore(); ctx.globalAlpha = 1;
  }
}

function render(dt, time) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  let sx = 0, sy = 0;
  if (shake > 0) { sx = (Math.random() - 0.5) * shake; sy = (Math.random() - 0.5) * shake; }
  ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * (ox + sx * k), dpr * (oy + sy * k));
  drawField(time);
  drawSlings();
  drawClams(time);
  drawBumpers(time);
  drawJellies(time);
  drawFlippers();
  drawServeHint(time);
  drawBall();
  drawFx(dt);
  if (flash > 0) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = 'rgba(255,90,100,' + (flash * 0.25).toFixed(3) + ')';
    ctx.fillRect(0, 0, cw, ch);
  }
}

// ---------- main loop ----------
let clock = 0;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.05) dt = 0.05;
  if (dt < 0) dt = 0;
  clock += dt;
  if (mode === 'play' || (mode === 'over' && overTimer >= 0)) {
    readInput();
    acc += dt;
    while (acc >= SUB) { step(s, SUB, input); acc -= SUB; }
    input.nudge = false;
    handleEvents();
    if (s.phase === 'play') {
      tx[tHead] = s.ball.x; ty[tHead] = s.ball.y; tHead = (tHead + 1) % TRAIL; if (tCount < TRAIL) tCount++;
    }
    if (overTimer >= 0) { overTimer -= dt; if (overTimer < 0) gameOver(); }
    updateHud();
  }
  if (mode !== 'paused') {
    for (let i = 0; i < BUB; i++) { by[i] -= bs[i] * dt; if (by[i] < -5) { by[i] = H + 5; bx[i] = Math.random() * W; } }
    for (let i = 0; i < 3; i++) bumpScale[i] = Math.max(0, bumpScale[i] - dt * 6);
    shake = Math.max(0, shake - dt * 40);
    flash = Math.max(0, flash - dt * 2.5);
    bankFlash = Math.max(0, bankFlash - dt * 1.5);
    render(dt, clock);
  }
}

resize();
showBest();
updateHud();
$('startBtn').focus();
requestAnimationFrame((t) => { last = t; requestAnimationFrame(frame); });
