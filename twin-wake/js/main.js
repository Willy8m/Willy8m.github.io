// Twin Wake — rendering, input and game flow. Rules live in logic.js.
import * as L from './logic.js';
import * as A from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d', { alpha: false });
const $ = (id) => document.getElementById(id);
const scoreEl = $('score'), livesEl = $('lives'), multEl = $('mult');
const overlay = $('overlay'), ovTitle = $('ovTitle'), ovText = $('ovText'), ovStats = $('ovStats');
const ovPrimary = $('ovPrimary'), ovSecondary = $('ovSecondary'), ovBest = $('ovBest');
const pauseBtn = $('pauseBtn'), muteBtn = $('muteBtn');

const HOWTO = ovText.innerHTML;
const BEST_KEY = 'twin-wake-best';
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- persistent best ----------
let best = { score: 0, streak: 0 };
try { const b = JSON.parse(localStorage.getItem(BEST_KEY) || 'null'); if (b && typeof b.score === 'number') best = b; } catch (e) { /* ignore */ }
function saveBest() { try { localStorage.setItem(BEST_KEY, JSON.stringify(best)); } catch (e) { /* ignore */ } }

// ---------- theme ----------
const C = {};
function readTheme() {
  const cs = getComputedStyle(document.documentElement);
  for (const k of ['bg', 'bg2', 'ink', 'muted', 'warm', 'cool', 'thorn', 'accent']) C[k] = cs.getPropertyValue('--' + k).trim();
  C.dark = matchMedia('(prefers-color-scheme: dark)').matches;
  buildGradients();
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', readTheme);

// ---------- sizing ----------
let cw = 0, ch = 0, dpr = 1, scale = 1, ox = 0, oy = 0;
let bgGrad = null, riverGrad = null;
function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  cw = window.innerWidth; ch = window.innerHeight;
  canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
  scale = Math.min(cw / L.W, (ch - 8) / L.H);
  ox = (cw - L.W * scale) / 2;
  oy = Math.max(0, (ch - L.H * scale) * 0.3);
  buildGradients();
}
function buildGradients() {
  if (!cw || !C.bg) return;
  bgGrad = ctx.createLinearGradient(0, 0, 0, ch);
  bgGrad.addColorStop(0, C.bg2); bgGrad.addColorStop(1, C.bg);
  riverGrad = ctx.createLinearGradient(0, 0, L.W, 0);
  const a = C.dark ? 0.10 : 0.12;
  riverGrad.addColorStop(0, hexA(C.warm, a)); riverGrad.addColorStop(0.5, hexA(C.ink, 0.02)); riverGrad.addColorStop(1, hexA(C.cool, a));
}
function hexA(hex, a) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

// ---------- effects pools (preallocated) ----------
const MAXP = 260;
const px = new Float32Array(MAXP), py = new Float32Array(MAXP), pvx = new Float32Array(MAXP), pvy = new Float32Array(MAXP);
const plife = new Float32Array(MAXP), pmax = new Float32Array(MAXP), psize = new Float32Array(MAXP);
const pcol = new Uint8Array(MAXP);
let pNext = 0;
function burst(x, y, n, col, speed, size) {
  for (let i = 0; i < n; i++) {
    const k = pNext; pNext = (pNext + 1) % MAXP;
    const a = Math.random() * 6.2832, sp = speed * (0.35 + Math.random() * 0.65);
    px[k] = x; py[k] = y; pvx[k] = Math.cos(a) * sp; pvy[k] = Math.sin(a) * sp - speed * 0.25;
    pmax[k] = plife[k] = 0.35 + Math.random() * 0.45; psize[k] = size * (0.5 + Math.random() * 0.7); pcol[k] = col;
  }
}
const COLS = ['warm', 'cool', 'thorn', 'ink', 'accent'];

const MAXT = 12;
const texts = [];
for (let i = 0; i < MAXT; i++) texts.push({ life: 0, x: 0, y: 0, str: '', col: 'ink', big: false });
let tNext = 0;
function floatText(x, y, str, col, big) {
  const t = texts[tNext]; tNext = (tNext + 1) % MAXT;
  t.life = big ? 1.4 : 0.8; t.x = x; t.y = y; t.str = str; t.col = col; t.big = big;
}

