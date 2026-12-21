import * as L from './logic.js';
import { sfx, unlock, isMuted, setMuted } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const $ = (id) => document.getElementById(id);
const ui = {
  title: $('title'), pause: $('pause'), over: $('over'),
  play: $('btn-play'), resume: $('btn-resume'), restart: $('btn-restart'), again: $('btn-again'),
  pauseBtn: $('btn-pause'), muteBtn: $('btn-mute'),
  best: $('title-best'), finalScore: $('final-score'), finalWave: $('final-wave'), finalChain: $('final-chain'), finalBest: $('final-best'),
};

const BEST_KEY = 'petal-barrage-best';
function loadBest() { try { return JSON.parse(localStorage.getItem(BEST_KEY)) || { score: 0, wave: 0 }; } catch { return { score: 0, wave: 0 }; } }
let best = loadBest();

let mode = 'title';
let game = L.createGame((Math.random() * 1e9) | 0);
let dpr = 1, cw = 0, ch = 0, scale = 1, ox = 0, oy = 0;
let bg = null;
let shake = 0, flash = 0, banner = 0, bannerText = '', bannerSub = '';
const bedAnim = new Float32Array(L.BED_X.length);
const bedSeed = L.BED_X.map((_, i) => i * 1.7);
const cursor = { x: L.W / 2, y: L.H / 2, show: false };
const keys = { left: false, right: false, up: false, down: false };
let displayScore = 0;

// ---------- particles (struct of arrays, fixed pool) ----------
const PMAX = 500;
const P = { x: new Float32Array(PMAX), y: new Float32Array(PMAX), vx: new Float32Array(PMAX), vy: new Float32Array(PMAX),
  life: new Float32Array(PMAX), max: new Float32Array(PMAX), size: new Float32Array(PMAX), hue: new Float32Array(PMAX), rot: new Float32Array(PMAX), kind: new Uint8Array(PMAX) };
let pNext = 0;
function particle(x, y, vx, vy, life, size, hue, kind) {
  const i = pNext; pNext = (pNext + 1) % PMAX;
  P.x[i] = x; P.y[i] = y; P.vx[i] = vx; P.vy[i] = vy; P.life[i] = life; P.max[i] = life; P.size[i] = size; P.hue[i] = hue; P.rot[i] = Math.random() * 6.28; P.kind[i] = kind;
}
function burst(x, y, n, speed, hue, kind, size = 4) {
  for (let k = 0; k < n; k++) {
    const a = Math.random() * 6.283, s = speed * (0.3 + Math.random() * 0.7);
    particle(x, y, Math.cos(a) * s, Math.sin(a) * s - speed * 0.2, 0.5 + Math.random() * 0.6, size * (0.6 + Math.random() * 0.8), hue + (Math.random() - 0.5) * 30, kind);
  }
}

// ---------- floating text (fixed pool) ----------
const TMAX = 32;
const T = { x: new Float32Array(TMAX), y: new Float32Array(TMAX), life: new Float32Array(TMAX), text: new Array(TMAX).fill(''), hue: new Float32Array(TMAX) };
let tNext = 0;
const textCache = new Map();
function numText(prefix, n) { const k = prefix + n; let s = textCache.get(k); if (!s) { s = k; if (textCache.size < 400) textCache.set(k, s); } return s; }
function floatText(x, y, text, hue) { const i = tNext; tNext = (tNext + 1) % TMAX; T.x[i] = x; T.y[i] = y; T.life[i] = 1; T.text[i] = text; T.hue[i] = hue; }

// ---------- layout ----------
function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  cw = window.innerWidth; ch = window.innerHeight;
  canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
  canvas.style.width = cw + 'px'; canvas.style.height = ch + 'px';
  scale = Math.min(cw / L.W, ch / L.H);
  ox = (cw - L.W * scale) / 2; oy = (ch - L.H * scale) / 2;
  buildBackground();
}

