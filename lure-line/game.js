import * as L from './logic.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, String(v)); } catch { /* ignore */ } },
};

let best = Number(store.get('lureline.best', 0)) || 0;
let muted = store.get('lureline.mute', '0') === '1';
const lightScheme = matchMedia('(prefers-color-scheme: light)');
const coarse = matchMedia('(pointer: coarse)');

const COLORS = ['#9fe8ff', '#ffb86b', '#b78cff', '#ffd84a', '#ff6fa8', '#6dffb0'];

// ---------- glow sprites (pre-rendered once) ----------
function makeGlow(color, size = 64) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gr.addColorStop(0, color); gr.addColorStop(0.35, color + '88'); gr.addColorStop(1, color + '00');
  g.fillStyle = gr; g.fillRect(0, 0, size, size);
  return c;
}
const glows = COLORS.map((c) => makeGlow(c));
const hookGlow = makeGlow('#fff2b0', 128);

// ---------- audio ----------
let ac = null, noiseBuf = null;
function audio() {
  if (!ac) {
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      noiseBuf = ac.createBuffer(1, ac.sampleRate * 0.5, ac.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    } catch { ac = null; }
  }
  if (ac && ac.state === 'suspended') ac.resume();
  return ac;
}
function tone(freq, dur, type = 'sine', vol = 0.2, slide = 0, delay = 0) {
  if (muted || !ac) return;
  const t = ac.currentTime + delay;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ac.destination);
  o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol = 0.2, freq = 1200, q = 1) {
  if (muted || !ac) return;
  const t = ac.currentTime;
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = noiseBuf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(ac.destination);
  s.start(t); s.stop(t + dur);
}
const sfx = {
  cast() { noise(0.25, 0.15, 900, 0.8); tone(520, 0.15, 'sine', 0.08, -300); },
  splash() { noise(0.3, 0.18, 600, 0.7); },
  hook(n) { tone(330 * Math.pow(1.19, n), 0.14, 'triangle', 0.22); tone(660 * Math.pow(1.19, n), 0.1, 'sine', 0.08, 0, 0.03); },
  bank(n) { for (let i = 0; i < Math.min(6, n + 2); i++) tone(440 * Math.pow(1.26, i), 0.18, 'triangle', 0.16, 0, i * 0.06); },
  snap() { noise(0.35, 0.35, 300, 0.6); tone(180, 0.35, 'sawtooth', 0.12, -120); },
  clock() { tone(1320, 0.25, 'sine', 0.15); tone(1760, 0.3, 'sine', 0.1, 0, 0.08); },
  bottom() { tone(110, 0.15, 'square', 0.08, -40); },
  tick() { tone(880, 0.06, 'square', 0.06); },
  empty() { tone(260, 0.12, 'sine', 0.08, -60); },
  over() { [523, 392, 330, 262].forEach((f, i) => tone(f, 0.3, 'triangle', 0.14, 0, i * 0.14)); },
};

// ---------- pools ----------
const PN = 220;
const parts = [];
for (let i = 0; i < PN; i++) parts.push({ life: 0, max: 1, x: 0, y: 0, vx: 0, vy: 0, c: 0, s: 2, grav: 0 });
let pHead = 0;
function burst(x, y, n, c, speed = 120, grav = 0, size = 2.5) {
  for (let i = 0; i < n; i++) {
    const p = parts[pHead]; pHead = (pHead + 1) % PN;
    const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.7);
    p.x = x; p.y = y; p.vx = Math.cos(a) * s; p.vy = Math.sin(a) * s;
    p.life = p.max = 0.4 + Math.random() * 0.5; p.c = c; p.s = size * (0.6 + Math.random() * 0.8); p.grav = grav;
  }
}
const TN = 14;
const texts = [];
for (let i = 0; i < TN; i++) texts.push({ life: 0, x: 0, y: 0, text: '', color: '#fff', size: 18 });
let tHead = 0;
function floatText(x, y, text, color, size = 18) {
  const t = texts[tHead]; tHead = (tHead + 1) % TN;
  t.x = x; t.y = y; t.text = text; t.color = color; t.size = size; t.life = 1.1;
}
const BN = 40;
const bubbles = [];
for (let i = 0; i < BN; i++) bubbles.push({ x: Math.random() * L.W, y: L.SURFACE + Math.random() * (L.FLOOR - L.SURFACE), r: 1 + Math.random() * 2.5, v: 10 + Math.random() * 25 });
const stars = [];
for (let i = 0; i < 40; i++) stars.push({ x: Math.random() * L.W, y: Math.random() * (L.SURFACE - 20), r: Math.random() * 1.4 + 0.3, p: Math.random() * 6 });
const weeds = [];
for (let i = 0; i < 14; i++) weeds.push({ x: 10 + Math.random() * (L.W - 20), h: 20 + Math.random() * 45, p: Math.random() * 6, c: i % 3 });

