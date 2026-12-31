import {
  W, H, TOP, GROUND, LAYERS, LAYER_H, BALLOON_R, BASKET_DY, FUEL_MAX,
  createGame, step, windAt, clamp,
} from './logic.js';
import { sfx, unlock, setBurner, isMuted, setMuted } from './audio.js';

const BEST_KEY = 'updraft-post:best';
const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');
const body = document.body;

let best = Number(localStorage.getItem(BEST_KEY)) || 0;
let game = createGame(Date.now() & 0xffffffff);
let mode = 'title'; // title | play | pause | over
const input = { burn: false, vent: false };
let keyBurn = false, keyVent = false, touchBurn = 0, touchVent = false;

// ---------- layout
let dpr = 1, scale = 1, ox = 0, oy = 0, cw = 0, ch = 0;
let dark = matchMedia('(prefers-color-scheme: dark)').matches;
let skyGrad = null;
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  cw = window.innerWidth; ch = window.innerHeight;
  canvas.width = Math.round(cw * dpr);
  canvas.height = Math.round(ch * dpr);
  scale = Math.min(cw / W, ch / H);
  ox = (cw - W * scale) / 2;
  oy = (ch - H * scale) / 2;
  skyGrad = ctx.createLinearGradient(0, 0, 0, ch * dpr);
  if (dark) {
    skyGrad.addColorStop(0, '#0f1233');
    skyGrad.addColorStop(0.6, '#2b2a63');
    skyGrad.addColorStop(1, '#5a3a6e');
  } else {
    skyGrad.addColorStop(0, '#7fb7ea');
    skyGrad.addColorStop(0.65, '#ffd7b0');
    skyGrad.addColorStop(1, '#ffb38a');
  }
}
window.addEventListener('resize', resize);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => { dark = e.matches; resize(); });
resize();

// ---------- glow sprite (pre-rendered so no per-frame gradients)
function makeGlow(color, r) {
  const c = document.createElement('canvas');
  c.width = c.height = r * 2;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(r, r, 0, r, r, r);
  gr.addColorStop(0, color);
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, r * 2, r * 2);
  return c;
}
const glowGold = makeGlow('rgba(255,214,102,0.9)', 64);
const glowFlame = makeGlow('rgba(255,140,60,0.9)', 48);

// ---------- particle pool
const PMAX = 260;
const parts = [];
for (let i = 0; i < PMAX; i++) parts.push({ on: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 2, color: '#fff', g: 0 });
let pIdx = 0;
function emit(x, y, vx, vy, life, size, color, g = 0) {
  const p = parts[pIdx];
  pIdx = (pIdx + 1) % PMAX;
  p.on = true; p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.life = life; p.max = life; p.size = size; p.color = color; p.g = g;
}
function burst(x, y, n, speed, colors, life = 0.8, g = 120) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = speed * (0.3 + Math.random() * 0.7);
    emit(x, y, Math.cos(a) * v, Math.sin(a) * v - speed * 0.3, life * (0.6 + Math.random() * 0.6), 2 + Math.random() * 3, colors[i % colors.length], g);
  }
}

// floating texts
const TMAX = 8;
const texts = [];
for (let i = 0; i < TMAX; i++) texts.push({ on: false, x: 0, y: 0, life: 0, str: '', color: '#fff' });
let tIdx = 0;
function floatText(x, y, str, color) {
  const t = texts[tIdx]; tIdx = (tIdx + 1) % TMAX;
  t.on = true; t.x = x; t.y = y; t.life = 1.2; t.str = str; t.color = color;
}

// wind streaks
const STREAKS = 70;
const streaks = [];
for (let i = 0; i < STREAKS; i++) streaks.push({ x: Math.random() * W, y: TOP + Math.random() * (GROUND - TOP), len: 8 + Math.random() * 16 });

let shake = 0, squash = 0, flash = 0, gustFlash = 0, deliverPulse = 0;