function buildBackground() {
  bg = document.createElement('canvas');
  bg.width = canvas.width; bg.height = canvas.height;
  const b = bg.getContext('2d');
  const gr = b.createLinearGradient(0, 0, 0, bg.height);
  gr.addColorStop(0, '#120a2a'); gr.addColorStop(0.55, '#3a1d52'); gr.addColorStop(0.85, '#7a3a5e'); gr.addColorStop(1, '#2a1630');
  b.fillStyle = gr; b.fillRect(0, 0, bg.width, bg.height);
  const rng = L.mulberry32(42);
  for (let i = 0; i < 140; i++) {
    const x = rng() * bg.width, y = rng() * bg.height * 0.7, r = (rng() * 1.3 + 0.3) * dpr;
    b.globalAlpha = 0.3 + rng() * 0.6; b.fillStyle = '#fff3e8';
    b.beginPath(); b.arc(x, y, r, 0, 6.283); b.fill();
  }
  b.globalAlpha = 1;
  // moon
  b.save(); b.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * ox, dpr * oy);
  const mg = b.createRadialGradient(470, 150, 10, 470, 150, 120);
  mg.addColorStop(0, 'rgba(255,220,200,0.35)'); mg.addColorStop(1, 'rgba(255,220,200,0)');
  b.fillStyle = mg; b.fillRect(330, 10, 280, 280);
  b.fillStyle = '#ffe6d6'; b.beginPath(); b.arc(470, 150, 34, 0, 6.283); b.fill();
  b.restore();
  // hills, extended across the full width
  b.save(); b.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * ox, dpr * oy);
  const left = -ox / scale - 10, right = L.W + ox / scale + 10, bottom = L.H + oy / scale + 10;
  b.fillStyle = '#2b1a3d';
  b.beginPath(); b.moveTo(left, 640);
  for (let x = left; x <= right; x += 20) b.lineTo(x, 640 - 40 * Math.sin(x * 0.012) - 20 * Math.sin(x * 0.031 + 1));
  b.lineTo(right, bottom); b.lineTo(left, bottom); b.fill();
  b.fillStyle = '#1d1229';
  b.beginPath(); b.moveTo(left, L.GROUND);
  for (let x = left; x <= right; x += 15) b.lineTo(x, L.GROUND - 6 * Math.sin(x * 0.05));
  b.lineTo(right, bottom); b.lineTo(left, bottom); b.fill();
  b.restore();
}

// ---------- state changes ----------
function show(el, on) { el.hidden = !on; }
function startGame() {
  unlock(); sfx.start();
  game = L.createGame((Math.random() * 1e9) | 0);
  displayScore = 0; shake = 0; flash = 0; banner = 0;
  bedAnim.fill(0);
  mode = 'play';
  show(ui.title, false); show(ui.over, false); show(ui.pause, false);
  ui.pauseBtn.hidden = false;
  canvas.focus();
}
function pauseGame() {
  if (mode !== 'play') return;
  mode = 'paused'; show(ui.pause, true); ui.resume.focus();
}
function resumeGame() {
  if (mode !== 'paused') return;
  mode = 'play'; show(ui.pause, false); last = performance.now(); canvas.focus();
}
function gameOver() {
  mode = 'over';
  const newBest = game.score > best.score;
  if (newBest) best = { score: game.score, wave: game.wave };
  else if (game.wave > best.wave) best.wave = game.wave;
  try { localStorage.setItem(BEST_KEY, JSON.stringify(best)); } catch { /* ignore */ }
  ui.finalScore.textContent = game.score;
  ui.finalWave.textContent = game.wave;
  ui.finalChain.textContent = game.bestChain;
  ui.finalBest.textContent = newBest ? 'New best!' : 'Best: ' + best.score;
  ui.pauseBtn.hidden = true;
  setTimeout(() => { if (mode === 'over') { show(ui.over, true); ui.again.focus(); } }, 900);
}
function refreshTitleBest() {
  ui.best.textContent = best.score > 0 ? `Best: ${best.score} · reached wave ${best.wave}` : '';
}
function refreshMute() {
  const m = isMuted();
  ui.muteBtn.textContent = m ? '🔇' : '🔊';
  ui.muteBtn.setAttribute('aria-pressed', String(m));
  ui.muteBtn.setAttribute('aria-label', m ? 'Unmute sound' : 'Mute sound');
}

