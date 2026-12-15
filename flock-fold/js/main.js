import {
  W, H, SHEEP_R, DOG_R, WOLF_R, CFG,
  createGame, step, nextLevel,
} from './game.js';
import { sfx, unlock, isMuted, setMuted } from './audio.js';

const WOOL = ['#f4b942', '#4cb5ea', '#ef6f99', '#8ad16b'];
const WOOL_DARK = ['#b97f12', '#1f7fb0', '#b23a62', '#4f9a33'];
const BEST_KEY = 'flock-fold:best';

const $ = (id) => document.getElementById(id);
const canvas = $('c');
const g = canvas.getContext('2d');
const stage = $('stage');
const hud = { level: $('hLevel'), score: $('hScore'), best: $('hBest'), time: $('hTime'), bar: $('timeBar'), combo: $('hCombo') };
const screens = { title: $('title'), pause: $('pause'), cleared: $('cleared'), over: $('over') };
const live = $('live');

let best = 0;
try { best = parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0; } catch (e) { /* ignore */ }

let bestAtStart = 0;
let game = createGame(Date.now() & 0xffffffff);
let mode = 'title'; // title | play | pause | cleared | over
let dpr = 1, cw = 0, ch = 0, scale = 1, ox = 0, oy = 0;
let dark = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches;
let meadow = null;
let shake = 0;
let time = 0;

// ---------- input
const input = { kx: 0, ky: 0, hasTarget: false, tx: W / 2, ty: H / 2, bark: false };
const keys = new Set();
let barkQueued = false;
let pointerId = null;
let mouseFollow = false;

function updateKeys() {
  input.kx = (keys.has('ArrowRight') || keys.has('KeyD') ? 1 : 0) - (keys.has('ArrowLeft') || keys.has('KeyA') ? 1 : 0);
  input.ky = (keys.has('ArrowDown') || keys.has('KeyS') ? 1 : 0) - (keys.has('ArrowUp') || keys.has('KeyW') ? 1 : 0);
  if (input.kx || input.ky) { input.hasTarget = false; mouseFollow = false; }
}

addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLButtonElement && (e.code === 'Space' || e.code === 'Enter')) return;
  const c = e.code;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(c)) e.preventDefault();
  if (c === 'KeyM') { toggleMute(); return; }
  if (mode === 'title' || mode === 'over') {
    if (c === 'Enter' || c === 'Space') { e.preventDefault(); startGame(); }
    return;
  }
  if (mode === 'cleared') {
    if (c === 'Enter' || c === 'Space') { e.preventDefault(); continueLevel(); }
    return;
  }
  if (c === 'KeyP' || c === 'Escape') { togglePause(); return; }
  if (c === 'KeyR') { startGame(); return; }
  if (mode !== 'play') return;
  if (c === 'Space' || c === 'KeyX' || c === 'KeyJ') { barkQueued = true; return; }
  keys.add(c); updateKeys();
});
addEventListener('keyup', (e) => { keys.delete(e.code); updateKeys(); });
addEventListener('blur', () => { keys.clear(); updateKeys(); });

function toWorld(e) {
  const r = canvas.getBoundingClientRect();
  input.tx = ((e.clientX - r.left) * dpr - ox) / scale;
  input.ty = ((e.clientY - r.top) * dpr - oy) / scale;
}

let lastTap = 0;
canvas.addEventListener('pointerdown', (e) => {
  unlock();
  if (mode !== 'play') return;
  if (e.pointerType === 'mouse') {
    toWorld(e); mouseFollow = true; input.hasTarget = true;
    barkQueued = true; // click = bark
    return;
  }
  if (pointerId !== null) { barkQueued = true; return; } // second finger barks
  pointerId = e.pointerId;
  canvas.setPointerCapture(e.pointerId);
  const now = performance.now();
  if (now - lastTap < 280) barkQueued = true; // double-tap barks
  lastTap = now;
  toWorld(e); input.hasTarget = true;
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse') {
    if (mode === 'play' && !(input.kx || input.ky)) { toWorld(e); mouseFollow = true; input.hasTarget = true; }
    return;
  }
  if (e.pointerId === pointerId) toWorld(e);
});
function endPointer(e) {
  if (e.pointerId === pointerId) { pointerId = null; input.hasTarget = false; }
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { mouseFollow = false; input.hasTarget = false; } });