// ---------- input
function updateInput() {
  input.burn = keyBurn || touchBurn > 0;
  input.vent = keyVent || touchVent;
}
window.addEventListener('keydown', (e) => {
  const k = e.key;
  if (k === ' ' || k === 'ArrowUp' || k === 'w' || k === 'W') {
    e.preventDefault();
    if (mode === 'title' || (mode === 'over' && k === ' ')) { if (!e.repeat) start(); return; }
    keyBurn = true;
  } else if (k === 'ArrowDown' || k === 's' || k === 'S') {
    e.preventDefault(); keyVent = true;
  } else if (k === 'p' || k === 'P' || k === 'Escape') {
    if (mode === 'play') pause(); else if (mode === 'pause') resume();
  } else if (k === 'm' || k === 'M') {
    toggleMute();
  } else if (k === 'Enter') {
    if (mode === 'title' || mode === 'over') { e.preventDefault(); start(); }
  } else if ((k === 'r' || k === 'R') && (mode === 'pause' || mode === 'play')) {
    start();
  }
  updateInput();
});
window.addEventListener('keyup', (e) => {
  const k = e.key;
  if (k === ' ' || k === 'ArrowUp' || k === 'w' || k === 'W') keyBurn = false;
  if (k === 'ArrowDown' || k === 's' || k === 'S') keyVent = false;
  updateInput();
});
const activePointers = new Set();
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch') body.classList.add('touch');
  unlock();
  if (mode !== 'play') return;
  activePointers.add(e.pointerId);
  touchBurn = activePointers.size;
  canvas.setPointerCapture?.(e.pointerId);
  updateInput();
});
function endPointer(e) {
  activePointers.delete(e.pointerId);
  touchBurn = activePointers.size;
  updateInput();
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
const vent = $('ventBtn');
vent.addEventListener('pointerdown', (e) => { e.preventDefault(); touchVent = true; vent.classList.add('down'); updateInput(); });
const ventUp = () => { touchVent = false; vent.classList.remove('down'); updateInput(); };
vent.addEventListener('pointerup', ventUp);
vent.addEventListener('pointercancel', ventUp);
vent.addEventListener('pointerleave', ventUp);
window.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') body.classList.add('touch'); }, { capture: true });

function clearInput() {
  keyBurn = keyVent = touchVent = false; touchBurn = 0; activePointers.clear();
  vent.classList.remove('down');
  updateInput();
  setBurner(false);
}

// ---------- UI flow
const titleS = $('titleScreen'), pauseS = $('pauseScreen'), overS = $('overScreen');
function show(el, on) { el.classList.toggle('hidden', !on); }
function refreshBest() { $('bestTitle').textContent = best ? `Best: ${best}` : 'No flights yet — your best score will be kept here.'; }
refreshBest();

function start() {
  unlock();
  game = createGame((Date.now() ^ (Math.random() * 1e9)) >>> 0);
  for (const p of parts) p.on = false;
  for (const t of texts) t.on = false;
  mode = 'play';
  body.classList.add('playing');
  show(titleS, false); show(pauseS, false); show(overS, false);
  clearInput();
  sfx.start();
  last = performance.now();
  canvas.focus?.();
}
function pause() {
  if (mode !== 'play') return;
  mode = 'pause';
  clearInput();
  show(pauseS, true);
  $('resumeBtn').focus();
}
function resume() {
  if (mode !== 'pause') return;
  mode = 'play';
  show(pauseS, false);
  last = performance.now();
}
function gameOver() {
  mode = 'over';
  body.classList.remove('playing');
  clearInput();
  const isBest = game.score > best;
  if (isBest) { best = game.score; localStorage.setItem(BEST_KEY, String(best)); }
  refreshBest();
  $('finalScore').textContent = game.score;
  $('finalStats').textContent = `${game.deliveries} parcel${game.deliveries === 1 ? '' : 's'} delivered · reached level ${game.level} · best ${best}`;
  show($('newBest'), isBest && game.score > 0);
  setTimeout(() => { show(overS, true); $('againBtn').focus(); }, 700);
  sfx.over();
}
function toggleMute() {
  setMuted(!isMuted());
  body.classList.toggle('muted', isMuted());
}
body.classList.toggle('muted', isMuted());
$('playBtn').addEventListener('click', start);
$('againBtn').addEventListener('click', start);
$('resumeBtn').addEventListener('click', resume);
$('restartBtn').addEventListener('click', start);
$('pauseBtn').addEventListener('click', () => (mode === 'play' ? pause() : resume()));
$('muteBtn').addEventListener('click', () => { unlock(); toggleMute(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(); setBurner(false); } });
window.addEventListener('blur', () => pause());

// ---------- loop
let last = performance.now();
let acc = 0;
const DT = 1 / 120;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.1) dt = 0.1;
  if (mode === 'play') {
    acc += dt;
    while (acc >= DT) {
      step(game, DT, input);
      handleEvents();
      acc -= DT;
      if (game.over) { gameOver(); break; }
    }
    setBurner(game.b.burning && mode === 'play');
  } else {
    acc = 0;
  }
  updateFx(mode === 'pause' ? 0 : dt);
  render(now / 1000);
}