// ---------- input ----------
function toWorld(cx, cy, out) { out.x = (cx - ox) / scale; out.y = (cy - oy) / scale; }
const tmp = { x: 0, y: 0 };
canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  unlock();
  if (mode !== 'play') return;
  toWorld(e.clientX, e.clientY, tmp);
  cursor.show = false;
  L.plant(game, tmp.x, tmp.y);
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('keydown', (e) => {
  const k = e.key;
  if (k === 'm' || k === 'M') { setMuted(!isMuted()); refreshMute(); return; }
  if (mode === 'title' && (k === 'Enter' || k === ' ') && document.activeElement !== ui.play) { e.preventDefault(); startGame(); return; }
  if (k === 'r' || k === 'R') { if (mode !== 'title') startGame(); return; }
  if (k === 'p' || k === 'P' || k === 'Escape') { if (mode === 'play') pauseGame(); else if (mode === 'paused') resumeGame(); return; }
  if (mode !== 'play') return;
  let used = true;
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') keys.left = true;
  else if (k === 'ArrowRight' || k === 'd' || k === 'D') keys.right = true;
  else if (k === 'ArrowUp' || k === 'w' || k === 'W') keys.up = true;
  else if (k === 'ArrowDown' || k === 's' || k === 'S') keys.down = true;
  else if (k === ' ' || k === 'Enter') { if (!e.repeat) L.plant(game, cursor.x, cursor.y); }
  else used = false;
  if (used) { e.preventDefault(); cursor.show = true; }
});
window.addEventListener('keyup', (e) => {
  const k = e.key;
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') keys.left = false;
  else if (k === 'ArrowRight' || k === 'd' || k === 'D') keys.right = false;
  else if (k === 'ArrowUp' || k === 'w' || k === 'W') keys.up = false;
  else if (k === 'ArrowDown' || k === 's' || k === 'S') keys.down = false;
});

ui.play.addEventListener('click', startGame);
ui.again.addEventListener('click', startGame);
ui.restart.addEventListener('click', startGame);
ui.resume.addEventListener('click', resumeGame);
ui.pauseBtn.addEventListener('click', () => (mode === 'play' ? pauseGame() : resumeGame()));
ui.muteBtn.addEventListener('click', () => { unlock(); setMuted(!isMuted()); refreshMute(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) pauseGame(); });
window.addEventListener('blur', () => pauseGame());
window.addEventListener('resize', resize);

// ---------- events from logic ----------
function handleEvents() {
  const e = game.events;
  for (let i = 0; i < e.n; i++) {
    const x = e.x[i], y = e.y[i], v = e.v[i];
    switch (e.type[i]) {
      case L.EV_PLANT: sfx.plant(); burst(x, y, 10, 160, 330, 1, 5); break;
      case L.EV_POP: {
        sfx.pop(v); burst(x, y, 8 + Math.min(10, v * 2), 180 + v * 20, 330 + v * 14, 1, 4); burst(x, y, 6, 90, 270, 0, 3);
        floatText(x, y - 10, numText('+', L.popScore(v - 1)), 330 + v * 14);
        if (v >= 3) { floatText(x, y - 32, numText('chain ×', v), 45); }
        shake = Math.max(shake, 1.5 + v * 0.6);
        break;
      }
      case L.EV_HIT_BED: sfx.hit(); bedAnim[v] = 1; shake = 12; flash = 0.35; burst(x, y - 30, 22, 220, 20, 1, 5); break;
      case L.EV_WITHER: sfx.wither(); burst(x, y - 30, 16, 120, 30, 0, 4); break;
      case L.EV_GROUND: sfx.ground(); burst(x, y, 6, 70, 280, 0, 3); break;
      case L.EV_SPLIT: sfx.split(); burst(x, y, 12, 140, 25, 0, 3); break;
      case L.EV_NECTAR: sfx.nectar(); burst(x, y, 30, 240, 48, 1, 5); floatText(x, y - 14, 'sap refilled +50', 48); break;
      case L.EV_NOSAP: sfx.nosap(); floatText(x, y, 'no sap', 0); break;
      case L.EV_WAVE_START: sfx.wave(); banner = 1.6; bannerText = numText('Wave ', v); bannerSub = v === 1 ? 'Tap to bloom!' : (L.waveConfig(v).splitChance > 0 && v === 3 ? 'Watch out: splitters!' : (v === 2 ? 'Golden moths refill your sap' : '')); break;
      case L.EV_WAVE_CLEAR: banner = 1.6; bannerText = 'Wave cleared'; bannerSub = numText('Garden bonus +', v); break;
      case L.EV_HEAL: sfx.heal(); burst(x, y - 30, 14, 100, 120, 1, 4); bedAnim[v] = 0.6; break;
      case L.EV_GAMEOVER: sfx.over(); shake = 18; gameOver(); break;
    }
  }
  L.clearEvents(game);
}

