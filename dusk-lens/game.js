import {
  SPECIES, MAX_CREATURES, MAX_FILM, createState, tick, takeShot, evaluateShot,
  moveLens, inLens, requestLabel,
} from './logic.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');
const BEST_KEY = 'dusk-lens:best';
const MUTE_KEY = 'dusk-lens:muted';

// ---------- storage ----------
function load(key, fallback) {
  try { const v = localStorage.getItem(key); return v === null ? fallback : v; } catch { return fallback; }
}
function save(key, v) { try { localStorage.setItem(key, String(v)); } catch { /* private mode */ } }
let best = parseInt(load(BEST_KEY, '0'), 10) || 0;

// ---------- audio ----------
const Sound = {
  ac: null, master: null, muted: load(MUTE_KEY, '0') === '1', noise: null,
  init() {
    if (this.ac) { if (this.ac.state === 'suspended') this.ac.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ac = new AC();
    this.master = this.ac.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    this.master.connect(this.ac.destination);
    const len = this.ac.sampleRate * 0.25;
    this.noise = this.ac.createBuffer(1, len, this.ac.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  },
  setMuted(m) {
    this.muted = m; save(MUTE_KEY, m ? '1' : '0');
    if (this.master) this.master.gain.value = m ? 0 : 0.55;
  },
  tone(freq, dur, type = 'sine', vol = 0.3, when = 0, slide = 0) {
    if (!this.ac || this.muted) return;
    const t = this.ac.currentTime + when;
    const o = this.ac.createOscillator(), g = this.ac.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  },
  hiss(dur, vol, freq) {
    if (!this.ac || this.muted) return;
    const t = this.ac.currentTime;
    const src = this.ac.createBufferSource(); src.buffer = this.noise;
    const f = this.ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 1.2;
    const g = this.ac.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master); src.start(t); src.stop(t + dur);
  },
  shutter() { this.hiss(0.05, 0.5, 4200); this.hiss(0.08, 0.35, 1800); this.tone(1400, 0.03, 'square', 0.06, 0.06); },
  good(streak) {
    const base = 523 * Math.pow(1.06, Math.min(streak, 10));
    this.tone(base, 0.18, 'triangle', 0.25, 0.05);
    this.tone(base * 1.26, 0.18, 'triangle', 0.22, 0.12);
    this.tone(base * 1.5, 0.3, 'triangle', 0.22, 0.19);
  },
  perfect() { this.tone(1568, 0.4, 'sine', 0.15, 0.28); this.tone(2093, 0.5, 'sine', 0.1, 0.34); },
  bad() { this.tone(220, 0.25, 'sawtooth', 0.14, 0.04, -90); this.tone(160, 0.3, 'square', 0.08, 0.1, -60); },
  tick() { this.tone(880, 0.05, 'square', 0.05); },
  timeout() { this.tone(330, 0.35, 'triangle', 0.2, 0, -200); },
  over() { [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.2, i * 0.16)); },
  click() { this.tone(660, 0.06, 'triangle', 0.15); },
};

// ---------- view / palette ----------
const view = { cssW: 0, cssH: 0, dpr: 1, scale: 1, w: 480, h: 480 };
const lightMq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
let pal;
function makePalette() {
  const light = !!(lightMq && lightMq.matches);
  pal = light
    ? { skyTop: '#ffd9b0', skyMid: '#f7b6a8', skyBot: '#c9a3d6', hill1: '#8c6fb3', hill2: '#6a548f', hill3: '#463968', star: 'rgba(255,255,255,0.0)', glow: 0.16, sun: '#fff1c9', hud: 'rgba(43,35,71,0.72)', hudInk: '#fff6e6', lens: '#2b2347' }
    : { skyTop: '#0f0c2b', skyMid: '#2a2160', skyBot: '#55366f', hill1: '#2a2150', hill2: '#1d173c', hill3: '#120f27', star: 'rgba(255,244,221,0.8)', glow: 0.3, sun: '#ffd58a', hud: 'rgba(12,10,32,0.62)', hudInk: '#fff4dd', lens: '#fff4dd' };
}
makePalette();