$('barkBtn').addEventListener('pointerdown', (e) => { e.preventDefault(); unlock(); if (mode === 'play') barkQueued = true; });
$('barkBtn').addEventListener('click', (e) => { if (e.detail === 0 && mode === 'play') barkQueued = true; });
$('pauseBtn').addEventListener('click', () => { sfx.click(); togglePause(); });
$('restartBtn').addEventListener('click', () => { sfx.click(); startGame(); });
$('muteBtn').addEventListener('click', toggleMute);
$('playBtn').addEventListener('click', startGame);
$('againBtn').addEventListener('click', startGame);
$('resumeBtn').addEventListener('click', togglePause);
$('pauseRestartBtn').addEventListener('click', startGame);
$('nextBtn').addEventListener('click', continueLevel);

document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'play') togglePause(); });

function toggleMute() {
  unlock();
  setMuted(!isMuted());
  syncMute();
}
function syncMute() {
  const m = isMuted();
  $('muteBtn').setAttribute('aria-pressed', String(m));
  $('muteBtn').setAttribute('aria-label', m ? 'Unmute sound' : 'Mute sound');
  $('waves').style.display = m ? 'none' : '';
  $('cross').style.display = m ? '' : 'none';
}

function show(name) {
  for (const k in screens) screens[k].hidden = k !== name;
  const el = screens[name];
  if (el) { const b = el.querySelector('button.primary'); if (b) setTimeout(() => b.focus(), 30); }
  else canvas.focus({ preventScroll: true });
}

function startGame() {
  unlock();
  game = createGame((Date.now() ^ (Math.random() * 1e9)) & 0xffffffff);
  bestAtStart = best;
  resetFx();
  mode = 'play';
  show(null);
  announceLevel();
  sfx.click();
  lastT = performance.now(); acc = 0;
}

function continueLevel() {
  nextLevel(game);
  resetFx();
  mode = 'play';
  show(null);
  announceLevel();
  lastT = performance.now(); acc = 0;
}

function togglePause() {
  if (mode === 'play') { mode = 'pause'; show('pause'); keys.clear(); updateKeys(); }
  else if (mode === 'pause') { mode = 'play'; show(null); lastT = performance.now(); acc = 0; }
}

let banner = { text: '', sub: '', t: 0 };
function announceLevel() {
  const n = game.spec.colors;
  banner.text = 'Day ' + game.level;
  banner.sub = game.spec.wolves ? 'Watch for the wolf!' : (n === 1 ? 'Fold every sheep' : n + ' colours to sort');
  banner.t = 2.2;
  live.textContent = `Day ${game.level}: ${game.sheep.length} sheep, ${n} pen${n > 1 ? 's' : ''}.`;
}