// ---------- drawing ----------
function petal(x, y, len, wid, ang) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
  ctx.beginPath(); ctx.ellipse(len * 0.5, 0, len * 0.5, wid, 0, 0, 6.283); ctx.fill();
  ctx.restore();
}

function drawBed(i, t) {
  const hp = game.beds[i], x = L.BED_X[i], gy = L.GROUND;
  const a = bedAnim[i];
  const sway = Math.sin(t * 1.6 + bedSeed[i]) * 0.06 + (a > 0 ? Math.sin(a * 30) * a * 0.3 : 0);
  const squash = 1 - a * 0.25;
  ctx.save(); ctx.translate(x, gy); ctx.rotate(sway); ctx.scale(1 + a * 0.2, squash);
  const wither = hp === 0;
  // soil mound
  ctx.fillStyle = '#3b2340'; ctx.beginPath(); ctx.ellipse(0, 4, 30, 9, 0, 0, 6.283); ctx.fill();
  // stem
  const stemH = wither ? 30 : 44 + hp * 6;
  ctx.strokeStyle = wither ? '#6b5a4a' : '#5fbf8a'; ctx.lineWidth = 4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, 0);
  if (wither) ctx.quadraticCurveTo(4, -stemH, 16, -stemH + 8); else ctx.quadraticCurveTo(-6, -stemH * 0.5, 0, -stemH);
  ctx.stroke();
  // leaves
  ctx.fillStyle = wither ? '#6b5a4a' : '#4aa877';
  petal(0, -14, 18, 5, -2.6); petal(0, -20, 16, 4.5, -0.5);
  // head
  if (wither) {
    ctx.fillStyle = '#5a4637'; ctx.beginPath(); ctx.arc(16, -stemH + 10, 6, 0, 6.283); ctx.fill();
  } else {
    const hy = -stemH, n = hp === 3 ? 7 : hp === 2 ? 5 : 3, len = hp === 1 ? 12 : 16 + hp * 2;
    ctx.fillStyle = hp === 3 ? '#ff8fb8' : hp === 2 ? '#ffa98f' : '#ffc76b';
    for (let k = 0; k < n; k++) petal(0, hy, len, 6, -1.571 + (k - (n - 1) / 2) * (hp === 1 ? 0.5 : 6.283 / n) + t * 0.15 * (hp === 1 ? 0 : 1));
    ctx.fillStyle = '#ffe27a'; ctx.beginPath(); ctx.arc(0, hy, 6, 0, 6.283); ctx.fill();
  }
  ctx.restore();
}

function drawBloom(b, t) {
  if (!b.active || b.r < 1) return;
  const r = b.r, hue = (330 + b.chain * 14) % 360;
  const life = b.age / L.BLOOM_LIFE;
  ctx.globalAlpha = 0.22 * (1 - life * 0.6);
  ctx.fillStyle = `hsl(${hue},90%,70%)`;
  ctx.beginPath(); ctx.arc(b.x, b.y, r, 0, 6.283); ctx.fill();
  ctx.globalAlpha = 0.75 * (1 - life * 0.5);
  const n = 8, rot = b.seed + t * 0.9;
  ctx.fillStyle = `hsl(${hue},95%,${72 + b.chain * 2}%)`;
  for (let k = 0; k < n; k++) petal(b.x, b.y, r, r * 0.2, rot + k * 0.785);
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#fff2c4'; ctx.beginPath(); ctx.arc(b.x, b.y, Math.max(2, r * 0.14), 0, 6.283); ctx.fill();
  ctx.strokeStyle = `hsla(${hue},100%,85%,${0.6 * (1 - life)})`; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(b.x, b.y, r, 0, 6.283); ctx.stroke();
}

