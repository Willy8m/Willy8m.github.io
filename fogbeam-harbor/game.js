// Fogbeam Harbor — rendering, input and game flow.
import * as L from './logic.js';
import * as sfx from './audio.js';

const BEST_KEY = 'fogbeam-harbor.best';
const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');

const ui = {
  score: $('score'), combo: $('combo'), lives: $('lives'), best: $('best'),
  title: $('title'), pause: $('pause'), over: $('over'), hint: $('hint'),
  titleBest: $('titleBest'), overBest: $('overBest'), finalScore: $('finalScore'),
  newBest: $('newBest'), overStats: $('overStats'),
  muteBtn: $('muteBtn'), pauseBtn: $('pauseBtn'), flareBtn: $('flareBtn'), flareRing: $('flareRing'),
};

let best = L.loadBest(localStorage, BEST_KEY);
let g = L.createGame(Date.now() & 0xffffffff);
let state = 'title';           // title | play | paused | ending | over
let endTimer = 0;
let target = -Math.PI / 2;
let keyDir = 0;
let keyLeft = false, keyRight = false;
let flareQueued = false;
let titleSweep = 0;

// ---------- screen fit ----------
let cw = 0, ch = 0, dpr = 1, scale = 1, ox = 0, oy = 0;
let viewL = 0, viewR = L.W, viewT = 0, viewB = L.H; // visible world bounds
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  cw = window.innerWidth; ch = window.innerHeight;
  canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
  const topPad = 56;
  scale = Math.min(cw / L.W, (ch - topPad * 0.6) / L.H);
  ox = (cw - L.W * scale) / 2;
  oy = ch - L.H * scale;
  viewL = -ox / scale; viewR = (cw - ox) / scale;
  viewT = -oy / scale; viewB = (ch - oy) / scale;
}
window.addEventListener('resize', resize);
resize();

// ---------- pre-built art ----------
const seaGrad = ctx.createLinearGradient(0, -400, 0, L.H);
seaGrad.addColorStop(0, '#050b16');
seaGrad.addColorStop(0.55, '#0b1d33');
seaGrad.addColorStop(1, '#123049');

const beamGrad = ctx.createRadialGradient(L.LH_X, L.LH_Y, 10, L.LH_X, L.LH_Y, L.BEAM_RANGE);
beamGrad.addColorStop(0, 'rgba(255,236,170,0.75)');
beamGrad.addColorStop(0.35, 'rgba(255,224,140,0.32)');
beamGrad.addColorStop(1, 'rgba(255,214,120,0)');
const haloGrad = ctx.createRadialGradient(L.LH_X, L.LH_Y, 0, L.LH_X, L.LH_Y, 160);
haloGrad.addColorStop(0, 'rgba(255,230,150,0.55)');
haloGrad.addColorStop(1, 'rgba(255,230,150,0)');

function makeSprite(size, inner, outer) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gr.addColorStop(0, inner); gr.addColorStop(1, outer);
  x.fillStyle = gr; x.fillRect(0, 0, size, size);
  return c;
}
const fogSprite = makeSprite(128, 'rgba(150,170,195,0.55)', 'rgba(150,170,195,0)');
const glowY = makeSprite(64, 'rgba(255,214,90,0.9)', 'rgba(255,214,90,0)');
const glowR = makeSprite(64, 'rgba(255,80,60,0.9)', 'rgba(255,80,60,0)');

const rr = L.mulberry32(99);
const FOG = [];
for (let i = 0; i < 9; i++) FOG.push({ x: rr() * 1200 - 240, y: rr() * 700, s: 260 + rr() * 320, v: 6 + rr() * 10 });
const WAVES = [];
for (let i = 0; i < 70; i++) WAVES.push({ x: rr() * 1600 - 440, y: rr() * (L.COAST + 300) - 300, l: 10 + rr() * 18, p: rr() * 6 });
const ROCKS = [];
for (let x = -700; x < L.W + 700; x += 26 + rr() * 18) {
  if (Math.abs(x - L.MOUTH_X) < L.MOUTH_HALF + 10) continue;
  ROCKS.push({ x, y: L.COAST + 6 + rr() * 14, r: 14 + rr() * 14, t: rr() });
}

