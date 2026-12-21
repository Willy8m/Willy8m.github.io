import {
  STONES_PER_GAME, STONE_R, LAUNCH_Y, PERFECT_WINDOW, GRADE_PERFECT, GRADE_GOOD,
  generateCourse, waveHeight, createStone, launch, tap, step, throwScore,
  powerFromHold, timeToContact,
} from './logic.js';
import { createAudio } from './audio.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');
const audio = createAudio();

const ui = {
  title: $('title'), pause: $('pause'), over: $('over'), hud: $('hud'),
  stones: $('stones'), total: $('total'), best: $('titleBest'),
  overTotal: $('overTotal'), overBest: $('overBest'), overNew: $('overNew'), overList: $('overList'),
  mute: $('muteBtn'), pauseBtn: $('pauseBtn'),
};

// ---------- persistence ----------
function load(key, d) { try { const v = Number(localStorage.getItem(key)); return Number.isFinite(v) && v > 0 ? v : d; } catch (e) { return d; } }
function save(key, v) { try { localStorage.setItem(key, String(v)); } catch (e) { /* ignore */ } }
let best = load('skimstone.best', 0);
let bestThrow = load('skimstone.bestThrow', 0);

// ---------- palette (follows light / dark preference) ----------
const darkMQ = window.matchMedia('(prefers-color-scheme: dark)');
const PAL = {
  dark: { sky0: '#141833', sky1: '#3a2f5c', sky2: '#e98a6a', orb: '#ffe3b0', hill0: '#2a2650', hill1: '#1b1a38', water0: '#2b3f6e', water1: '#0d1530', foam: '#ffe7c9', text: '#fff6e8', stars: true },
  light: { sky0: '#7fb8ec', sky1: '#bfe0f7', sky2: '#ffe2bd', orb: '#fff4d6', hill0: '#87a8c9', hill1: '#5c7fa3', water0: '#4a8fbf', water1: '#1d4f7a', foam: '#ffffff', text: '#10213a', stars: false },
};
let pal = darkMQ.matches ? PAL.dark : PAL.light;

// ---------- sizing ----------
let W = 0, H = 0, DPR = 1, ppm = 30, waterY = 0;
let skyGrad = null, waterGrad = null;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  ppm = Math.min(H / 8, W / 15);
  waterY = H * (W < H ? 0.6 : 0.64);
  skyGrad = ctx.createLinearGradient(0, 0, 0, waterY);
  skyGrad.addColorStop(0, pal.sky0); skyGrad.addColorStop(0.65, pal.sky1); skyGrad.addColorStop(1, pal.sky2);
  waterGrad = ctx.createLinearGradient(0, waterY, 0, H);
  waterGrad.addColorStop(0, pal.water0); waterGrad.addColorStop(1, pal.water1);
}
window.addEventListener('resize', resize);
darkMQ.addEventListener && darkMQ.addEventListener('change', (e) => { pal = e.matches ? PAL.dark : PAL.light; resize(); });

// stars, generated once
const STAR_N = 70;
const starX = new Float32Array(STAR_N), starY = new Float32Array(STAR_N), starS = new Float32Array(STAR_N);
for (let i = 0; i < STAR_N; i++) { starX[i] = Math.random(); starY[i] = Math.random() * 0.55; starS[i] = 0.5 + Math.random() * 1.3; }

// ---------- effect pools ----------
const PN = 260;
const px = new Float32Array(PN), py = new Float32Array(PN), pvx = new Float32Array(PN), pvy = new Float32Array(PN);
const plife = new Float32Array(PN), pmax = new Float32Array(PN), pkind = new Uint8Array(PN);
let pnext = 0;
const PCOLORS = ['#ffe7c9', '#9fd8ff', '#ffd166', '#d9ff7a', '#b9a99a'];
function spawn(x, y, vx, vy, life, kind) {
  const i = pnext; pnext = (pnext + 1) % PN;
  px[i] = x; py[i] = y; pvx[i] = vx; pvy[i] = vy; plife[i] = life; pmax[i] = life; pkind[i] = kind;
}
function burst(x, y, n, speed, kind, upBias) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = speed * (0.3 + Math.random() * 0.7);
    spawn(x, y, Math.cos(a) * sp, Math.abs(Math.sin(a)) * sp * upBias + Math.sin(a) * sp * (1 - upBias), 0.4 + Math.random() * 0.5, kind);
  }
}
const RN = 24;
const rx = new Float32Array(RN), rage = new Float32Array(RN), rstr = new Float32Array(RN);
let rnext = 0;
function ripple(x, strength) { rx[rnext] = x; rage[rnext] = 0; rstr[rnext] = strength; rnext = (rnext + 1) % RN; }
for (let i = 0; i < RN; i++) rage[i] = 99;