// river streaks
const NS = 34;
const sx = new Float32Array(NS), sy = new Float32Array(NS), slen = new Float32Array(NS), ssp = new Float32Array(NS);
for (let i = 0; i < NS; i++) { sx[i] = Math.random() * L.W; sy[i] = Math.random() * L.H; slen[i] = 20 + Math.random() * 60; ssp[i] = 0.4 + Math.random() * 0.6; }

// wake trails (ring buffer of past warm-twin x)
const NW = 22;
const wakeX = new Float32Array(NW);
let wakeHead = 0, wakeTimer = 0;

let shake = 0, flash = 0, flashCol = 'thorn', squashW = 0, squashC = 0, banner = 0, bannerStr = '';
let seamOffset = 0;
const DASH = [7, 11];

// ---------- game state ----------
let s = L.createState(Date.now() & 0xffffffff);
let mode = 'title'; // title | play | paused | over
let aimX = s.x;
let lastScore = -1, lastLives = -1, lastMult = -1;

function newGame() {
  s = L.createState((Math.random() * 0xffffffff) >>> 0);
  aimX = s.x;
  wakeX.fill(s.x);
  for (let i = 0; i < MAXP; i++) plife[i] = 0;
  for (const t of texts) t.life = 0;
  shake = flash = banner = 0;
  lastScore = lastLives = lastMult = -1;
  setMode('play');
}

function setMode(m) {
  mode = m;
  overlay.hidden = m === 'play';
  pauseBtn.hidden = m !== 'play';
  if (m === 'play') { canvas.focus({ preventScroll: true }); last = performance.now(); return; }
  ovStats.hidden = m !== 'over';
  ovSecondary.hidden = m !== 'paused';
  ovText.innerHTML = HOWTO;
  if (m === 'title') {
    ovTitle.textContent = 'Twin Wake';
    ovPrimary.textContent = 'Play';
  } else if (m === 'paused') {
    ovTitle.textContent = 'Paused';
    ovPrimary.textContent = 'Resume';
  } else if (m === 'over') {
    ovTitle.textContent = 'Swept away';
    ovPrimary.textContent = 'Play again';
    ovText.textContent = `The current swept you away after ${Math.round(s.t)} s, in current ${s.level}.`;
    const newBest = s.score > best.score;
    if (newBest) best.score = s.score;
    if (s.bestStreak > best.streak) best.streak = s.bestStreak;
    saveBest();
    ovStats.innerHTML = `<div><b class="${newBest ? 'new' : ''}">${s.score}</b><span>${newBest ? 'new best!' : 'score'}</span></div>` +
      `<div><b>${s.caught}</b><span>caught</span></div><div><b>${s.bestStreak}</b><span>best streak</span></div>`;
  }
  ovBest.textContent = best.score ? `Best ${best.score} · longest streak ${best.streak}` : '';
  requestAnimationFrame(() => ovPrimary.focus({ preventScroll: true }));
}

// ---------- input ----------
const keys = { left: false, right: false };
let dragId = null, dragLastX = 0;

function togglePause() {
  if (mode === 'play') setMode('paused');
  else if (mode === 'paused') setMode('play');
}

window.addEventListener('keydown', (e) => {
  const k = e.key;
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') { keys.left = true; e.preventDefault(); }
  else if (k === 'ArrowRight' || k === 'd' || k === 'D') { keys.right = true; e.preventDefault(); }
  else if (k === 'p' || k === 'P' || k === 'Escape') { A.unlock(); togglePause(); }
  else if (k === 'r' || k === 'R') { A.unlock(); if (mode !== 'title') newGame(); }
  else if (k === 'm' || k === 'M') { toggleMute(); }
  else if ((k === ' ' || k === 'Enter') && mode === 'title' && document.activeElement === canvas) { A.unlock(); newGame(); }
});
window.addEventListener('keyup', (e) => {
  const k = e.key;
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') keys.left = false;
  else if (k === 'ArrowRight' || k === 'd' || k === 'D') keys.right = false;
});