// ---------- particles & floating text (pooled) ----------
const PMAX = 420;
const P = [];
for (let i = 0; i < PMAX; i++) P.push({ on: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 2, c: 0, drag: 0 });
const PCOL = ['#ffe08a', '#ffffff', '#8fd3ff', '#8a5a3c', '#ff6b5e', 'rgba(200,225,255,0.5)'];
let pNext = 0;
function burst(x, y, n, c, speed, size, life, drag = 2) {
  for (let k = 0; k < n; k++) {
    const p = P[pNext]; pNext = (pNext + 1) % PMAX;
    const a = Math.random() * Math.PI * 2, v = speed * (0.3 + Math.random() * 0.7);
    p.on = true; p.x = x; p.y = y; p.vx = Math.cos(a) * v; p.vy = Math.sin(a) * v;
    p.life = p.max = life * (0.6 + Math.random() * 0.4); p.size = size * (0.6 + Math.random() * 0.6); p.c = c; p.drag = drag;
  }
}
const TMAX = 12;
const TXT = [];
for (let i = 0; i < TMAX; i++) TXT.push({ on: false, x: 0, y: 0, life: 0, text: '', c: '#fff', size: 26 });
let tNext = 0;
function floatText(x, y, text, c, size = 26) {
  const t = TXT[tNext]; tNext = (tNext + 1) % TMAX;
  t.on = true; t.x = x; t.y = y; t.life = 1.1; t.text = text; t.c = c; t.size = size;
}

let shake = 0, flashA = 0, flashC = '#fff', lampPulse = 0;
const wakeT = new Float32Array(L.MAX_SHIPS);
const prevLit = new Uint8Array(L.MAX_SHIPS);
let glintCd = 0;

// ---------- HUD ----------
const shown = { score: -1, combo: -1, lives: -1, best: -1, cd: -1 };
function bump(el) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
function updateHud() {
  if (shown.score !== g.score) { shown.score = g.score; ui.score.textContent = g.score; if (g.score) bump(ui.score); }
  if (shown.combo !== g.combo) { shown.combo = g.combo; ui.combo.textContent = '×' + g.combo; }
  if (shown.lives !== g.lives) {
    shown.lives = g.lives;
    ui.lives.textContent = '●'.repeat(g.lives) + '○'.repeat(L.START_LIVES - g.lives);
    ui.lives.setAttribute('aria-label', g.lives + ' lives left');
  }
  const b = Math.max(best, g.score);
  if (shown.best !== b) { shown.best = b; ui.best.textContent = b; }
  const cd = Math.ceil((g.flareCd / L.FLARE_COOLDOWN) * 50);
  if (shown.cd !== cd) {
    shown.cd = cd;
    ui.flareRing.style.strokeDashoffset = String(cd * 2);
    ui.flareBtn.classList.toggle('ready', cd === 0);
  }
}

let hintT = 0, hintStage = 0;
function hint(text, time) { ui.hint.textContent = text; ui.hint.classList.remove('hidden'); hintT = time; }