const POPN = 10;
const pops = [];
for (let i = 0; i < POPN; i++) pops.push({ x: 0, y: 0, text: '', color: '#fff', age: 99, size: 1 });
let popNext = 0;
function popup(x, y, text, color, size) {
  const p = pops[popNext]; popNext = (popNext + 1) % POPN;
  p.x = x; p.y = y; p.text = text; p.color = color; p.age = 0; p.size = size || 1;
}

const TRAIL = 14;
const tx = new Float32Array(TRAIL), ty = new Float32Array(TRAIL);
let tHead = 0, tCount = 0;

// ---------- game state ----------
let mode = 'title'; // title | aim | flight | result | over
let paused = false;
let seed = 1, stoneIndex = 0, total = 0;
const throwScores = new Array(STONES_PER_GAME).fill(0);
let course = generateCourse(1, 0);
const stone = createStone();
let holding = false, holdT = 0, power = 0, lastChargeTick = 0;
let clock = 0, camX = -4, shake = 0, squash = 0, spin = 0, flash = 0;
let resultT = 0, resultText = '', resultSub = '';
let armSwing = 0;

function updateHud() {
  let pips = '';
  for (let i = 0; i < STONES_PER_GAME; i++) pips += i < stoneIndex ? '◌' : i === stoneIndex && mode !== 'over' ? '●' : '○';
  ui.stones.textContent = pips;
  ui.stones.setAttribute('aria-label', `Stone ${Math.min(stoneIndex + 1, STONES_PER_GAME)} of ${STONES_PER_GAME}`);
  ui.total.textContent = String(total);
}
function updateMute() {
  ui.mute.textContent = audio.muted ? '🔇' : '🔊';
  ui.mute.setAttribute('aria-pressed', String(audio.muted));
  ui.mute.setAttribute('aria-label', audio.muted ? 'Unmute sound' : 'Mute sound');
}
function show(el, on) { el.hidden = !on; }

function newGame() {
  seed = (Math.random() * 1e9) >>> 0;
  stoneIndex = 0; total = 0;
  throwScores.fill(0);
  paused = false;
  show(ui.title, false); show(ui.over, false); show(ui.pause, false); show(ui.hud, true);
  prepareStone();
}
function prepareStone() {
  course = generateCourse(seed, stoneIndex);
  mode = 'aim';
  holding = false; holdT = 0; power = 0;
  stone.x = 0; stone.y = LAUNCH_Y; stone.flying = false; stone.ended = false;
  tCount = 0;
  updateHud();
}
function release() {
  holding = false;
  launch(stone, power);
  stone.t = clock; // keep the physics clock in step with the drawn waves
  stone.lastTap = -99;
  mode = 'flight';
  armSwing = 1;
  audio.throw();
}
function finishThrow() {
  const sc = throwScore(stone);
  throwScores[stoneIndex] = sc;
  total += sc;
  const dist = Math.max(0, Math.floor(stone.x));
  let newRecord = false;
  if (dist > bestThrow) { bestThrow = dist; save('skimstone.bestThrow', bestThrow); newRecord = stoneIndex > 0 || dist > 0; }
  const reasons = { rock: 'Clack! Hit a rock', pad: 'Stuck on a lily pad', plunk: 'Too steep — plunk!', sink: 'Out of steam — it sank', shore: 'All the way to the far shore!' };
  resultText = `${dist} m · ${stone.skips} skip${stone.skips === 1 ? '' : 's'}`;
  resultSub = `${reasons[stone.endReason] || ''}   +${sc}${newRecord ? '   ★ longest throw' : ''}`;
  resultT = 0;
  mode = 'result';
  updateHud();
}
function nextStone() {
  stoneIndex++;
  if (stoneIndex >= STONES_PER_GAME) { gameOver(); return; }
  prepareStone();
}
function gameOver() {
  mode = 'over';
  const isNew = total > best;
  if (isNew) { best = total; save('skimstone.best', best); audio.fanfare(); }
  ui.overTotal.textContent = String(total);
  ui.overBest.textContent = String(best);
  show(ui.overNew, isNew);
  ui.overList.textContent = throwScores.map((s, i) => `Stone ${i + 1}: ${s}`).join('  ·  ');
  show(ui.hud, false);
  show(ui.over, true);
  updateHud();
  setTimeout(() => $('againBtn').focus(), 50);
}
function setPaused(p) {
  if (mode === 'title' || mode === 'over') p = false;
  paused = p;
  holding = false;
  show(ui.pause, p);
  if (p) setTimeout(() => $('resumeBtn').focus(), 30);
  else canvas.focus();
}

