import * as L from './logic.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');
const scoreEl = $('score'), bestEl = $('best');
const overlay = $('overlay'), ovTitle = $('ovTitle'), ovText = $('ovText'), ovStats = $('ovStats'), ovBtn = $('ovBtn');
const pauseBtn = $('pauseBtn'), muteBtn = $('muteBtn');
const touchEl = $('touch');
const zoneEls = { left: touchEl.querySelector('.left'), mid: touchEl.querySelector('.mid'), right: touchEl.querySelector('.right') };

const BEST_KEY = 'spore-hop.best', MUTE_KEY = 'spore-hop.muted';
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};
let best = +store.get(BEST_KEY) || 0;
let muted = store.get(MUTE_KEY) === '1';
bestEl.textContent = best;

if (matchMedia('(pointer: coarse)').matches) document.body.classList.add('is-touch');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------------- audio ---------------- */
let actx = null, master = null, noiseBuf = null;
function ensureAudio() {
  if (actx) { if (actx.state === 'suspended') actx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  actx = new AC();
  master = actx.createGain();
  master.gain.value = muted ? 0 : 0.5;
  master.connect(actx.destination);
  noiseBuf = actx.createBuffer(1, actx.sampleRate * 0.4, actx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
}
function tone(f0, f1, dur, type = 'sine', vol = 0.3, delay = 0) {
  if (!actx || muted) return;
  const t = actx.currentTime + delay;
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol = 0.3, freq = 1200) {
  if (!actx || muted) return;
  const t = actx.currentTime;
  const s = actx.createBufferSource(), f = actx.createBiquadFilter(), g = actx.createGain();
  s.buffer = noiseBuf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.8;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(master);
  s.start(t); s.stop(t + dur);
}
let bouncePitch = 0, dewStreak = 0, dewTimer = 0;
const sfx = {
  bounce() { const f = 300 + bouncePitch * 18; tone(f, f * 1.7, 0.12, 'sine', 0.25); bouncePitch = (bouncePitch + 1) % 12; },
  puff() { tone(240, 900, 0.32, 'triangle', 0.3); tone(480, 1500, 0.25, 'sine', 0.12, 0.04); },
  slam() { tone(700, 140, 0.16, 'square', 0.08); },
  slamLand() { noise(0.18, 0.35, 300); tone(160, 520, 0.2, 'triangle', 0.3); },
  crack() { noise(0.22, 0.4, 1800); tone(220, 90, 0.18, 'sawtooth', 0.08); },
  dew() { const f = 880 * Math.pow(1.0595, Math.min(dewStreak, 12) * 2); tone(f, f * 1.5, 0.12, 'sine', 0.2); tone(f * 1.5, f * 2, 0.1, 'sine', 0.1, 0.06); },
  stomp() { tone(180, 760, 0.16, 'square', 0.12); noise(0.1, 0.25, 900); },
  die() { tone(420, 55, 0.7, 'sawtooth', 0.16); noise(0.5, 0.25, 500); },
};
function setMuted(m) {
  muted = m;
  store.set(MUTE_KEY, m ? '1' : '0');
  muteBtn.textContent = m ? '🔇' : '🔊';
  muteBtn.setAttribute('aria-label', m ? 'Unmute sound (M)' : 'Mute sound (M)');
  if (master) master.gain.value = m ? 0 : 0.5;
}
setMuted(muted);

/* ---------------- view ---------------- */
let cw = 0, ch = 0, dpr = 1, scale = 1, offX = 0, viewH = 600;
let bgGrad = null, fogGrad = null, sideGrad = null;
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  cw = window.innerWidth; ch = window.innerHeight;
  canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
  scale = Math.min(cw / L.W, ch / 560);
  offX = (cw - L.W * scale) / 2;
  viewH = ch / scale;
  bgGrad = ctx.createLinearGradient(0, 0, 0, ch);
  bgGrad.addColorStop(0, '#1d1640');
  bgGrad.addColorStop(0.6, '#2c1d55');
  bgGrad.addColorStop(1, '#45256a');
  // fog gradient in local units: 0 = fog line, positive = below (screen down)
  fogGrad = ctx.createLinearGradient(0, -120, 0, 80);
  fogGrad.addColorStop(0, 'rgba(176, 120, 230, 0)');
  fogGrad.addColorStop(0.45, 'rgba(176, 120, 230, 0.35)');
  fogGrad.addColorStop(0.75, 'rgba(214, 170, 255, 0.85)');
  fogGrad.addColorStop(1, 'rgba(236, 214, 255, 0.95)');
  sideGrad = ctx.createLinearGradient(0, 0, 0, ch);
  sideGrad.addColorStop(0, '#100c26');
  sideGrad.addColorStop(1, '#1d1238');
}
window.addEventListener('resize', resize);
resize();

/* ---------------- decor (precomputed, no per-frame allocation) ---------------- */
const STARS = new Float32Array(90 * 3);
for (let i = 0; i < 90; i++) { STARS[i * 3] = Math.random(); STARS[i * 3 + 1] = Math.random(); STARS[i * 3 + 2] = Math.random(); }
const TREES = [];
for (let layer = 0; layer < 2; layer++) {
  for (let i = 0; i < 7; i++) TREES.push({ layer, x: (i + Math.random() * 0.6) / 7 * L.W * 1.4 - L.W * 0.2, y: Math.random() * 1400, w: 50 + Math.random() * 70 + layer * 30, h: 160 + Math.random() * 220 });
}
const TINTS = [];
for (let i = 0; i <= 20; i++) {
  const k = i / 20; // deeper night as you climb
  TINTS.push(`rgba(${Math.round(8 + 10 * k)}, ${Math.round(10 + 6 * k)}, ${Math.round(40 + 30 * k)}, ${(0.65 * k).toFixed(3)})`);
}
const CAP_COL = ['#f2a65a', '#5ad1c8', '#8d8aa0', '#ff7eb6'];
const CAP_DARK = ['#b8652a', '#2f8f8c', '#5c5970', '#c44a86'];
const CAP_SPOT = ['#ffe9c7', '#d9fff8', '#6e6b80', '#ffe0ef'];

/* ---------------- particles ---------------- */
const PCOLORS = ['#ffd08a', '#8ff3ff', '#ff7eb6', '#b7f36b', '#c6b8ff', '#ffffff', '#8d8aa0', '#a66bff'];
const MAXP = 260;
const parts = [];
for (let i = 0; i < MAXP; i++) parts.push({ on: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 2, c: 0, grav: 0 });
let pHead = 0;
function burst(x, y, n, speed, c, size = 3, grav = 600, upBias = 0) {
  for (let i = 0; i < n; i++) {
    const p = parts[pHead]; pHead = (pHead + 1) % MAXP;
    const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.7);
    p.on = true; p.x = x; p.y = y; p.vx = Math.cos(a) * s; p.vy = Math.sin(a) * s + upBias;
    p.max = p.life = 0.4 + Math.random() * 0.5; p.size = size * (0.6 + Math.random() * 0.8); p.c = c; p.grav = grav;
  }
}
const TEXTS = [];
for (let i = 0; i < 10; i++) TEXTS.push({ on: false, x: 0, y: 0, life: 0, s: '', c: '#fff' });
let tHead = 0;
function popText(x, y, s, c) { const t = TEXTS[tHead]; tHead = (tHead + 1) % TEXTS.length; t.on = true; t.x = x; t.y = y; t.life = 1; t.s = s; t.c = c; }

