import * as G from './game.js';
import { sfx, unlock, suspend, isMuted, setMuted } from './audio.js';

const BEST_KEY = 'snowbound-roll.best';
const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');

// ---------- palettes (light: sunny afternoon, dark: moonlit night run) ----------
const PALETTES = {
  light: {
    side: '#cfdcea', snow: '#f4f8fc', streak: '#e2ebf5', track: '#b9cbe0', shadow: '#8aa2bf',
    ball: '#ffffff', ballShade: '#c4d5e8', speck: '#a9bfd8',
    trunk: '#7a5236', pine: '#2f6b52', pineDark: '#24533f', cap: '#ffffff',
    rock: '#7f8a99', rockLight: '#a3adba', wood: '#9a5b34', woodDark: '#6e3d22', roof: '#f8fbff', window: '#ffd36b',
    drift: '#ffffff', driftEdge: '#d6e3f1', slush: '#bfa98a', slushDark: '#9c8566',
    carrot: '#ef7d2d', coal: '#2b2b30', scarf: '#d8453f', text: '#1d3047', textOutline: '#ffffff',
  },
  dark: {
    side: '#1b2538', snow: '#2a3852', streak: '#30405c', track: '#22304a', shadow: '#121a2a',
    ball: '#e8f0fb', ballShade: '#8ea6c6', speck: '#9fb5d3',
    trunk: '#5a3e2c', pine: '#1f4a40', pineDark: '#173830', cap: '#c9d8ec',
    rock: '#56606f', rockLight: '#727d8d', wood: '#6e4630', woodDark: '#4a2e1d', roof: '#c9d8ec', window: '#ffc95a',
    drift: '#d7e4f5', driftEdge: '#7f95b5', slush: '#6e604e', slushDark: '#54483a',
    carrot: '#f0883a', coal: '#0d0f14', scarf: '#e0605a', text: '#e7eef8', textOutline: '#121a2a',
  },
};
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
let P = darkQuery.matches ? PALETTES.dark : PALETTES.light;
darkQuery.addEventListener('change', (e) => { P = e.matches ? PALETTES.dark : PALETTES.light; buildParticleColors(); });

// ---------- state ----------
let state = G.createGame(Date.now() & 0xffffffff);
let mode = 'title'; // title | play | pause | over
let best = 0;
try { best = parseInt(localStorage.getItem(BEST_KEY), 10) || 0; } catch (e) { /* ignore */ }

const input = { axis: 0, hasTarget: false, targetX: G.WORLD_W / 2 };
const keys = { left: false, right: false };

// ---------- view ----------
let dpr = 1, cw = 0, ch = 0, scale = 1, ox = 0, viewH = 600;
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  cw = window.innerWidth; ch = window.innerHeight;
  canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
  scale = Math.min(cw / G.WORLD_W, ch / 520);
  ox = (cw - G.WORLD_W * scale) / 2;
  viewH = ch / scale;
}
window.addEventListener('resize', resize);
resize();

// ---------- particles (struct of arrays, fixed size) ----------
const NP = 260;
const px = new Float32Array(NP), py = new Float32Array(NP), pvx = new Float32Array(NP), pvy = new Float32Array(NP);
const plife = new Float32Array(NP), pmax = new Float32Array(NP), psize = new Float32Array(NP);
const pcol = new Uint8Array(NP);
let pNext = 0;
const C_SNOW = 0, C_PINE = 1, C_WOOD = 2, C_ROCK = 3, C_SLUSH = 4, C_CARROT = 5, C_SPARK = 6;
const pColors = [];
function buildParticleColors() {
  pColors.length = 0;
  pColors.push(P.ball, P.pine, P.wood, P.rockLight, P.slush, P.carrot, P.window);
}
buildParticleColors();

function puff(x, y, n, color, speed, size, life) {
  for (let i = 0; i < n; i++) {
    const j = pNext; pNext = (pNext + 1) % NP;
    const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.7);
    px[j] = x; py[j] = y; pvx[j] = Math.cos(a) * s; pvy[j] = Math.sin(a) * s;
    pmax[j] = plife[j] = life * (0.6 + Math.random() * 0.6);
    psize[j] = size * (0.5 + Math.random() * 0.8); pcol[j] = color;
  }
}

