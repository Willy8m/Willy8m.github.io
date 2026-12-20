import {
  createState, step, flip, score, playerLift, drifterY, speedAt, difficulty,
  VIEW_H, MIN_VIEW_W, PLAYER_W, FLIP_TIME, DRIFTER_R, MAX_SPEED,
} from './logic.js';
import { sfx, unlock, isMuted, setMuted } from './audio.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');
const ui = {
  score: $('score'), best: $('best'), mult: $('mult'), titleBest: $('titleBest'),
  title: $('title'), pause: $('pause'), over: $('over'),
  finalScore: $('finalScore'), newBest: $('newBest'),
  stDist: $('stDist'), stShards: $('stShards'), stCombo: $('stCombo'), stClose: $('stClose'),
  pauseBtn: $('pauseBtn'), muteBtn: $('muteBtn'),
};

const BEST_KEY = 'seamwalker.best';
let best = 0;
try { best = parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0; } catch { /* ignore */ }

// ---------- palette ----------
const C = {
  skyTop: '#0e0b26', skySeam: '#3b2c8e',
  duskSeam: '#ffb562', duskBot: '#8a2f45',
  seam: '#fff6d8',
  hillTop: '#231a5c', hillTop2: '#2f2475',
  hillBot: '#e07a46', hillBot2: '#c15a3e',
  crystalTop: '#9d8cff', crystalTopHi: '#d9d1ff',
  crystalBot: '#2a1640', crystalBotHi: '#5b2f66',
  shard: '#7ef0e0', orb: '#ff5fa8', player: '#fff6d8', eye: '#1d1838',
};

// ---------- view ----------
let W = 0, H = 0, dpr = 1, scale = 1, ys = 1, seamY = 0, px0 = 0;
let gradTop = null, gradBot = null;
const STARS = 90;
const starX = new Float32Array(STARS), starY = new Float32Array(STARS), starS = new Float32Array(STARS);
for (let i = 0; i < STARS; i++) { starX[i] = Math.random(); starY[i] = Math.random(); starS[i] = 0.5 + Math.random() * 1.4; }

function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  scale = Math.min(H / VIEW_H, W / MIN_VIEW_W);
  ys = Math.min(H / VIEW_H, scale * 1.9); // taller worlds on portrait screens
  seamY = Math.round(H / 2);
  px0 = Math.max(56, Math.min(W * 0.2, 240));
  gradTop = ctx.createLinearGradient(0, 0, 0, seamY);
  gradTop.addColorStop(0, C.skyTop); gradTop.addColorStop(1, C.skySeam);
  gradBot = ctx.createLinearGradient(0, seamY, 0, H);
  gradBot.addColorStop(0, C.duskSeam); gradBot.addColorStop(1, C.duskBot);
}
window.addEventListener('resize', resize);
resize();

// ---------- particles (pooled) ----------
const PMAX = 320;
const pX = new Float32Array(PMAX), pY = new Float32Array(PMAX), pVX = new Float32Array(PMAX), pVY = new Float32Array(PMAX);
const pLife = new Float32Array(PMAX), pMax = new Float32Array(PMAX), pSize = new Float32Array(PMAX);
const pCol = new Array(PMAX).fill('#fff');
let pNext = 0;
function burst(x, y, n, col, speed, size, life, gy = 0) {
  for (let i = 0; i < n; i++) {
    const k = pNext; pNext = (pNext + 1) % PMAX;
    const a = Math.random() * Math.PI * 2, sp = speed * (0.3 + Math.random() * 0.7);
    pX[k] = x; pY[k] = y; pVX[k] = Math.cos(a) * sp; pVY[k] = Math.sin(a) * sp + gy;
    pLife[k] = pMax[k] = life * (0.6 + Math.random() * 0.4); pSize[k] = size * (0.5 + Math.random() * 0.8); pCol[k] = col;
  }
}

// floating texts (pooled)
const TMAX = 8;
const texts = [];
for (let i = 0; i < TMAX; i++) texts.push({ x: 0, y: 0, life: 0, str: '', col: '#fff' });
let tNext = 0;
function floatText(x, y, str, col) {
  const t = texts[tNext]; tNext = (tNext + 1) % TMAX;
  t.x = x; t.y = y; t.life = 1; t.str = str; t.col = col;
}

// trail ring buffer
const TRAIL = 14;
const trailY = new Float32Array(TRAIL);
let trailHead = 0;