// ---------- state ----------
let g = L.createGame(Date.now() & 0xffff);
let mode = 'title'; // title | play | pause | over
let shake = 0, flash = 0, splashT = 0, clockT = 0;
const input = { dir: 0, targetX: NaN, cast: false };
const keys = { left: false, right: false };

// ---------- layout ----------
let dpr = 1, cw = 0, ch = 0, sc = 1, ox = 0, oy = 0;
let skyGrad, seaGrad;
function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  cw = window.innerWidth; ch = window.innerHeight;
  canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
  sc = Math.min(cw / L.W, ch / L.H);
  ox = (cw - L.W * sc) / 2; oy = (ch - L.H * sc) / 2;
  buildGradients();
}
function buildGradients() {
  const light = lightScheme.matches;
  skyGrad = ctx.createLinearGradient(0, -400, 0, L.SURFACE);
  skyGrad.addColorStop(0, light ? '#2b3d78' : '#050a1c');
  skyGrad.addColorStop(1, light ? '#e58a6a' : '#1b2a5a');
  seaGrad = ctx.createLinearGradient(0, L.SURFACE, 0, L.H + 400);
  seaGrad.addColorStop(0, light ? '#1f5f8f' : '#0f3b66');
  seaGrad.addColorStop(0.45, light ? '#123a66' : '#081f40');
  seaGrad.addColorStop(1, '#02060f');
}
lightScheme.addEventListener?.('change', buildGradients);
window.addEventListener('resize', resize);
resize();

// ---------- UI ----------
function show(id, on) { $(id).classList.toggle('hidden', !on); }
function setMode(m) {
  mode = m;
  show('title', m === 'title'); show('pause', m === 'pause'); show('over', m === 'over');
  $('pauseBtn').style.visibility = m === 'play' ? 'visible' : 'hidden';
  const focusId = m === 'title' ? 'playBtn' : m === 'pause' ? 'resumeBtn' : m === 'over' ? 'againBtn' : null;
  if (focusId) $(focusId).focus(); else canvas.focus?.();
}
function updateMute() { $('muteBtn').textContent = muted ? '🔇' : '🔊'; $('muteBtn').setAttribute('aria-label', muted ? 'Unmute sound (M)' : 'Mute sound (M)'); }
function start() {
  audio();
  g = L.createGame((Math.random() * 1e9) | 0);
  for (let i = 0; i < PN; i++) parts[i].life = 0;
  for (let i = 0; i < TN; i++) texts[i].life = 0;
  shake = flash = 0;
  input.targetX = NaN; input.cast = false;
  setMode('play');
}
$('playBtn').onclick = start;
$('againBtn').onclick = start;
$('restartBtn').onclick = start;
$('resumeBtn').onclick = () => setMode('play');
$('menuBtn').onclick = () => { $('bestTitle').textContent = best; setMode('title'); };
$('pauseBtn').onclick = () => { if (mode === 'play') setMode('pause'); };
$('muteBtn').onclick = () => { muted = !muted; store.set('lureline.mute', muted ? 1 : 0); updateMute(); if (!muted) audio(); };
$('bestTitle').textContent = best;
updateMute();