/* ---------------- state ---------------- */
let game = null;
let state = 'title'; // title | play | pause | over
let camY = -120, shake = 0, flash = 0, lastScore = -1, overT = 0;
const input = { dir: 0, slam: false };
const keys = { left: false, right: false };
const touchDir = new Map();

function newGame() {
  game = L.createGame((Math.random() * 2 ** 31) | 0);
  camY = -viewH * 0.3;
  shake = 0; flash = 0; lastScore = -1; bouncePitch = 0; dewStreak = 0;
  for (const p of parts) p.on = false;
  for (const t of TEXTS) t.on = false;
}
newGame();

function showOverlay(kind) {
  overlay.hidden = false;
  if (kind === 'pause') {
    ovTitle.textContent = 'Paused';
    ovText.textContent = 'Take a breath — the fog waits for you.';
    ovStats.hidden = true;
    ovBtn.textContent = 'Resume';
  } else if (kind === 'over') {
    const s = L.score(game), isBest = s > best;
    if (isBest) { best = s; store.set(BEST_KEY, String(best)); bestEl.textContent = best; }
    ovTitle.textContent = 'Lost in the fog';
    ovText.textContent = 'Steer for the next cap and slam down to outrun the fog.';
    ovStats.hidden = false;
    ovStats.innerHTML = `<div><b>${s}</b><span>score</span></div><div><b>${L.height(game)} m</b><span>height</span></div>` +
      `<div><b>${game.dewCount}</b><span>dew</span></div><div><b>${game.stomps}</b><span>wasps stomped</span></div>` +
      (isBest ? '<div class="newbest">New best!</div>' : `<div class="newbest" style="border-color:var(--panel-line);color:var(--muted)">Best ${best}</div>`);
    ovBtn.textContent = 'Play again';
  }
  setTimeout(() => ovBtn.focus(), 0);
}
function setState(s) {
  state = s;
  document.body.classList.toggle('playing', s === 'play');
  pauseBtn.textContent = s === 'pause' ? '▶' : '❚❚';
  pauseBtn.setAttribute('aria-label', s === 'pause' ? 'Resume (P)' : 'Pause (P)');
  if (s === 'play') overlay.hidden = true;
  else if (s === 'pause' || s === 'over') showOverlay(s);
}
function start() {
  ensureAudio();
  if (state === 'pause') { setState('play'); return; }
  newGame();
  setState('play');
}
function togglePause() {
  if (state === 'play') setState('pause');
  else if (state === 'pause') { ensureAudio(); setState('play'); }
}
function restart() { ensureAudio(); newGame(); setState('play'); }