// ---------- events from the physics ----------
function onEvent(type, x, y, v) {
  if (type === 'skip') {
    squash = 1;
    const strength = 0.5 + Math.min(stone.vx, 24) / 24;
    ripple(x, strength);
    burst(x, y, 6 + v * 4, 3 + strength * 3, v === GRADE_PERFECT ? 2 : 0, 0.85);
    audio.skip(v, stone.combo);
    if (v === GRADE_PERFECT) {
      flash = 1;
      popup(x, y + 0.6, stone.combo > 1 ? `PERFECT ×${stone.combo + 1}` : 'PERFECT', '#ffd166', 1.15);
      if (navigator.vibrate) navigator.vibrate(12);
    } else if (v === GRADE_GOOD) popup(x, y + 0.5, 'good', '#9fd8ff', 0.9);
    else popup(x, y + 0.5, 'late…', '#c9c0d8', 0.8);
  } else if (type === 'log') {
    squash = 1; shake = Math.max(shake, 0.25);
    burst(x, y, 10, 4, 4, 0.9);
    popup(x, y + 0.6, 'LOG HOP +15', '#ffb86b', 1);
    audio.log();
  } else if (type === 'fly') {
    burst(x, y, 12, 2.5, 3, 0.5);
    popup(x, y + 0.5, '+25', '#d9ff7a', 0.9);
    audio.fly(v);
  } else if (type === 'rock') {
    shake = 1; burst(x, y, 16, 5, 4, 0.6);
    audio.clack();
    if (navigator.vibrate) navigator.vibrate(40);
  } else if (type === 'pad') {
    shake = 0.4; burst(x, y, 8, 2, 3, 0.9); audio.thud();
  } else if (type === 'plunk') {
    shake = 0.5; ripple(x, 1.4); burst(x, y, 22, 5, 1, 1); audio.splash();
  } else if (type === 'end') {
    if (stone.endReason === 'sink') { ripple(x, 0.8); burst(x, y, 10, 2.5, 1, 1); audio.splash(); }
    if (stone.endReason === 'shore') audio.fanfare();
  }
}

// ---------- update ----------
const STEP = 1 / 120;
let acc = 0;
function update(dt) {
  clock += dt;
  if (mode === 'aim' && holding) {
    holdT += dt;
    power = powerFromHold(holdT);
    if (clock - lastChargeTick > 0.09) { lastChargeTick = clock; audio.charge(power); }
  }
  if (mode === 'flight') {
    acc += dt;
    while (acc >= STEP && stone.flying) {
      step(stone, course, STEP, onEvent);
      acc -= STEP;
    }
    if (!stone.flying) { acc = 0; finishThrow(); }
    clock = stone.flying ? stone.t : clock;
    spin += dt * stone.vx * 1.4;
    tx[tHead] = stone.x; ty[tHead] = stone.y; tHead = (tHead + 1) % TRAIL; if (tCount < TRAIL) tCount++;
  } else if (mode === 'result') {
    resultT += dt;
    if (resultT > 3.2) nextStone();
  }
  // camera
  const lead = (W * (W < H ? 0.3 : 0.28)) / ppm;
  const target = mode === 'aim' || mode === 'title' ? -lead * 0.6 : stone.x - lead;
  camX += (target - camX) * Math.min(1, dt * (mode === 'aim' ? 3 : 7));
  // effects
  shake = Math.max(0, shake - dt * 2.4);
  squash = Math.max(0, squash - dt * 5);
  flash = Math.max(0, flash - dt * 3);
  armSwing = Math.max(0, armSwing - dt * 3);
  for (let i = 0; i < PN; i++) {
    if (plife[i] <= 0) continue;
    plife[i] -= dt;
    pvy[i] -= 9.8 * dt * (pkind[i] === 3 ? 0.1 : 1);
    px[i] += pvx[i] * dt; py[i] += pvy[i] * dt;
  }
  for (let i = 0; i < RN; i++) rage[i] += dt;
  for (let i = 0; i < POPN; i++) pops[i].age += dt;
}