// ---------- effects (preallocated pools)
const PMAX = 320;
const px = new Float32Array(PMAX), py = new Float32Array(PMAX), pvx = new Float32Array(PMAX), pvy = new Float32Array(PMAX);
const plife = new Float32Array(PMAX), pmax = new Float32Array(PMAX), psize = new Float32Array(PMAX);
const pcol = new Array(PMAX).fill('#fff');
let pnext = 0;
function puff(x, y, color, count, speed, size) {
  for (let i = 0; i < count; i++) {
    const k = pnext; pnext = (pnext + 1) % PMAX;
    const a = Math.random() * Math.PI * 2, sp = speed * (0.3 + Math.random() * 0.7);
    px[k] = x; py[k] = y; pvx[k] = Math.cos(a) * sp; pvy[k] = Math.sin(a) * sp - speed * 0.2;
    pmax[k] = plife[k] = 0.4 + Math.random() * 0.5;
    psize[k] = size * (0.6 + Math.random() * 0.6);
    pcol[k] = color;
  }
}
const RMAX = 8;
const rx = new Float32Array(RMAX), ry = new Float32Array(RMAX), rlife = new Float32Array(RMAX), rrad = new Float32Array(RMAX);
const rcol = new Array(RMAX).fill('#fff');
let rnext = 0;
function ring(x, y, radius, color) {
  const k = rnext; rnext = (rnext + 1) % RMAX;
  rx[k] = x; ry[k] = y; rlife[k] = 1; rrad[k] = radius; rcol[k] = color;
}
const TMAX = 12;
const texts = Array.from({ length: TMAX }, () => ({ x: 0, y: 0, life: 0, text: '', color: '#fff' }));
let tnext = 0;
function floatText(x, y, text, color) {
  const t = texts[tnext]; tnext = (tnext + 1) % TMAX;
  t.x = x; t.y = y; t.life = 1; t.text = text; t.color = color;
}
function resetFx() {
  plife.fill(0); rlife.fill(0); for (const t of texts) t.life = 0; shake = 0;
}

function handleEvents() {
  const ev = game.events;
  for (let i = 0; i < ev.length; i++) {
    const e = ev[i];
    switch (e.type) {
      case 'bark':
        sfx.bark(); ring(e.x, e.y, CFG.barkR, dark ? '#ffe9b8' : '#fff7e0'); shake = Math.max(shake, 4); break;
      case 'baa':
        sfx.baa(0.85 + Math.random() * 0.4); break;
      case 'pen':
        sfx.pen(game.combo); puff(e.x, e.y, WOOL[e.color], 14, 140, 5); puff(e.x, e.y, '#ffffff', 8, 90, 4);
        floatText(e.x, e.y - 14, '+' + e.value + (game.combo > 1 ? '  x' + game.combo : ''), WOOL[e.color]);
        break;
      case 'reject':
        sfx.reject(); floatText(e.x, e.y - 14, 'wrong pen', '#ffffff'); puff(e.x, e.y, WOOL[e.value], 5, 60, 3); break;
      case 'wolf':
        sfx.wolf(); live.textContent = 'A wolf is coming!'; break;
      case 'wolfScared':
        sfx.scared(); puff(e.x, e.y, '#8a8f9c', 10, 120, 4); break;
      case 'lost':
        sfx.lost(); shake = Math.max(shake, 10); puff(e.x, e.y, '#ffffff', 22, 180, 5); puff(e.x, e.y, WOOL[e.color], 10, 140, 4);
        floatText(e.x, e.y - 16, '-' + e.value + 's', '#ff6b5a'); live.textContent = 'The wolf took a sheep. Minus ' + e.value + ' seconds.';
        break;
      case 'cleared': onCleared(e.value); break;
      case 'over': onOver(); break;
    }
  }
  ev.length = 0;
}

function onCleared(bonus) {
  sfx.cleared();
  for (const p of game.pens) puff(p.x + p.w / 2, p.y + p.h / 2, WOOL[p.color], 24, 200, 5);
  mode = 'cleared';
  $('clearedTitle').textContent = 'Day ' + game.level + ' folded!';
  $('clearedBonus').textContent = `Time bonus +${Math.max(0, Math.floor(game.timeLeft)) * 10}` + (game.lostLevel === 0 ? ' · Nobody lost +250' : '');
  $('clearedScore').textContent = game.score.toLocaleString();
  saveBest();
  setTimeout(() => { if (mode === 'cleared') show('cleared'); }, 650);
}

function onOver() {
  sfx.over();
  shake = 8;
  mode = 'over';
  const isBest = game.score > bestAtStart;
  saveBest();
  $('overScore').textContent = game.score.toLocaleString();
  $('overDetail').textContent = `Reached day ${game.level} · ${game.totalPenned} sheep folded`;
  $('overBest').textContent = isBest && game.score > 0 ? 'New best!' : 'Best: ' + best.toLocaleString();
  setTimeout(() => { if (mode === 'over') show('over'); }, 700);
}

