// Sieve Storm — rendering, input and game flow.
import * as L from './logic.js';
import { sfx, unlock, isMuted, setMuted } from './audio.js';

const $ = (id) => document.getElementById(id);
const canvas = $('c'), ctx = canvas.getContext('2d');
const stage = $('stage');
const BEST_KEY = 'sieve-storm-best';
const KEYS = { '2': 2, '3': 3, '5': 5, '7': 7, '1': 11 };
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const lightQ = matchMedia('(prefers-color-scheme: light)');

let best = 0;
try { best = +localStorage.getItem(BEST_KEY) || 0; } catch { /* ignore */ }

// ---------- palette ----------
let PAL;
function readPalette() {
  const cs = getComputedStyle(document.documentElement);
  const light = lightQ.matches;
  PAL = {
    light,
    prime: [cs.getPropertyValue('--c2').trim(), cs.getPropertyValue('--c3').trim(), cs.getPropertyValue('--c5').trim(), cs.getPropertyValue('--c7').trim(), cs.getPropertyValue('--c11').trim()],
    boltGlow: light ? ['#58e1ff', '#ffe066', '#ff7cc6', '#a6ff8c', '#ffb066'] : ['#3fd8ff', '#ffd23f', '#ff5fb8', '#8cff6b', '#ff9a3c'],
    skyTop: light ? '#7d8fc9' : '#070a22', skyBot: light ? '#d6c4e8' : '#232a66',
    cloud: light ? 'rgba(80,90,140,.55)' : 'rgba(40,46,95,.85)',
    rain: light ? 'rgba(60,70,130,.25)' : 'rgba(170,190,255,.16)',
    ground: light ? '#4b5585' : '#0b0e26', hill: light ? '#5f6a9e' : '#141943',
    house: light ? '#2c3360' : '#1b2150', window: '#ffcf66', dark: light ? '#3a416e' : '#262c58',
    stone: light ? '#f4f9ff' : '#dcefff', stoneEdge: light ? '#8aa0cf' : '#7d93c8', stoneInk: '#1a2050',
    hot: '#ff6b6b',
  };
}
readPalette();
lightQ.addEventListener?.('change', () => { readPalette(); resize(); });

// ---------- canvas sizing ----------
let cw = 0, ch = 0, dpr = 1, scale = 1, ox = 0, oy = 0, skyGrad = null;
function resize() {
  const r = stage.getBoundingClientRect();
  cw = r.width; ch = r.height; dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
  scale = Math.min(cw / L.W, ch / L.H);
  ox = (cw - L.W * scale) / 2; oy = (ch - L.H * scale) / 2;
  skyGrad = ctx.createLinearGradient(0, -oy / scale, 0, L.GROUND);
  skyGrad.addColorStop(0, PAL.skyTop); skyGrad.addColorStop(1, PAL.skyBot);
}
new ResizeObserver(resize).observe(stage);

// ---------- ambient: rain + clouds (preallocated) ----------
const RAIN = 70, rain = new Float32Array(RAIN * 3);
for (let i = 0; i < RAIN; i++) { rain[i * 3] = Math.random() * L.W; rain[i * 3 + 1] = Math.random() * L.H; rain[i * 3 + 2] = 280 + Math.random() * 200; }
const CLOUDS = 14, clouds = new Float32Array(CLOUDS * 3);
for (let i = 0; i < CLOUDS; i++) { clouds[i * 3] = (i / CLOUDS) * (L.W + 120) - 60; clouds[i * 3 + 1] = -10 + Math.random() * 34; clouds[i * 3 + 2] = 30 + Math.random() * 26; }

// ---------- particles ----------
const PMAX = 400;
const px = new Float32Array(PMAX), py = new Float32Array(PMAX), pvx = new Float32Array(PMAX), pvy = new Float32Array(PMAX);
const plife = new Float32Array(PMAX), pmax = new Float32Array(PMAX), psize = new Float32Array(PMAX);
const pcol = new Array(PMAX).fill('#fff');
let pHead = 0;
function burst(x, y, n, color, speed, size, life, up = 0) {
  for (let i = 0; i < n; i++) {
    const k = pHead; pHead = (pHead + 1) % PMAX;
    const a = Math.random() * Math.PI * 2, v = speed * (0.35 + Math.random() * 0.65);
    px[k] = x; py[k] = y; pvx[k] = Math.cos(a) * v; pvy[k] = Math.sin(a) * v - up;
    pmax[k] = plife[k] = life * (0.6 + Math.random() * 0.4); psize[k] = size * (0.5 + Math.random() * 0.7); pcol[k] = color;
  }
}