function handleEvents() {
  const ev = game.ev, b = game.b;
  if (ev.pickup) {
    sfx.pickup();
    burst(b.x, b.y + 30, 14, 120, ['#ffd166', '#fff3d6', '#c98a4b']);
    floatText(b.x, b.y - 30, 'Parcel!', '#ffd166');
    squash = 0.25;
  }
  if (ev.deliver) {
    sfx.deliver(game.streak);
    const h = lastTarget >= 0 ? game.houses[lastTarget] : null;
    const x = h ? h.x : b.x;
    burst(x, GROUND - (h ? h.h : 0), 40, 260, ['#ff7a59', '#ffd166', '#7ce0c3', '#a78bfa', '#ffffff'], 1.2, 260);
    floatText(x, GROUND - (h ? h.h : 0) - 30, `+${ev.deliver}`, '#fff3d6');
    if (game.streak > 1) floatText(x, GROUND - (h ? h.h : 0) - 56, `streak ×${game.streak}`, '#ffd166');
    shake = Math.max(shake, 6);
    deliverPulse = 1;
    squash = 0.35;
  }
  if (ev.spark) {
    sfx.spark();
    burst(b.x, b.y, 10, 140, ['#fff3a6', '#ffd166'], 0.6, 0);
    floatText(b.x, b.y - 36, '+10', '#fff3a6');
  }
  if (ev.hit) {
    sfx.hit();
    burst(b.x, b.y, 18, 180, ['#ffffff', '#d9d2c3', '#6b6175'], 1, 200);
    floatText(b.x, b.y - 40, '−fuel', '#ff8b8b');
    shake = Math.max(shake, 12);
    flash = 1;
    squash = -0.35;
  }
  if (ev.bump) { sfx.bump(); shake = Math.max(shake, 3); squash = -0.25; burst(b.x, b.y + BASKET_DY, 6, 60, ['#d6b48c'], 0.5, 200); }
  if (ev.gust) { sfx.gust(); gustFlash = 1; }
  if (ev.over) { shake = 10; }
  if (game.target >= 0) lastTarget = game.target;
}
let lastTarget = -1;

function updateFx(dt) {
  for (let i = 0; i < PMAX; i++) {
    const p = parts[i];
    if (!p.on) continue;
    p.life -= dt;
    if (p.life <= 0) { p.on = false; continue; }
    p.vy += p.g * dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.vx *= 1 - Math.min(1, dt * 1.5);
  }
  for (let i = 0; i < TMAX; i++) {
    const t = texts[i];
    if (!t.on) continue;
    t.life -= dt; t.y -= 30 * dt;
    if (t.life <= 0) t.on = false;
  }
  for (let i = 0; i < STREAKS; i++) {
    const s = streaks[i];
    s.x += windAt(game.winds, s.y) * 1.6 * dt;
    if (s.x > W + 30) s.x -= W + 60;
    else if (s.x < -30) s.x += W + 60;
  }
  shake = Math.max(0, shake - dt * 30);
  flash = Math.max(0, flash - dt * 3);
  gustFlash = Math.max(0, gustFlash - dt * 1.2);
  deliverPulse = Math.max(0, deliverPulse - dt * 1.5);
  squash *= 1 - Math.min(1, dt * 8);
  // burner flame particles
  const b = game.b;
  if (mode === 'play' && b.burning && Math.random() < 0.9) {
    emit(b.x + (Math.random() - 0.5) * 6, b.y + 16, (Math.random() - 0.5) * 20, -60 - Math.random() * 50, 0.3, 2 + Math.random() * 2, Math.random() < 0.5 ? '#ffd166' : '#ff7a59', 0);
  }
}