// ---------- game state ----------
let mode = 'title'; // title | play | paused | over
let s = createState(1);
let demo = true;
let prevEv = { flips: 0, shards: 0, close: 0, dead: 0, lost: 0 };
let shake = 0, flash = 0, squash = 0, overAt = 0, hitStop = 0;
let lastMilestone = 0;
let shownPaused = null;
let shownScore = -1, shownMult = -1, shownBest = -1;

function syncEv() {
  const e = s.ev;
  prevEv.flips = e.flips; prevEv.shards = e.shards; prevEv.close = e.close; prevEv.dead = e.dead; prevEv.lost = e.lost;
}

function newRun(isDemo) {
  s = createState((Math.random() * 1e9) | 0);
  demo = isDemo;
  syncEv();
  lastMilestone = 0;
  shake = flash = squash = hitStop = 0;
  for (let i = 0; i < TRAIL; i++) trailY[i] = seamY - 15 * scale;
  for (let i = 0; i < PMAX; i++) pLife[i] = 0;
  for (let i = 0; i < TMAX; i++) texts[i].life = 0;
}

function show(el, on) { el.hidden = !on; }

function startGame() {
  unlock();
  newRun(false);
  mode = 'play';
  show(ui.title, false); show(ui.pause, false); show(ui.over, false);
  sfx.start();
  canvas.focus();
}

function pauseGame() {
  if (mode !== 'play') return;
  mode = 'paused';
  show(ui.pause, true);
  $('resumeBtn').focus();
}
function resumeGame() {
  if (mode !== 'paused') return;
  mode = 'play';
  show(ui.pause, false);
  last = performance.now();
  canvas.focus();
}
function toTitle() {
  mode = 'title';
  newRun(true);
  show(ui.pause, false); show(ui.over, false); show(ui.title, true);
  ui.titleBest.textContent = best;
  $('playBtn').focus();
}

function gameOver() {
  mode = 'over';
  overAt = performance.now();
  const sc = score(s);
  const isBest = sc > best;
  if (isBest) { best = sc; try { localStorage.setItem(BEST_KEY, String(best)); } catch { /* ignore */ } }
  ui.finalScore.textContent = sc;
  show(ui.newBest, isBest);
  ui.stDist.textContent = Math.floor(s.x / 40) + ' m';
  ui.stShards.textContent = s.shards;
  ui.stCombo.textContent = s.bestCombo;
  ui.stClose.textContent = s.closeCalls;
  setTimeout(() => {
    if (mode === 'over') { show(ui.over, true); $('againBtn').focus(); }
  }, 650);
}

// ---------- autopilot for the title-screen demo ----------
function autopilot() {
  if (s.flipT >= 0) return;
  const v = speedAt(s.t);
  const to = v * (FLIP_TIME + 0.08) + PLAYER_W;
  const pl = s.x - PLAYER_W / 2;
  const danger = (side) => {
    for (let i = 0; i < s.obstacles.length; i++) {
      const o = s.obstacles[i];
      if (o.side === side && o.x < s.x + to && o.x + o.w > pl) return true;
    }
    for (let i = 0; i < s.drifters.length; i++) {
      const d = s.drifters[i];
      if (d.x + DRIFTER_R > pl && d.x - DRIFTER_R < s.x + to) {
        for (let k = 0; k <= 6; k++) {
          const y = drifterY(d, s.t + ((d.x - s.x) / v) * (k / 6) + 0.05);
          if (Math.abs(y) > 0.1 && (y > 0 ? 1 : -1) === side) return true;
        }
      }
    }
    return false;
  };
  if (danger(s.side) && !danger(-s.side)) flip(s);
}

// ---------- input ----------
function doFlip(dir) {
  if (mode !== 'play') return;
  flip(s, dir);
}