// ---------- drawing ----------
const sx = (x) => (x - camX) * ppm;
const sy = (y) => waterY - y * ppm;

function hill(x, a, b) { return Math.sin(x * a) * 0.6 + Math.sin(x * b + 1.3) * 0.4; }

function drawBackground() {
  ctx.fillStyle = skyGrad; ctx.fillRect(0, 0, W, waterY + 2);
  if (pal.stars) {
    ctx.fillStyle = '#fff';
    for (let i = 0; i < STAR_N; i++) {
      ctx.globalAlpha = 0.35 + 0.35 * Math.sin(clock * 1.3 + i);
      ctx.fillRect(((starX[i] * W - camX * 2) % W + W) % W, starY[i] * waterY, starS[i], starS[i]);
    }
    ctx.globalAlpha = 1;
  }
  // moon / sun
  const oy = waterY * 0.5, orr = Math.min(W, H) * 0.05;
  const mx = W * 0.84;
  ctx.fillStyle = pal.orb; ctx.globalAlpha = 0.18;
  ctx.beginPath(); ctx.arc(mx, oy, orr * 2.2, 0, 6.283); ctx.fill();
  ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(mx, oy, orr, 0, 6.283); ctx.fill();
  // far hills
  for (let layer = 0; layer < 2; layer++) {
    const par = layer === 0 ? 0.08 : 0.2;
    const base = waterY - (layer === 0 ? 0.16 : 0.07) * H;
    const amp = (layer === 0 ? 0.08 : 0.05) * H;
    ctx.fillStyle = layer === 0 ? pal.hill0 : pal.hill1;
    ctx.beginPath(); ctx.moveTo(0, waterY + 1);
    for (let x = 0; x <= W + 12; x += 12) {
      const wx = (x / ppm + camX * par) * 0.35;
      ctx.lineTo(x, base - hill(wx, layer ? 1.7 : 0.9, layer ? 3.1 : 2.3) * amp);
    }
    ctx.lineTo(W, waterY + 1); ctx.closePath(); ctx.fill();
  }
}

function drawWater() {
  ctx.fillStyle = waterGrad;
  ctx.beginPath(); ctx.moveTo(0, H);
  for (let x = 0; x <= W + 6; x += 6) ctx.lineTo(x, sy(waveHeight(course, camX + x / ppm, clock)));
  ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
  // sparkle lines
  ctx.strokeStyle = pal.foam; ctx.lineWidth = 1.5;
  ctx.globalAlpha = 0.35;
  ctx.beginPath();
  for (let x = 0; x <= W + 6; x += 6) {
    const y = sy(waveHeight(course, camX + x / ppm, clock));
    if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.globalAlpha = 0.12;
  for (let row = 1; row < 6; row++) {
    const y = waterY + row * row * 7;
    const off = ((clock * 20 * (row % 2 ? 1 : -1) - camX * ppm * 0.6) % 60 + 60) % 60;
    ctx.beginPath();
    for (let x = -off; x < W; x += 60) { ctx.moveTo(x, y); ctx.lineTo(x + 18 + row * 3, y); }
    ctx.stroke();
  }
  // moon reflection
  ctx.globalAlpha = 0.15; ctx.fillStyle = pal.orb;
  ctx.fillRect(W * 0.6, waterY + 6, W * 0.25, 3);
  ctx.globalAlpha = 1;
}

function drawShore() {
  const left = sx(-40), edge = sx(0.6);
  if (edge < -10) return;
  // bank
  ctx.fillStyle = pal.hill1;
  ctx.beginPath(); ctx.moveTo(left, H); ctx.lineTo(left, sy(0.8)); ctx.lineTo(sx(-1.2), sy(0.8));
  ctx.quadraticCurveTo(sx(0.2), sy(0.6), edge, sy(-0.4)); ctx.lineTo(edge, H); ctx.closePath(); ctx.fill();
  // reeds
  ctx.strokeStyle = pal.hill0; ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i < 9; i++) {
    const rxp = sx(-6 + i * 0.6), ry = sy(0.8);
    const sw = Math.sin(clock * 1.5 + i) * 4;
    ctx.moveTo(rxp, ry); ctx.quadraticCurveTo(rxp + sw * 0.5, ry - 20, rxp + sw, ry - 34 - (i % 3) * 8);
  }
  ctx.stroke();
  // thrower silhouette
  const fx = sx(-0.9), fy = sy(0.8);
  const k = ppm / 30;
  ctx.fillStyle = pal.text; ctx.strokeStyle = pal.text; ctx.lineWidth = 3 * k; ctx.lineCap = 'round';
  ctx.globalAlpha = 0.9;
  ctx.beginPath(); ctx.arc(fx, fy - 46 * k, 7 * k, 0, 6.283); ctx.fill();
  ctx.beginPath(); ctx.moveTo(fx, fy - 39 * k); ctx.lineTo(fx - 2 * k, fy - 16 * k);
  ctx.moveTo(fx - 2 * k, fy - 16 * k); ctx.lineTo(fx - 9 * k, fy);
  ctx.moveTo(fx - 2 * k, fy - 16 * k); ctx.lineTo(fx + 7 * k, fy);
  // throwing arm: wound back while charging, sweeps forward on release
  const back = mode === 'aim' ? (holding ? 0.4 + power * 1.6 : 0.3) : -0.6 + armSwing * 0.3;
  const ax = fx + Math.cos(-back) * 18 * k, ay = fy - 34 * k + Math.sin(back) * 10 * k;
  ctx.moveTo(fx, fy - 34 * k); ctx.lineTo(ax - (mode === 'aim' ? 22 * k * Math.sin(back * 0.8) : 0), ay);
  ctx.stroke();
  ctx.globalAlpha = 1; ctx.lineCap = 'butt';
}