// ---------- flow ----------
function start() {
  sfx.unlock();
  g = L.createGame((Math.random() * 4294967296) >>> 0);
  target = g.aim;
  for (const p of P) p.on = false;
  for (const t of TXT) t.on = false;
  wakeT.fill(0); prevLit.fill(0);
  shake = 0; flashA = 0; hintStage = 0;
  state = 'play';
  ui.flareBtn.classList.remove('hidden');
  ui.title.classList.add('hidden'); ui.over.classList.add('hidden'); ui.pause.classList.add('hidden');
  shown.score = shown.combo = shown.lives = shown.best = shown.cd = -1;
  hint('Sweep the beam over the yellow-lantern ships', 5);
  sfx.horn();
  canvas.focus?.();
}
function pause() {
  if (state !== 'play') return;
  state = 'paused';
  ui.pause.classList.remove('hidden');
  $('resumeBtn').focus();
}
function resume() {
  if (state !== 'paused') return;
  state = 'play';
  ui.pause.classList.add('hidden');
  last = performance.now();
}
function finish() {
  state = 'over';
  ui.flareBtn.classList.add('hidden');
  const isBest = g.score > best;
  if (isBest) { best = g.score; try { localStorage.setItem(BEST_KEY, String(best)); } catch { /* ignore */ } }
  ui.finalScore.textContent = g.score;
  ui.newBest.classList.toggle('hidden', !isBest || g.score === 0);
  ui.overStats.textContent = `${g.docked} ship${g.docked === 1 ? '' : 's'} docked · ${g.sunk} pirate${g.sunk === 1 ? '' : 's'} on the rocks · ${Math.floor(g.t)}s on watch`;
  ui.overBest.textContent = best;
  ui.over.classList.remove('hidden');
  $('againBtn').focus();
}
function showTitle() {
  ui.titleBest.textContent = best;
  ui.best.textContent = best;
}
showTitle();

$('playBtn').addEventListener('click', start);
$('againBtn').addEventListener('click', start);
$('resumeBtn').addEventListener('click', resume);
$('restartBtn').addEventListener('click', start);
ui.pauseBtn.addEventListener('click', () => (state === 'paused' ? resume() : pause()));
function syncMute() {
  const m = sfx.isMuted();
  ui.muteBtn.textContent = m ? '🔇' : '🔊';
  ui.muteBtn.setAttribute('aria-label', m ? 'Unmute sound' : 'Mute sound');
}
ui.muteBtn.addEventListener('click', () => { sfx.unlock(); sfx.setMuted(!sfx.isMuted()); syncMute(); });
syncMute();
ui.flareBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); sfx.unlock(); flareQueued = true; });
ui.flareBtn.addEventListener('click', (e) => { if (e.detail === 0) flareQueued = true; });

document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
window.addEventListener('blur', () => pause());

window.addEventListener('keydown', (e) => {
  const k = e.key;
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') { keyLeft = true; e.preventDefault(); }
  else if (k === 'ArrowRight' || k === 'd' || k === 'D') { keyRight = true; e.preventDefault(); }
  else if (k === ' ' || k === 'Spacebar') {
    if (state === 'play') { flareQueued = true; e.preventDefault(); }
  } else if (k === 'p' || k === 'P' || k === 'Escape') {
    if (state === 'play') pause(); else if (state === 'paused') resume();
  } else if (k === 'm' || k === 'M') { sfx.unlock(); sfx.setMuted(!sfx.isMuted()); syncMute(); }
  else if (k === 'r' || k === 'R') { if (state !== 'title') start(); }
  else if (k === 'Enter' && state === 'title' && document.activeElement === document.body) start();
});
window.addEventListener('keyup', (e) => {
  const k = e.key;
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') keyLeft = false;
  else if (k === 'ArrowRight' || k === 'd' || k === 'D') keyRight = false;
});

function aimAt(px, py) {
  const wx = (px - ox) / scale, wy = (py - oy) / scale;
  target = Math.atan2(wy - L.LH_Y, wx - L.LH_X);
}
canvas.addEventListener('pointerdown', (e) => { sfx.unlock(); aimAt(e.clientX, e.clientY); });
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse' || e.buttons) aimAt(e.clientX, e.clientY);
});