window.addEventListener('keydown', (e) => {
  const k = e.key;
  if (k === 'm' || k === 'M') { toggleMute(); return; }
  if (mode === 'title') {
    if ((k === ' ' || k === 'Enter') && document.activeElement !== $('playBtn')) { e.preventDefault(); startGame(); }
    return;
  }
  if (mode === 'over') {
    if (k === ' ' || k === 'r' || k === 'R' || (k === 'Enter' && document.activeElement !== $('againBtn'))) {
      if (performance.now() - overAt > 400) { e.preventDefault(); startGame(); }
    }
    return;
  }
  if (mode === 'paused') {
    if (k === 'p' || k === 'P' || k === 'Escape') { e.preventDefault(); resumeGame(); }
    else if (k === 'r' || k === 'R') startGame();
    return;
  }
  // play
  if (e.repeat) return;
  if (k === ' ' || k === 'Enter') { e.preventDefault(); doFlip(0); }
  else if (k === 'ArrowUp' || k === 'w' || k === 'W') { e.preventDefault(); doFlip(1); }
  else if (k === 'ArrowDown' || k === 's' || k === 'S') { e.preventDefault(); doFlip(-1); }
  else if (k === 'p' || k === 'P' || k === 'Escape') pauseGame();
  else if (k === 'r' || k === 'R') startGame();
});

canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (mode === 'play') doFlip(0);
  else if (mode === 'over' && performance.now() - overAt > 650) startGame();
});
ui.over.addEventListener('pointerdown', (e) => {
  if (e.target === ui.over && performance.now() - overAt > 650) startGame();
});

$('playBtn').addEventListener('click', startGame);
$('againBtn').addEventListener('click', startGame);
$('resumeBtn').addEventListener('click', resumeGame);
$('restartBtn').addEventListener('click', startGame);
$('menuBtn').addEventListener('click', toTitle);
ui.pauseBtn.addEventListener('click', () => { if (mode === 'play') pauseGame(); else if (mode === 'paused') resumeGame(); });
ui.muteBtn.addEventListener('click', toggleMute);

function toggleMute() {
  unlock();
  setMuted(!isMuted());
  renderMute();
}
function renderMute() {
  const m = isMuted();
  ui.muteBtn.textContent = m ? '🔇' : '🔊';
  ui.muteBtn.setAttribute('aria-pressed', String(m));
  ui.muteBtn.setAttribute('aria-label', m ? 'Unmute sound' : 'Mute sound');
}
renderMute();

document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseGame();
  else last = performance.now();
});
window.addEventListener('blur', pauseGame);

// ---------- events -> juice ----------
function handleEvents() {
  const e = s.ev;
  const lift = playerLift(s);
  const py = seamY - lift * 15 * scale;
  if (e.flips !== prevEv.flips) {
    squash = 1;
    if (!demo) sfx.flip(s.side);
    burst(px0, seamY, 8, C.seam, 160 * scale, 2.5 * scale, 0.35);
  }
  if (e.shards !== prevEv.shards) {
    const sideY = seamY - s.side * 30 * scale;
    burst(px0 + 8, sideY, 10, C.shard, 220 * scale, 2.6 * scale, 0.45);
    if (!demo) sfx.shard(s.mult);
    if (s.combo > 0 && s.combo % 5 === 0) floatText(px0, sideY - s.side * 30 * scale, 'x' + s.mult, C.shard);
  }
  if (e.close !== prevEv.close) {
    floatText(px0 + 20, py - lift * 34 * scale, 'close call +' + 25 * s.mult, '#ffe27a');
    if (!demo) sfx.close();
    shake = Math.max(shake, 3);
  }
  if (e.lost !== prevEv.lost && !demo) {
    sfx.lost();
    floatText(px0, seamY + (s.side > 0 ? 50 : -50) * scale, 'chain lost', 'rgba(255,255,255,.75)');
  }
  if (e.dead !== prevEv.dead) {
    burst(px0, py, 46, C.player, 420 * scale, 4 * scale, 0.9);
    burst(px0, py, 26, s.side > 0 ? C.crystalTop : C.duskSeam, 300 * scale, 3 * scale, 0.7);
    if (!demo) {
      shake = 16; flash = 1; hitStop = 0.08;
      sfx.death();
      gameOver();
    }
  }
  syncEv();
  if (!demo) {
    const m = Math.floor(s.x / 40 / 250);
    if (m > lastMilestone) {
      lastMilestone = m;
      floatText(W / 2 - px0 * 0.2, seamY - 90 * ys, m * 250 + ' m', C.seam);
      sfx.milestone();
    }
  }
}

// ---------- drawing ----------
function wx(x) { return px0 + (x - s.x) * scale; }

function drawHills(camX, par, amp, base, freq, side, col) {
  ctx.fillStyle = col;
  ctx.beginPath();
  const off = camX * par;
  ctx.moveTo(0, seamY);
  for (let x = 0; x <= W + 16; x += 16) {
    const u = (x + off) * freq / scale;
    const h = (base + amp * (0.55 * Math.sin(u) + 0.3 * Math.sin(u * 2.3 + 1.7) + 0.15 * Math.sin(u * 5.1))) * ys;
    ctx.lineTo(x, seamY - side * h);
  }
  ctx.lineTo(W, seamY);
  ctx.closePath();
  ctx.fill();
}