// ---------- drawing
function render(t) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const sx = shake ? (Math.random() - 0.5) * shake : 0;
  const sy = shake ? (Math.random() - 0.5) * shake : 0;
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * (ox + sx * scale), dpr * (oy + sy * scale));

  // ground continues beyond the world strip
  ctx.fillStyle = dark ? '#2e5246' : '#5f9d63';
  ctx.fillRect(-ox / scale - 10, GROUND + 14, cw / scale + 20, ch / scale);
  ctx.fillStyle = dark ? '#3c6a5a' : '#7cb77f';
  ctx.fillRect(-ox / scale - 10, GROUND, cw / scale + 20, 14);

  // world clip (wraps horizontally)
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.clip();

  drawCelestial(t);
  drawLayers(t);
  drawStreaks();
  drawGround();
  drawHouses(t);
  drawSparks(t);
  drawParcel(t);
  drawBirds();
  drawParticles();
  const b = game.b;
  drawBalloon(b.x, b.y, t);
  if (b.x < 40) drawBalloon(b.x + W, b.y, t);
  if (b.x > W - 40) drawBalloon(b.x - W, b.y, t);
  drawTexts();
  ctx.restore();

  // edges of the world strip
  ctx.strokeStyle = dark ? 'rgba(255,255,255,.08)' : 'rgba(60,40,80,.08)';
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 0, W, H);

  if (mode !== 'title') drawHud(t);

  if (flash > 0) {
    ctx.fillStyle = `rgba(255,90,90,${flash * 0.25})`;
    ctx.fillRect(-ox / scale, -oy / scale, cw / scale, ch / scale);
  }
}