document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'play') setMode('pause'); });
window.addEventListener('blur', () => { if (mode === 'play') setMode('pause'); });

window.addEventListener('keydown', (e) => {
  const k = e.key;
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') { keys.left = true; e.preventDefault(); }
  else if (k === 'ArrowRight' || k === 'd' || k === 'D') { keys.right = true; e.preventDefault(); }
  else if (k === ' ' || k === 'ArrowDown' || k === 's' || k === 'S' || k === 'ArrowUp' || k === 'w' || k === 'W') {
    if (mode === 'play') { if (!e.repeat) input.cast = true; e.preventDefault(); }
    else if (k === ' ' && document.activeElement === document.body) { e.preventDefault(); if (mode === 'title' || mode === 'over') start(); else if (mode === 'pause') setMode('play'); }
  }
  else if (k === 'p' || k === 'P' || k === 'Escape') { if (mode === 'play') setMode('pause'); else if (mode === 'pause') setMode('play'); }
  else if (k === 'r' || k === 'R') { if (mode !== 'title') start(); }
  else if (k === 'm' || k === 'M') $('muteBtn').click();
  else if (k === 'Enter' && mode === 'play') input.cast = true;
});
window.addEventListener('keyup', (e) => {
  const k = e.key;
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') keys.left = false;
  if (k === 'ArrowRight' || k === 'd' || k === 'D') keys.right = false;
});

// pointer: drag to move the boat, tap to drop / reel
let ptr = null;
canvas.addEventListener('pointerdown', (e) => {
  if (mode !== 'play') return;
  audio();
  ptr = { id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: performance.now(), dragging: false };
  canvas.setPointerCapture?.(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!ptr || e.pointerId !== ptr.id) return;
  if (!ptr.dragging && Math.hypot(e.clientX - ptr.x0, e.clientY - ptr.y0) > 10) ptr.dragging = true;
  if (ptr.dragging) input.targetX = (e.clientX - ox) / sc;
});
function endPtr(e) {
  if (!ptr || e.pointerId !== ptr.id) return;
  if (!ptr.dragging && performance.now() - ptr.t0 < 350 && mode === 'play') input.cast = true;
  ptr = null; input.targetX = NaN;
}
canvas.addEventListener('pointerup', endPtr);
canvas.addEventListener('pointercancel', endPtr);

// ---------- events -> juice ----------
function handleEvents() {
  for (let i = 0; i < g.evN; i++) {
    const e = g.events[i];
    switch (e.type) {
      case L.EV_CAST: sfx.cast(); burst(e.x, L.SURFACE, 10, 0, 90, 300, 2); splashT = 0.3; break;
      case L.EV_HOOK: case L.EV_CHAIN:
        sfx.hook(e.a); burst(e.x, e.y, 14 + e.a * 3, e.b, 140, 0, 2.6); shake = Math.max(shake, 2 + e.a);
        if (e.type === L.EV_CHAIN) floatText(e.x, e.y - 14, '×' + e.a, COLORS[e.b], 16 + e.a * 2);
        if (e.b === L.CLOCK) floatText(e.x, e.y - 30, '+5s', COLORS[L.CLOCK], 16);
        break;
      case L.EV_BANK:
        sfx.bank(e.b); burst(e.x, L.SURFACE, 20 + e.b * 6, 3, 200, 260, 3); splashT = 0.4;
        floatText(e.x, L.SURFACE - 26, '+' + e.a + (e.b > 1 ? '  (' + e.b + ' fish)' : ''), '#ffd84a', 18 + Math.min(12, e.b * 2));
        if (e.b >= 3) { shake = Math.max(shake, 4 + e.b); flash = 0.25; }
        break;
      case L.EV_CLOCK: sfx.clock(); clockT = 0.6; floatText(e.x, e.y - 18, '+' + e.a + 's', COLORS[L.CLOCK], 18); break;
      case L.EV_SNAP: sfx.snap(); shake = 12; flash = 0.35; burst(e.x, e.y, 30, 4, 220, 0, 3); floatText(e.x, e.y - 20, 'SNAP! −' + L.SNAP_PENALTY + 's', '#ff6fa8', 20); break;
      case L.EV_BOTTOM: sfx.bottom(); burst(e.x, e.y, 8, 1, 60, 80, 2); shake = Math.max(shake, 2); break;
      case L.EV_TICK: sfx.tick(); break;
      case L.EV_EMPTY: sfx.empty(); break;
      case L.EV_OVER: sfx.over(); gameOver(); break;
    }
  }
  L.clearEvents(g);
}
function gameOver() {
  const isBest = g.score > best;
  if (isBest) { best = g.score; store.set('lureline.best', best); }
  $('finalScore').textContent = g.score;
  $('stFish').textContent = g.caught; $('stHaul').textContent = g.bestHaul;
  $('stSnaps').textContent = g.snaps; $('stBest').textContent = best;
  $('bestTitle').textContent = best;
  show('newBest', isBest && g.score > 0);
  setTimeout(() => { if (g.over) setMode('over'); }, 700);
  mode = 'ending';
}