function saveBest() {
  if (game.score > best) {
    best = game.score;
    try { localStorage.setItem(BEST_KEY, String(best)); } catch (e) { /* ignore */ }
  }
}

// ---------- layout
function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  const r = stage.getBoundingClientRect();
  cw = Math.max(1, Math.round(r.width * dpr)); ch = Math.max(1, Math.round(r.height * dpr));
  canvas.width = cw; canvas.height = ch;
  const pad = 8 * dpr;
  scale = Math.min((cw - pad * 2) / W, (ch - pad * 2) / H);
  ox = Math.round((cw - W * scale) / 2); oy = Math.round((ch - H * scale) / 2);
  buildMeadow();
}
new ResizeObserver(resize).observe(stage);
if (window.matchMedia) {
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => { dark = e.matches; buildMeadow(); });
}

function buildMeadow() {
  const mw = Math.max(1, Math.round(W * scale)), mh = Math.max(1, Math.round(H * scale));
  meadow = document.createElement('canvas');
  meadow.width = mw; meadow.height = mh;
  const m = meadow.getContext('2d');
  m.scale(scale, scale);
  const grd = m.createLinearGradient(0, 0, 0, H);
  if (dark) { grd.addColorStop(0, '#1d3a2c'); grd.addColorStop(1, '#16301f'); }
  else { grd.addColorStop(0, '#9fd27a'); grd.addColorStop(1, '#84c062'); }
  m.fillStyle = grd; m.fillRect(0, 0, W, H);
  let seed = 1234;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // soft patches
  for (let i = 0; i < 26; i++) {
    m.fillStyle = dark ? 'rgba(80,140,100,0.08)' : 'rgba(255,255,200,0.12)';
    m.beginPath(); m.ellipse(rnd() * W, rnd() * H, 30 + rnd() * 60, 20 + rnd() * 40, rnd() * 3, 0, 7); m.fill();
  }
  // tufts
  m.strokeStyle = dark ? 'rgba(120,190,140,0.35)' : 'rgba(60,120,40,0.35)';
  m.lineWidth = 1.4; m.lineCap = 'round';
  for (let i = 0; i < 260; i++) {
    const x = rnd() * W, y = rnd() * H;
    m.beginPath();
    m.moveTo(x - 3, y - 5); m.lineTo(x - 1, y);
    m.moveTo(x, y - 7); m.lineTo(x, y);
    m.moveTo(x + 3, y - 5); m.lineTo(x + 1, y);
    m.stroke();
  }
  // flowers
  const fl = dark ? ['#c9d6ff', '#fff4c2'] : ['#ffffff', '#ffe066', '#ffb3c7'];
  for (let i = 0; i < 70; i++) {
    m.fillStyle = fl[i % fl.length];
    m.beginPath(); m.arc(rnd() * W, rnd() * H, 1.6 + rnd() * 1.2, 0, 7); m.fill();
  }
  // pens are drawn per frame; border
  m.strokeStyle = dark ? '#0d1f14' : '#5f9a43'; m.lineWidth = 6; m.strokeRect(0, 0, W, H);
}

// ---------- drawing
function glyph(c, x, y, r) {
  g.beginPath();
  if (c === 0) g.arc(x, y, r, 0, 6.283);
  else if (c === 1) { g.moveTo(x, y - r * 1.15); g.lineTo(x + r, y + r * 0.8); g.lineTo(x - r, y + r * 0.8); g.closePath(); }
  else if (c === 2) g.rect(x - r * 0.9, y - r * 0.9, r * 1.8, r * 1.8);
  else { g.moveTo(x, y - r * 1.2); g.lineTo(x + r * 1.1, y); g.lineTo(x, y + r * 1.2); g.lineTo(x - r * 1.1, y); g.closePath(); }
  g.fill();
}