// ---------- events from logic ----------
function handleEvents() {
  const ev = g.events;
  for (let i = 0; i < ev.length; i++) {
    const e = ev[i];
    if (e.type === 'dock') {
      burst(e.x, e.y, 26, 0, 220, 4, 0.9);
      burst(e.x, e.y, 10, 1, 120, 3, 0.6);
      floatText(e.x, e.y - 30, '+' + e.pts, '#ffe08a', 24 + Math.min(g.combo, 8) * 2);
      sfx.dock(g.combo - 1);
      lampPulse = 1;
      if (g.combo >= 3) floatText(e.x, e.y - 64, 'combo ×' + g.combo, '#ffffff', 18);
    } else if (e.type === 'wreck') {
      burst(e.x, e.y, 22, 3, 200, 5, 1.0);
      burst(e.x, e.y, 20, 1, 160, 3, 0.7);
      floatText(e.x, e.y - 30, 'wrecked!', '#ff9a8a', 22);
      shake = 16; flashA = 0.35; flashC = '#ff3b2f';
      sfx.wreck();
    } else if (e.type === 'sink') {
      burst(e.x, e.y, 16, 4, 160, 4, 0.8);
      burst(e.x, e.y, 14, 1, 140, 3, 0.6);
      floatText(e.x, e.y - 30, '+5', '#ff9a8a', 20);
      shake = Math.max(shake, 5);
      sfx.sink();
    } else if (e.type === 'raid') {
      burst(e.x, e.y, 30, 4, 230, 5, 1.0);
      floatText(e.x, e.y - 40, 'RAIDED!', '#ff6b5e', 30);
      shake = 20; flashA = 0.45; flashC = '#ff3b2f';
      sfx.raid();
    } else if (e.type === 'flare') {
      flashA = 0.25; flashC = '#fff4cc';
      burst(L.LH_X, L.LH_Y, 30, 0, 260, 3, 0.7);
      sfx.flare();
    } else if (e.type === 'over') {
      state = 'ending'; endTimer = 1.3;
      sfx.over();
    }
  }
  ev.length = 0;
}

// ---------- update ----------
const input = { target: 0, flare: false };
function update(dt) {
  keyDir = (keyRight ? 1 : 0) - (keyLeft ? 1 : 0);
  if (keyDir) target = L.clampAim(g.aim + keyDir * L.BEAM_SPEED * dt * 1.2);
  input.target = target;
  input.flare = flareQueued;
  flareQueued = false;
  L.step(g, dt, input);

  let pirates = 0;
  for (let i = 0; i < g.ships.length; i++) {
    const s = g.ships[i];
    if (!s.alive) { prevLit[i] = 0; continue; }
    if (s.kind === L.PIRATE) pirates++;
    if (s.lit && !prevLit[i] && glintCd <= 0) { sfx.glint(); glintCd = 0.15; }
    prevLit[i] = s.lit ? 1 : 0;
    wakeT[i] -= dt;
    if (wakeT[i] <= 0) {
      wakeT[i] = 0.09;
      const p = P[pNext]; pNext = (pNext + 1) % PMAX;
      p.on = true;
      p.x = s.x - Math.cos(s.hd) * s.r; p.y = s.y - Math.sin(s.hd) * s.r;
      p.vx = -Math.sin(s.hd) * 6 * (Math.random() - 0.5); p.vy = Math.cos(s.hd) * 6 * (Math.random() - 0.5);
      p.life = p.max = 1.4; p.size = 3; p.c = 5; p.drag = 0.5;
    }
  }
  glintCd -= dt;
  handleEvents();

  if (hintT > 0) { hintT -= dt; if (hintT <= 0) ui.hint.classList.add('hidden'); }
  if (hintStage === 0 && pirates > 0) { hintStage = 1; hint('Red lantern = pirate. Keep your light off it!', 4.5); }
  else if (hintStage === 1 && g.t > 40 && g.flareCd <= 0) { hintStage = 2; hint('Swamped? Press Space or tap FLARE', 3.5); }
}