// floating score texts
const NF = 12;
const floaters = [];
for (let i = 0; i < NF; i++) floaters.push({ text: '', x: 0, y: 0, life: 0, big: false });
let fNext = 0;
function floatText(text, x, y, big) {
  const f = floaters[fNext]; fNext = (fNext + 1) % NF;
  f.text = text; f.x = x; f.y = y; f.life = 1; f.big = big;
}

// track ring buffer
const NT = 160;
const tx = new Float32Array(NT), ty = new Float32Array(NT), tr = new Float32Array(NT);
let tHead = 0, tCount = 0;

// juice
let shake = 0, squash = 0, squashV = 0, flash = 0, comboShown = 1;

// ---------- DOM ----------
const el = {
  hud: $('hud'), score: $('score'), best: $('best'), sizeFill: $('sizeFill'), sizeTick: $('sizeTick'), thawFill: $('thawFill'),
  combo: $('combo'), title: $('title'), pause: $('pause'), over: $('over'), titleBest: $('titleBest'),
  finalScore: $('finalScore'), newBest: $('newBest'), stDist: $('stDist'), stSmash: $('stSmash'), stPeak: $('stPeak'),
  muteBtn: $('muteBtn'), pauseBtn: $('pauseBtn'),
};
function showPanel(name) {
  el.title.hidden = name !== 'title';
  el.pause.hidden = name !== 'pause';
  el.over.hidden = name !== 'over';
  el.hud.hidden = name === 'title';
  const panel = name === 'title' ? el.title : name === 'pause' ? el.pause : name === 'over' ? el.over : null;
  if (panel) { const b = panel.querySelector('button.primary'); if (b) b.focus({ preventScroll: true }); }
}
function refreshMute() {
  const m = isMuted();
  el.muteBtn.textContent = m ? '🔇' : '🔊';
  el.muteBtn.setAttribute('aria-label', m ? 'Unmute sound' : 'Mute sound');
}
function refreshBestLine() {
  el.titleBest.textContent = best > 0 ? `Best: ${best.toLocaleString()}` : 'Tip: a pulsing outline means you can smash it.';
  el.best.textContent = best.toLocaleString();
}
refreshMute(); refreshBestLine();

let lastScore = -1, lastSizePct = -1, lastThawPct = -1;
function updateHud() {
  if (state.score !== lastScore) { lastScore = state.score; el.score.textContent = state.score.toLocaleString(); }
  const sp = Math.round(((state.r - G.MIN_R) / (G.MAX_R - G.MIN_R)) * 100);
  if (sp !== lastSizePct) { lastSizePct = sp; el.sizeFill.style.width = sp + '%'; }
  const th = Math.round(((G.meltRate(state.time) - 0.55) / (2.4 - 0.55)) * 100);
  if (th !== lastThawPct) { lastThawPct = th; el.thawFill.style.width = Math.max(4, th) + '%'; }
  if (state.combo !== comboShown) {
    comboShown = state.combo;
    if (comboShown > 1) { el.combo.textContent = `×${comboShown} combo`; el.combo.classList.add('show'); }
    else el.combo.classList.remove('show');
  }
}
// show the start size as a reference tick
el.sizeTick.style.left = ((G.START_R - G.MIN_R) / (G.MAX_R - G.MIN_R)) * 100 + '%';

// ---------- flow ----------
function newRun() {
  state = G.createGame((Date.now() ^ (Math.random() * 1e9)) & 0xffffffff);
  tHead = 0; tCount = 0; shake = 0; squash = 0; squashV = 0; flash = 0;
  for (let i = 0; i < NP; i++) plife[i] = 0;
  for (let i = 0; i < NF; i++) floaters[i].life = 0;
  lastScore = -1; lastSizePct = -1; lastThawPct = -1; comboShown = 0;
  input.targetX = state.x; input.hasTarget = false;
  updateHud();
}
function start() {
  unlock();
  newRun();
  mode = 'play';
  showPanel('play');
  sfx.start();
  last = performance.now();
}
function pause() {
  if (mode !== 'play') return;
  mode = 'pause'; showPanel('pause');
}
function resume() {
  if (mode !== 'pause') return;
  unlock();
  mode = 'play'; showPanel('play'); last = performance.now();
}
function gameOver() {
  mode = 'over';
  const isBest = state.score > best;
  if (isBest) { best = state.score; try { localStorage.setItem(BEST_KEY, String(best)); } catch (e) { /* ignore */ } }
  refreshBestLine();
  el.finalScore.textContent = state.score.toLocaleString();
  el.newBest.hidden = !isBest;
  el.stDist.textContent = Math.round(state.dist / 20).toLocaleString() + ' m';
  el.stSmash.textContent = String(state.smashed);
  el.stPeak.textContent = Math.round(state.peakR * 4) + ' cm';
  el.combo.classList.remove('show');
  setTimeout(() => { if (mode === 'over') showPanel('over'); }, 650);
}