function drawMarkers() {
  const start = Math.max(10, Math.ceil(camX / 10) * 10);
  const end = camX + W / ppm + 2;
  ctx.font = `600 ${Math.max(11, ppm * 0.38) | 0}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  for (let m = start; m < end; m += 10) {
    const x = sx(m), big = m % 50 === 0;
    const top = sy(big ? 0.9 : 0.45);
    ctx.strokeStyle = pal.text; ctx.globalAlpha = big ? 0.55 : 0.28; ctx.lineWidth = big ? 3 : 2;
    ctx.beginPath(); ctx.moveTo(x, sy(-0.3)); ctx.lineTo(x, top); ctx.stroke();
    if (big || ppm > 26) { ctx.fillStyle = pal.text; ctx.fillText(`${m}`, x, top - 6); }
  }
  ctx.globalAlpha = 1;
  if (bestThrow > 0 && bestThrow > camX - 1 && bestThrow < end) {
    const x = sx(bestThrow);
    ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, sy(-0.2)); ctx.lineTo(x, sy(1.6)); ctx.stroke();
    ctx.fillStyle = '#ffd166';
    const wv = Math.sin(clock * 4) * 3;
    ctx.beginPath(); ctx.moveTo(x, sy(1.6)); ctx.lineTo(x + 22 + wv, sy(1.45)); ctx.lineTo(x, sy(1.3)); ctx.fill();
    ctx.fillText('best', x, sy(1.6) - 6);
  }
}

function drawItems() {
  const lo = camX - 3, hi = camX + W / ppm + 3;
  const items = course.items;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.x < lo) continue;
    if (it.x > hi) break;
    const x = sx(it.x);
    const wh = waveHeight(course, it.x, clock);
    if (it.type === 'rock') {
      const w = it.w * ppm, h = it.h * ppm, base = sy(wh - 0.15);
      ctx.fillStyle = '#4a4458';
      ctx.beginPath();
      ctx.moveTo(x - w * 0.55, base); ctx.lineTo(x - w * 0.45, base - h * 0.7); ctx.lineTo(x - w * 0.1, base - h);
      ctx.lineTo(x + w * 0.3, base - h * 0.92); ctx.lineTo(x + w * 0.55, base); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#6d6680';
      ctx.beginPath(); ctx.moveTo(x - w * 0.45, base - h * 0.7); ctx.lineTo(x - w * 0.1, base - h); ctx.lineTo(x, base - h * 0.5); ctx.closePath(); ctx.fill();
      ctx.fillStyle = pal.foam; ctx.globalAlpha = 0.5;
      ctx.fillRect(x - w * 0.6, sy(wh) - 1, w * 1.2, 2); ctx.globalAlpha = 1;
    } else if (it.type === 'pad') {
      const w = it.w * ppm, y = sy(wh);
      ctx.fillStyle = '#3f8f5a';
      ctx.beginPath(); ctx.ellipse(x, y, w / 2, Math.max(3, w * 0.09), 0, 0.25, 6.03); ctx.lineTo(x, y); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#7cc98a';
      ctx.beginPath(); ctx.ellipse(x - w * 0.1, y - 1, w * 0.3, Math.max(2, w * 0.05), 0, 0, 6.283); ctx.fill();
      if ((i & 1) === 0) { ctx.fillStyle = '#ff9fb8'; ctx.beginPath(); ctx.arc(x + w * 0.22, y - 4, Math.max(3, ppm * 0.12), 0, 6.283); ctx.fill(); }
    } else if (it.type === 'log') {
      const w = it.w * ppm, y = sy(wh), r = Math.max(4, ppm * 0.14);
      ctx.fillStyle = '#7a5134';
      ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x - w / 2, y - r * 1.4, w, r * 2, r) : ctx.rect(x - w / 2, y - r * 1.4, w, r * 2); ctx.fill();
      ctx.fillStyle = '#c8956a';
      ctx.beginPath(); ctx.ellipse(x + w / 2 - r * 0.4, y - r * 0.4, r * 0.55, r, 0, 0, 6.283); ctx.fill();
      ctx.strokeStyle = '#5a3a24'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(x - w * 0.35, y - r * 0.9); ctx.lineTo(x + w * 0.1, y - r * 0.9); ctx.stroke();
    } else if (it.type === 'fly' && !it.taken) {
      const y = sy(it.h + Math.sin(clock * 3 + i) * 0.08);
      const g = 0.6 + 0.4 * Math.sin(clock * 6 + i * 2);
      ctx.fillStyle = '#d9ff7a';
      ctx.globalAlpha = 0.25 * g; ctx.beginPath(); ctx.arc(x, y, ppm * 0.4, 0, 6.283); ctx.fill();
      ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(x, y, Math.max(2.5, ppm * 0.09), 0, 6.283); ctx.fill();
    }
  }
}

function drawRipples() {
  ctx.strokeStyle = pal.foam; ctx.lineWidth = 2;
  for (let i = 0; i < RN; i++) {
    const a = rage[i];
    if (a > 1.4) continue;
    const r = (0.2 + a * 1.6 * rstr[i]) * ppm;
    ctx.globalAlpha = (1 - a / 1.4) * 0.7;
    ctx.beginPath(); ctx.ellipse(sx(rx[i]), sy(waveHeight(course, rx[i], clock)), r, r * 0.18, 0, 0, 6.283); ctx.stroke();
    if (a > 0.2) { ctx.beginPath(); ctx.ellipse(sx(rx[i]), sy(waveHeight(course, rx[i], clock)), r * 0.6, r * 0.1, 0, 0, 6.283); ctx.stroke(); }
  }
  ctx.globalAlpha = 1;
}

function drawStone() {
  if (mode === 'title') return;
  if (mode === 'result' && (stone.endReason === 'sink' || stone.endReason === 'plunk')) return;
  // trail
  if (mode === 'flight' && tCount > 1) {
    ctx.strokeStyle = pal.foam; ctx.lineCap = 'round';
    for (let k = 1; k < tCount; k++) {
      const i0 = (tHead - k + TRAIL) % TRAIL, i1 = (tHead - k - 1 + TRAIL) % TRAIL;
      ctx.globalAlpha = (1 - k / tCount) * 0.35; ctx.lineWidth = (1 - k / tCount) * ppm * 0.18;
      ctx.beginPath(); ctx.moveTo(sx(tx[i0]), sy(ty[i0])); ctx.lineTo(sx(tx[i1]), sy(ty[i1])); ctx.stroke();
    }
    ctx.globalAlpha = 1; ctx.lineCap = 'butt';
  }
  // timing ring on the water where it will land
  if (mode === 'flight' && stone.vy < 0) {
    const h = waveHeight(course, stone.x, clock);
    const tc = timeToContact(stone, h);
    if (tc < 0.8) {
      const cx = stone.x + stone.vx * tc;
      const r = (0.18 + tc * 1.3) * ppm;
      const perfectNow = clock - stone.lastTap <= PERFECT_WINDOW;
      ctx.strokeStyle = perfectNow ? '#ffd166' : pal.foam;
      ctx.globalAlpha = 0.25 + (0.8 - tc) * 0.8; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(sx(cx), sy(waveHeight(course, cx, clock)), r, r * 0.25, 0, 0, 6.283); ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }
  const x = sx(stone.x), y = sy(stone.y);
  const r = Math.max(5, STONE_R * ppm * 1.6);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1 + squash * 0.45, 1 - squash * 0.35);
  ctx.rotate(spin * 0.15);
  if (flash > 0) { ctx.fillStyle = '#ffd166'; ctx.globalAlpha = flash * 0.5; ctx.beginPath(); ctx.arc(0, 0, r * 2.4, 0, 6.283); ctx.fill(); ctx.globalAlpha = 1; }
  ctx.fillStyle = '#b9b0c4';
  ctx.beginPath(); ctx.ellipse(0, 0, r * 1.3, r * 0.6, 0, 0, 6.283); ctx.fill();
  ctx.fillStyle = '#e6e0ee';
  ctx.beginPath(); ctx.ellipse(-r * 0.3, -r * 0.18, r * 0.6, r * 0.22, 0, 0, 6.283); ctx.fill();
  ctx.restore();
}

function drawParticles() {
  for (let i = 0; i < PN; i++) {
    if (plife[i] <= 0) continue;
    const a = plife[i] / pmax[i];
    ctx.globalAlpha = a;
    ctx.fillStyle = PCOLORS[pkind[i]];
    const s = (pkind[i] === 3 ? 3 : 2.5) * (0.5 + a);
    ctx.fillRect(sx(px[i]) - s / 2, sy(py[i]) - s / 2, s, s);
  }
  ctx.globalAlpha = 1;
}

function drawPopups() {
  ctx.textAlign = 'center';
  for (let i = 0; i < POPN; i++) {
    const p = pops[i];
    if (p.age > 1.1) continue;
    const a = 1 - p.age / 1.1;
    const pop = p.age < 0.12 ? 0.6 + p.age / 0.12 * 0.6 : 1.2 - Math.min(0.2, (p.age - 0.12));
    ctx.globalAlpha = a;
    ctx.font = `800 ${(Math.max(14, ppm * 0.5) * p.size * pop) | 0}px system-ui, sans-serif`;
    ctx.fillStyle = p.color;
    ctx.fillText(p.text, sx(p.x), sy(p.y + p.age * 0.8));
  }
  ctx.globalAlpha = 1;
}

function drawOverlayText() {
  ctx.textAlign = 'center';
  ctx.fillStyle = pal.text;
  const small = Math.max(13, Math.min(18, W / 28)) | 0;
  if (mode === 'aim') {
    // power meter
    const mw = Math.min(260, W * 0.6), mh = 12, mx = (W - mw) / 2, my = H - 70;
    ctx.globalAlpha = 0.25; ctx.fillRect(mx, my, mw, mh); ctx.globalAlpha = 1;
    const g = power > 0.85 ? '#ffd166' : '#9fd8ff';
    ctx.fillStyle = g; ctx.fillRect(mx, my, mw * power, mh);
    ctx.fillStyle = pal.text;
    ctx.font = `600 ${small}px system-ui, sans-serif`;
    ctx.fillText(holding ? 'Release to throw!' : `Stone ${stoneIndex + 1} of ${STONES_PER_GAME} — hold to charge, release to throw`, W / 2, my - 12);
    if (course.wind !== 0) {
      ctx.font = `500 ${small - 2}px system-ui, sans-serif`;
      const wtxt = course.wind > 0 ? `tailwind ${'›'.repeat(Math.ceil(Math.abs(course.wind) * 2))}` : `headwind ${'‹'.repeat(Math.ceil(Math.abs(course.wind) * 2))}`;
      ctx.globalAlpha = 0.8; ctx.fillText(wtxt, W / 2, my + 34); ctx.globalAlpha = 1;
    }
  } else if (mode === 'flight') {
    ctx.font = `800 ${Math.max(22, ppm * 0.8) | 0}px system-ui, sans-serif`;
    ctx.fillText(`${Math.max(0, Math.floor(stone.x))} m`, W / 2, Math.max(90, H * 0.16));
    ctx.font = `600 ${small}px system-ui, sans-serif`;
    ctx.globalAlpha = 0.85;
    ctx.fillText(stone.combo > 1 ? `combo ×${stone.combo + 1}` : stone.skips < 2 ? 'Tap just before it touches the water' : `${stone.skips} skips`, W / 2, Math.max(90, H * 0.16) + small + 10);
    ctx.globalAlpha = 1;
  } else if (mode === 'result') {
    const a = Math.min(1, resultT * 4);
    const bw = Math.min(W - 24, 560), bh = small * 2 + 96;
    ctx.globalAlpha = a * 0.55; ctx.fillStyle = pal.stars ? '#0d1024' : '#ffffff';
    ctx.beginPath(); ctx.roundRect ? ctx.roundRect((W - bw) / 2, H * 0.22 - 52, bw, bh, 18) : ctx.rect((W - bw) / 2, H * 0.22 - 52, bw, bh); ctx.fill();
    ctx.fillStyle = pal.text; ctx.globalAlpha = a;
    ctx.font = `800 ${Math.max(24, Math.min(46, W / 14)) | 0}px system-ui, sans-serif`;
    ctx.fillText(resultText, W / 2, H * 0.22);
    ctx.font = `600 ${small}px system-ui, sans-serif`;
    ctx.fillText(resultSub, W / 2, H * 0.22 + small + 16);
    ctx.globalAlpha = a * 0.7;
    ctx.fillText(stoneIndex + 1 < STONES_PER_GAME ? 'Tap for the next stone' : 'Tap to see your total', W / 2, H * 0.22 + small * 2 + 30);
    ctx.globalAlpha = 1;
  }
}

function render() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const sh = shake * shake * 10;
  if (sh > 0) ctx.translate((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh);
  drawBackground();
  drawWater();
  drawMarkers();
  drawShore();
  drawRipples();
  drawItems();
  drawStone();
  drawParticles();
  drawPopups();
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  drawOverlayText();
}

// ---------- loop ----------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!paused) update(dt);
  render();
  requestAnimationFrame(frame);
}

// ---------- input ----------
function press() {
  audio.unlock();
  if (paused) return;
  if (mode === 'aim') { holding = true; holdT = 0; power = 0; }
  else if (mode === 'flight') { tap(stone); burst(stone.x, stone.y, 3, 1.2, 0, 0.5); }
  else if (mode === 'result' && resultT > 0.35) nextStone();
}
function unpress() {
  if (paused) return;
  if (mode === 'aim' && holding) release();
}
canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); canvas.focus(); press(); });
window.addEventListener('pointerup', () => unpress());
window.addEventListener('pointercancel', () => { holding = false; });
const ACTION_KEYS = new Set([' ', 'Enter', 'ArrowUp', 'ArrowDown', 'ArrowRight']);
window.addEventListener('keydown', (e) => {
  if (e.key === 'm' || e.key === 'M') { toggleMute(); return; }
  if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') { if (mode !== 'title' && mode !== 'over') { e.preventDefault(); setPaused(!paused); } return; }
  if ((e.key === 'r' || e.key === 'R') && mode !== 'title') { newGame(); return; }
  if (!ACTION_KEYS.has(e.key)) return;
  const tag = document.activeElement && document.activeElement.tagName;
  if (tag === 'BUTTON' && (e.key === ' ' || e.key === 'Enter')) return; // let buttons work
  e.preventDefault();
  if (e.repeat) return;
  press();
});
window.addEventListener('keyup', (e) => { if (ACTION_KEYS.has(e.key)) unpress(); });

function toggleMute() { audio.unlock(); audio.toggle(); updateMute(); }
ui.mute.addEventListener('click', toggleMute);
ui.pauseBtn.addEventListener('click', () => setPaused(!paused));
$('playBtn').addEventListener('click', () => { audio.unlock(); newGame(); canvas.focus(); });
$('againBtn').addEventListener('click', () => { audio.unlock(); newGame(); canvas.focus(); });
$('resumeBtn').addEventListener('click', () => setPaused(false));
$('restartBtn').addEventListener('click', () => newGame());
$('quitBtn').addEventListener('click', () => { paused = false; mode = 'title'; show(ui.pause, false); show(ui.hud, false); showTitle(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden && (mode === 'aim' || mode === 'flight' || mode === 'result')) setPaused(true);
  last = performance.now();
});

function showTitle() {
  ui.best.textContent = best > 0 ? `Best total ${best} · longest throw ${bestThrow} m` : 'Five stones. How far can they skip?';
  show(ui.title, true);
  setTimeout(() => $('playBtn').focus(), 30);
}

resize();
updateMute();
updateHud();
showTitle();
requestAnimationFrame(frame);