function drawSpore(s, t) {
  if (!s.active) return;
  if (s.kind === L.KIND_MOTH) {
    const flap = Math.abs(Math.sin(s.t * 14));
    const dir = s.vx > 0 ? 1 : -1;
    ctx.save(); ctx.translate(s.x, s.y); ctx.scale(dir, 1);
    ctx.shadowColor = '#ffd36b'; ctx.shadowBlur = 18;
    ctx.fillStyle = '#ffd36b';
    ctx.beginPath(); ctx.ellipse(-4, -6 * flap - 2, 10, 7 * flap + 2, -0.4, 0, 6.283); ctx.fill();
    ctx.beginPath(); ctx.ellipse(-4, 6 * flap + 2, 8, 5 * flap + 2, 0.4, 0, 6.283); ctx.fill();
    ctx.fillStyle = '#fff0c0'; ctx.beginPath(); ctx.ellipse(2, 0, 7, 3, 0, 0, 6.283); ctx.fill();
    ctx.restore();
    return;
  }
  const split = s.kind === L.KIND_SPLITTER;
  const sp = Math.hypot(s.vx, s.vy) || 1;
  // trail
  ctx.strokeStyle = split ? 'rgba(255,140,80,0.35)' : 'rgba(170,120,255,0.35)';
  ctx.lineWidth = split ? 6 : 4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - s.vx / sp * 34, s.y - s.vy / sp * 34); ctx.stroke();
  const r = split ? 12 : L.SPORE_R + 2;
  ctx.fillStyle = split ? '#ff7a4a' : '#9b6bff';
  ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.t * (split ? 2 : 4));
  ctx.beginPath();
  const spikes = split ? 6 : 5;
  for (let k = 0; k < spikes * 2; k++) {
    const a = k * Math.PI / spikes, rr = k % 2 ? r * 0.55 : r * 1.25;
    if (k === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = split ? '#3a0f08' : '#22103f';
  ctx.beginPath(); ctx.arc(0, 0, r * 0.45, 0, 6.283); ctx.fill();
  ctx.restore();
}

function drawHud(t) {
  const sapY = L.GROUND + 34;
  // sap pips
  ctx.font = '600 13px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(255,236,220,0.75)'; ctx.fillText('SAP', 120, sapY);
  for (let i = 0; i < L.MAX_SAP; i++) {
    const x = 170 + i * 30, full = game.sap >= i + 1, part = !full && game.sap > i ? game.sap - i : (!full && Math.floor(game.sap) === i ? game.sapTimer / L.SAP_REGEN : 0);
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.beginPath(); ctx.arc(x, sapY, 9, 0, 6.283); ctx.fill();
    if (full) { ctx.fillStyle = '#7ef0b0'; ctx.beginPath(); ctx.arc(x, sapY, 8, 0, 6.283); ctx.fill(); }
    else if (part > 0) { ctx.fillStyle = 'rgba(126,240,176,0.55)'; ctx.beginPath(); ctx.moveTo(x, sapY); ctx.arc(x, sapY, 8, -1.571, -1.571 + part * 6.283); ctx.fill(); }
  }
  // score + wave
  displayScore += (game.score - displayScore) * 0.2;
  if (Math.abs(game.score - displayScore) < 1) displayScore = game.score;
  ctx.fillStyle = '#fff1e6'; ctx.font = '800 30px system-ui, sans-serif'; ctx.textBaseline = 'top';
  ctx.fillText(numText('', Math.round(displayScore)), 18, 14);
  ctx.font = '600 13px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,236,220,0.7)';
  ctx.fillText(numText('BEST ', Math.max(best.score, game.score)), 20, 48);
  ctx.textAlign = 'right'; ctx.font = '700 16px system-ui, sans-serif'; ctx.fillStyle = '#ffd1e3';
  ctx.fillText(numText('WAVE ', Math.max(1, game.wave)), L.W - 70, 22);
  if (banner > 0) {
    const k = Math.min(1, banner / 0.3, (1.6 - banner) / 0.2 + 0.0001);
    ctx.globalAlpha = Math.max(0, Math.min(1, k));
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '800 46px system-ui, sans-serif'; ctx.fillStyle = '#fff1e6';
    ctx.fillText(bannerText, L.W / 2, 330 - (1 - ctx.globalAlpha) * 20);
    if (bannerSub) { ctx.font = '600 18px system-ui, sans-serif'; ctx.fillStyle = '#ffd1e3'; ctx.fillText(bannerSub, L.W / 2, 376); }
    ctx.globalAlpha = 1;
  }
}

function render(t, dt) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(bg, 0, 0);
  const sx = shake > 0 ? (Math.random() - 0.5) * shake : 0, sy = shake > 0 ? (Math.random() - 0.5) * shake : 0;
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * (ox + sx * scale), dpr * (oy + sy * scale));

  for (let i = 0; i < L.BED_X.length; i++) drawBed(i, t);
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < game.blooms.length; i++) drawBloom(game.blooms[i], t);
  ctx.globalCompositeOperation = 'source-over';
  for (let i = 0; i < game.spores.length; i++) drawSpore(game.spores[i], t);

  // particles
  for (let i = 0; i < PMAX; i++) {
    if (P.life[i] <= 0) continue;
    P.life[i] -= dt;
    P.vy[i] += 260 * dt; P.vx[i] *= 0.98;
    P.x[i] += P.vx[i] * dt; P.y[i] += P.vy[i] * dt; P.rot[i] += dt * 5;
    const k = P.life[i] / P.max[i];
    if (k <= 0) continue;
    ctx.globalAlpha = k;
    ctx.fillStyle = `hsl(${P.hue[i] | 0},90%,72%)`;
    if (P.kind[i] === 1) petal(P.x[i], P.y[i], P.size[i] * 2, P.size[i] * 0.6, P.rot[i]);
    else { ctx.beginPath(); ctx.arc(P.x[i], P.y[i], P.size[i] * k, 0, 6.283); ctx.fill(); }
  }
  ctx.globalAlpha = 1;

  // floating text
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '800 18px system-ui, sans-serif';
  for (let i = 0; i < TMAX; i++) {
    if (T.life[i] <= 0) continue;
    T.life[i] -= dt * 1.1; T.y[i] -= dt * 40;
    ctx.globalAlpha = Math.max(0, T.life[i]);
    ctx.fillStyle = `hsl(${T.hue[i] | 0},95%,80%)`;
    ctx.fillText(T.text[i], T.x[i], T.y[i]);
  }
  ctx.globalAlpha = 1;

  if (cursor.show && mode === 'play') {
    ctx.strokeStyle = 'rgba(255,240,230,0.85)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cursor.x, cursor.y, 14, 0, 6.283);
    ctx.moveTo(cursor.x - 22, cursor.y); ctx.lineTo(cursor.x - 8, cursor.y); ctx.moveTo(cursor.x + 8, cursor.y); ctx.lineTo(cursor.x + 22, cursor.y);
    ctx.moveTo(cursor.x, cursor.y - 22); ctx.lineTo(cursor.x, cursor.y - 8); ctx.moveTo(cursor.x, cursor.y + 8); ctx.lineTo(cursor.x, cursor.y + 22);
    ctx.stroke();
  }

  if (mode !== 'title') drawHud(t);

  if (flash > 0) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = flash * 0.5; ctx.fillStyle = '#ff5a6a'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.globalAlpha = 1;
  }
}