const bg = document.createElement('canvas');
const bgx = bg.getContext('2d');
function renderBackground() {
  bg.width = canvas.width; bg.height = canvas.height;
  const k = view.dpr * view.scale;
  bgx.setTransform(k, 0, 0, k, 0, 0);
  const { w, h } = view;
  const g = bgx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, pal.skyTop); g.addColorStop(0.55, pal.skyMid); g.addColorStop(1, pal.skyBot);
  bgx.fillStyle = g; bgx.fillRect(0, 0, w, h);
  // low sun / moon glow
  const sx = w * 0.78, sy = h * 0.72;
  const sg = bgx.createRadialGradient(sx, sy, 0, sx, sy, h * 0.45);
  sg.addColorStop(0, pal.sun); sg.addColorStop(0.12, 'rgba(255,213,138,0.35)'); sg.addColorStop(1, 'rgba(255,213,138,0)');
  bgx.fillStyle = sg; bgx.fillRect(0, 0, w, h);
  // stars (deterministic)
  let seed = 7;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  bgx.fillStyle = pal.star;
  for (let i = 0; i < 90; i++) {
    const x = r() * w, y = r() * h * 0.6, s = r() * 1.4 + 0.3;
    bgx.globalAlpha = 0.3 + r() * 0.7;
    bgx.fillRect(x, y, s, s);
  }
  bgx.globalAlpha = 1;
  // layered hills
  const hills = [[pal.hill1, 0.8, 0.05, 2.1], [pal.hill2, 0.87, 0.04, 3.3], [pal.hill3, 0.93, 0.03, 5.7]];
  for (const [col, base, amp, f] of hills) {
    bgx.fillStyle = col; bgx.beginPath(); bgx.moveTo(0, h);
    for (let x = 0; x <= w + 10; x += 10) {
      const y = h * base - Math.sin(x / w * f * Math.PI + f) * h * amp - Math.sin(x / w * f * 7.1) * h * amp * 0.3;
      bgx.lineTo(x, y);
    }
    bgx.lineTo(w, h); bgx.closePath(); bgx.fill();
  }
  // grass tufts on the front hill
  bgx.strokeStyle = pal.hill3; bgx.lineWidth = 2; bgx.lineCap = 'round';
  for (let i = 0; i < w / 6; i++) {
    const x = r() * w, y = h * 0.95 + r() * h * 0.05, l = 6 + r() * 14;
    bgx.beginPath(); bgx.moveTo(x, y); bgx.quadraticCurveTo(x + 2, y - l * 0.6, x + (r() - 0.5) * 10, y - l); bgx.stroke();
  }
}

function resize() {
  view.cssW = window.innerWidth; view.cssH = window.innerHeight;
  view.dpr = Math.min(window.devicePixelRatio || 1, 2);
  view.scale = Math.min(view.cssW, view.cssH) / 480;
  view.w = view.cssW / view.scale; view.h = view.cssH / view.scale;
  canvas.width = Math.round(view.cssW * view.dpr); canvas.height = Math.round(view.cssH * view.dpr);
  if (state) { state.w = view.w; state.h = view.h; moveLens(state, state.lens.x, state.lens.y); }
  renderBackground();
}

// ---------- game state ----------
let state = null;
let mode = 'title'; // title | play | paused | over
const live = {};
const shotOut = {};
let shake = 0, flash = 0, iris = 0, lensPulse = 0, ringOk = false, lastTickSec = -1;
let reqLabel = '', scoreLabel = '0', streakLabel = '';
let lastScore = -1, lastStreak = -1, lastReqSp = -1, lastReqCount = -1, lastLevel = -1;
let photos = [];

// particles (pooled)
const MAXP = 220;
const parts = [];
for (let i = 0; i < MAXP; i++) parts.push({ on: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 2, color: '#fff' });
function burst(x, y, color, n, speed) {
  for (let i = 0, made = 0; i < MAXP && made < n; i++) {
    const p = parts[i]; if (p.on) continue;
    const a = Math.random() * Math.PI * 2, v = speed * (0.3 + Math.random());
    p.on = true; p.x = x; p.y = y; p.vx = Math.cos(a) * v; p.vy = Math.sin(a) * v;
    p.max = p.life = 0.5 + Math.random() * 0.6; p.size = 1.5 + Math.random() * 2.5; p.color = color; made++;
  }
}
// floating text (pooled)
const pops = [];
for (let i = 0; i < 8; i++) pops.push({ on: false, x: 0, y: 0, t: 0, text: '', color: '#fff', size: 20 });
function pop(x, y, text, color, size) {
  let p = pops[0];
  for (let i = 0; i < pops.length; i++) { if (!pops[i].on) { p = pops[i]; break; } if (pops[i].t > p.t) p = pops[i]; }
  p.on = true; p.x = x; p.y = y; p.t = 0; p.text = text; p.color = color; p.size = size;
}