ovBtn.addEventListener('click', start);
pauseBtn.addEventListener('click', (e) => { e.stopPropagation(); togglePause(); pauseBtn.blur(); });
muteBtn.addEventListener('click', (e) => { e.stopPropagation(); ensureAudio(); setMuted(!muted); muteBtn.blur(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'play') setState('pause'); });
window.addEventListener('blur', () => { keys.left = keys.right = false; });

/* ---------------- keyboard ---------------- */
window.addEventListener('keydown', (e) => {
  const k = e.key;
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') { keys.left = true; e.preventDefault(); }
  else if (k === 'ArrowRight' || k === 'd' || k === 'D') { keys.right = true; e.preventDefault(); }
  else if (k === 'ArrowDown' || k === 's' || k === 'S' || k === ' ') {
    if (state === 'play') { if (!e.repeat) input.slam = true; e.preventDefault(); }
    else if (k === ' ' && document.activeElement !== ovBtn) { e.preventDefault(); start(); }
  }
  else if (k === 'p' || k === 'P' || k === 'Escape') togglePause();
  else if (k === 'r' || k === 'R') restart();
  else if (k === 'm' || k === 'M') { ensureAudio(); setMuted(!muted); }
  else if (k === 'Enter' && state !== 'play' && document.activeElement !== ovBtn) start();
});
window.addEventListener('keyup', (e) => {
  const k = e.key;
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') keys.left = false;
  else if (k === 'ArrowRight' || k === 'd' || k === 'D') keys.right = false;
});