function updateFx(dt) {
  for (let i = 0; i < PMAX; i++) {
    const p = P[i];
    if (!p.on) continue;
    p.life -= dt;
    if (p.life <= 0) { p.on = false; continue; }
    const k = 1 - p.drag * dt;
    p.vx *= k; p.vy *= k;
    p.x += p.vx * dt; p.y += p.vy * dt;
  }
  for (let i = 0; i < TMAX; i++) {
    const t = TXT[i];
    if (!t.on) continue;
    t.life -= dt; t.y -= 34 * dt;
    if (t.life <= 0) t.on = false;
  }
  shake = Math.max(0, shake - dt * 40);
  flashA = Math.max(0, flashA - dt * 1.2);
  lampPulse = Math.max(0, lampPulse - dt * 2);
}

// ---------- drawing ----------
function drawShip(s, alpha, bright) {
  const r = s.r;
  const bob = Math.sin(s.age * 2.4 + s.id) * 0.06;
  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.rotate(s.hd + bob);
  ctx.globalAlpha = alpha * Math.min(1, s.age * 2);
  const pirate = s.kind === L.PIRATE;
  // hull
  ctx.beginPath();
  ctx.moveTo(r * 1.35, 0);
  ctx.quadraticCurveTo(r * 0.6, -r * 0.68, -r, -r * 0.52);
  ctx.lineTo(-r * 1.05, r * 0.52);
  ctx.quadraticCurveTo(r * 0.6, r * 0.68, r * 1.35, 0);
  ctx.fillStyle = bright ? (pirate ? '#3a2a2e' : '#9a6a3e') : (pirate ? '#120d18' : '#2a3c52');
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = bright ? (pirate ? '#7a3a3a' : '#e2b680') : '#24364c';
  ctx.stroke();
  // sail (seen from above, bellied by the wind)
  ctx.beginPath();
  ctx.moveTo(r * 0.05, -r * 0.95);
  ctx.quadraticCurveTo(r * 0.75, 0, r * 0.05, r * 0.95);
  ctx.lineTo(-r * 0.12, r * 0.95);
  ctx.quadraticCurveTo(r * 0.45, 0, -r * 0.12, -r * 0.95);
  ctx.closePath();
  ctx.fillStyle = bright ? (pirate ? '#7d1f2a' : '#fbf3dc') : (pirate ? '#2a1420' : '#55697f');
  ctx.fill();
  if (pirate && bright) {
    ctx.fillStyle = '#f4efe4';
    ctx.beginPath(); ctx.arc(r * 0.3, 0, r * 0.16, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function drawLantern(s) {
  const lx = s.x - Math.cos(s.hd) * s.r * 0.8, ly = s.y - Math.sin(s.hd) * s.r * 0.8;
  const flick = 0.75 + 0.25 * Math.sin(s.age * 11 + s.id * 3);
  const a = Math.min(1, s.age * 2);
  ctx.globalAlpha = 0.7 * flick * a;
  ctx.drawImage(s.kind === L.PIRATE ? glowR : glowY, lx - 22, ly - 22, 44, 44);
  ctx.globalAlpha = a;
  ctx.fillStyle = s.kind === L.PIRATE ? '#ff6b5e' : '#ffe07a';
  ctx.beginPath(); ctx.arc(lx, ly, 3.2, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
}

function render(time) {
  const T = time / 1000;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  let sx = 0, sy = 0;
  if (shake > 0) { sx = (Math.random() - 0.5) * shake; sy = (Math.random() - 0.5) * shake; }
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * (ox + sx), dpr * (oy + sy));

  // sea
  ctx.fillStyle = seaGrad;
  ctx.fillRect(viewL - 30, viewT - 30, viewR - viewL + 60, viewB - viewT + 60);
  // waves
  ctx.strokeStyle = 'rgba(120,170,220,0.16)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i < WAVES.length; i++) {
    const w = WAVES[i];
    const x = w.x + ((T * 8 + w.p * 40) % 60);
    const y = w.y + Math.sin(T * 1.3 + w.p) * 3;
    if (y < viewT || y > L.COAST) continue;
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + w.l * 0.5, y - 4, x + w.l, y);
  }
  ctx.stroke();

  // wakes (below ships)
  for (let i = 0; i < PMAX; i++) {
    const p = P[i];
    if (!p.on || p.c !== 5) continue;
    const k = p.life / p.max;
    ctx.globalAlpha = k * 0.5;
    ctx.fillStyle = PCOL[5];
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size + (1 - k) * 7, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;

  // dim silhouettes
  const ships = g.ships;
  for (let i = 0; i < ships.length; i++) if (ships[i].alive) drawShip(ships[i], 0.9, false);

  // fog banks
  for (let i = 0; i < FOG.length; i++) {
    const f = FOG[i];
    let x = ((f.x + T * f.v) % 1500) - 390;
    ctx.globalAlpha = 0.32 + 0.1 * Math.sin(T * 0.3 + i);
    ctx.drawImage(fogSprite, x - f.s / 2, f.y - f.s / 2 * 0.6, f.s, f.s * 0.6);
  }
  ctx.globalAlpha = 1;

  // beam
  const half = g.flareT > 0 ? L.FLARE_HALF : L.BEAM_HALF;
  const aim = state === 'title' ? -Math.PI / 2 + Math.sin(titleSweep) * 1.1 : g.aim;
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = beamGrad;
  ctx.globalAlpha = 0.35;
  ctx.beginPath();
  ctx.moveTo(L.LH_X, L.LH_Y);
  ctx.arc(L.LH_X, L.LH_Y, L.BEAM_RANGE, aim - half * 1.7, aim + half * 1.7);
  ctx.closePath(); ctx.fill();
  ctx.globalAlpha = g.flareT > 0 ? 0.9 + 0.1 * Math.sin(T * 30) : 0.85;
  ctx.beginPath();
  ctx.moveTo(L.LH_X, L.LH_Y);
  ctx.arc(L.LH_X, L.LH_Y, L.BEAM_RANGE, aim - half, aim + half);
  ctx.closePath(); ctx.fill();
  ctx.globalAlpha = 0.8 + lampPulse * 0.6;
  ctx.fillStyle = haloGrad;
  ctx.fillRect(L.LH_X - 160, L.LH_Y - 160, 320, 320);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';

  // lit ships on top
  for (let i = 0; i < ships.length; i++) {
    const s = ships[i];
    if (s.alive && s.glow > 0.03) drawShip(s, s.glow, true);
  }
  for (let i = 0; i < ships.length; i++) if (ships[i].alive) drawLantern(ships[i]);

  drawCoast(T);

  // sparks & debris
  for (let i = 0; i < PMAX; i++) {
    const p = P[i];
    if (!p.on || p.c === 5) continue;
    ctx.globalAlpha = p.life / p.max;
    ctx.fillStyle = PCOL[p.c];
    const sz = p.size * (0.5 + 0.5 * p.life / p.max);
    ctx.fillRect(p.x - sz / 2, p.y - sz / 2, sz, sz);
  }
  ctx.globalAlpha = 1;

  // floating text
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < TMAX; i++) {
    const t = TXT[i];
    if (!t.on) continue;
    const pop = t.life > 0.95 ? 1 + (t.life - 0.95) * 4 : 1;
    ctx.globalAlpha = Math.min(1, t.life * 2);
    ctx.font = `800 ${Math.round(t.size * pop)}px ui-rounded, system-ui, sans-serif`;
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(5,10,20,0.7)';
    ctx.strokeText(t.text, t.x, t.y);
    ctx.fillStyle = t.c;
    ctx.fillText(t.text, t.x, t.y);
  }
  ctx.globalAlpha = 1;

  // full-screen flash
  if (flashA > 0) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = flashA;
    ctx.fillStyle = flashC;
    ctx.fillRect(0, 0, cw, ch);
    ctx.globalAlpha = 1;
  }
}