// ---------- lightning bolts ----------
const BMAX = 16, BSEG = 9;
const bpts = new Float32Array(BMAX * (BSEG + 1) * 2), blife = new Float32Array(BMAX), bcol = new Uint8Array(BMAX);
let bHead = 0;
function addBolt(x, y, ci) {
  const b = bHead; bHead = (bHead + 1) % BMAX;
  const sx = x + (Math.random() - 0.5) * 80, sy = -oy / scale - 4;
  const o = b * (BSEG + 1) * 2;
  for (let i = 0; i <= BSEG; i++) {
    const t = i / BSEG, j = (i === 0 || i === BSEG) ? 0 : (Math.random() - 0.5) * 34;
    bpts[o + i * 2] = sx + (x - sx) * t + j; bpts[o + i * 2 + 1] = sy + (y - sy) * t;
  }
  blife[b] = 0.22; bcol[b] = ci;
}

// ---------- floating texts & rings ----------
const TMAX = 14, tx = new Float32Array(TMAX), ty = new Float32Array(TMAX), tlife = new Float32Array(TMAX), tsize = new Float32Array(TMAX);
const ttext = new Array(TMAX).fill(''), tcol = new Array(TMAX).fill('#fff');
let tHead = 0;
function floatText(x, y, text, color, size = 18) {
  const k = tHead; tHead = (tHead + 1) % TMAX;
  tx[k] = x; ty[k] = y; ttext[k] = text; tcol[k] = color; tlife[k] = 1; tsize[k] = size;
}
const RMAX = 12, rx = new Float32Array(RMAX), ry = new Float32Array(RMAX), rlife = new Float32Array(RMAX), rcolA = new Array(RMAX).fill('#fff');
let rHead = 0;
function ring(x, y, color) { const k = rHead; rHead = (rHead + 1) % RMAX; rx[k] = x; ry[k] = y; rlife[k] = 1; rcolA[k] = color; }

// ---------- game flow ----------
let game = L.createGame(1);
game.spawnTimer = 1e9;
let mode = 'title';
let shake = 0, flash = 0, flashCol = '#fff', dangerGlow = 0, overDelay = 0, slowmo = 1, shatterChain = 0;
const houseHit = new Float32Array(3);

const bolts = $('bolts');
const boltBtns = L.PRIMES.map((p, i) => {
  const b = document.createElement('button');
  b.className = 'bolt'; b.style.setProperty('--c', `var(--c${p})`);
  b.innerHTML = `${p}<small>key ${p === 11 ? '1' : p}</small>`;
  b.setAttribute('aria-label', `Strike with ${p}`);
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); press(p); });
  b.addEventListener('click', (e) => { if (e.detail === 0) press(p); });
  bolts.appendChild(b);
  return b;
});
function syncBolts() {
  const n = mode === 'play' ? L.unlockedCount(game.level) : 0;
  boltBtns.forEach((b, i) => { b.disabled = i >= n; });
}

function press(p) {
  unlock();
  if (mode === 'title' || mode === 'over') return;
  if (mode !== 'play') return;
  const i = L.PRIMES.indexOf(p);
  const hits = L.strike(game, p);
  if (hits < 0) return;
  const b = boltBtns[i];
  b.classList.remove('fire', 'miss'); void b.offsetWidth;
  b.classList.add(hits ? 'fire' : 'miss');
  setTimeout(() => b.classList.remove('fire'), 110);
  if (hits) { sfx.strike(p, hits); flash = 0.5; flashCol = PAL.boltGlow[i]; }
}