// ---------- drawing ----------
function drawFish(f, x, y, dir, wob) {
  const k = f.kind, r = f.r, col = COLORS[k];
  ctx.globalAlpha = 0.5;
  ctx.drawImage(glows[k], x - r * 2.6, y - r * 2.6, r * 5.2, r * 5.2);
  ctx.globalAlpha = 1;
  ctx.fillStyle = col;
  if (k === L.JELLY) {
    ctx.beginPath(); ctx.arc(x, y, r, Math.PI, 0); ctx.quadraticCurveTo(x, y + r * 0.5, x - r, y); ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 1.6; ctx.globalAlpha = 0.8;
    for (let t = -2; t <= 2; t++) {
      const tx = x + t * r * 0.38;
      ctx.beginPath(); ctx.moveTo(tx, y + 2);
      ctx.quadraticCurveTo(tx + Math.sin(wob + t) * 5, y + r * 0.9, tx + Math.sin(wob * 1.3 + t) * 3, y + r * 1.6);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#ffffff55'; ctx.beginPath(); ctx.arc(x - r * 0.35, y - r * 0.45, r * 0.22, 0, 6.283); ctx.fill();
    return;
  }
  const tail = Math.sin(wob * 2.2) * r * 0.35;
  ctx.beginPath();
  ctx.ellipse(x, y, r * 1.25, r * 0.72, 0, 0, 6.283);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x - dir * r * 1.05, y);
  ctx.lineTo(x - dir * r * 1.9, y - r * 0.7 + tail);
  ctx.lineTo(x - dir * r * 1.9, y + r * 0.7 + tail);
  ctx.closePath(); ctx.fill();
  if (k === L.CLOCK) {
    ctx.strokeStyle = '#0b2a1d'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(x, y, r * 0.45, 0, 6.283); ctx.moveTo(x, y); ctx.lineTo(x, y - r * 0.35); ctx.moveTo(x, y); ctx.lineTo(x + r * 0.25, y); ctx.stroke();
  } else if (k === L.LANTERN) {
    ctx.strokeStyle = col; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(x + dir * r * 0.6, y - r * 0.6); ctx.quadraticCurveTo(x + dir * r * 1.4, y - r * 1.6, x + dir * r * 1.7, y - r * 0.9); ctx.stroke();
    ctx.fillStyle = '#fff6c8'; ctx.beginPath(); ctx.arc(x + dir * r * 1.7, y - r * 0.9, 2.2, 0, 6.283); ctx.fill();
  } else if (k === L.GOLD) {
    ctx.fillStyle = '#fff8d8'; ctx.beginPath(); ctx.arc(x - dir * r * 0.2, y - r * 0.2, r * 0.25, 0, 6.283); ctx.fill();
  }
  ctx.fillStyle = '#0a1426';
  ctx.beginPath(); ctx.arc(x + dir * r * 0.65, y - r * 0.12, Math.max(1.6, r * 0.14), 0, 6.283); ctx.fill();
}