$('playBtn').addEventListener('click', start);
$('againBtn').addEventListener('click', start);
$('restartBtn').addEventListener('click', start);
$('resumeBtn').addEventListener('click', resume);
el.pauseBtn.addEventListener('click', () => { sfx.click(); if (mode === 'play') pause(); else if (mode === 'pause') resume(); });
el.muteBtn.addEventListener('click', () => { unlock(); setMuted(!isMuted()); refreshMute(); sfx.click(); });

window.addEventListener('keydown', (e) => {
  const k = e.key;
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') { keys.left = true; input.hasTarget = false; e.preventDefault(); }
  else if (k === 'ArrowRight' || k === 'd' || k === 'D') { keys.right = true; input.hasTarget = false; e.preventDefault(); }
  else if (k === 'p' || k === 'P' || k === 'Escape') { if (mode === 'play') pause(); else if (mode === 'pause') resume(); }
  else if (k === 'm' || k === 'M') { unlock(); setMuted(!isMuted()); refreshMute(); }
  else if (k === 'r' || k === 'R') { if (mode === 'play' || mode === 'pause' || mode === 'over') start(); }
  else if ((k === 'Enter' || k === ' ') && (mode === 'title' || mode === 'over')) {
    if (document.activeElement && document.activeElement.tagName === 'BUTTON') return; // let the button handle it
    e.preventDefault(); start();
  }
});
window.addEventListener('keyup', (e) => {
  const k = e.key;
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') keys.left = false;
  else if (k === 'ArrowRight' || k === 'd' || k === 'D') keys.right = false;
});

// pointer: drag anywhere, the ball heads for your finger's column
let pointerDown = false;
function pointerToWorld(clientX) { return (clientX - ox) / scale; }
canvas.addEventListener('pointerdown', (e) => {
  if (mode !== 'play') return;
  pointerDown = true; input.hasTarget = true; input.targetX = pointerToWorld(e.clientX);
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!pointerDown && e.pointerType !== 'mouse') return;
  if (e.pointerType === 'mouse' && !pointerDown) return;
  input.hasTarget = true; input.targetX = pointerToWorld(e.clientX);
});
const endPointer = () => { pointerDown = false; input.hasTarget = false; };
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { pause(); suspend(); }
});
window.addEventListener('blur', () => { keys.left = keys.right = false; pause(); });

// ---------- simulation ----------
function handleEvents() {
  for (let i = 0; i < state.eventCount; i++) {
    const e = state.events[i];
    switch (e.type) {
      case G.EV_SMASH: {
        const col = e.k === G.K_TREE ? C_PINE : e.k === G.K_ROCK ? C_ROCK : C_WOOD;
        puff(e.x, e.y, 14 + e.k * 8, col, 260, 5 + e.k * 1.5, 0.8);
        puff(e.x, e.y, 12, C_SNOW, 200, 6, 0.6);
        if (e.k === G.K_CABIN) puff(e.x, e.y, 8, C_SPARK, 180, 4, 0.7);
        shake = Math.max(shake, 4 + e.k * 3);
        squashV -= 3 + e.k;
        flash = 0.12 + e.k * 0.05;
        floatText('+' + e.v, e.x, e.y, e.k === G.K_CABIN);
        sfx.smash(e.k, state.combo);
        break;
      }
      case G.EV_CRASH:
        puff(state.x, state.dist, 22, C_SNOW, 240, 6, 0.7);
        shake = Math.max(shake, 12);
        squashV += 9;
        sfx.crash();
        if (navigator.vibrate) navigator.vibrate(40);
        break;
      case G.EV_SNOWMAN:
        puff(e.x, e.y, 16, C_SNOW, 180, 5, 0.7);
        puff(e.x, e.y, 3, C_CARROT, 150, 4, 0.8);
        floatText('+' + e.v, e.x, e.y, false);
        squashV -= 3;
        sfx.snowman(state.combo);
        break;
      case G.EV_DRIFT:
        puff(state.x, state.dist + state.r * 0.5, 10, C_SNOW, 110, 5, 0.5);
        squashV -= 2;
        sfx.drift();
        break;
      case G.EV_SLUSH:
        puff(state.x, state.dist + state.r * 0.5, 10, C_SLUSH, 130, 4, 0.5);
        sfx.slush();
        break;
      case G.EV_OVER:
        puff(state.x, state.dist, 40, C_SNOW, 300, 7, 1.1);
        puff(state.x, state.dist, 14, C_SLUSH, 200, 5, 1);
        shake = 16;
        sfx.over();
        gameOver();
        break;
    }
  }
  state.eventCount = 0;
}