function start() {
  unlock(); sfx.click();
  game = L.createGame((Date.now() ^ (Math.random() * 1e9)) | 0);
  mode = 'play'; overDelay = 0; slowmo = 1; shake = 0; houseHit.fill(0);
  $('title').hidden = true; $('over').hidden = true; $('paused').hidden = true;
  syncBolts(); lastHud = '';
  boltBtns[0].focus({ preventScroll: true });
  say('Storm started. Strike with 2 or 3.');
}
function pause() { if (mode !== 'play') return; mode = 'paused'; $('paused').hidden = false; $('resumeBtn').focus(); }
function resume() { if (mode !== 'paused') return; mode = 'play'; $('paused').hidden = true; last = performance.now(); }
function toTitle() {
  mode = 'title'; game = L.createGame(1); game.spawnTimer = 1e9;
  $('over').hidden = true; $('paused').hidden = true; $('title').hidden = false; showBest(); syncBolts(); $('playBtn').focus();
}
function gameOver() {
  mode = 'over';
  const isBest = game.score > best;
  if (isBest) { best = game.score; try { localStorage.setItem(BEST_KEY, String(best)); } catch { /* ignore */ } }
  $('overScore').textContent = game.score.toLocaleString();
  $('overStats').textContent = `Level ${game.level} · ${game.broken} stones broken · best combo ×${game.bestCombo}`;
  $('newBest').hidden = !isBest;
  $('over').hidden = false; $('againBtn').focus();
  syncBolts();
  say(`Game over. Score ${game.score}.${isBest ? ' New best!' : ''}`);
}
function showBest() { $('bestLine').textContent = best ? `Best: ${best.toLocaleString()}` : 'Tip: 12 → press 2, 2, 3. Watch every stone at once.'; }
function say(t) { $('live').textContent = t; }

$('playBtn').onclick = start; $('againBtn').onclick = start; $('restartBtn').onclick = start;
$('resumeBtn').onclick = resume; $('menuBtn').onclick = toTitle;
$('pauseBtn').onclick = () => (mode === 'paused' ? resume() : pause());
const muteBtn = $('muteBtn');
function syncMute() {
  const m = isMuted();
  muteBtn.setAttribute('aria-pressed', String(m)); muteBtn.setAttribute('aria-label', m ? 'Unmute sound' : 'Mute sound');
  $('waves').toggleAttribute('hidden', m); $('cross').toggleAttribute('hidden', !m);
}
muteBtn.onclick = () => { unlock(); setMuted(!isMuted()); syncMute(); };
syncMute(); showBest(); syncBolts();

addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key;
  if (k in KEYS) { if (!e.repeat) press(KEYS[k]); e.preventDefault(); return; }
  if (k === 'p' || k === 'P' || k === 'Escape') { mode === 'paused' ? resume() : pause(); e.preventDefault(); }
  else if (k === 'm' || k === 'M') muteBtn.click();
  else if ((k === 'r' || k === 'R') && (mode === 'paused' || mode === 'over' || mode === 'play')) start();
  else if (k === 'Enter' && (mode === 'title' || mode === 'over') && document.activeElement?.tagName !== 'BUTTON') start();
});
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
addEventListener('blur', () => pause());