/* ---------------- touch / pointer ---------------- */
function zoneFor(x) { return x < cw * 0.36 ? -1 : x > cw * 0.64 ? 1 : 0; }
const pStart = new Map();
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch') document.body.classList.add('is-touch');
  if (state !== 'play') return;
  ensureAudio();
  canvas.setPointerCapture?.(e.pointerId);
  const z = zoneFor(e.clientX);
  touchDir.set(e.pointerId, z);
  pStart.set(e.pointerId, e.clientY);
  if (z === 0) input.slam = true;
});
canvas.addEventListener('pointermove', (e) => {
  if (!touchDir.has(e.pointerId)) return;
  const z = zoneFor(e.clientX);
  if (z !== 0) touchDir.set(e.pointerId, z);
  const y0 = pStart.get(e.pointerId);
  if (y0 !== undefined && e.clientY - y0 > 40) { input.slam = true; pStart.set(e.pointerId, Infinity); }
});
function endPointer(e) { touchDir.delete(e.pointerId); pStart.delete(e.pointerId); }
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
window.addEventListener('touchstart', () => document.body.classList.add('is-touch'), { once: true, passive: true });
overlay.addEventListener('pointerdown', (e) => { if (e.target === overlay && state !== 'play') start(); });

function readDir() {
  let d = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  let l = false, r = false, m = false;
  for (const z of touchDir.values()) { if (z < 0) l = true; else if (z > 0) r = true; else m = true; }
  if (d === 0) d = (r ? 1 : 0) - (l ? 1 : 0);
  zoneEls.left.classList.toggle('on', l);
  zoneEls.right.classList.toggle('on', r);
  zoneEls.mid.classList.toggle('on', m);
  return d;
}

/* ---------------- events -> juice ---------------- */
function handleEvents() {
  const g = game;
  for (let i = 0; i < g.evN; i++) {
    const e = g.events[i];
    switch (e.type) {
      case L.EV_BOUNCE: burst(e.x, e.y, 8, 160, 0, 3, 500, 60); sfx.bounce(); break;
      case L.EV_PUFF: burst(e.x, e.y, 26, 320, 2, 4, 400, 120); shake = Math.max(shake, 6); sfx.puff(); popText(e.x, e.y + 40, 'POOF!', '#ff7eb6'); break;
      case L.EV_SLAM_LAND: burst(e.x, e.y, 22, 300, 3, 3.5, 600, 80); shake = Math.max(shake, 8); sfx.slamLand(); break;
      case L.EV_SLAM: sfx.slam(); break;
      case L.EV_CRACK: burst(e.x, e.y, 18, 200, 6, 4, 900); shake = Math.max(shake, 4); sfx.crack(); break;
      case L.EV_DEW:
        dewStreak = dewTimer > 0 ? dewStreak + 1 : 0; dewTimer = 2.2;
        burst(e.x, e.y, 12, 180, 1, 2.5, 200); sfx.dew(); popText(e.x, e.y + 20, '+' + L.DEW_POINTS, '#8ff3ff'); break;
      case L.EV_STOMP: burst(e.x, e.y, 24, 280, 7, 3, 700); shake = Math.max(shake, 7); flash = 0.25; sfx.stomp(); popText(e.x, e.y + 26, '+' + L.STOMP_POINTS, '#c6b8ff'); break;
      case L.EV_DIE: burst(e.x, e.y, 40, 360, 3, 4, 300); shake = 14; flash = 0.5; sfx.die(); break;
    }
  }
  L.clearEvents(g);
}