function drawPens() {
  for (const p of game.pens) {
    const col = WOOL[p.color];
    g.globalAlpha = 0.22 + p.flash * 0.3;
    g.fillStyle = col;
    g.fillRect(p.x, p.y, p.w, p.h);
    g.globalAlpha = 1;
    // fence on open sides: rails + posts
    g.strokeStyle = dark ? '#c9a77a' : '#7a5332';
    g.lineWidth = 3;
    g.setLineDash([]);
    const top = p.y > 0, bottom = p.y + p.h < H, left = p.x > 0, right = p.x + p.w < W;
    g.beginPath();
    // leave a gate gap in the middle of the long open side
    const gap = 56;
    const cx = p.x + p.w / 2;
    if (top) { g.moveTo(p.x, p.y); g.lineTo(cx - gap / 2, p.y); g.moveTo(cx + gap / 2, p.y); g.lineTo(p.x + p.w, p.y); }
    if (bottom) { g.moveTo(p.x, p.y + p.h); g.lineTo(cx - gap / 2, p.y + p.h); g.moveTo(cx + gap / 2, p.y + p.h); g.lineTo(p.x + p.w, p.y + p.h); }
    if (left) { g.moveTo(p.x, p.y); g.lineTo(p.x, p.y + p.h); }
    if (right) { g.moveTo(p.x + p.w, p.y); g.lineTo(p.x + p.w, p.y + p.h); }
    g.stroke();
    g.fillStyle = dark ? '#e0c29a' : '#5c3b20';
    const gy = top ? p.y : p.y + p.h;
    for (const xx of [p.x + 4, cx - gap / 2, cx + gap / 2, p.x + p.w - 4]) { g.fillRect(xx - 2.5, gy - 5, 5, 10); }
    // label glyph + count
    const ly = top ? p.y + p.h - 16 : p.y + 16;
    g.fillStyle = WOOL_DARK[p.color];
    glyph(p.color, p.x + p.w / 2 - 22, ly, 6);
    g.font = '700 15px system-ui, sans-serif';
    g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillText(p.count + '/' + p.need, p.x + p.w / 2 - 10, ly + 1);
  }
}

function drawSheep(sh) {
  const lost = sh.state === 2;
  if (lost) return;
  const hop = sh.state === 0 ? Math.abs(Math.sin(time * 18 + sh.phase)) * 4 * sh.fear : Math.abs(Math.sin(time * 3 + sh.phase)) * 1;
  const sp = Math.hypot(sh.vx, sh.vy);
  const hx = sp > 6 ? sh.vx / sp : Math.cos(sh.phase), hy = sp > 6 ? sh.vy / sp : Math.sin(sh.phase) * 0.3 + 0.3;
  const x = sh.x, y = sh.y;
  const sq = 1 + sh.fear * 0.12 * Math.sin(time * 36 + sh.phase);
  // shadow
  g.fillStyle = 'rgba(0,0,0,0.18)';
  g.beginPath(); g.ellipse(x, y + 8, SHEEP_R * 1.05, 5, 0, 0, 6.283); g.fill();
  const by = y - hop;
  // head (behind body, in heading direction)
  g.fillStyle = '#2b2430';
  g.beginPath(); g.ellipse(x + hx * 11, by + hy * 11 - 1, 6, 5.5, 0, 0, 6.283); g.fill();
  // wool: body + puffs
  g.fillStyle = WOOL[sh.color];
  g.beginPath();
  g.ellipse(x, by, SHEEP_R * sq, SHEEP_R / sq * 0.92, 0, 0, 6.283);
  g.moveTo(x - 6 + 6, by - 7); g.arc(x - 6, by - 7, 6, 0, 6.283);
  g.moveTo(x + 6 + 6, by - 6); g.arc(x + 6, by - 6, 6, 0, 6.283);
  g.moveTo(x - 9 + 5, by + 3); g.arc(x - 9, by + 3, 5, 0, 6.283);
  g.moveTo(x + 9 + 5, by + 3); g.arc(x + 9, by + 3, 5, 0, 6.283);
  g.fill();
  // highlight
  g.fillStyle = 'rgba(255,255,255,0.35)';
  g.beginPath(); g.arc(x - 4, by - 6, 3.5, 0, 6.283); g.fill();
  // glyph
  g.fillStyle = WOOL_DARK[sh.color];
  glyph(sh.color, x + 1, by + 1, 3.4);
  // eyes
  g.fillStyle = '#fff';
  const ex = x + hx * 13, ey = by + hy * 13 - 2;
  g.beginPath(); g.arc(ex - hy * 2.5, ey + hx * 2.5, 1.3, 0, 6.283); g.arc(ex + hy * 2.5, ey - hx * 2.5, 1.3, 0, 6.283); g.fill();
}