function newGame() {
  state = createState((Math.random() * 2 ** 32) >>> 0, view.w, view.h);
  photos = [];
  lastScore = lastStreak = lastReqSp = lastReqCount = lastLevel = -1;
  for (const p of parts) p.on = false;
  for (const p of pops) p.on = false;
}

// ---------- input ----------
const keys = { left: false, right: false, up: false, down: false };
const KEYMAP = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down' };

window.addEventListener('keydown', (e) => {
  const k = KEYMAP[e.code];
  if (k) { keys[k] = true; if (mode === 'play') e.preventDefault(); return; }
  if (e.repeat) return;
  if (e.code === 'Space' || e.code === 'Enter') {
    if (mode === 'play') { e.preventDefault(); snap(); }
    else if (mode === 'title' && document.activeElement === document.body) { e.preventDefault(); start(); }
  } else if (e.code === 'KeyP' || e.code === 'Escape') {
    if (mode === 'play') pause(); else if (mode === 'paused') resume();
  } else if (e.code === 'KeyM') {
    toggleMute();
  } else if (e.code === 'KeyR') {
    if (mode === 'over' && $('againBtn').disabled) return;
    if (mode === 'play' || mode === 'paused' || mode === 'over') start();
  }
});
window.addEventListener('keyup', (e) => { const k = KEYMAP[e.code]; if (k) keys[k] = false; });

let touchId = -1, touchStartT = 0, touchMoved = 0, touchLastX = 0, touchLastY = 0;
canvas.addEventListener('pointerdown', (e) => {
  Sound.init();
  if (mode !== 'play') return;
  if (e.pointerType === 'mouse') {
    aimAt(e.clientX, e.clientY);
    if (e.button === 0) snap();
    return;
  }
  document.body.classList.add('touch');
  if (touchId !== -1) { snap(); return; } // second finger snaps
  touchId = e.pointerId; touchStartT = performance.now(); touchMoved = 0;
  touchLastX = e.clientX; touchLastY = e.clientY;
  canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (mode !== 'play') return;
  if (e.pointerType === 'mouse') { aimAt(e.clientX, e.clientY); return; }
  if (e.pointerId !== touchId) return;
  const dx = e.clientX - touchLastX, dy = e.clientY - touchLastY;
  touchLastX = e.clientX; touchLastY = e.clientY;
  touchMoved += Math.abs(dx) + Math.abs(dy);
  const gain = 1.35 / view.scale;
  moveLens(state, state.lens.x + dx * gain, state.lens.y + dy * gain);
});
function endTouch(e) {
  if (e.pointerId !== touchId) return;
  touchId = -1;
  if (mode === 'play' && e.type === 'pointerup' && touchMoved < 12 && performance.now() - touchStartT < 260) snap();
}
canvas.addEventListener('pointerup', endTouch);
canvas.addEventListener('pointercancel', endTouch);
window.addEventListener('touchstart', () => document.body.classList.add('touch'), { passive: true, once: true });
function aimAt(cx, cy) { moveLens(state, cx / view.scale, cy / view.scale); }

$('snapBtn').addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); Sound.init(); if (mode === 'play') snap(); });
$('snapBtn').addEventListener('click', (e) => { if (e.detail === 0 && mode === 'play') snap(); });
$('playBtn').addEventListener('click', start);
$('againBtn').addEventListener('click', start);
$('resumeBtn').addEventListener('click', resume);
$('restartBtn').addEventListener('click', start);
$('pauseBtn').addEventListener('click', () => { if (mode === 'play') pause(); else if (mode === 'paused') resume(); });
$('muteBtn').addEventListener('click', toggleMute);
function syncMute() { $('muteBtn').setAttribute('aria-pressed', Sound.muted ? 'true' : 'false'); }
function toggleMute() { Sound.init(); Sound.setMuted(!Sound.muted); syncMute(); if (!Sound.muted) Sound.click(); }
syncMute();