function update(dt) {
  if (!input.hasTarget) input.axis = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  G.step(state, dt, input);
  handleEvents();
  // tracks
  tx[tHead] = state.x; ty[tHead] = state.dist; tr[tHead] = state.r;
  tHead = (tHead + 1) % NT; if (tCount < NT) tCount++;
  // spray while on a drift or slush
  if (mode === 'play' && (state.onDrift || state.onSlush) && Math.random() < 0.6) {
    puff(state.x + (Math.random() - 0.5) * state.r, state.dist + state.r * 0.6, 1, state.onSlush ? C_SLUSH : C_SNOW, 80, 4, 0.4);
  }
}

function updateFx(dt) {
  for (let i = 0; i < NP; i++) {
    if (plife[i] <= 0) continue;
    plife[i] -= dt;
    px[i] += pvx[i] * dt; py[i] += pvy[i] * dt;
    pvx[i] *= 0.94; pvy[i] *= 0.94;
  }
  for (let i = 0; i < NF; i++) { const f = floaters[i]; if (f.life > 0) { f.life -= dt * 0.9; f.y -= 40 * dt; } }
  shake *= Math.pow(0.0015, dt); if (shake < 0.2) shake = 0;
  // squash spring
  squashV += (-squash * 180 - squashV * 14) * dt;
  squash += squashV * dt;
  if (flash > 0) flash -= dt;
}

// ---------- drawing ----------
function hash(n) { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); }