canvas.addEventListener('pointerdown', (e) => {
  A.unlock();
  if (mode !== 'play') return;
  dragId = e.pointerId; dragLastX = e.clientX;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (mode !== 'play') return;
  if (e.pointerId === dragId) {
    aimX += (e.clientX - dragLastX) / scale * 1.25;
    dragLastX = e.clientX;
  } else if (e.pointerType === 'mouse' && dragId === null) {
    // mouse hover steers directly
    aimX = (e.clientX - ox) / scale;
  }
});
const endDrag = (e) => { if (e.pointerId === dragId) dragId = null; };
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

ovPrimary.addEventListener('click', () => {
  A.unlock(); A.sfxClick();
  if (mode === 'paused') setMode('play'); else newGame();
});
ovSecondary.addEventListener('click', () => { A.unlock(); A.sfxClick(); newGame(); });
pauseBtn.addEventListener('click', () => { A.unlock(); togglePause(); });
function toggleMute() {
  A.unlock();
  A.setMuted(!A.isMuted());
  syncMute();
}
function syncMute() {
  const m = A.isMuted();
  muteBtn.setAttribute('aria-pressed', String(m));
  muteBtn.setAttribute('aria-label', m ? 'Unmute (M)' : 'Mute (M)');
}
muteBtn.addEventListener('click', toggleMute);

document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'play') setMode('paused'); });
window.addEventListener('blur', () => { if (mode === 'play') setMode('paused'); });
window.addEventListener('resize', resize);

// ---------- events from logic ----------
function handleEvents() {
  for (let i = 0; i < s.eventCount; i++) {
    const e = s.events[i];
    switch (e.kind) {
      case L.EV_CATCH: {
        const warm = Math.abs(e.x - s.x) < Math.abs(e.x - L.mirrorX(s.x));
        if (warm) squashW = 1; else squashC = 1;
        burst(e.x, L.PLAYER_Y - 8, 10 + e.value * 2, warm ? 0 : 1, 160, 3.2);
        floatText(e.x, L.PLAYER_Y - 34, '+' + 10 * e.value, warm ? 'warm' : 'cool', false);
        A.sfxCatch(s.streak, warm);
        break;
      }
      case L.EV_WRONG:
      case L.EV_HIT:
        if (e.value < 0) { burst(e.x, e.y, 5, 3, 90, 2); break; }
        burst(e.x, e.y, 26, e.kind === L.EV_HIT ? 2 : 3, 260, 3.6);
        shake = reduceMotion ? 3 : 12; flash = 1; flashCol = 'thorn';
        floatText(e.x, e.y - 30, e.kind === L.EV_HIT ? 'ouch!' : 'wrong twin!', 'thorn', false);
        if (e.kind === L.EV_HIT) A.sfxHit(); else A.sfxWrong();
        if (navigator.vibrate) try { navigator.vibrate(60); } catch (err) { /* ignore */ }
        break;
      case L.EV_MISS:
        if (e.value >= 6) floatText(e.x < 60 ? 60 : e.x > L.W - 60 ? L.W - 60 : e.x, L.H - 40, 'streak lost', 'muted', false);
        A.sfxMiss();
        break;
      case L.EV_HEART:
        burst(e.x, e.y, 22, 4, 200, 3);
        floatText(e.x, e.y - 30, '+1 life', 'accent', false);
        flash = 0.5; flashCol = 'accent';
        A.sfxHeart();
        break;
      case L.EV_STREAK:
        floatText(L.W / 2, L.H * 0.38, '×' + e.value + ' flow!', 'accent', true);
        A.sfxStreak(e.value);
        break;
      case L.EV_LEVEL:
        banner = 1.6; bannerStr = 'Current ' + e.value;
        A.sfxLevel();
        break;
      case L.EV_OVER:
        shake = reduceMotion ? 4 : 18;
        burst(s.x, L.PLAYER_Y, 30, 0, 300, 4);
        burst(L.mirrorX(s.x), L.PLAYER_Y, 30, 1, 300, 4);
        A.sfxOver();
        break;
    }
  }
}