// ---------- loop ----------
let last = performance.now();
let demoTimer = 0;
function frame(now) {
  let dt = (now - last) / 1000; last = now;
  if (dt > 1 / 30) dt = 1 / 30;
  const t = now / 1000;
  if (mode === 'play' || mode === 'over') {
    if (mode === 'play') {
      const cs = 520 * dt;
      if (keys.left) cursor.x -= cs; if (keys.right) cursor.x += cs;
      if (keys.up) cursor.y -= cs; if (keys.down) cursor.y += cs;
      cursor.x = Math.max(0, Math.min(L.W, cursor.x)); cursor.y = Math.max(0, Math.min(L.GROUND - 8, cursor.y));
    }
    L.step(game, dt);
    handleEvents();
  } else if (mode === 'title') {
    // ambient demo blooms behind the title card
    demoTimer -= dt;
    if (demoTimer <= 0) { demoTimer = 0.9; burst(60 + Math.random() * 480, 150 + Math.random() * 450, 10, 120, 320 + Math.random() * 60, 1, 5); }
  }
  if (mode !== 'paused') {
    shake *= Math.pow(0.002, dt); if (shake < 0.2) shake = 0;
    flash = Math.max(0, flash - dt * 1.5);
    if (banner > 0) banner -= dt;
    for (let i = 0; i < bedAnim.length; i++) bedAnim[i] = Math.max(0, bedAnim[i] - dt * 1.8);
    render(t, dt);
  }
  requestAnimationFrame(frame);
}

resize();
refreshMute();
refreshTitleBest();
ui.play.focus();
requestAnimationFrame((n) => { last = n; requestAnimationFrame(frame); });