function drawBoat(x, t) {
  const bob = Math.sin(t * 2.2) * 1.8, tilt = g.boatVX * 0.0006;
  ctx.save(); ctx.translate(x, L.SURFACE - 4 + bob); ctx.rotate(tilt);
  ctx.fillStyle = '#c96a3f';
  ctx.beginPath(); ctx.moveTo(-26, -10); ctx.lineTo(26, -10); ctx.lineTo(18, 6); ctx.lineTo(-18, 6); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#8f4426'; ctx.fillRect(-26, -12, 52, 4);
  // angler
  ctx.fillStyle = '#ffd84a'; ctx.beginPath(); ctx.arc(-6, -20, 6, 0, 6.283); ctx.fill();
  ctx.fillStyle = '#2c3e70'; ctx.fillRect(-11, -16, 10, 7);
  ctx.fillStyle = '#ffe7a8'; ctx.beginPath(); ctx.arc(-4, -21, 3.2, 0, 6.283); ctx.fill();
  // rod
  ctx.strokeStyle = '#e9dcc0'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-2, -14); ctx.lineTo(2, -30); ctx.stroke();
  // lamp
  ctx.globalAlpha = 0.6; ctx.drawImage(hookGlow, 10, -40, 24, 24); ctx.globalAlpha = 1;
  ctx.fillStyle = '#fff2b0'; ctx.beginPath(); ctx.arc(22, -28, 3, 0, 6.283); ctx.fill();
  ctx.strokeStyle = '#8f4426'; ctx.beginPath(); ctx.moveTo(18, -10); ctx.lineTo(22, -25); ctx.stroke();
  ctx.restore();
}

let lastT = performance.now(), acc = 0, clock = 0;
const STEP = 1 / 120;

function frame(now) {
  let dt = (now - lastT) / 1000; lastT = now;
  if (dt > 0.05) dt = 0.05;
  clock += dt;
  if (mode === 'play') {
    input.dir = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    acc += dt;
    while (acc >= STEP) {
      L.step(g, STEP, input);
      input.cast = false;
      handleEvents();
      acc -= STEP;
      if (g.over) break;
    }
  } else acc = 0;
  const live = mode === 'play' || mode === 'ending' || mode === 'title';
  if (live) updateFx(dt);
  render(clock);
  requestAnimationFrame(frame);
}

function updateFx(dt) {
  for (let i = 0; i < PN; i++) {
    const p = parts[i]; if (p.life <= 0) continue;
    p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.grav * dt; p.vx *= 0.97; p.vy *= p.grav ? 1 : 0.97;
  }
  for (let i = 0; i < TN; i++) { const t = texts[i]; if (t.life > 0) { t.life -= dt; t.y -= 26 * dt; } }
  for (let i = 0; i < BN; i++) {
    const b = bubbles[i]; b.y -= b.v * dt;
    if (b.y < L.SURFACE) { b.y = L.FLOOR; b.x = Math.random() * L.W; }
  }
  shake *= Math.pow(0.02, dt); if (shake < 0.1) shake = 0;
  flash = Math.max(0, flash - dt); splashT = Math.max(0, splashT - dt); clockT = Math.max(0, clockT - dt);
  if (mode === 'title') { // idle demo: fish swim around
    g.t += 0; for (let i = 0; i < g.fish.length; i++) { const f = g.fish[i]; if (!f.active) continue; f.phase += dt * 4; f.x += f.vx * dt; if (f.x < -40) f.x = L.W + 30; if (f.x > L.W + 40) f.x = -30; f.y = f.baseY + Math.sin(f.phase) * 3; }
  }
}