// ---------- events from logic ----------
function drainEvents() {
  const evs = game.events;
  for (let i = 0; i < game.evN; i++) {
    const e = evs[i];
    switch (e.type) {
      case L.EV.HIT: {
        const ci = L.PRIMES.indexOf(e.a);
        addBolt(e.x, e.y, ci);
        burst(e.x, e.y, 7, PAL.boltGlow[ci], 160, 3, 0.4);
        if (e.b !== 1) floatText(e.x + 26, e.y - 26, '÷' + e.a, PAL.boltGlow[ci], 15);
        break;
      }
      case L.EV.SHATTER: {
        shatterChain++;
        burst(e.x, e.y, 24, PAL.stone, 260, 4.5, 0.8, 40);
        burst(e.x, e.y, 10, PAL.window, 180, 2.5, 0.6);
        ring(e.x, e.y, PAL.stone);
        floatText(e.x, e.y - 10, '+' + e.b, PAL.window, 20);
        sfx.shatter(shatterChain);
        shake = Math.max(shake, 4);
        break;
      }
      case L.EV.FIZZLE:
        shake = Math.max(shake, 7); flash = 0.35; flashCol = '#000';
        sfx.fizzle(); floatText(L.W / 2, 140, 'No match — jolt!', PAL.hot, 18);
        break;
      case L.EV.GROUND: {
        const h = Math.min(2, Math.max(0, Math.floor(e.x / (L.W / 3))));
        houseHit[h] = 1;
        burst(e.x, L.GROUND - 6, 34, PAL.stone, 300, 5, 0.9, 120);
        burst(e.x, L.GROUND - 6, 16, PAL.hot, 200, 3, 0.7, 80);
        shake = 16; flash = 0.5; flashCol = PAL.hot;
        floatText(e.x, L.GROUND - 70, `${e.a} landed!`, PAL.hot, 18);
        sfx.ground(); say(`A stone landed. ${e.b} ${e.b === 1 ? 'life' : 'lives'} left.`);
        break;
      }
      case L.EV.LEVEL: {
        const n = e.b;
        const fresh = L.PRIMES[n - 1];
        const newly = n > L.unlockedCount(e.a - 1);
        floatText(L.W / 2, 220, `Level ${e.a}`, PAL.window, 30);
        if (newly) { floatText(L.W / 2, 256, `${fresh} unlocked!`, PAL.boltGlow[n - 1], 20); boltBtns[n - 1].classList.add('fresh'); setTimeout(() => boltBtns[n - 1].classList.remove('fresh'), 3700); }
        sfx.level(); syncBolts(); say(`Level ${e.a}.${newly ? ` ${fresh} unlocked.` : ''}`);
        break;
      }
      case L.EV.LIFE:
        floatText(L.W / 2, 290, 'A house relit ♥', PAL.window, 18); sfx.life();
        break;
      case L.EV.OVER:
        overDelay = 1.1; sfx.over();
        break;
    }
  }
  game.evN = 0;
}

// ---------- HUD ----------
let lastHud = '';
const hScore = $('hScore'), hLevel = $('hLevel'), hCombo = $('hCombo'), hBest = $('hBest');
function hud() {
  const m = L.multiplier(game.combo);
  const key = game.score + '|' + game.level + '|' + game.combo;
  if (key === lastHud) return;
  lastHud = key;
  hScore.textContent = game.score.toLocaleString(); hLevel.textContent = game.level;
  hCombo.textContent = '×' + m + (game.combo ? ` · ${game.combo}` : ''); hCombo.classList.toggle('hot', m > 1);
  hBest.textContent = Math.max(best, game.score).toLocaleString();
}

// ---------- drawing ----------
const HEX = new Float32Array(12);
for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + (i * Math.PI) / 3; HEX[i * 2] = Math.cos(a) * L.R; HEX[i * 2 + 1] = Math.sin(a) * L.R; }
const FONTS = ['', '900 26px ui-rounded, system-ui, sans-serif', '900 26px ui-rounded, system-ui, sans-serif', '900 21px ui-rounded, system-ui, sans-serif', '900 17px ui-rounded, system-ui, sans-serif', '900 14px ui-rounded, system-ui, sans-serif'];
const HOUSES = [60, 180, 300];

function drawStone(st, t) {
  const danger = Math.max(0, (st.y - (L.GROUND - 200)) / 170);
  const p = st.pulse;
  const wob = Math.sin(t * 3 + st.id) * 0.06;
  ctx.save();
  ctx.translate(st.x, st.y);
  ctx.rotate(wob);
  ctx.scale(1 + p * 0.22, 1 - p * 0.16);
  ctx.beginPath();
  ctx.moveTo(HEX[0], HEX[1]);
  for (let i = 1; i < 6; i++) ctx.lineTo(HEX[i * 2], HEX[i * 2 + 1]);
  ctx.closePath();
  ctx.fillStyle = PAL.stone; ctx.fill();
  if (p > 0) { ctx.globalAlpha = p * 0.7; ctx.fillStyle = PAL.boltGlow[L.PRIMES.indexOf(st.hitP)] || '#fff'; ctx.fill(); ctx.globalAlpha = 1; }
  ctx.lineWidth = 3 + danger * 2;
  ctx.strokeStyle = danger > 0 ? PAL.hot : PAL.stoneEdge;
  ctx.globalAlpha = danger > 0 ? 0.5 + 0.5 * Math.min(1, danger) : 1;
  ctx.stroke(); ctx.globalAlpha = 1;
  // facet highlight
  ctx.beginPath(); ctx.moveTo(HEX[8] * 0.7, HEX[9] * 0.7); ctx.lineTo(HEX[10] * 0.7, HEX[11] * 0.7);
  ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 3; ctx.stroke();
  const digits = st.value < 10 ? 1 : st.value < 100 ? 2 : st.value < 1000 ? 3 : 4;
  ctx.rotate(-wob);
  ctx.font = FONTS[digits]; ctx.fillStyle = PAL.stoneInk;
  ctx.fillText(st.value, 0, 2);
  ctx.restore();
}