function drawDog() {
  const d = game.dog;
  const sp = Math.hypot(d.vx, d.vy);
  const run = Math.min(1, sp / CFG.dogSpeed);
  const bob = Math.abs(Math.sin(time * 20)) * 2.5 * run;
  const ang = Math.atan2(d.hy, d.hx);
  g.fillStyle = dark ? 'rgba(255,240,200,0.16)' : 'rgba(255,255,255,0.28)';
  g.beginPath(); g.arc(d.x, d.y, DOG_R + 12, 0, 6.283); g.fill();
  g.fillStyle = 'rgba(0,0,0,0.22)';
  g.beginPath(); g.ellipse(d.x, d.y + 9, DOG_R + 2, 5, 0, 0, 6.283); g.fill();
  g.save();
  g.translate(d.x, d.y - bob);
  g.rotate(ang);
  const stretch = 1 + run * 0.12;
  g.scale(stretch, 1 / stretch);
  // tail
  const wag = Math.sin(time * (run > 0.1 ? 14 : 8)) * 0.6;
  g.strokeStyle = '#2a1f1b'; g.lineWidth = 4; g.lineCap = 'round';
  g.beginPath(); g.moveTo(-12, 0); g.quadraticCurveTo(-20, wag * 8, -22, wag * 14); g.stroke();
  // body
  g.fillStyle = '#2a1f1b';
  g.beginPath(); g.ellipse(0, 0, 14, 9, 0, 0, 6.283); g.fill();
  g.fillStyle = '#f5efe6';
  g.beginPath(); g.ellipse(5, 0, 6, 6.5, 0, 0, 6.283); g.fill();
  // head
  g.fillStyle = '#2a1f1b';
  g.beginPath(); g.arc(14, 0, 7.5, 0, 6.283); g.fill();
  g.fillStyle = '#f5efe6';
  g.beginPath(); g.ellipse(19, 0, 4.5, 3.2, 0, 0, 6.283); g.fill();
  g.fillStyle = '#111';
  g.beginPath(); g.arc(22.5, 0, 1.8, 0, 6.283); g.fill();
  // ears
  g.fillStyle = '#4a352c';
  g.beginPath(); g.ellipse(11, -7, 3.5, 2.2, -0.5, 0, 6.283); g.ellipse(11, 7, 3.5, 2.2, 0.5, 0, 6.283); g.fill();
  g.restore();
  // bark readiness ring
  if (game.barkCd > 0) {
    g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 2;
    g.beginPath(); g.arc(d.x, d.y, DOG_R + 9, -Math.PI / 2, -Math.PI / 2 + 6.283 * (1 - game.barkCd / CFG.barkCooldown)); g.stroke();
  }
}