function render(t) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const sx = shake ? (Math.random() - 0.5) * shake : 0, sy = shake ? (Math.random() - 0.5) * shake : 0;
  ctx.setTransform(dpr * sc, 0, 0, dpr * sc, dpr * (ox + sx), dpr * (oy + sy));
  const left = -ox / sc - 20, right = L.W + ox / sc + 20, top = -oy / sc - 20, bot = L.H + oy / sc + 20;
  // sky
  ctx.fillStyle = skyGrad; ctx.fillRect(left, top, right - left, L.SURFACE - top);
  ctx.fillStyle = '#fff';
  for (let i = 0; i < stars.length; i++) { const s = stars[i]; ctx.globalAlpha = 0.4 + 0.4 * Math.sin(t * 1.5 + s.p); ctx.fillRect(s.x, s.y, s.r, s.r); }
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#f4ecd0'; ctx.beginPath(); ctx.arc(292, 44, 18, 0, 6.283); ctx.fill();
  ctx.fillStyle = lightScheme.matches ? '#a7708c' : '#16244f'; ctx.beginPath(); ctx.arc(300, 39, 16, 0, 6.283); ctx.fill();
  // sea
  ctx.fillStyle = seaGrad; ctx.fillRect(left, L.SURFACE, right - left, bot - L.SURFACE);
  // floor
  ctx.fillStyle = '#071226'; ctx.beginPath(); ctx.moveTo(left, bot);
  ctx.lineTo(left, L.FLOOR + 4);
  for (let x = 0; x <= L.W; x += 30) ctx.lineTo(x, L.FLOOR + 4 + Math.sin(x * 0.05) * 4);
  ctx.lineTo(right, L.FLOOR + 4); ctx.lineTo(right, bot); ctx.closePath(); ctx.fill();
  ctx.lineWidth = 3; ctx.lineCap = 'round';
  for (let i = 0; i < weeds.length; i++) {
    const w = weeds[i]; ctx.strokeStyle = w.c === 0 ? '#1d5a52' : w.c === 1 ? '#2a4a70' : '#3b3570';
    ctx.beginPath(); ctx.moveTo(w.x, L.FLOOR + 6);
    ctx.quadraticCurveTo(w.x + Math.sin(t + w.p) * 8, L.FLOOR - w.h * 0.5, w.x + Math.sin(t * 1.2 + w.p) * 10, L.FLOOR - w.h); ctx.stroke();
  }
  // bubbles
  ctx.strokeStyle = 'rgba(190,225,255,0.35)'; ctx.lineWidth = 1;
  for (let i = 0; i < BN; i++) { const b = bubbles[i]; ctx.beginPath(); ctx.arc(b.x + Math.sin(t * 2 + i) * 2, b.y, b.r, 0, 6.283); ctx.stroke(); }
  // light shafts from the hook lamp
  const showHook = mode !== 'title';
  const hx = g.boatX, hy = g.hookY;
  // fish
  for (let i = 0; i < g.fish.length; i++) {
    const f = g.fish[i]; if (!f.active) continue;
    drawFish(f, f.x, f.y, f.vx > 0 ? 1 : -1, f.phase);
  }
  // line + hook
  if (showHook) {
    const snapped = g.hookState === L.HOOK_SNAP;
    ctx.strokeStyle = snapped ? 'rgba(255,111,168,0.5)' : 'rgba(230,240,255,0.75)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(hx + 2 + g.boatVX * 0.002, L.SURFACE - 34); ctx.lineTo(hx, snapped ? L.SURFACE + 10 : hy); ctx.stroke();
    if (!snapped) {
      const gs = 90 + g.catchN * 10;
      ctx.globalAlpha = 0.55; ctx.drawImage(hookGlow, hx - gs / 2, hy - gs / 2, gs, gs); ctx.globalAlpha = 1;
      // dangling catch
      for (let c = 0; c < g.catchN; c++) {
        const k = g.catchKinds[c], r = L.KINDS[k].r * 0.8;
        const cy = hy + 12 + c * 11, cx = hx + Math.sin(t * 6 + c) * 3;
        ctx.fillStyle = COLORS[k];
        ctx.beginPath(); ctx.ellipse(cx, cy, r * 0.6, r, Math.sin(t * 5 + c) * 0.4, 0, 6.283); ctx.fill();
      }
      ctx.strokeStyle = '#dfe7f5'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(hx + 3, hy + 3, 4, Math.PI * 0.1, Math.PI * 1.05); ctx.stroke();
      ctx.fillStyle = '#fff2b0'; ctx.beginPath(); ctx.arc(hx, hy - 2, 3.5, 0, 6.283); ctx.fill();
      if (g.catchN > 1) {
        ctx.fillStyle = '#ffd84a'; ctx.font = 'bold 14px system-ui, sans-serif'; ctx.textAlign = 'left';
        ctx.fillText('×' + g.catchN, hx + 12, hy - 6);
      }
    }
  }
  // surface waves
  ctx.fillStyle = 'rgba(170,210,255,0.25)';
  ctx.beginPath(); ctx.moveTo(left, L.SURFACE + 4);
  for (let x = Math.floor(left / 12) * 12; x <= right; x += 12) ctx.lineTo(x, L.SURFACE + Math.sin(x * 0.08 + t * 2) * 2 + (splashT && Math.abs(x - hx) < 30 ? -splashT * 14 * (1 - Math.abs(x - hx) / 30) : 0));
  ctx.lineTo(right, L.SURFACE + 6); ctx.lineTo(left, L.SURFACE + 6); ctx.closePath(); ctx.fill();
  drawBoat(mode === 'title' ? L.W / 2 + Math.sin(t * 0.4) * 60 : g.boatX, t);
  // particles
  for (let i = 0; i < PN; i++) {
    const p = parts[i]; if (p.life <= 0) continue;
    ctx.globalAlpha = p.life / p.max; ctx.fillStyle = COLORS[p.c];
    const s = p.s * (0.5 + 0.5 * p.life / p.max);
    ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s);
  }
  ctx.globalAlpha = 1;
  // floating texts
  ctx.textAlign = 'center';
  for (let i = 0; i < TN; i++) {
    const tx = texts[i]; if (tx.life <= 0) continue;
    ctx.globalAlpha = Math.min(1, tx.life * 2); ctx.fillStyle = tx.color;
    ctx.font = 'bold ' + tx.size + 'px system-ui, sans-serif';
    ctx.fillText(tx.text, tx.x < 60 ? 60 : tx.x > L.W - 60 ? L.W - 60 : tx.x, tx.y);
  }
  ctx.globalAlpha = 1;
  if (flash > 0) { ctx.fillStyle = 'rgba(255,255,255,' + (flash * 0.5).toFixed(3) + ')'; ctx.fillRect(left, top, right - left, bot - top); }
  // HUD
  if (mode !== 'title') {
    ctx.setTransform(dpr * sc, 0, 0, dpr * sc, dpr * ox, dpr * oy);
    ctx.textAlign = 'left'; ctx.fillStyle = '#eaf2ff'; ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillText(String(g.score), 14, 30);
    ctx.font = '12px system-ui, sans-serif'; ctx.fillStyle = '#9db0d3';
    ctx.fillText('BEST ' + Math.max(best, g.score), 14, 46);
    const secs = Math.ceil(g.timeLeft);
    ctx.textAlign = 'center'; ctx.font = 'bold ' + (20 + clockT * 10) + 'px system-ui, sans-serif';
    ctx.fillStyle = clockT > 0 ? '#6dffb0' : secs <= 10 ? (secs % 2 ? '#ff6fa8' : '#ffd0e0') : '#eaf2ff';
    ctx.fillText(secs + 's', L.W / 2, 30);
    // time bar
    ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(L.W / 2 - 50, 38, 100, 4);
    ctx.fillStyle = secs <= 10 ? '#ff6fa8' : '#6dffb0'; ctx.fillRect(L.W / 2 - 50, 38, 100 * Math.min(1, g.timeLeft / L.ROUND_TIME), 4);
    if (g.t < 4 && mode === 'play') {
      ctx.globalAlpha = Math.min(1, 4 - g.t); ctx.fillStyle = '#eaf2ff'; ctx.font = '14px system-ui, sans-serif';
      ctx.fillText(coarse.matches ? 'Tap to drop · drag to steer · tap again to reel' : 'Space to drop · ← → steer · Space again to reel', L.W / 2, L.SURFACE + 36);
      ctx.globalAlpha = 1;
    }
  }
}

setMode('title');
requestAnimationFrame(frame);