function drawCelestial(t) {
  if (dark) {
    ctx.fillStyle = 'rgba(255,255,255,.7)';
    for (let i = 0; i < 40; i++) {
      const x = (i * 97.3) % W, y = (i * 53.7) % 300 + 10;
      const tw = 0.5 + 0.5 * Math.sin(t * 2 + i);
      ctx.globalAlpha = 0.3 + tw * 0.5;
      ctx.fillRect(x, y, 1.6, 1.6);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#fff3d6';
    ctx.beginPath(); ctx.arc(320, 90, 22, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.globalAlpha = 0.5;
    ctx.drawImage(glowGold, 260, 40, 128, 128);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#fff1c4';
    ctx.beginPath(); ctx.arc(324, 104, 24, 0, Math.PI * 2); ctx.fill();
  }
}

function drawLayers(t) {
  const winds = game.winds;
  for (let i = 0; i < LAYERS; i++) {
    const y0 = TOP + i * LAYER_H;
    const w = winds[i];
    if (i % 2 === 0) {
      ctx.fillStyle = dark ? 'rgba(255,255,255,.025)' : 'rgba(255,255,255,.1)';
      ctx.fillRect(0, y0, W, LAYER_H);
    }
    // wind chevrons at both edges
    const n = Math.max(1, Math.min(3, Math.round(Math.abs(w) / 35)));
    const dir = w >= 0 ? 1 : -1;
    const cy = y0 + LAYER_H / 2;
    const a = 0.35 + gustFlash * 0.5;
    ctx.strokeStyle = dark ? `rgba(200,220,255,${a})` : `rgba(60,70,140,${a})`;
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const drift = ((t * Math.abs(w) * 0.15) % 8) * dir;
    for (let side = 0; side < 2; side++) {
      const bx = side === 0 ? 14 : W - 14 - n * 9;
      ctx.beginPath();
      for (let k = 0; k < n; k++) {
        const x = bx + k * 9 + drift * 0.5 + (dir < 0 ? 6 : 0);
        ctx.moveTo(x - dir * 4, cy - 6);
        ctx.lineTo(x + dir * 2, cy);
        ctx.lineTo(x - dir * 4, cy + 6);
      }
      ctx.stroke();
    }
  }
}

function drawStreaks() {
  ctx.strokeStyle = dark ? 'rgba(200,215,255,.22)' : 'rgba(255,255,255,.55)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let i = 0; i < STREAKS; i++) {
    const s = streaks[i];
    const w = windAt(game.winds, s.y);
    const len = s.len * clamp(Math.abs(w) / 60, 0.3, 1.6) * (w >= 0 ? 1 : -1);
    ctx.moveTo(s.x, s.y);
    ctx.lineTo(s.x - len, s.y);
  }
  ctx.stroke();
}

function drawGround() {
  ctx.fillStyle = dark ? '#2f2b5c' : '#e7a07c';
  ctx.beginPath();
  ctx.moveTo(0, GROUND + 4);
  for (let x = 0; x <= W; x += 20) ctx.lineTo(x, GROUND - 10 - 12 * Math.sin(x / 40) - 6 * Math.sin(x / 13 + 1));
  ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.fill();
  ctx.fillStyle = dark ? '#3c6a5a' : '#7cb77f';
  ctx.fillRect(0, GROUND, W, H - GROUND);
  ctx.fillStyle = dark ? '#2e5246' : '#5f9d63';
  ctx.fillRect(0, GROUND + 14, W, H - GROUND);
}

function drawHouses(t) {
  const hs = game.houses;
  for (let i = 0; i < hs.length; i++) {
    const h = hs[i];
    const isT = game.carrying && game.target === i;
    const x0 = h.x - 22, y0 = GROUND - h.h;
    if (isT) {
      // beacon
      const pulse = 0.5 + 0.5 * Math.sin(t * 6);
      ctx.globalAlpha = 0.18 + pulse * 0.12;
      ctx.fillStyle = '#ffd166';
      ctx.fillRect(h.x - 26, TOP, 52, y0 - TOP);
      ctx.globalAlpha = 0.8;
      ctx.drawImage(glowGold, h.x - 50, y0 - 60, 100, 100);
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = dark ? `hsl(${h.hue} 25% 30%)` : `hsl(${h.hue} 45% 82%)`;
    ctx.fillRect(x0, y0, 44, h.h);
    // roof
    ctx.fillStyle = isT ? '#ffb020' : (dark ? `hsl(${h.hue} 35% 45%)` : `hsl(${h.hue} 50% 55%)`);
    ctx.beginPath();
    ctx.moveTo(x0 - 5, y0 + 2); ctx.lineTo(h.x, y0 - 16); ctx.lineTo(x0 + 49, y0 + 2); ctx.closePath(); ctx.fill();
    // window + door
    ctx.fillStyle = dark || isT ? '#ffd98a' : '#ffffffaa';
    ctx.fillRect(x0 + 8, y0 + 10, 10, 9);
    ctx.fillStyle = dark ? '#1c1a3a' : '#6c4a3a';
    ctx.fillRect(x0 + 26, GROUND - 18, 10, 18);
    if (isT) {
      // bouncing arrow
      const ay = y0 - 34 - Math.abs(Math.sin(t * 5)) * 10;
      ctx.fillStyle = '#ffd166';
      ctx.beginPath(); ctx.moveTo(h.x - 9, ay); ctx.lineTo(h.x + 9, ay); ctx.lineTo(h.x, ay + 12); ctx.closePath(); ctx.fill();
    }
  }
}

function drawParcel(t) {
  const p = game.parcel;
  if (!p.active) return;
  const y = p.y + Math.sin(t * 2.5) * 4;
  ctx.globalAlpha = 0.7;
  ctx.drawImage(glowGold, p.x - 32, y - 40, 64, 64);
  ctx.globalAlpha = 1;
  // parachute
  ctx.fillStyle = '#fff3d6';
  ctx.beginPath(); ctx.arc(p.x, y - 18, 14, Math.PI, 0); ctx.fill();
  ctx.strokeStyle = '#c98a4b'; ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(p.x - 14, y - 18); ctx.lineTo(p.x - 6, y - 4);
  ctx.moveTo(p.x + 14, y - 18); ctx.lineTo(p.x + 6, y - 4);
  ctx.stroke();
  drawBox(p.x, y);
}
function drawBox(x, y) {
  ctx.fillStyle = '#c98a4b';
  ctx.fillRect(x - 8, y - 5, 16, 12);
  ctx.fillStyle = '#ffd166';
  ctx.fillRect(x - 1.5, y - 5, 3, 12);
}

function drawSparks(t) {
  for (const s of game.sparks) {
    if (!s.alive) continue;
    const y = s.y + Math.sin(s.phase) * 5;
    ctx.globalAlpha = 0.6;
    ctx.drawImage(glowGold, s.x - 18, y - 18, 36, 36);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#fff6c2';
    const r = 5 + Math.sin(t * 8 + s.phase) * 1.2;
    ctx.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4 + t;
      const rr = k % 2 ? r * 0.45 : r;
      ctx.lineTo(s.x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.closePath(); ctx.fill();
  }
}

function drawBirds() {
  ctx.strokeStyle = dark ? '#e9e4ff' : '#3a2f4a';
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const bd of game.birds) {
    if (!bd.alive) continue;
    const f = Math.sin(bd.phase) * 7;
    const d = bd.vx > 0 ? 1 : -1;
    ctx.moveTo(bd.x - 10, bd.y - f);
    ctx.quadraticCurveTo(bd.x - 4, bd.y - 3, bd.x + 2 * d, bd.y);
    ctx.quadraticCurveTo(bd.x + 4, bd.y - 3, bd.x + 10, bd.y - f);
  }
  ctx.stroke();
  ctx.fillStyle = '#ff7a59';
  for (const bd of game.birds) {
    if (!bd.alive) continue;
    ctx.fillRect(bd.x + (bd.vx > 0 ? 3 : -6), bd.y - 1, 3, 2);
  }
}

const STRIPES = ['#ff7a59', '#ffd166', '#ff7a59', '#7ce0c3', '#ff7a59'];
function drawBalloon(x, y, t) {
  const b = game.b;
  if (b.invuln > 0 && Math.floor(b.invuln * 12) % 2 === 0) return;
  const st = clamp(-b.vy / 600, -0.12, 0.12) + squash * 0.4;
  const rx = BALLOON_R * (1 - st), ry = BALLOON_R * 1.15 * (1 + st);
  const tilt = clamp(b.vx / 600, -0.2, 0.2);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  // ropes
  ctx.strokeStyle = dark ? '#d8cfe8' : '#6c4a3a';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(-rx * 0.55, ry * 0.75); ctx.lineTo(-7, BASKET_DY - 10);
  ctx.moveTo(rx * 0.55, ry * 0.75); ctx.lineTo(7, BASKET_DY - 10);
  ctx.stroke();
  // flame
  if (b.burning) {
    ctx.globalAlpha = 0.9;
    ctx.drawImage(glowFlame, -18, ry * 0.5, 36, 36);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#ffd166';
    const fl = 8 + Math.random() * 5;
    ctx.beginPath(); ctx.moveTo(-4, BASKET_DY - 12); ctx.quadraticCurveTo(0, BASKET_DY - 12 - fl * 2, 4, BASKET_DY - 12); ctx.fill();
  }
  // envelope with stripes (clipped)
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.moveTo(-rx * 0.6, ry * 0.7);
  ctx.closePath();
  ctx.clip();
  const sw = (rx * 2) / STRIPES.length;
  for (let i = 0; i < STRIPES.length; i++) {
    ctx.fillStyle = STRIPES[i];
    ctx.fillRect(-rx + i * sw, -ry, sw + 0.5, ry * 2);
  }
  ctx.fillStyle = 'rgba(255,255,255,.28)';
  ctx.beginPath(); ctx.ellipse(-rx * 0.35, -ry * 0.4, rx * 0.25, ry * 0.35, -0.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,.12)';
  ctx.fillRect(-rx, ry * 0.55, rx * 2, ry);
  ctx.restore();
  // skirt
  ctx.fillStyle = '#c9502f';
  ctx.beginPath();
  ctx.moveTo(-rx * 0.5, ry * 0.82); ctx.lineTo(rx * 0.5, ry * 0.82); ctx.lineTo(5, ry + 4); ctx.lineTo(-5, ry + 4); ctx.closePath(); ctx.fill();
  // basket
  ctx.fillStyle = '#a86b3c';
  ctx.fillRect(-9, BASKET_DY - 12, 18, 12);
  ctx.fillStyle = '#7d4d2a';
  ctx.fillRect(-9, BASKET_DY - 12, 18, 3);
  ctx.restore();
  if (game.carrying) {
    ctx.strokeStyle = '#6c4a3a';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, y + BASKET_DY); ctx.lineTo(x, y + BASKET_DY + 6); ctx.stroke();
    drawBox(x, y + BASKET_DY + 11 + Math.sin(t * 4) * 1.2);
  }
}

function drawParticles() {
  for (let i = 0; i < PMAX; i++) {
    const p = parts[i];
    if (!p.on) continue;
    ctx.globalAlpha = p.life / p.max;
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
  }
  ctx.globalAlpha = 1;
}

function drawTexts() {
  ctx.textAlign = 'center';
  ctx.font = '800 18px "Trebuchet MS", system-ui, sans-serif';
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(40,30,60,.55)';
  for (let i = 0; i < TMAX; i++) {
    const tx = texts[i];
    if (!tx.on) continue;
    ctx.globalAlpha = Math.min(1, tx.life * 2);
    ctx.strokeText(tx.str, tx.x, tx.y);
    ctx.fillStyle = tx.color;
    ctx.fillText(tx.str, tx.x, tx.y);
  }
  ctx.globalAlpha = 1;
}

function drawHud(t) {
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  // score
  ctx.font = '800 26px "Trebuchet MS", system-ui, sans-serif';
  ctx.fillStyle = dark ? '#fff3d6' : '#2a2440';
  ctx.fillText(String(game.score), 12, 30);
  ctx.font = '600 12px "Trebuchet MS", system-ui, sans-serif';
  ctx.fillStyle = dark ? 'rgba(255,243,214,.7)' : 'rgba(42,36,64,.7)';
  ctx.fillText(`LV ${game.level} · BEST ${Math.max(best, game.score)}`, 14, 46);
  // fuel gauge at bottom
  const fw = 160, fx = 12, fy = H - 22;
  const f = game.fuel / FUEL_MAX;
  ctx.fillStyle = 'rgba(0,0,0,.3)';
  ctx.fillRect(fx, fy, fw, 10);
  const low = f < 0.25;
  ctx.fillStyle = low ? (Math.sin(t * 12) > 0 ? '#ff5a5a' : '#ffb0a0') : '#ffd166';
  ctx.fillRect(fx, fy, fw * f, 10);
  ctx.strokeStyle = 'rgba(255,255,255,.7)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(fx, fy, fw, 10);
  ctx.font = '700 11px "Trebuchet MS", system-ui, sans-serif';
  ctx.fillStyle = '#fff';
  ctx.fillText(game.fuel <= 0 ? 'OUT OF FUEL' : 'FUEL', fx + fw + 8, fy + 9);
  // status line
  if (game.t < 6 && mode === 'play') {
    ctx.textAlign = 'center';
    ctx.font = '700 14px "Trebuchet MS", system-ui, sans-serif';
    ctx.globalAlpha = Math.min(1, 6 - game.t);
    ctx.fillStyle = dark ? '#fff3d6' : '#2a2440';
    ctx.fillText(game.carrying ? 'Now ride the wind to the lit house!' : 'Find a breeze that blows toward the parcel', W / 2, 74);
    ctx.globalAlpha = 1;
  }
  if (deliverPulse > 0 && game.streak > 1) {
    ctx.textAlign = 'center';
    ctx.globalAlpha = deliverPulse;
    ctx.font = '800 16px "Trebuchet MS", system-ui, sans-serif';
    ctx.fillStyle = '#ffd166';
    ctx.fillText(`Express streak ×${game.streak}`, W / 2, 74);
    ctx.globalAlpha = 1;
  }
}

requestAnimationFrame(frame);