function drawCrystal(o) {
  const x0 = wx(o.x), w = o.w * scale;
  if (x0 > W + 40 || x0 + w < -40) return;
  const side = o.side;
  const top = side > 0;
  const n = Math.max(2, Math.round(o.w / 22));
  const hBase = o.h * ys;
  ctx.fillStyle = top ? C.crystalTop : C.crystalBot;
  ctx.beginPath();
  ctx.moveTo(x0, seamY);
  for (let i = 0; i < n; i++) {
    const a = x0 + (w * i) / n, b = x0 + (w * (i + 1)) / n;
    const jitter = 0.65 + 0.35 * Math.sin(o.seed * 50 + i * 2.7);
    const h = hBase * jitter;
    ctx.lineTo((a + b) / 2 + (o.seed - 0.5) * 6 * scale, seamY - side * h);
    ctx.lineTo(b, seamY);
  }
  ctx.closePath();
  ctx.fill();
  // highlight facets
  ctx.fillStyle = top ? C.crystalTopHi : C.crystalBotHi;
  ctx.globalAlpha = 0.55;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const a = x0 + (w * i) / n, b = x0 + (w * (i + 1)) / n;
    const jitter = 0.65 + 0.35 * Math.sin(o.seed * 50 + i * 2.7);
    const h = hBase * jitter;
    const tipX = (a + b) / 2 + (o.seed - 0.5) * 6 * scale;
    ctx.moveTo(a + (b - a) * 0.2, seamY);
    ctx.lineTo(tipX, seamY - side * h);
    ctx.lineTo(a + (b - a) * 0.45, seamY);
  }
  ctx.fill();
  ctx.globalAlpha = 1;
}

function drawPlayer(t) {
  const lift = playerLift(s);
  const size = PLAYER_W * scale;
  const running = s.alive && mode !== 'title' ? 1 : 0.6;
  const bob = Math.abs(Math.sin(t * 18)) * 2.5 * scale * running * (s.flipT < 0 ? 1 : 0);
  const cy = seamY - lift * (size / 2 + 2 * scale + bob);
  // trail
  trailY[trailHead] = cy; trailHead = (trailHead + 1) % TRAIL;
  for (let i = 1; i < TRAIL; i++) {
    const idx = (trailHead - 1 - i + TRAIL * 2) % TRAIL;
    const a = 1 - i / TRAIL;
    ctx.globalAlpha = a * 0.35;
    ctx.fillStyle = C.player;
    const r = size * 0.32 * a;
    ctx.fillRect(px0 - i * 5 * scale - r, trailY[idx] - r, r * 2, r * 2);
  }
  ctx.globalAlpha = 1;
  if (!s.alive) return;
  const sq = squash;
  const sx = 1 - 0.25 * sq + 0.06 * Math.sin(t * 18) * (s.flipT < 0 ? 1 : 0);
  const sy = 1 + 0.35 * sq;
  ctx.save();
  ctx.translate(px0, cy);
  ctx.scale(sx, sy * (lift >= 0 ? 1 : -1));
  ctx.shadowColor = s.side > 0 ? '#c8b8ff' : '#fff0b0';
  ctx.shadowBlur = 16 * scale;
  ctx.fillStyle = C.player;
  const hs = size / 2;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(-hs, -hs, size, size, 7 * scale);
  else ctx.rect(-hs, -hs, size, size);
  ctx.fill();
  ctx.shadowBlur = 0;
  // eye + scarf
  ctx.fillStyle = C.eye;
  ctx.fillRect(hs * 0.15, -hs * 0.35, size * 0.16, size * 0.26);
  ctx.fillStyle = s.mult > 1 ? C.shard : C.orb;
  ctx.fillRect(-hs, hs * 0.25, size, size * 0.14);
  ctx.fillRect(-hs - size * 0.35, hs * 0.25 + Math.sin(t * 22) * 2 * scale, size * 0.4, size * 0.1);
  ctx.restore();
}

let last = performance.now();
let elapsed = 0;