function drawWolf() {
  const w = game.wolf;
  if (!w.active) return;
  const ang = Math.atan2(w.vy, w.vx);
  const sp = Math.hypot(w.vx, w.vy);
  const bob = Math.abs(Math.sin(time * 16)) * 2 * Math.min(1, sp / 150);
  g.fillStyle = 'rgba(0,0,0,0.25)';
  g.beginPath(); g.ellipse(w.x, w.y + 10, WOLF_R + 3, 5, 0, 0, 6.283); g.fill();
  g.save();
  g.translate(w.x, w.y - bob); g.rotate(ang);
  g.fillStyle = w.mode === 0 ? '#5b6170' : '#7d8392';
  g.beginPath();
  g.moveTo(-22, 0); g.lineTo(-10, -9); g.lineTo(10, -8); g.lineTo(24, 0); g.lineTo(10, 8); g.lineTo(-10, 9); g.closePath();
  g.fill();
  g.beginPath(); g.moveTo(10, -8); g.lineTo(6, -15); g.lineTo(15, -7); g.moveTo(10, 8); g.lineTo(6, 15); g.lineTo(15, 7); g.fill();
  g.fillStyle = w.mode === 0 ? '#ffd23f' : '#ffffff';
  g.beginPath(); g.arc(16, -3, 1.8, 0, 6.283); g.arc(16, 3, 1.8, 0, 6.283); g.fill();
  g.restore();
  if (w.mode === 0) {
    // menace pulse
    g.strokeStyle = 'rgba(255,90,80,' + (0.25 + 0.2 * Math.sin(time * 8)) + ')';
    g.lineWidth = 2;
    g.beginPath(); g.arc(w.x, w.y, CFG.wolfScareR, 0, 6.283); g.stroke();
  }
}

function drawFx(dt) {
  for (let k = 0; k < RMAX; k++) {
    if (rlife[k] <= 0) continue;
    rlife[k] -= dt * 2.4;
    const t = 1 - Math.max(0, rlife[k]);
    g.globalAlpha = Math.max(0, rlife[k]) * 0.8;
    g.strokeStyle = rcol[k]; g.lineWidth = 4 * (1 - t) + 1;
    g.beginPath(); g.arc(rx[k], ry[k], rrad[k] * (0.2 + 0.8 * t), 0, 6.283); g.stroke();
  }
  for (let k = 0; k < PMAX; k++) {
    if (plife[k] <= 0) continue;
    plife[k] -= dt;
    pvx[k] *= 0.94; pvy[k] = pvy[k] * 0.94 + 40 * dt;
    px[k] += pvx[k] * dt; py[k] += pvy[k] * dt;
    const a = Math.max(0, plife[k] / pmax[k]);
    g.globalAlpha = a;
    g.fillStyle = pcol[k];
    g.beginPath(); g.arc(px[k], py[k], psize[k] * (0.5 + a * 0.5), 0, 6.283); g.fill();
  }
  g.globalAlpha = 1;
  g.font = '800 16px system-ui, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const t of texts) {
    if (t.life <= 0) continue;
    t.life -= dt * 1.1; t.y -= dt * 40;
    g.globalAlpha = Math.max(0, Math.min(1, t.life * 2));
    g.lineWidth = 4; g.strokeStyle = 'rgba(20,20,30,0.7)';
    g.strokeText(t.text, t.x, t.y);
    g.fillStyle = t.color; g.fillText(t.text, t.x, t.y);
  }
  g.globalAlpha = 1;
}

function drawBanner(dt) {
  if (banner.t <= 0) return;
  banner.t -= dt;
  const a = Math.min(1, banner.t * 2, (2.2 - banner.t) * 4);
  g.globalAlpha = Math.max(0, a);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '900 44px system-ui, sans-serif';
  g.lineWidth = 6; g.strokeStyle = 'rgba(20,30,20,0.55)';
  const y = H / 2 - 20 - (1 - a) * 10;
  g.strokeText(banner.text, W / 2, y); g.fillStyle = '#fffbea'; g.fillText(banner.text, W / 2, y);
  g.font = '700 18px system-ui, sans-serif';
  g.lineWidth = 4;
  g.strokeText(banner.sub, W / 2, y + 38); g.fillText(banner.sub, W / 2, y + 38);
  g.globalAlpha = 1;
}