/* ---------------- loop ---------------- */
const DT = 1 / 120;
let acc = 0, last = performance.now(), time = 0;
function frame(now) {
  let dt = (now - last) / 1000; last = now;
  if (dt > 0.1) dt = 0.1;
  time += dt;
  const g = game;
  if (state === 'play') {
    input.dir = readDir();
    acc += dt;
    while (acc >= DT) {
      L.step(g, DT, input);
      input.slam = false;
      acc -= DT;
      if (g.over) break;
    }
    handleEvents();
    if (g.over) { acc = 0; overT = 0; setState('over'); }
  } else {
    acc = 0; input.slam = false;
    if (state === 'title') { // idle demo bounce on the starting ledge
      const p = g.player;
      p.vy -= L.GRAVITY * dt; p.y += p.vy * dt;
      if (p.y < L.R) { p.y = L.R; p.vy = L.BOUNCE * 0.55; p.land = 1; }
      if (p.land > 0) p.land = Math.max(0, p.land - dt * 4);
    }
  }
  // camera
  const p = g.player;
  const target = Math.max(p.y - viewH * 0.42, g.fogY - viewH * 0.12, -viewH * 0.3);
  camY += (target - camY) * (1 - Math.exp(-dt * 6));
  if (state === 'title') camY = -viewH * 0.3;
  // juice timers
  if (state !== 'pause') {
    shake = Math.max(0, shake - dt * 30);
    flash = Math.max(0, flash - dt * 2);
    dewTimer -= dt;
    updateParticles(dt);
  }
  const sc = L.score(g);
  if (sc !== lastScore) { scoreEl.textContent = sc; lastScore = sc; }
  draw();
  requestAnimationFrame(frame);
}
function updateParticles(dt) {
  for (let i = 0; i < MAXP; i++) {
    const q = parts[i]; if (!q.on) continue;
    q.life -= dt; if (q.life <= 0) { q.on = false; continue; }
    q.vy -= q.grav * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= 0.985;
  }
  for (let i = 0; i < TEXTS.length; i++) {
    const t = TEXTS[i]; if (!t.on) continue;
    t.life -= dt * 1.2; t.y += 50 * dt; if (t.life <= 0) t.on = false;
  }
}

/* ---------------- drawing ---------------- */
const sx = (x) => offX + x * scale;
const sy = (y) => ch - (y - camY) * scale;