function drawTree(o, camY) {
  const x = o.x, y = o.y - camY, s = o.s;
  ctx.fillStyle = P.shadow; ctx.globalAlpha = 0.25;
  ctx.beginPath(); ctx.ellipse(x + s * 0.3, y + s * 0.55, s * 0.9, s * 0.35, 0, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = P.trunk; ctx.fillRect(x - s * 0.12, y, s * 0.24, s * 0.5);
  for (let t = 0; t < 3; t++) {
    const w = s * (1 - t * 0.22), top = y - s * (0.2 + t * 0.55);
    ctx.fillStyle = t % 2 ? P.pineDark : P.pine;
    ctx.beginPath(); ctx.moveTo(x, top - s * 0.8); ctx.lineTo(x + w, top + s * 0.2); ctx.lineTo(x - w, top + s * 0.2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = P.cap;
    ctx.beginPath(); ctx.moveTo(x, top - s * 0.8); ctx.lineTo(x + w * 0.4, top - s * 0.35); ctx.lineTo(x - w * 0.4, top - s * 0.35); ctx.closePath(); ctx.fill();
  }
}
function drawRock(o, camY) {
  const x = o.x, y = o.y - camY, s = o.s, v = o.v;
  ctx.fillStyle = P.shadow; ctx.globalAlpha = 0.25;
  ctx.beginPath(); ctx.ellipse(x + s * 0.25, y + s * 0.45, s * 1.05, s * 0.45, 0, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = P.rock;
  ctx.beginPath();
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + v;
    const rr = s * (0.85 + hash(v * 10 + i) * 0.3);
    const xx = x + Math.cos(a) * rr, yy = y + Math.sin(a) * rr * 0.75;
    if (i === 0) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy);
  }
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = P.rockLight;
  ctx.beginPath(); ctx.ellipse(x - s * 0.25, y - s * 0.25, s * 0.45, s * 0.25, -0.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = P.cap;
  ctx.beginPath(); ctx.ellipse(x - s * 0.1, y - s * 0.55, s * 0.55, s * 0.18, 0, 0, Math.PI * 2); ctx.fill();
}
function drawCabin(o, camY) {
  const x = o.x, y = o.y - camY, s = o.s;
  ctx.fillStyle = P.shadow; ctx.globalAlpha = 0.25;
  ctx.fillRect(x - s * 0.8, y + s * 0.4, s * 2, s * 0.4);
  ctx.globalAlpha = 1;
  ctx.fillStyle = P.wood; ctx.fillRect(x - s, y - s * 0.4, s * 2, s * 0.95);
  ctx.fillStyle = P.woodDark;
  for (let i = 0; i < 4; i++) ctx.fillRect(x - s, y - s * 0.2 + i * s * 0.2, s * 2, s * 0.04);
  ctx.fillStyle = P.window; ctx.fillRect(x - s * 0.6, y - s * 0.1, s * 0.4, s * 0.32); ctx.fillRect(x + s * 0.2, y - s * 0.1, s * 0.4, s * 0.32);
  ctx.fillStyle = P.roof;
  ctx.beginPath(); ctx.moveTo(x - s * 1.2, y - s * 0.3); ctx.lineTo(x, y - s * 1.15); ctx.lineTo(x + s * 1.2, y - s * 0.3); ctx.closePath(); ctx.fill();
  ctx.fillStyle = P.woodDark; ctx.fillRect(x + s * 0.45, y - s * 1.05, s * 0.22, s * 0.45);
}
function drawSnowman(o, camY, t) {
  const x = o.x, y = o.y - camY, s = o.s;
  const bob = Math.sin(t * 6 + o.v * 10) * 1.2;
  ctx.fillStyle = P.shadow; ctx.globalAlpha = 0.25;
  ctx.beginPath(); ctx.ellipse(x + 3, y + s * 0.8, s, s * 0.35, 0, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = P.ball; ctx.strokeStyle = P.ballShade; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.arc(x, y + s * 0.2, s * 0.75, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y - s * 0.75 + bob, s * 0.52, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = P.scarf; ctx.fillRect(x - s * 0.5, y - s * 0.35 + bob * 0.5, s, s * 0.18);
  ctx.fillStyle = P.coal;
  ctx.fillRect(x - s * 0.25, y - s * 0.9 + bob, 2, 2); ctx.fillRect(x + s * 0.1, y - s * 0.9 + bob, 2, 2);
  ctx.fillStyle = P.carrot;
  ctx.beginPath(); ctx.moveTo(x, y - s * 0.72 + bob); ctx.lineTo(x + s * 0.55, y - s * 0.65 + bob); ctx.lineTo(x, y - s * 0.6 + bob); ctx.closePath(); ctx.fill();
}
function drawDrift(o, camY, t) {
  const x = o.x, y = o.y - camY, s = o.s;
  ctx.fillStyle = P.driftEdge;
  ctx.beginPath(); ctx.ellipse(x + 2, y + 3, s, s * 0.62, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = P.drift;
  ctx.beginPath(); ctx.ellipse(x, y, s * 0.96, s * 0.58, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(x - s * 0.3, y - s * 0.15, s * 0.5, s * 0.38, 0, 0, Math.PI * 2); ctx.fill();
  // sparkles
  ctx.fillStyle = P.window;
  for (let i = 0; i < 3; i++) {
    const a = Math.sin(t * 4 + i * 2.1 + o.v * 7);
    if (a < 0.6) continue;
    const sx = x + (hash(o.v * 31 + i) - 0.5) * s * 1.4, sy = y + (hash(o.v * 17 + i) - 0.5) * s * 0.8;
    const r = (a - 0.6) * 5;
    ctx.fillRect(sx - r, sy - 0.6, r * 2, 1.2); ctx.fillRect(sx - 0.6, sy - r, 1.2, r * 2);
  }
}
function drawSlush(o, camY) {
  const x = o.x, y = o.y - camY, s = o.s, v = o.v;
  ctx.fillStyle = P.slushDark;
  ctx.beginPath(); ctx.ellipse(x, y, s, s * 0.6, v, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = P.slush;
  ctx.beginPath(); ctx.ellipse(x - s * 0.1, y - s * 0.08, s * 0.85, s * 0.48, v, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(x + s * 0.55, y + s * 0.2, s * 0.4, s * 0.3, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = P.snow; ctx.globalAlpha = 0.5; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.ellipse(x - s * 0.25, y - s * 0.2, s * 0.3, s * 0.1, 0, Math.PI, Math.PI * 1.8); ctx.stroke();
  ctx.globalAlpha = 1;
}

function drawSides(camY) {
  // forest edges outside the slope
  const step = 46;
  const first = Math.floor(camY / step) - 1, last = Math.ceil((camY + viewH) / step) + 1;
  const extra = ox / scale + 40;
  for (let i = first; i <= last; i++) {
    for (let side = 0; side < 2; side++) {
      for (let col = 0; col < 3; col++) {
        const off = 16 + col * 34 + hash(i * 3 + col + side * 99) * 14;
        if (off > extra) continue;
        const x = side ? G.WORLD_W + off : -off;
        const y = i * step + hash(i * 7 + col + side) * 30 - camY;
        const s = 13 + hash(i + col * 13 + side * 5) * 7;
        ctx.fillStyle = (i + col) % 2 ? P.pineDark : P.pine;
        ctx.beginPath(); ctx.moveTo(x, y - s * 1.6); ctx.lineTo(x + s, y + s * 0.4); ctx.lineTo(x - s, y + s * 0.4); ctx.closePath(); ctx.fill();
        ctx.fillStyle = P.cap;
        ctx.beginPath(); ctx.moveTo(x, y - s * 1.6); ctx.lineTo(x + s * 0.4, y - s * 0.8); ctx.lineTo(x - s * 0.4, y - s * 0.8); ctx.closePath(); ctx.fill();
      }
    }
  }
}

function render(t) {
  const camY = state.dist - viewH * 0.3;
  const sx = shake ? (Math.random() - 0.5) * shake : 0, sy = shake ? (Math.random() - 0.5) * shake : 0;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = P.side; ctx.fillRect(0, 0, cw, ch);
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * (ox + sx), dpr * sy);

  // slope
  ctx.fillStyle = P.snow; ctx.fillRect(0, -20, G.WORLD_W, viewH + 40);
  ctx.strokeStyle = P.streak; ctx.lineWidth = 2;
  const sStep = 70;
  for (let i = Math.floor(camY / sStep) - 1, e = Math.ceil((camY + viewH) / sStep); i <= e; i++) {
    const x = hash(i) * G.WORLD_W, y = i * sStep - camY, len = 30 + hash(i + 0.5) * 60;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 10, y + len * 0.5, x, y + len); ctx.stroke();
  }
  drawSides(camY);

  // tracks behind the ball
  ctx.strokeStyle = P.track; ctx.lineCap = 'round'; ctx.globalAlpha = 0.55;
  for (let i = 1; i < tCount; i++) {
    const a = (tHead - i + NT) % NT, b = (tHead - i - 1 + NT) % NT;
    ctx.lineWidth = tr[a] * 1.5;
    ctx.beginPath(); ctx.moveTo(tx[a], ty[a] - camY); ctx.lineTo(tx[b], ty[b] - camY); ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // flat things first, then upright things
  const objs = state.objs;
  const yMin = camY - 80, yMax = camY + viewH + 80;
  for (let i = 0; i < objs.length; i++) {
    const o = objs[i];
    if (!o.active || o.y < yMin || o.y > yMax) continue;
    if (o.kind === G.K_DRIFT) drawDrift(o, camY, t);
    else if (o.kind === G.K_SLUSH) drawSlush(o, camY);
  }
  const pulse = 0.5 + 0.5 * Math.sin(t * 8);
  for (let i = 0; i < objs.length; i++) {
    const o = objs[i];
    if (!o.active || o.y < yMin || o.y > yMax) continue;
    const k = o.kind;
    if (k === G.K_TREE) drawTree(o, camY);
    else if (k === G.K_ROCK) drawRock(o, camY);
    else if (k === G.K_CABIN) drawCabin(o, camY);
    else if (k === G.K_SNOWMAN) drawSnowman(o, camY, t);
    else continue;
    // smashable hint ring
    if (G.SOLID[k] && !o.hit && G.canSmash(state.r, o.s) && mode === 'play') {
      ctx.strokeStyle = P.window; ctx.lineWidth = 2; ctx.globalAlpha = 0.35 + pulse * 0.45;
      ctx.beginPath(); ctx.arc(o.x, o.y - camY - o.s * 0.3, o.s * 1.25 + pulse * 2, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  // ball
  if (!(mode === 'over' && state.over)) drawBall(state.x, state.dist - camY, state.r);
  else drawPuddle(state.x, state.dist - camY);

  // particles
  for (let i = 0; i < NP; i++) {
    if (plife[i] <= 0) continue;
    const a = plife[i] / pmax[i];
    ctx.globalAlpha = a; ctx.fillStyle = pColors[pcol[i]];
    const s = psize[i] * (0.4 + a * 0.6);
    ctx.fillRect(px[i] - s / 2, py[i] - camY - s / 2, s, s);
  }
  ctx.globalAlpha = 1;

  // floating text
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  for (let i = 0; i < NF; i++) {
    const f = floaters[i];
    if (f.life <= 0) continue;
    ctx.globalAlpha = Math.min(1, f.life * 2);
    ctx.font = f.big ? '900 26px system-ui, sans-serif' : '800 18px system-ui, sans-serif';
    ctx.lineWidth = 4; ctx.strokeStyle = P.textOutline; ctx.strokeText(f.text, f.x, f.y - camY - 20);
    ctx.fillStyle = P.text; ctx.fillText(f.text, f.x, f.y - camY - 20);
  }
  ctx.globalAlpha = 1;

  // white flash on big smashes
  if (flash > 0) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = Math.min(0.35, flash); ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, cw, ch); ctx.globalAlpha = 1;
  }
  // warm vignette as the ball nears melting
  const danger = 1 - (state.r - G.MIN_R) / 5;
  if (mode === 'play' && danger > 0) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = Math.min(0.5, danger * 0.5) * (0.6 + 0.4 * Math.sin(t * 10));
    ctx.strokeStyle = '#e8743b'; ctx.lineWidth = 24; ctx.strokeRect(0, 0, cw, ch);
    ctx.globalAlpha = 1;
  }
}

const SPECK_X = [-0.35, 0.3, 0.05, -0.15, 0.45];
function drawBall(x, y, r) {
  ctx.fillStyle = P.shadow; ctx.globalAlpha = 0.3;
  ctx.beginPath(); ctx.ellipse(x + r * 0.25, y + r * 0.75, r * 1.05, r * 0.4, 0, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
  const sq = Math.max(-0.35, Math.min(0.35, squash * 0.02));
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1 + sq, 1 - sq);
  if (state.invuln > 0 && Math.floor(state.invuln * 20) % 2 === 0) ctx.globalAlpha = 0.6;
  ctx.fillStyle = P.ballShade;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = P.ball;
  ctx.beginPath(); ctx.arc(-r * 0.12, -r * 0.12, r * 0.86, 0, Math.PI * 2); ctx.fill();
  // rolling specks: features travel down the ball as it rolls
  const roll = state.dist / r;
  ctx.fillStyle = P.speck;
  for (let i = 0; i < SPECK_X.length; i++) {
    const ph = roll + i * 1.2566;
    const c = Math.cos(ph);
    if (c < 0.1) continue;
    const sxp = SPECK_X[i] * r * Math.sqrt(c), syp = Math.sin(ph) * r * 0.75;
    const sr = Math.max(1, r * 0.09 * c);
    ctx.beginPath(); ctx.arc(sxp, syp, sr, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}
function drawPuddle(x, y) {
  ctx.fillStyle = P.slush; ctx.globalAlpha = 0.8;
  ctx.beginPath(); ctx.ellipse(x, y, 20, 9, 0, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
}

// ---------- loop ----------
let last = performance.now();
let titleT = 0;
function frame(now) {
  let dt = (now - last) / 1000; last = now;
  if (dt > 0.05) dt = 0.05;
  if (dt < 0) dt = 0;
  const t = now / 1000;
  if (mode === 'play') {
    update(dt);
    updateHud();
  } else if (mode === 'title') {
    // attract mode: a gentle demo roll behind the title card
    titleT += dt;
    input.hasTarget = true; input.targetX = G.WORLD_W / 2 + Math.sin(titleT * 0.8) * 120;
    G.step(state, dt * 0.6, input);
    state.r = 22; state.time = 0; state.over = false; state.eventCount = 0;
    tx[tHead] = state.x; ty[tHead] = state.dist; tr[tHead] = state.r; tHead = (tHead + 1) % NT; if (tCount < NT) tCount++;
  }
  if (mode !== 'pause') updateFx(dt);
  render(t);
  requestAnimationFrame(frame);
}
showPanel('title');
requestAnimationFrame(frame);