function show(id) { for (const o of ['title', 'pause', 'over']) $(o).classList.toggle('hidden', o !== id); }
function start() {
  Sound.init(); Sound.click();
  newGame(); mode = 'play'; show(null);
  canvas.focus && canvas.focus();
  document.activeElement && document.activeElement.blur && document.activeElement.blur();
  announce('Frame ' + requestLabel(state.request));
}
function pause() { if (mode !== 'play') return; mode = 'paused'; show('pause'); $('resumeBtn').focus(); }
function resume() { if (mode !== 'paused') return; mode = 'play'; show(null); last = performance.now(); document.activeElement.blur(); }
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
window.addEventListener('blur', () => pause());
function announce(t) { $('live').textContent = t; }

// ---------- snapping ----------
function capturePhoto(points) {
  const L = state.lens, k = view.scale * view.dpr;
  const c = document.createElement('canvas'); c.width = c.height = 168;
  const x = c.getContext('2d');
  x.drawImage(canvas, (L.x - L.r) * k, (L.y - L.r) * k, L.r * 2 * k, L.r * 2 * k, 0, 0, 168, 168);
  photos.push({ c, points });
  photos.sort((a, b) => b.points - a.points);
  if (photos.length > 3) photos.length = 3;
}

function snap() {
  if (mode !== 'play' || iris > 0.4) return;
  Sound.shutter();
  flash = 1; iris = 1; lensPulse = 1;
  const L = state.lens;
  const preview = evaluateShot(state, shotOut);
  if (preview.ok) capturePhoto(preview.points);
  const r = takeShot(state, shotOut);
  if (r.ok) {
    Sound.good(state.streak);
    for (let i = 0; i < MAX_CREATURES; i++) {
      const c = state.creatures[i];
      if (c.active && inLens(L, c)) burst(c.x, c.y, SPECIES[c.sp].color, 14, 140);
    }
    burst(L.x, L.y, '#fff4dd', 18, 220);
    pop(L.x, L.y - L.r - 8, '+' + r.points, '#ffe9b8', 26);
    if (r.perfect) { Sound.perfect(); pop(L.x, L.y - L.r - 38, 'PERFECT  +1 film', '#ffbf47', 18); }
    else if (!r.clean) pop(L.x, L.y - L.r - 38, 'photobombed ×0.6', '#ff9aa8', 16);
    announce('Great shot, ' + r.points + ' points. Next: frame ' + requestLabel(state.request));
  } else {
    Sound.bad(); shake = 14;
    const msg = r.targets < state.request.count ? 'need ' + state.request.count + ', got ' + r.targets : 'too many! ' + r.targets + '/' + state.request.count;
    pop(L.x, L.y - L.r - 8, msg, '#ff8a8a', 20);
    announce('Missed: ' + msg);
  }
  if (r.over) gameOver();
}

function gameOver() {
  mode = 'over';
  Sound.over();
  const isBest = state.score > best;
  if (isBest) { best = state.score; save(BEST_KEY, best); }
  $('finalScore').textContent = state.score;
  $('overStats').textContent = state.hits + ' great shots · reached level ' + (state.level + 1) + ' · ' + state.shots + ' frames exposed';
  $('newBest').classList.toggle('hidden', !isBest || best === 0);
  const roll = $('roll'); roll.textContent = '';
  for (const p of photos) roll.appendChild(p.c);
  $('bestOver').textContent = best; $('bestTitle').textContent = best;
  const again = $('againBtn'); again.disabled = true;
  setTimeout(() => { if (mode === 'over') { show('over'); again.focus(); } }, 650);
  setTimeout(() => { again.disabled = false; if (mode === 'over') again.focus(); }, 1400);
}