function draw() {
  const g = game;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = sideGrad; ctx.fillRect(0, 0, cw, ch);
  let shx = 0, shy = 0;
  if (shake > 0 && !reduceMotion) { shx = (Math.random() - 0.5) * shake; shy = (Math.random() - 0.5) * shake; }
  ctx.save();
  ctx.translate(shx, shy);
  ctx.beginPath(); ctx.rect(offX, 0, L.W * scale, ch); ctx.clip();

  // sky
  ctx.fillStyle = bgGrad; ctx.fillRect(offX, 0, L.W * scale, ch);
  const k = Math.min(20, Math.max(0, Math.floor(camY / 600)));
  ctx.fillStyle = TINTS[k]; ctx.fillRect(offX, 0, L.W * scale, ch);
  // stars (more as you climb)
  const starAlpha = Math.min(1, 0.25 + camY / 6000);
  ctx.fillStyle = '#fff6e6';
  for (let i = 0; i < 90; i++) {
    const x = STARS[i * 3] * L.W, yy = ((STARS[i * 3 + 1] * viewH * 1.2 - camY * 0.05) % (viewH * 1.2) + viewH * 1.2) % (viewH * 1.2);
    ctx.globalAlpha = starAlpha * (0.4 + 0.6 * Math.abs(Math.sin(time * (0.5 + STARS[i * 3 + 2]) + i)));
    ctx.fillRect(sx(x), yy * scale - 10, 1.6, 1.6);
  }
  ctx.globalAlpha = 1;
  // parallax giant mushrooms
  for (let i = 0; i < TREES.length; i++) {
    const t = TREES[i];
    const par = t.layer === 0 ? 0.25 : 0.5;
    const span = 1400;
    let wy = ((t.y - camY * par) % span + span) % span - 300; // screen-relative world height
    const x = sx(t.x), baseY = ch - wy * scale, w = t.w * scale, h = t.h * scale;
    ctx.fillStyle = t.layer === 0 ? 'rgba(70, 44, 120, 0.45)' : 'rgba(52, 30, 96, 0.7)';
    ctx.fillRect(x - w * 0.09, baseY - h, w * 0.18, h + 400);
    ctx.beginPath();
    ctx.ellipse(x, baseY - h, w * 0.6, w * 0.32, 0, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = t.layer === 0 ? 'rgba(143, 243, 255, 0.06)' : 'rgba(255, 208, 138, 0.08)';
    ctx.beginPath(); ctx.arc(x, baseY - h - w * 0.1, w * 0.5, 0, Math.PI * 2); ctx.fill();
  }

  // dew
  for (let i = 0; i < g.dew.length; i++) {
    const d = g.dew[i]; if (!d.active) continue;
    const x = sx(d.x), y = sy(d.y + Math.sin(time * 3 + d.phase) * 4);
    if (y < -30 || y > ch + 30) continue;
    const r = 7 * scale;
    ctx.fillStyle = 'rgba(143, 243, 255, 0.18)';
    ctx.beginPath(); ctx.arc(x, y, r * (2 + 0.3 * Math.sin(time * 5 + d.phase)), 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#8ff3ff';
    ctx.beginPath(); ctx.moveTo(x, y - r * 1.6); ctx.quadraticCurveTo(x + r, y - r * 0.2, x, y + r); ctx.quadraticCurveTo(x - r, y - r * 0.2, x, y - r * 1.6); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.fillRect(x - r * 0.35, y - r * 0.4, r * 0.3, r * 0.3);
  }

  // caps
  for (let i = 0; i < g.caps.length; i++) {
    const c = g.caps[i]; if (!c.active) continue;
    const y = sy(c.y); if (y < -60 || y > ch + 80) continue;
    drawCap(c, sx(c.x), y);
  }

  // wasps
  for (let i = 0; i < g.wasps.length; i++) {
    const w = g.wasps[i]; if (!w.active) continue;
    const y = sy(w.y); if (y < -40 || y > ch + 40) continue;
    drawWasp(sx(w.x), y, w.phase, w.vx);
  }

  // player (with wrap ghost)
  const p = g.player;
  if (!(state === 'over' && g.over)) {
    drawPlayer(p, sx(p.x), sy(p.y));
    if (p.x < L.R * 2) drawPlayer(p, sx(p.x + L.W), sy(p.y));
    else if (p.x > L.W - L.R * 2) drawPlayer(p, sx(p.x - L.W), sy(p.y));
  }

  // particles
  for (let i = 0; i < MAXP; i++) {
    const q = parts[i]; if (!q.on) continue;
    ctx.globalAlpha = q.life / q.max;
    ctx.fillStyle = PCOLORS[q.c];
    const s = q.size * scale;
    ctx.fillRect(sx(q.x) - s / 2, sy(q.y) - s / 2, s, s);
  }
  ctx.globalAlpha = 1;
  // floating text
  ctx.textAlign = 'center';
  ctx.font = `700 ${Math.round(15 * scale)}px "Trebuchet MS", system-ui, sans-serif`;
  for (let i = 0; i < TEXTS.length; i++) {
    const t = TEXTS[i]; if (!t.on) continue;
    ctx.globalAlpha = Math.min(1, t.life * 2);
    ctx.fillStyle = t.c; ctx.fillText(t.s, sx(t.x), sy(t.y));
  }
  ctx.globalAlpha = 1;

  // fog
  const fy = sy(g.fogY + Math.sin(time * 1.3) * 6);
  if (fy < ch + 130) {
    ctx.save();
    ctx.translate(0, fy);
    ctx.fillStyle = fogGrad;
    ctx.fillRect(offX, -120, L.W * scale, 200);
    ctx.fillStyle = 'rgba(236, 214, 255, 0.95)';
    ctx.fillRect(offX, 79, L.W * scale, Math.max(0, ch - fy));
    // fog puffs
    ctx.fillStyle = 'rgba(226, 196, 255, 0.55)';
    for (let i = 0; i < 9; i++) {
      const px = offX + ((i * 53 + time * (12 + i * 3)) % (L.W + 60) - 30) * scale;
      ctx.beginPath(); ctx.arc(px, -10 + Math.sin(time * 2 + i) * 8, (22 + (i % 3) * 8) * scale, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    // danger warning
    const gap = g.player.y - g.fogY;
    if (state === 'play' && gap < 220) {
      ctx.fillStyle = 'rgba(255, 126, 182,' + ((1 - gap / 220) * 0.25).toFixed(3) + ')';
      ctx.fillRect(offX, 0, L.W * scale, ch);
    }
  }
  if (flash > 0) { ctx.fillStyle = 'rgba(255,255,255,' + (flash * 0.5).toFixed(3) + ')'; ctx.fillRect(offX, 0, L.W * scale, ch); }
  ctx.restore();

  // playfield edge glow
  if (offX > 1) {
    ctx.fillStyle = 'rgba(183, 243, 107, 0.15)';
    ctx.fillRect(offX - 2, 0, 2, ch); ctx.fillRect(offX + L.W * scale, 0, 2, ch);
  }
  // height marker
  if (state === 'play' || state === 'pause') {
    ctx.fillStyle = 'rgba(255, 246, 230, 0.7)';
    ctx.font = `600 ${Math.max(11, Math.round(11 * scale))}px "Trebuchet MS", system-ui, sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText(L.height(g) + ' m', offX + 10, ch - 14);
  }
}

function drawCap(c, x, y) {
  const s = scale, t = c.type;
  const squash = c.hit * 0.25;
  const w = c.w * s * (1 + squash * 0.4), h = (t === L.CAP_PUFF ? 26 : 18) * s * (1 - squash);
  // stem
  ctx.fillStyle = t === L.CAP_BRITTLE ? '#6e6b80' : '#efe3cf';
  ctx.beginPath();
  ctx.moveTo(x - w * 0.12, y); ctx.lineTo(x + w * 0.12, y); ctx.lineTo(x + w * 0.09, y + 30 * s); ctx.lineTo(x - w * 0.09, y + 30 * s);
  ctx.fill();
  // glow under cap
  ctx.fillStyle = t === L.CAP_MOVING ? 'rgba(90, 209, 200, 0.18)' : t === L.CAP_PUFF ? 'rgba(255, 126, 182, 0.2)' : 'rgba(242, 166, 90, 0.14)';
  if (t !== L.CAP_BRITTLE) { ctx.beginPath(); ctx.ellipse(x, y + 4 * s, w * 0.7, 14 * s, 0, 0, Math.PI * 2); ctx.fill(); }
  // gill rim
  ctx.fillStyle = CAP_DARK[t];
  ctx.beginPath(); ctx.ellipse(x, y + 1 * s, w / 2, 5 * s, 0, 0, Math.PI * 2); ctx.fill();
  // dome
  ctx.fillStyle = CAP_COL[t];
  ctx.beginPath(); ctx.ellipse(x, y, w / 2, h, 0, Math.PI, 0); ctx.fill();
  // spots
  ctx.fillStyle = CAP_SPOT[t];
  ctx.beginPath(); ctx.arc(x - w * 0.22, y - h * 0.45, 3.2 * s, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(x + w * 0.12, y - h * 0.7, 2.6 * s, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(x + w * 0.3, y - h * 0.3, 2 * s, 0, Math.PI * 2); ctx.fill();
  if (t === L.CAP_BRITTLE) {
    ctx.strokeStyle = '#3d3a4f'; ctx.lineWidth = 1.5 * s;
    ctx.beginPath(); ctx.moveTo(x - w * 0.1, y - h); ctx.lineTo(x, y - h * 0.5); ctx.lineTo(x - w * 0.06, y);
    ctx.moveTo(x + w * 0.25, y - h * 0.7); ctx.lineTo(x + w * 0.16, y - h * 0.2); ctx.stroke();
  }
  if (t === L.CAP_MOVING) {
    ctx.fillStyle = 'rgba(217,255,248,0.8)';
    const dx = c.vx > 0 ? 1 : -1;
    ctx.beginPath(); ctx.moveTo(x + dx * w * 0.42, y - 3 * s); ctx.lineTo(x + dx * w * 0.3, y - 7 * s); ctx.lineTo(x + dx * w * 0.3, y + 1 * s); ctx.fill();
  }
}

function drawWasp(x, y, ph, vx) {
  const s = scale;
  // wings
  ctx.fillStyle = 'rgba(220, 230, 255, 0.55)';
  const flap = Math.abs(Math.sin(ph * 8)) * 8 * s;
  ctx.beginPath(); ctx.ellipse(x - 7 * s, y - 9 * s, 7 * s, 3 * s + flap * 0.4, -0.5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(x + 7 * s, y - 9 * s, 7 * s, 3 * s + flap * 0.4, 0.5, 0, Math.PI * 2); ctx.fill();
  // spikes
  ctx.strokeStyle = '#d7b6ff'; ctx.lineWidth = 1.6 * s;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * Math.PI * 2 + ph * 0.3;
    ctx.moveTo(x + Math.cos(a) * 8 * s, y + Math.sin(a) * 8 * s);
    ctx.lineTo(x + Math.cos(a) * 15 * s, y + Math.sin(a) * 15 * s);
  }
  ctx.stroke();
  ctx.fillStyle = '#a66bff';
  ctx.beginPath(); ctx.arc(x, y, 10 * s, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#4b2a85';
  ctx.fillRect(x - 10 * s, y - 2 * s, 20 * s, 4 * s);
  // eye
  const d = vx > 0 ? 1 : -1;
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x + d * 4 * s, y - 4 * s, 3 * s, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#1a0f33'; ctx.beginPath(); ctx.arc(x + d * 5 * s, y - 4 * s, 1.5 * s, 0, Math.PI * 2); ctx.fill();
}

function drawPlayer(p, x, y) {
  const s = scale, r = L.R * s;
  let stretch = Math.max(-0.25, Math.min(0.3, p.vy / 3200));
  let sxk = 1 - stretch * 0.6 + p.land * 0.28, syk = 1 + stretch - p.land * 0.28;
  if (p.slam) { sxk = 0.78; syk = 1.3; }
  // slam trail
  if (p.slam) {
    ctx.fillStyle = 'rgba(183, 243, 107, 0.25)';
    ctx.beginPath(); ctx.ellipse(x, y - r * 1.8, r * 0.7, r * 1.8, 0, 0, Math.PI * 2); ctx.fill();
  }
  // glow
  ctx.fillStyle = 'rgba(183, 243, 107, 0.16)';
  ctx.beginPath(); ctx.arc(x, y, r * 2.1, 0, Math.PI * 2); ctx.fill();
  ctx.save();
  ctx.translate(x, y + r * (1 - syk));
  ctx.scale(sxk, syk);
  // leaf sprout
  const sway = Math.sin(time * 6) * 0.25 - p.vx / 1400;
  ctx.save(); ctx.translate(0, -r * 0.9); ctx.rotate(sway);
  ctx.strokeStyle = '#5fae3f'; ctx.lineWidth = 2 * s;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -r * 0.6); ctx.stroke();
  ctx.fillStyle = '#79d65a';
  ctx.beginPath(); ctx.ellipse(r * 0.35, -r * 0.75, r * 0.4, r * 0.18, -0.5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(-r * 0.32, -r * 0.65, r * 0.32, r * 0.15, 0.5, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  // body
  ctx.fillStyle = '#b7f36b';
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#8fd24f';
  ctx.beginPath(); ctx.arc(0, r * 0.25, r * 0.8, 0.15 * Math.PI, 0.85 * Math.PI); ctx.fill();
  // cheeks + eyes
  const f = p.face * r * 0.18;
  ctx.fillStyle = 'rgba(255, 126, 182, 0.55)';
  ctx.beginPath(); ctx.arc(f - r * 0.55, r * 0.2, r * 0.16, 0, Math.PI * 2); ctx.arc(f + r * 0.55, r * 0.2, r * 0.16, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#1d1640';
  const blink = (time % 3.2) < 0.1 ? 0.2 : 1;
  ctx.beginPath(); ctx.ellipse(f - r * 0.3, -r * 0.12, r * 0.12, r * 0.18 * blink, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(f + r * 0.3, -r * 0.12, r * 0.12, r * 0.18 * blink, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

overlay.hidden = false;
requestAnimationFrame(frame);