function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 1 / 20) dt = 1 / 20;
  if (dt < 0) dt = 0;

  if (mode === 'play' || mode === 'title' || mode === 'over') {
    if (hitStop > 0) { hitStop -= dt; dt *= 0.15; }
    if (mode === 'title') {
      autopilot();
      if (!s.alive) newRun(true);
    }
    if (mode !== 'paused') {
      // fixed sub-steps for consistent collisions
      let rem = dt;
      while (rem > 0) {
        const h = Math.min(rem, 1 / 120);
        step(s, h);
        rem -= h;
      }
      elapsed += dt;
      handleEvents();
    }
  }
  const pdt = mode === 'paused' ? 0 : dt;
  squash = Math.max(0, squash - pdt * 6);
  shake = Math.max(0, shake - pdt * 40);
  flash = Math.max(0, flash - pdt * 3);

  draw(elapsed, pdt);
  updateHud();
}

function draw(t, dt) {
  ctx.save();
  if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
  // skies
  ctx.fillStyle = gradTop; ctx.fillRect(-20, -20, W + 40, seamY + 20);
  ctx.fillStyle = gradBot; ctx.fillRect(-20, seamY, W + 40, H - seamY + 20);
  // stars above (twinkle, slow parallax)
  const camX = s.x * scale;
  ctx.fillStyle = '#fff6d8';
  for (let i = 0; i < STARS; i++) {
    const x = ((starX[i] * (W + 40) - camX * 0.03) % (W + 40) + W + 40) % (W + 40) - 20;
    const y = starY[i] * (seamY - 30);
    ctx.globalAlpha = 0.35 + 0.35 * Math.sin(t * 2 + i);
    ctx.fillRect(x, y, starS[i], starS[i]);
  }
  ctx.globalAlpha = 1;
  // sun disc below, mirrored moon above
  ctx.fillStyle = 'rgba(255,240,200,.35)';
  ctx.beginPath(); ctx.arc(W * 0.78, seamY + 80 * ys, 40 * scale, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(230,225,255,.18)';
  ctx.beginPath(); ctx.arc(W * 0.78, seamY - 80 * ys, 40 * scale, 0, Math.PI * 2); ctx.fill();
  // hills (two parallax layers per world)
  drawHills(camX, 0.15, 40, 70, 0.006, 1, C.hillTop);
  drawHills(camX, 0.35, 28, 36, 0.011, 1, C.hillTop2);
  drawHills(camX, 0.15, 40, 70, 0.006, -1, C.hillBot);
  drawHills(camX, 0.35, 28, 36, 0.011, -1, C.hillBot2);

  // speed lines
  const sp = (speedAt(s.t) - 300) / (MAX_SPEED - 300);
  if (sp > 0.05 && s.alive) {
    ctx.strokeStyle = 'rgba(255,246,216,' + (0.18 * sp).toFixed(3) + ')';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const y = seamY + (((i * 73.1) % 1 + (i * 0.137)) % 1 - 0.5) * H * 0.9;
      const x = W - ((t * 900 + i * 197) % (W + 200));
      ctx.moveTo(x, y); ctx.lineTo(x + 60 + 80 * sp, y);
    }
    ctx.stroke();
  }

  // drifter tracks (telegraph)
  for (let i = 0; i < s.drifters.length; i++) {
    const d = s.drifters[i];
    const x = wx(d.x);
    if (x < -40 || x > W + 40) continue;
    ctx.strokeStyle = 'rgba(255,95,168,.25)';
    ctx.lineWidth = 2 * scale;
    ctx.setLineDash([4 * scale, 6 * scale]);
    ctx.beginPath(); ctx.moveTo(x, seamY - 145 * ys); ctx.lineTo(x, seamY + 145 * ys); ctx.stroke();
    ctx.setLineDash([]);
  }

  // seam
  const glow = 0.6 + 0.4 * Math.sin(t * 3);
  ctx.fillStyle = 'rgba(255,246,216,' + (0.18 * glow).toFixed(3) + ')';
  ctx.fillRect(0, seamY - 6, W, 12);
  ctx.fillStyle = C.seam;
  ctx.fillRect(0, seamY - 1.5, W, 3);
  // seam ticks scroll for speed feel
  ctx.fillStyle = 'rgba(29,24,56,.35)';
  const tick = 60 * scale;
  for (let x = -((s.x * scale) % tick); x < W; x += tick) ctx.fillRect(x, seamY - 1.5, 3, 3);

  // obstacles
  for (let i = 0; i < s.obstacles.length; i++) drawCrystal(s.obstacles[i]);

  // pickups
  for (let i = 0; i < s.pickups.length; i++) {
    const p = s.pickups[i];
    if (p.taken) continue;
    const x = wx(p.x);
    if (x < -20 || x > W + 20) continue;
    const y = seamY - p.side * (15 * scale + 3 * ys * Math.sin(t * 5 + p.x));
    const r = 7 * scale;
    const w = r * (0.6 + 0.4 * Math.abs(Math.cos(t * 4 + p.x * 0.01)));
    ctx.fillStyle = C.shard;
    ctx.shadowColor = C.shard; ctx.shadowBlur = 10 * scale;
    ctx.beginPath();
    ctx.moveTo(x, y - r); ctx.lineTo(x + w, y); ctx.lineTo(x, y + r); ctx.lineTo(x - w, y);
    ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
  }

  // drifters
  for (let i = 0; i < s.drifters.length; i++) {
    const d = s.drifters[i];
    const x = wx(d.x);
    if (x < -40 || x > W + 40) continue;
    const y = seamY - drifterY(d, s.t) * 130 * ys;
    const r = DRIFTER_R * scale;
    ctx.fillStyle = C.orb;
    ctx.shadowColor = C.orb; ctx.shadowBlur = 18 * scale;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(255,255,255,.7)';
    ctx.lineWidth = 2 * scale;
    ctx.beginPath(); ctx.arc(x, y, r * 0.55, t * 4, t * 4 + 4); ctx.stroke();
  }

  drawPlayer(t);

  // particles
  for (let i = 0; i < PMAX; i++) {
    if (pLife[i] <= 0) continue;
    pLife[i] -= dt;
    pX[i] += pVX[i] * dt; pY[i] += pVY[i] * dt;
    pVX[i] *= 0.96; pVY[i] *= 0.96;
    const a = pLife[i] / pMax[i];
    if (a <= 0) continue;
    ctx.globalAlpha = a;
    ctx.fillStyle = pCol[i];
    const z = pSize[i] * (0.5 + a);
    ctx.fillRect(pX[i] - z / 2, pY[i] - z / 2, z, z);
  }
  ctx.globalAlpha = 1;

  // floating text
  ctx.textAlign = 'center';
  ctx.font = '800 ' + Math.round(15 * Math.max(1, scale)) + 'px ui-rounded, system-ui, sans-serif';
  for (let i = 0; i < TMAX; i++) {
    const tx = texts[i];
    if (tx.life <= 0) continue;
    tx.life -= dt * 0.9;
    tx.y -= 30 * dt;
    ctx.globalAlpha = Math.max(0, Math.min(1, tx.life * 2));
    ctx.fillStyle = tx.col;
    ctx.fillText(tx.str, tx.x, tx.y);
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  if (flash > 0) {
    ctx.fillStyle = 'rgba(255,246,216,' + (flash * 0.6).toFixed(3) + ')';
    ctx.fillRect(0, 0, W, H);
  }
  // vignette by difficulty: a subtle red edge as speed peaks
  const d = mode === 'play' ? difficulty(s) : 0;
  if (d > 0.6) {
    ctx.strokeStyle = 'rgba(255,95,168,' + ((d - 0.6) * 0.35).toFixed(3) + ')';
    ctx.lineWidth = 10;
    ctx.strokeRect(0, 0, W, H);
  }
}

function updateHud() {
  const sc = demo ? 0 : score(s);
  if (sc !== shownScore) { shownScore = sc; ui.score.textContent = sc; }
  if (best !== shownBest) { shownBest = best; ui.best.textContent = best; ui.titleBest.textContent = best; }
  const m = demo ? 1 : s.mult;
  if (m !== shownMult) {
    shownMult = m;
    ui.mult.textContent = m > 1 ? '×' + m : '';
    ui.mult.classList.remove('pop');
    if (m > 1) { void ui.mult.offsetWidth; ui.mult.classList.add('pop'); setTimeout(() => ui.mult.classList.remove('pop'), 140); }
  }
  const paused = mode === 'paused';
  if (paused !== shownPaused) {
    shownPaused = paused;
    ui.pauseBtn.textContent = paused ? '▶' : '❚❚';
    ui.pauseBtn.setAttribute('aria-label', paused ? 'Resume' : 'Pause');
  }
}

toTitle();
requestAnimationFrame(frame);