// ---------- drawing ----------
function drawCreature(c, t, hi) {
  const def = SPECIES[c.sp];
  const x = c.x, y = c.y, r = c.r;
  const facing = c.vx >= 0 ? 1 : -1;
  // glow
  ctx.globalAlpha = hi ? 0.55 : pal.glow;
  ctx.fillStyle = def.color;
  ctx.beginPath(); ctx.arc(x, y, r * (hi ? 2.1 : 1.7), 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
  ctx.save(); ctx.translate(x, y); ctx.scale(facing, 1);
  switch (def.id) {
    case 'moth': {
      const flap = 0.55 + Math.abs(Math.sin(t * 22 + c.phase)) * 0.45;
      ctx.fillStyle = def.color;
      ctx.beginPath(); ctx.ellipse(-2, -r * 0.35, r * 0.9, r * 0.55 * flap, -0.6, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(-2, r * 0.35, r * 0.7, r * 0.45 * flap, 0.6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#5a3a10';
      ctx.beginPath(); ctx.ellipse(2, 0, r * 0.55, r * 0.2, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#5a3a10'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(r * 0.5, -2); ctx.lineTo(r * 0.95, -r * 0.5); ctx.moveTo(r * 0.5, 2); ctx.lineTo(r * 0.95, r * 0.5); ctx.stroke();
      break;
    }
    case 'beetle': {
      ctx.rotate(Math.atan2(c.vy, Math.abs(c.vx) + 0.001));
      const leg = Math.sin(t * 16 + c.phase) * 3;
      ctx.strokeStyle = '#0d4a3b'; ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = -1; i <= 1; i++) { ctx.moveTo(i * 5, 0); ctx.lineTo(i * 5 + leg * i, -r * 0.95); ctx.moveTo(i * 5, 0); ctx.lineTo(i * 5 - leg * i, r * 0.95); }
      ctx.stroke();
      ctx.fillStyle = def.color;
      ctx.beginPath(); ctx.ellipse(-1, 0, r * 0.95, r * 0.72, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#0d4a3b';
      ctx.beginPath(); ctx.arc(r * 0.85, 0, r * 0.38, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#0d4a3b'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(-r * 0.9, 0); ctx.lineTo(r * 0.5, 0); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.beginPath(); ctx.ellipse(-r * 0.2, -r * 0.35, r * 0.35, r * 0.15, -0.3, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'wisp': {
      ctx.fillStyle = def.color;
      ctx.beginPath(); ctx.arc(0, -2, r * 0.8, Math.PI, 0);
      const wv = t * 6 + c.phase;
      for (let i = 0; i <= 4; i++) {
        const px = r * 0.8 - i * r * 0.4;
        ctx.lineTo(px, r * 0.55 + Math.sin(wv + i * 1.7) * 4);
      }
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#4a1230';
      ctx.beginPath(); ctx.arc(r * 0.05, -r * 0.2, 2.4, 0, Math.PI * 2); ctx.arc(r * 0.45, -r * 0.2, 2.4, 0, Math.PI * 2); ctx.fill();
      break;
    }
    default: {
      ctx.rotate(Math.atan2(c.vy, Math.abs(c.vx) + 0.001) * 0.6);
      const flap = Math.sin(t * 14 + c.phase);
      ctx.fillStyle = def.color;
      ctx.beginPath(); ctx.moveTo(r, 0); ctx.quadraticCurveTo(0, -r * 0.5, -r, -r * 0.15); ctx.lineTo(-r * 1.3, -r * 0.5); ctx.lineTo(-r * 0.9, 0); ctx.lineTo(-r * 1.3, r * 0.5); ctx.lineTo(-r, r * 0.15); ctx.quadraticCurveTo(0, r * 0.5, r, 0); ctx.fill();
      ctx.fillStyle = '#1b3d73';
      ctx.beginPath(); ctx.moveTo(r * 0.2, 0); ctx.lineTo(-r * 0.5, -r * 1.2 * flap); ctx.lineTo(-r * 0.2, 0); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(r * 0.6, -r * 0.12, 1.8, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
}

function drawIcon(sp, x, y, r) {
  const def = SPECIES[sp];
  ctx.fillStyle = def.color;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.arc(x + r * 0.25, y - r * 0.1, r * 0.3, 0, Math.PI * 2); ctx.fill();
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function drawLens(t) {
  const L = state.lens;
  const pulse = 1 + lensPulse * 0.12;
  const r = L.r * pulse;
  const col = ringOk ? '#ffbf47' : pal.lens;
  // dim everything outside the lens slightly
  ctx.fillStyle = 'rgba(8,6,24,0.22)';
  ctx.beginPath(); ctx.rect(0, 0, view.w, view.h); ctx.arc(L.x, L.y, r, 0, Math.PI * 2, true); ctx.fill();
  ctx.strokeStyle = col; ctx.lineWidth = ringOk ? 4 : 2.5;
  ctx.beginPath(); ctx.arc(L.x, L.y, r, 0, Math.PI * 2); ctx.stroke();
  // focus ticks
  ctx.lineWidth = 2;
  const spin = t * (ringOk ? 1.6 : 0.4);
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const a = spin + i * Math.PI / 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    ctx.moveTo(L.x + ca * (r + 4), L.y + sa * (r + 4)); ctx.lineTo(L.x + ca * (r + 12), L.y + sa * (r + 12));
  }
  ctx.moveTo(L.x - 7, L.y); ctx.lineTo(L.x + 7, L.y); ctx.moveTo(L.x, L.y - 7); ctx.lineTo(L.x, L.y + 7);
  ctx.stroke();
  // iris closing (shutter)
  if (iris > 0) {
    const close = Math.sin(Math.min(1, iris) * Math.PI);
    ctx.fillStyle = 'rgba(10,8,26,0.85)';
    ctx.beginPath(); ctx.arc(L.x, L.y, r, 0, Math.PI * 2); ctx.arc(L.x, L.y, Math.max(0.1, r * (1 - close)), 0, Math.PI * 2, true); ctx.fill();
  }
  // live counter badge
  const bx = L.x + r * 0.72, by = L.y - r * 0.72;
  ctx.fillStyle = ringOk ? '#ffbf47' : pal.hud;
  ctx.beginPath(); ctx.arc(bx, by, 14, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = ringOk ? '#2a1a00' : pal.hudInk;
  ctx.font = '700 13px ui-rounded, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(COUNT_LABELS[Math.min(9, live.targets)][state.request.count], bx, by + 1);
}
const COUNT_LABELS = [];
for (let i = 0; i <= 9; i++) { COUNT_LABELS.push([]); for (let j = 0; j <= 3; j++) COUNT_LABELS[i].push(i + '/' + j); }

function drawHud(t) {
  const s = state;
  if (s.score !== lastScore) { lastScore = s.score; scoreLabel = String(s.score); }
  if (s.streak !== lastStreak) { lastStreak = s.streak; streakLabel = s.streak > 1 ? 'streak ×' + (1 + 0.25 * Math.min(s.streak, 8)).toFixed(2) : ''; }
  if (s.request.sp !== lastReqSp || s.request.count !== lastReqCount || s.level !== lastLevel) {
    lastReqSp = s.request.sp; lastReqCount = s.request.count; lastLevel = s.level;
    reqLabel = 'Frame ' + requestLabel(s.request);
  }
  const x = 12, y = 12, w = Math.min(300, view.w - 24 - 100), h = 64;
  ctx.fillStyle = pal.hud; roundRect(x, y, w, h, 14); ctx.fill();
  drawIcon(s.request.sp, x + 24, y + 24, 11);
  ctx.fillStyle = pal.hudInk; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.font = '700 16px ui-rounded, system-ui, sans-serif';
  ctx.fillText(reqLabel, x + 44, y + 24, w - 54);
  // timer bar
  const frac = Math.max(0, s.reqLeft / s.reqTime);
  ctx.fillStyle = 'rgba(255,255,255,0.15)'; roundRect(x + 12, y + 44, w - 24, 8, 4); ctx.fill();
  ctx.fillStyle = frac < 0.3 ? (Math.sin(t * 20) > 0 ? '#ff6b6b' : '#ffb0a0') : '#ffbf47';
  roundRect(x + 12, y + 44, Math.max(8, (w - 24) * frac), 8, 4); ctx.fill();
  // score + film row
  ctx.fillStyle = pal.hud; roundRect(x, y + h + 8, w, 34, 12); ctx.fill();
  ctx.fillStyle = pal.hudInk; ctx.font = '800 18px ui-rounded, system-ui, sans-serif';
  ctx.fillText(scoreLabel, x + 12, y + h + 26);
  const fs = 9, gap = 3;
  const fx = x + w - 12 - MAX_FILM * (fs + gap);
  for (let i = 0; i < MAX_FILM; i++) {
    ctx.fillStyle = i < s.film ? '#ffe9b8' : 'rgba(255,255,255,0.14)';
    ctx.fillRect(fx + i * (fs + gap), y + h + 18, fs, 15);
  }
  if (streakLabel) {
    ctx.fillStyle = '#ffbf47'; ctx.font = '700 13px ui-rounded, system-ui, sans-serif';
    ctx.fillText(streakLabel, x + 4, y + h + 58);
  }
}

// ---------- loop ----------
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - last) / 1000; last = now;
  if (dt > 0.05) dt = 0.05;
  const t = now / 1000;

  if (mode === 'play') {
    let ax = (keys.right ? 1 : 0) - (keys.left ? 1 : 0), ay = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
    if (ax || ay) {
      const m = 380 / Math.hypot(ax, ay);
      moveLens(state, state.lens.x + ax * m * dt, state.lens.y + ay * m * dt);
    }
    const ev = tick(state, dt);
    if (ev === 'timeout' || ev === 'over') {
      Sound.timeout(); shake = 10;
      pop(state.lens.x, state.lens.y - state.lens.r - 8, 'light faded −1 film', '#ff8a8a', 18);
      if (ev === 'over') gameOver(); else announce('Too slow. Now frame ' + requestLabel(state.request));
    }
    const sec = Math.ceil(state.reqLeft);
    if (sec !== lastTickSec) { lastTickSec = sec; if (sec <= 3 && sec > 0) Sound.tick(); }
  } else if (mode === 'title') {
    state.reqLeft = state.reqTime; tick(state, dt);
    state.lens.x = view.w * 0.5 + Math.cos(t * 0.5) * view.w * 0.25;
    state.lens.y = view.h * 0.5 + Math.sin(t * 0.8) * view.h * 0.2;
  } else if (mode === 'over') {
    // let the meadow keep drifting behind the results
    for (let i = 0; i < MAX_CREATURES; i++) { const c = state.creatures[i]; if (c.active) { c.x += c.vx * dt * 0.3; c.y += c.vy * dt * 0.3; } }
  }
  if (mode !== 'paused') {
    shake *= Math.pow(0.001, dt); if (shake < 0.2) shake = 0;
    flash = Math.max(0, flash - dt * 4); iris = Math.max(0, iris - dt * 3.5); lensPulse = Math.max(0, lensPulse - dt * 5);
  }

  evaluateShot(state, live);
  ringOk = mode === 'play' && live.ok;

  const k = view.dpr * view.scale;
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  ctx.drawImage(bg, 0, 0, view.cssW, view.cssH);
  const sx = shake ? (Math.random() - 0.5) * shake : 0, sy = shake ? (Math.random() - 0.5) * shake : 0;
  ctx.setTransform(k, 0, 0, k, sx * view.dpr, sy * view.dpr);

  const L = state.lens;
  for (let i = 0; i < MAX_CREATURES; i++) {
    const c = state.creatures[i];
    if (!c.active) continue;
    drawCreature(c, t, mode === 'play' && c.sp === state.request.sp && inLens(L, c));
  }
  // particles
  for (let i = 0; i < MAXP; i++) {
    const p = parts[i]; if (!p.on) continue;
    if (mode !== 'paused') { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.96; p.vy = p.vy * 0.96 + 40 * dt; }
    if (p.life <= 0) { p.on = false; continue; }
    ctx.globalAlpha = p.life / p.max; ctx.fillStyle = p.color;
    ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
  }
  ctx.globalAlpha = 1;

  if (mode === 'play' || mode === 'paused') drawLens(t);

  // pops
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (let i = 0; i < pops.length; i++) {
    const p = pops[i]; if (!p.on) continue;
    if (mode !== 'paused') p.t += dt;
    if (p.t > 1.1) { p.on = false; continue; }
    const e = Math.min(1, p.t * 6);
    ctx.globalAlpha = p.t > 0.8 ? (1.1 - p.t) / 0.3 : 1;
    ctx.font = '800 ' + Math.round(p.size * (0.6 + 0.4 * e)) + 'px ui-rounded, system-ui, sans-serif';
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(10,8,30,0.7)';
    ctx.strokeText(p.text, p.x, p.y - p.t * 40); ctx.fillStyle = p.color; ctx.fillText(p.text, p.x, p.y - p.t * 40);
  }
  ctx.globalAlpha = 1;

  ctx.setTransform(k, 0, 0, k, 0, 0);
  if (mode === 'play' || mode === 'paused') drawHud(t);
  if (flash > 0) { ctx.globalAlpha = flash * 0.5; ctx.fillStyle = '#fff8ea'; ctx.fillRect(0, 0, view.w, view.h); ctx.globalAlpha = 1; }
}

// ---------- boot ----------
window.addEventListener('resize', resize);
if (lightMq && lightMq.addEventListener) lightMq.addEventListener('change', () => { makePalette(); renderBackground(); });
resize();
newGame();
$('bestTitle').textContent = best;
$('playBtn').focus();
requestAnimationFrame(frame);