// ---------- update ----------
let last = performance.now();
let overDelay = 0;
function update(dt) {
  if (mode === 'play') {
    if (keys.left) aimX -= 430 * dt;
    if (keys.right) aimX += 430 * dt;
    aimX = L.clampX(aimX);
    L.step(s, dt, aimX);
    handleEvents();
    if (s.over) { mode = 'dying'; overDelay = 0.9; }
  } else if (mode === 'dying') {
    overDelay -= dt;
    if (overDelay <= 0) setMode('over');
  }
  const flow = (mode === 'play' || mode === 'dying') ? L.fallSpeed(s.t) : 90;
  for (let i = 0; i < NS; i++) {
    sy[i] += flow * ssp[i] * 0.55 * dt;
    if (sy[i] - slen[i] > L.H) { sy[i] = -10; sx[i] = Math.random() * L.W; }
  }
  seamOffset -= flow * 0.4 * dt;
  wakeTimer += dt;
  if (wakeTimer > 1 / 45) { wakeTimer = 0; wakeHead = (wakeHead + 1) % NW; wakeX[wakeHead] = s.x; }
  for (let i = 0; i < MAXP; i++) {
    if (plife[i] <= 0) continue;
    plife[i] -= dt;
    px[i] += pvx[i] * dt; py[i] += pvy[i] * dt;
    pvy[i] += 380 * dt; pvx[i] *= 0.985;
  }
  for (let i = 0; i < MAXT; i++) { const t = texts[i]; if (t.life > 0) { t.life -= dt; t.y -= (t.big ? 18 : 40) * dt; } }
  shake = shake > 0.1 ? shake * Math.pow(0.002, dt) : 0;
  flash = flash > 0 ? flash - dt * 2.5 : 0;
  squashW = squashW > 0 ? squashW - dt * 5 : 0;
  squashC = squashC > 0 ? squashC - dt * 5 : 0;
  banner = banner > 0 ? banner - dt : 0;
}

// ---------- drawing ----------
function drawDiamond(x, y, r) {
  ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath();
}
function drawThorn(x, y, r, rot) {
  ctx.beginPath();
  for (let i = 0; i < 14; i++) {
    const a = rot + i * Math.PI / 7, rr = i & 1 ? r * 0.45 : r * 1.15;
    const qx = x + Math.cos(a) * rr, qy = y + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(qx, qy); else ctx.lineTo(qx, qy);
  }
  ctx.closePath();
}
function drawHeart(x, y, r) {
  ctx.beginPath();
  ctx.moveTo(x, y + r * 0.9);
  ctx.bezierCurveTo(x - r * 1.6, y - r * 0.2, x - r * 0.7, y - r * 1.4, x, y - r * 0.45);
  ctx.bezierCurveTo(x + r * 0.7, y - r * 1.4, x + r * 1.6, y - r * 0.2, x, y + r * 0.9);
  ctx.closePath();
}