function drawHouse(x, lit, hit, t) {
  const y = L.GROUND;
  ctx.save(); ctx.translate(x, y);
  if (hit > 0) ctx.translate((Math.random() - 0.5) * 6 * hit, 0);
  ctx.fillStyle = PAL.house;
  ctx.beginPath(); ctx.moveTo(-26, 0); ctx.lineTo(-26, -26); ctx.lineTo(0, -46); ctx.lineTo(26, -26); ctx.lineTo(26, 0); ctx.closePath(); ctx.fill();
  ctx.fillRect(10, -48, 7, 16);
  const glow = lit ? 0.75 + 0.25 * Math.sin(t * 2 + x) : 0;
  ctx.fillStyle = lit ? PAL.window : PAL.dark;
  ctx.globalAlpha = lit ? glow : 1;
  ctx.fillRect(-16, -22, 10, 10); ctx.fillRect(6, -22, 10, 10);
  ctx.globalAlpha = 1;
  ctx.fillStyle = lit ? PAL.window : PAL.dark; ctx.fillRect(-5, -14, 10, 14);
  ctx.restore();
}

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(1 / 30, (now - last) / 1000); last = now;
  const t = now / 1000;
  if (mode === 'play') {
    if (overDelay > 0) {
      slowmo = Math.max(0.15, slowmo - dt * 2);
      overDelay -= dt;
      if (overDelay <= 0) gameOver();
    } else {
      shatterChain = 0;
      L.step(game, dt);
    }
    drainEvents();
    hud();
  }
  const pdt = mode === 'paused' ? 0 : dt * slowmo;
  render(t, pdt);
}