function drawCoast(T) {
  const C = L.COAST;
  // land
  ctx.fillStyle = '#16212b';
  ctx.fillRect(viewL - 30, C + 10, L.MOUTH_X - L.MOUTH_HALF - viewL + 30, viewB - C + 40);
  ctx.fillRect(L.MOUTH_X + L.MOUTH_HALF, C + 10, viewR - L.MOUTH_X - L.MOUTH_HALF + 30, viewB - C + 40);
  // surf along the rocks
  ctx.strokeStyle = 'rgba(200,230,255,0.35)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (let x = Math.floor(viewL / 20) * 20; x < viewR; x += 20) {
    if (Math.abs(x + 10 - L.MOUTH_X) < L.MOUTH_HALF) continue;
    const y = C + Math.sin(x * 0.07 + T * 2.2) * 3 - 2;
    ctx.moveTo(x, y); ctx.lineTo(x + 14, y + Math.sin(x * 0.11 + T * 2) * 2);
  }
  ctx.stroke();
  // rocks
  for (let i = 0; i < ROCKS.length; i++) {
    const r = ROCKS[i];
    if (r.x < viewL - 40 || r.x > viewR + 40) continue;
    ctx.fillStyle = r.t > 0.5 ? '#2b3a48' : '#334555';
    ctx.beginPath();
    ctx.ellipse(r.x, r.y, r.r, r.r * 0.7, r.t, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(160,190,215,0.18)';
    ctx.beginPath();
    ctx.ellipse(r.x - r.r * 0.25, r.y - r.r * 0.3, r.r * 0.45, r.r * 0.22, r.t, 0, Math.PI * 2);
    ctx.fill();
  }
  // piers with marker lights
  ctx.fillStyle = '#4a3a2e';
  ctx.fillRect(L.MOUTH_X - L.MOUTH_HALF - 12, C - 8, 14, 90);
  ctx.fillRect(L.MOUTH_X + L.MOUTH_HALF - 2, C - 8, 14, 90);
  const blink = (Math.sin(T * 4) > 0) ? 1 : 0.35;
  ctx.globalAlpha = blink;
  ctx.drawImage(glowY, L.MOUTH_X - L.MOUTH_HALF - 5 - 14, C - 8 - 14, 28, 28);
  ctx.drawImage(glowY, L.MOUTH_X + L.MOUTH_HALF + 5 - 14, C - 8 - 14, 28, 28);
  ctx.globalAlpha = 1;
  // lighthouse (top-down): rock, striped tower, lamp
  const X = L.LH_X, Y = L.LH_Y;
  ctx.fillStyle = '#2b3a48';
  ctx.beginPath(); ctx.arc(X, Y + 4, 30, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#d9534f';
  ctx.beginPath(); ctx.arc(X, Y, 20, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#f4efe4';
  ctx.beginPath(); ctx.arc(X, Y, 15, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#d9534f';
  ctx.beginPath(); ctx.arc(X, Y, 11, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff6cf';
  ctx.beginPath(); ctx.arc(X, Y, 7 + lampPulse * 3, 0, Math.PI * 2); ctx.fill();
  // lamp hood pointing along the beam
  const aim = state === 'title' ? -Math.PI / 2 + Math.sin(titleSweep) * 1.1 : g.aim;
  ctx.strokeStyle = '#1c2a3a';
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(X, Y, 9, aim + 0.9, aim + Math.PI * 2 - 0.9); ctx.stroke();
}

// ---------- loop ----------
let last = performance.now();
function frame(now) {
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 1 / 30) dt = 1 / 30;
  if (dt < 0) dt = 0;
  if (state === 'play') { update(dt); updateHud(); }
  else if (state === 'ending') {
    handleEvents();
    endTimer -= dt;
    if (endTimer <= 0) finish();
  } else if (state === 'title') titleSweep += dt * 0.9;
  if (state !== 'paused') updateFx(dt);
  render(now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