function render(dt) {
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = dark ? '#0f1a14' : '#d9ecc7';
  g.fillRect(0, 0, cw, ch);
  let sx = 0, sy = 0;
  if (shake > 0) {
    sx = (Math.random() - 0.5) * shake * scale; sy = (Math.random() - 0.5) * shake * scale;
    shake = Math.max(0, shake - dt * 30);
  }
  if (meadow) g.drawImage(meadow, ox + sx, oy + sy);
  g.setTransform(scale, 0, 0, scale, ox + sx, oy + sy);
  drawPens();
  // draw penned first, then free sheep sorted-ish by y (cheap: two passes)
  const sh = game.sheep;
  for (let i = 0; i < sh.length; i++) if (sh[i].state === 1) drawSheep(sh[i]);
  for (let i = 0; i < sh.length; i++) if (sh[i].state === 0) drawSheep(sh[i]);
  drawWolf();
  drawDog();
  // target marker for touch/mouse
  if (input.hasTarget && mode === 'play') {
    g.strokeStyle = 'rgba(255,255,255,0.45)'; g.lineWidth = 2;
    g.beginPath(); g.arc(input.tx, input.ty, 8 + Math.sin(time * 6) * 1.5, 0, 6.283); g.stroke();
  }
  drawFx(dt);
  drawBanner(dt);
}

let shownScore = -1, shownTime = -1, shownLevel = -1, shownBest = -1, shownCombo = -1, shownBar = -1;
function updateHud() {
  if (game.score !== shownScore) { shownScore = game.score; hud.score.textContent = game.score.toLocaleString(); }
  const b = Math.max(best, game.score);
  if (b !== shownBest) { shownBest = b; hud.best.textContent = b.toLocaleString(); }
  const tl = Math.ceil(game.timeLeft);
  if (tl !== shownTime) { shownTime = tl; hud.time.textContent = tl + 's'; hud.time.classList.toggle('low', tl <= 10); }
  if (game.level !== shownLevel) { shownLevel = game.level; hud.level.textContent = game.level; }
  const frac = Math.round(Math.max(0, game.timeLeft / game.timeMax) * 200) / 200;
  if (frac !== shownBar) { shownBar = frac; hud.bar.style.transform = 'scaleX(' + frac + ')'; hud.bar.classList.toggle('low', game.timeLeft <= 10); }
  const c = game.combo > 1 ? game.combo : 0;
  if (c !== shownCombo) { shownCombo = c; hud.combo.textContent = c ? 'x' + c : ''; hud.combo.classList.toggle('on', c > 0); }
}

// ---------- loop
const DT = 1 / 60;
let lastT = performance.now(), acc = 0;
function frame(now) {
  let dt = (now - lastT) / 1000; lastT = now;
  if (dt > 0.1) dt = 0.1;
  time += dt;
  if (mode === 'play') {
    acc += dt;
    while (acc >= DT) {
      input.bark = barkQueued; barkQueued = false;
      step(game, DT, input);
      handleEvents();
      acc -= DT;
      if (mode !== 'play') { acc = 0; break; }
    }
  } else {
    barkQueued = false;
    // gentle idle wander behind the title screen
    if (mode === 'title') { step(game, dt, { kx: 0, ky: 0, hasTarget: true, tx: W / 2 + Math.cos(time * 0.6) * 150, ty: H / 2 + Math.sin(time * 0.9) * 200, bark: false }); game.events.length = 0; game.timeLeft = game.timeMax; }
  }
  render(mode === 'pause' ? 0 : dt);
  updateHud();
  requestAnimationFrame(frame);
}

// ---------- boot
window.__flockFold = { get game() { return game; } }; // debug handle for automated checks
syncMute();
$('bestLine').textContent = best > 0 ? 'Best score: ' + best.toLocaleString() : 'Fold the flock before sundown.';
if (matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');
show('title');
resize();
requestAnimationFrame(frame);