function render(t, dt) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = PAL.skyTop; ctx.fillRect(0, 0, cw, ch);
  let sx = 0, sy = 0;
  if (shake > 0.1) { const k = reduceMotion ? 0.25 : 1; sx = (Math.random() - 0.5) * shake * k; sy = (Math.random() - 0.5) * shake * k; shake *= Math.pow(0.002, dt); } else shake = 0;
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * (ox + sx), dpr * (oy + sy));
  const top = -oy / scale - 20, bot = (ch - oy) / scale + 20, left = -ox / scale - 20, right = (cw - ox) / scale + 20;

  ctx.fillStyle = skyGrad; ctx.fillRect(left, top, right - left, L.GROUND - top);

  // danger glow near ground
  const low = L.lowestY(game);
  const dTarget = low > L.GROUND - 220 ? Math.min(1, (low - (L.GROUND - 220)) / 180) : 0;
  dangerGlow += (dTarget - dangerGlow) * Math.min(1, dt * 6);
  if (dangerGlow > 0.02) { ctx.globalAlpha = dangerGlow * (0.25 + 0.1 * Math.sin(t * 8)); ctx.fillStyle = PAL.hot; ctx.fillRect(left, L.GROUND - 120, right - left, 120); ctx.globalAlpha = 1; }

  // rain
  ctx.strokeStyle = PAL.rain; ctx.lineWidth = 1.5; ctx.beginPath();
  for (let i = 0; i < RAIN; i++) {
    const o = i * 3;
    rain[o + 1] += rain[o + 2] * dt; rain[o] -= rain[o + 2] * 0.18 * dt;
    if (rain[o + 1] > L.GROUND) { rain[o + 1] = top; rain[o] = left + Math.random() * (right - left + 80); }
    ctx.moveTo(rain[o], rain[o + 1]); ctx.lineTo(rain[o] - 3, rain[o + 1] + 14);
  }
  ctx.stroke();

  // stones
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (let i = 0; i < L.MAX_STONES; i++) { const st = game.stones[i]; if (st.active) drawStone(st, t); }

  // bolts
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (let b = 0; b < BMAX; b++) {
    if (blife[b] <= 0) continue;
    blife[b] -= dt;
    const a = Math.max(0, blife[b] / 0.22), o = b * (BSEG + 1) * 2;
    ctx.beginPath(); ctx.moveTo(bpts[o], bpts[o + 1]);
    for (let i = 1; i <= BSEG; i++) ctx.lineTo(bpts[o + i * 2], bpts[o + i * 2 + 1]);
    ctx.globalAlpha = a * 0.45; ctx.strokeStyle = PAL.boltGlow[bcol[b]]; ctx.lineWidth = 10; ctx.stroke();
    ctx.globalAlpha = a; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.5; ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // clouds (over the bolt roots)
  ctx.fillStyle = PAL.cloud; ctx.beginPath();
  for (let i = 0; i < CLOUDS; i++) {
    const o = i * 3; clouds[o] += dt * 6; if (clouds[o] > right + 60) clouds[o] = left - 60;
    const cy = top + 20 + clouds[o + 1];
    ctx.moveTo(clouds[o] + clouds[o + 2], cy); ctx.arc(clouds[o], cy, clouds[o + 2], 0, Math.PI * 2);
  }
  ctx.fill();

  // rings
  for (let k = 0; k < RMAX; k++) {
    if (rlife[k] <= 0) continue;
    rlife[k] -= dt * 2.2;
    const a = Math.max(0, rlife[k]);
    ctx.globalAlpha = a; ctx.strokeStyle = rcolA[k]; ctx.lineWidth = 3 * a + 0.5;
    ctx.beginPath(); ctx.arc(rx[k], ry[k], L.R + (1 - a) * 46, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // particles
  for (let k = 0; k < PMAX; k++) {
    if (plife[k] <= 0) continue;
    plife[k] -= dt;
    pvy[k] += 520 * dt; px[k] += pvx[k] * dt; py[k] += pvy[k] * dt;
    if (py[k] > L.GROUND) { py[k] = L.GROUND; pvy[k] *= -0.35; pvx[k] *= 0.7; }
    ctx.globalAlpha = Math.max(0, plife[k] / pmax[k]); ctx.fillStyle = pcol[k];
    const s = psize[k]; ctx.fillRect(px[k] - s / 2, py[k] - s / 2, s, s);
  }
  ctx.globalAlpha = 1;

  // ground + village
  ctx.fillStyle = PAL.hill; ctx.beginPath(); ctx.moveTo(left, L.GROUND + 4);
  ctx.quadraticCurveTo(L.W * 0.25, L.GROUND - 22, L.W * 0.5, L.GROUND - 4); ctx.quadraticCurveTo(L.W * 0.78, L.GROUND + 10, right, L.GROUND - 16);
  ctx.lineTo(right, bot); ctx.lineTo(left, bot); ctx.fill();
  for (let h = 0; h < 3; h++) { if (houseHit[h] > 0) houseHit[h] = Math.max(0, houseHit[h] - dt * 2); drawHouse(HOUSES[h], h < game.lives, houseHit[h], t); }
  ctx.fillStyle = PAL.ground; ctx.fillRect(left, L.GROUND, right - left, bot - L.GROUND);

  // floating texts
  for (let k = 0; k < TMAX; k++) {
    if (tlife[k] <= 0) continue;
    tlife[k] -= dt * 1.1; ty[k] -= dt * 34;
    const a = Math.max(0, Math.min(1, tlife[k] * 1.6));
    ctx.globalAlpha = a; ctx.font = `900 ${tsize[k]}px ui-rounded, system-ui, sans-serif`;
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(8,10,30,.6)'; ctx.strokeText(ttext[k], tx[k], ty[k]);
    ctx.fillStyle = tcol[k]; ctx.fillText(ttext[k], tx[k], ty[k]);
  }
  ctx.globalAlpha = 1;

  // flash
  if (flash > 0.01) {
    ctx.globalAlpha = flash * (reduceMotion ? 0.12 : 0.22); ctx.fillStyle = flashCol;
    ctx.fillRect(left, top, right - left, bot - top); ctx.globalAlpha = 1;
    flash *= Math.pow(0.0005, dt);
  }
}

resize();
requestAnimationFrame((n) => { last = n; frame(n); });