function draw(now) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = bgGrad || C.bg;
  ctx.fillRect(0, 0, cw, ch);

  let shx = 0, shy = 0;
  if (shake > 0) { shx = (Math.random() - 0.5) * shake; shy = (Math.random() - 0.5) * shake; }
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * (ox + shx), dpr * (oy + shy));

  // river band
  ctx.fillStyle = riverGrad || C.bg2;
  ctx.fillRect(0, -oy / scale - 20, L.W, ch / scale + 40);
  ctx.globalAlpha = 0.5;
  ctx.strokeStyle = C.muted;
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(0, -oy / scale - 20); ctx.lineTo(0, ch / scale + 20); ctx.moveTo(L.W, -oy / scale - 20); ctx.lineTo(L.W, ch / scale + 20); ctx.stroke();

  // streaks
  ctx.globalAlpha = C.dark ? 0.16 : 0.22;
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = 1.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i < NS; i++) { ctx.moveTo(sx[i], sy[i] - slen[i]); ctx.lineTo(sx[i], sy[i]); }
  ctx.stroke();

  // seam
  ctx.globalAlpha = 0.35;
  ctx.setLineDash(DASH);
  ctx.lineDashOffset = seamOffset;
  ctx.beginPath(); ctx.moveTo(L.W / 2, -oy / scale); ctx.lineTo(L.W / 2, ch / scale); ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;

  const playing = mode === 'play' || mode === 'paused' || mode === 'dying';
  const wx = s.x, cxp = L.mirrorX(s.x), Y = L.PLAYER_Y;

  // wakes
  if (playing && !(mode === 'dying' && overDelay < 0.6)) {
    for (let j = 1; j < NW; j++) {
      const idx = (wakeHead - j + NW) % NW;
      const a = 1 - j / NW, yy = Y + j * 7, rr = L.PLAYER_R * (0.75 * a + 0.1);
      ctx.globalAlpha = a * 0.22;
      ctx.fillStyle = C.warm;
      ctx.beginPath(); ctx.arc(wakeX[idx], yy, rr, 0, 6.2832); ctx.fill();
      ctx.fillStyle = C.cool;
      drawDiamond(L.W - wakeX[idx], yy, rr * 1.2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // objects
  if (playing) {
    for (let i = 0; i < L.MAX_OBJ; i++) {
      const o = s.objs[i];
      if (!o.active) continue;
      const fade = (o.y + 60) / 60;
      const al = fade < 0 ? 0 : fade > 1 ? 1 : fade;
      const r = L.OBJ_R;
      if (o.kind === L.WARM) {
        ctx.globalAlpha = al * 0.25; ctx.fillStyle = C.warm;
        ctx.beginPath(); ctx.arc(o.x, o.y, r * 1.7, 0, 6.2832); ctx.fill();
        ctx.globalAlpha = al;
        ctx.beginPath(); ctx.arc(o.x, o.y, r, 0, 6.2832); ctx.fill();
        ctx.globalAlpha = al * 0.7; ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.arc(o.x - r * 0.35, o.y - r * 0.35, r * 0.28, 0, 6.2832); ctx.fill();
      } else if (o.kind === L.COOL) {
        ctx.globalAlpha = al * 0.25; ctx.fillStyle = C.cool;
        drawDiamond(o.x, o.y, r * 2.1); ctx.fill();
        ctx.globalAlpha = al;
        drawDiamond(o.x, o.y, r * 1.25); ctx.fill();
        ctx.globalAlpha = al * 0.7; ctx.fillStyle = '#fff';
        drawDiamond(o.x - r * 0.25, o.y - r * 0.3, r * 0.3); ctx.fill();
      } else if (o.kind === L.THORN) {
        ctx.globalAlpha = al * 0.2; ctx.fillStyle = C.thorn;
        ctx.beginPath(); ctx.arc(o.x, o.y, r * 1.8, 0, 6.2832); ctx.fill();
        ctx.globalAlpha = al;
        drawThorn(o.x, o.y, r, o.spin); ctx.fill();
        ctx.fillStyle = C.bg;
        ctx.beginPath(); ctx.arc(o.x, o.y, r * 0.3, 0, 6.2832); ctx.fill();
      } else {
        const pulse = 1 + Math.sin(o.spin * 2) * 0.1;
        ctx.globalAlpha = al * 0.25; ctx.fillStyle = C.accent;
        ctx.beginPath(); ctx.arc(o.x, o.y, r * 1.9, 0, 6.2832); ctx.fill();
        ctx.globalAlpha = al;
        drawHeart(o.x, o.y, r * pulse); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  // twins
  if (mode === 'title' || mode === 'play' || mode === 'paused') {
    const blink = s.invuln > 0 && ((now / 90) | 0) % 2 === 0;
    ctx.globalAlpha = blink ? 0.35 : 1;
    const bob = Math.sin(now / 260) * 2;
    // tether between twins
    ctx.globalAlpha *= 0.25;
    ctx.strokeStyle = C.ink; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(wx, Y + bob); ctx.lineTo(cxp, Y + bob); ctx.stroke();
    ctx.globalAlpha = blink ? 0.35 : 1;
    // warm: round
    const sw = 1 + squashW * 0.35, sh = 1 - squashW * 0.25;
    ctx.fillStyle = C.warm;
    ctx.beginPath(); ctx.ellipse(wx, Y + bob, L.PLAYER_R * sw, L.PLAYER_R * sh, 0, 0, 6.2832); ctx.fill();
    // cool: diamond (squash by scaling)
    const cw2 = 1 + squashC * 0.35, ch2 = 1 - squashC * 0.25;
    ctx.fillStyle = C.cool;
    ctx.beginPath();
    ctx.moveTo(cxp, Y + bob - L.PLAYER_R * 1.25 * ch2); ctx.lineTo(cxp + L.PLAYER_R * 1.25 * cw2, Y + bob);
    ctx.lineTo(cxp, Y + bob + L.PLAYER_R * 1.25 * ch2); ctx.lineTo(cxp - L.PLAYER_R * 1.25 * cw2, Y + bob); ctx.closePath(); ctx.fill();
    // eyes, looking up-ish towards motion
    const look = (aimX - s.x) * 0.03;
    const lk = look > 3 ? 3 : look < -3 ? -3 : look;
    ctx.fillStyle = C.dark ? '#0b1026' : '#17203d';
    ctx.beginPath();
    ctx.arc(wx - 5 + lk, Y + bob - 3 * sh, 2.4, 0, 6.2832); ctx.arc(wx + 5 + lk, Y + bob - 3 * sh, 2.4, 0, 6.2832);
    ctx.moveTo(cxp - 5 - lk + 2.4, Y + bob - 3 * ch2);
    ctx.arc(cxp - 5 - lk, Y + bob - 3 * ch2, 2.4, 0, 6.2832);
    ctx.moveTo(cxp + 5 - lk + 2.4, Y + bob - 3 * ch2);
    ctx.arc(cxp + 5 - lk, Y + bob - 3 * ch2, 2.4, 0, 6.2832);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // particles
  for (let i = 0; i < MAXP; i++) {
    if (plife[i] <= 0) continue;
    const a = plife[i] / pmax[i];
    ctx.globalAlpha = a;
    ctx.fillStyle = C[COLS[pcol[i]]];
    const sz = psize[i] * (0.4 + a * 0.6);
    ctx.fillRect(px[i] - sz, py[i] - sz, sz * 2, sz * 2);
  }
  ctx.globalAlpha = 1;

  // floating text
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < MAXT; i++) {
    const t = texts[i];
    if (t.life <= 0) continue;
    ctx.globalAlpha = t.life > 0.4 ? 1 : t.life / 0.4;
    ctx.fillStyle = C[t.col];
    ctx.font = t.big ? '800 30px system-ui, sans-serif' : '700 16px system-ui, sans-serif';
    ctx.fillText(t.str, t.x, t.y);
  }
  if (banner > 0 && mode === 'play') {
    ctx.globalAlpha = banner > 1.2 ? (1.6 - banner) / 0.4 : banner > 0.4 ? 1 : banner / 0.4;
    ctx.fillStyle = C.ink;
    ctx.font = '800 26px system-ui, sans-serif';
    ctx.fillText(bannerStr, L.W / 2, L.H * 0.3);
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.fillStyle = C.muted;
    ctx.fillText('the river runs faster', L.W / 2, L.H * 0.3 + 24);
  }
  if (mode === 'play' && s.t < 4) {
    ctx.globalAlpha = s.t < 3 ? 0.85 : (4 - s.t) * 0.85;
    ctx.fillStyle = C.muted;
    ctx.font = '600 14px system-ui, sans-serif';
    ctx.fillText('drag sideways · your twin mirrors you', L.W / 2, L.PLAYER_Y + 52);
  }
  ctx.globalAlpha = 1;

  // hit flash vignette
  if (flash > 0) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = flash * 0.22;
    ctx.fillStyle = C[flashCol];
    ctx.fillRect(0, 0, cw, ch);
    ctx.globalAlpha = 1;
  }
}

function updateHud() {
  if (s.score !== lastScore) {
    if (lastScore >= 0 && s.score > lastScore) {
      scoreEl.classList.add('bump');
      setTimeout(() => scoreEl.classList.remove('bump'), 90);
    }
    lastScore = s.score; scoreEl.textContent = s.score;
  }
  if (s.lives !== lastLives) { lastLives = s.lives; livesEl.textContent = '♥'.repeat(Math.max(0, s.lives)); livesEl.setAttribute('aria-label', s.lives + ' lives'); }
  const m = L.multiplier(s.streak);
  if (m !== lastMult) { lastMult = m; multEl.textContent = m > 1 ? '×' + m : ''; }
}

function frame(now) {
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.05) dt = 0.05;
  if (mode !== 'paused') update(dt);
  draw(now);
  updateHud();
  requestAnimationFrame(frame);
}

readTheme();
resize();
syncMute();
wakeX.fill(s.x);
setMode('title');
requestAnimationFrame(frame);
