import { CFG, EV, createGame, reset, step, press, release, multiplier, speedFor, ropePhase, ropeMidHeight } from './logic.js';
import { Sound } from './audio.js';

const $ = (id) => document.getElementById(id);
const cv = $('cv');
const ctx = cv.getContext('2d');
const sfx = new Sound();
const BEST_KEY = 'skipline.best';
const MUTE_KEY = 'skipline.mute';

let best = +(localStorage.getItem(BEST_KEY) || 0);
sfx.muted = localStorage.getItem(MUTE_KEY) === '1';

let mode = 'title'; // title | play | paused | over
const game = createGame(Date.now() >>> 0);
const demo = createGame(42);
let W = 0, H = 0, DPR = 1, S = 1, GX = 0, GY = 0;
let bg = null; // offscreen background
let shake = 0, flash = 0, landSquash = 0, bannerT = 0, bannerText = '';
let lastT = performance.now();

// ---------- layout ----------
const REACH = 22, HAND_X = 44, HAND_Y = 22;
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth; H = window.innerHeight;
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  S = Math.min(W / 118, H / 80);
  GX = W / 2; GY = H * (W < H ? 0.7 : 0.76);
  buildBackground();
}
const sx = (x) => GX + x * S;
const sy = (y) => GY - y * S;

function buildBackground() {
  bg = document.createElement('canvas');
  bg.width = cv.width; bg.height = cv.height;
  const b = bg.getContext('2d');
  b.scale(DPR, DPR);
  const g = b.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#1d1838'); g.addColorStop(0.55, '#4b2f6b'); g.addColorStop(0.8, '#c4577a'); g.addColorStop(1, '#2b1e3f');
  b.fillStyle = g; b.fillRect(0, 0, W, H);
  const r = createGame(7).rand; // deterministic stars
  for (let i = 0; i < 90; i++) {
    b.globalAlpha = 0.25 + r() * 0.6;
    b.fillStyle = '#fff6e8';
    const s = r() < 0.15 ? 2 : 1;
    b.fillRect(r() * W, r() * H * 0.55, s, s);
  }
  b.globalAlpha = 1;
  // moon
  b.fillStyle = '#ffe9c4'; b.beginPath(); b.arc(W * 0.8, H * 0.18, Math.max(14, S * 6), 0, 7); b.fill();
  b.fillStyle = 'rgba(255,233,196,.12)'; b.beginPath(); b.arc(W * 0.8, H * 0.18, Math.max(30, S * 12), 0, 7); b.fill();
  // rooftops
  b.fillStyle = '#2d2150';
  let x = -20;
  while (x < W + 40) {
    const w = 40 + r() * 70, h = H * (0.08 + r() * 0.12);
    b.fillRect(x, GY - h - S * 6, w, h + S * 6);
    if (r() < 0.5) { b.fillStyle = 'rgba(255,200,110,.55)'; b.fillRect(x + w * 0.3, GY - h + 8, 6, 8); b.fillStyle = '#2d2150'; }
    x += w + 4;
  }
  // string lights
  b.strokeStyle = 'rgba(255,255,255,.25)'; b.lineWidth = 1;
  b.beginPath(); b.moveTo(0, H * 0.3); b.quadraticCurveTo(W / 2, H * 0.42, W, H * 0.28); b.stroke();
  for (let i = 1; i < 14; i++) {
    const t = i / 14, y = (1 - t) * (1 - t) * H * 0.3 + 2 * (1 - t) * t * H * 0.42 + t * t * H * 0.28;
    b.fillStyle = ['#ffb454', '#ff6f91', '#7fe3d2'][i % 3];
    b.beginPath(); b.arc(t * W, y + 4, 3, 0, 7); b.fill();
  }
  // playground
  const gg = b.createLinearGradient(0, GY, 0, H);
  gg.addColorStop(0, '#5a4a7a'); gg.addColorStop(1, '#2b2140');
  b.fillStyle = gg; b.fillRect(0, GY, W, H - GY);
  b.strokeStyle = 'rgba(255,255,255,.35)'; b.lineWidth = 2; b.setLineDash([10, 8]);
  b.beginPath(); b.ellipse(GX, GY + S * 3, S * 18, S * 3.5, 0, 0, 7); b.stroke();
  b.setLineDash([]);
}

// ---------- particles (pooled) ----------
const PMAX = 240;
const px = new Float32Array(PMAX), py = new Float32Array(PMAX), pvx = new Float32Array(PMAX), pvy = new Float32Array(PMAX),
  plife = new Float32Array(PMAX), pmax = new Float32Array(PMAX), psize = new Float32Array(PMAX), pcol = new Uint8Array(PMAX);
const PCOLS = ['#fff6e8', '#ffb454', '#ff6f91', '#7fe3d2', '#fff3a0', '#b9a8d9'];
let pnext = 0;
function burst(x, y, n, col, spd, up) {
  for (let i = 0; i < n; i++) {
    const k = pnext; pnext = (pnext + 1) % PMAX;
    const a = Math.random() * Math.PI * 2, v = spd * (0.3 + Math.random() * 0.7);
    px[k] = x; py[k] = y; pvx[k] = Math.cos(a) * v; pvy[k] = Math.sin(a) * v * (up ? 0.5 : 1) + (up ? v * 0.6 : 0);
    plife[k] = pmax[k] = 0.4 + Math.random() * 0.5; psize[k] = 0.5 + Math.random() * 0.9; pcol[k] = col;
  }
}
function updateParticles(dt) {
  for (let k = 0; k < PMAX; k++) {
    if (plife[k] <= 0) continue;
    plife[k] -= dt; px[k] += pvx[k] * dt; py[k] += pvy[k] * dt; pvy[k] -= 40 * dt; pvx[k] *= 0.98;
  }
}
function drawParticles() {
  for (let k = 0; k < PMAX; k++) {
    if (plife[k] <= 0) continue;
    ctx.globalAlpha = plife[k] / pmax[k];
    ctx.fillStyle = PCOLS[pcol[k]];
    const r = psize[k] * S * 0.6;
    ctx.fillRect(sx(px[k]) - r, sy(py[k]) - r, r * 2, r * 2);
  }
  ctx.globalAlpha = 1;
}

// ---------- popups (pooled) ----------
const POP = 8;
const popText = new Array(POP).fill(''), popT = new Float32Array(POP), popY = new Float32Array(POP), popCol = new Array(POP).fill('#fff');
let popNext = 0;
function popup(text, col, y) { const k = popNext; popNext = (popNext + 1) % POP; popText[k] = text; popT[k] = 0.9; popY[k] = y; popCol[k] = col; }
const MULT_TEXT = ['', '×1', '×2', '×3', '×4', '×5'];
const LIFE_TEXT = ['', '♥', '♥♥', '♥♥♥'];

// ---------- drawing ----------
function drawRope(s, k, front, color) {
  const ph = ropePhase(s, k);
  const a = ph * Math.PI * 2;
  const isFront = Math.sin(a) < 0;
  if (isFront !== front) return;
  const mid = ropeMidHeight(ph, REACH);
  const depth = -Math.sin(a) * 2.2; // front of rope sits lower on screen
  const mx = GX, my = sy(mid) + depth * S;
  const ex1 = sx(-HAND_X), ex2 = sx(HAND_X), ey = sy(HAND_Y);
  const cx = 2 * mx - 0.5 * (ex1 + ex2), cy = 2 * my - ey;
  ctx.strokeStyle = color;
  ctx.globalAlpha = front ? 1 : 0.55;
  ctx.lineWidth = Math.max(2, S * (front ? 0.9 : 0.6));
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(ex1, ey); ctx.quadraticCurveTo(cx, cy, ex2, ey); ctx.stroke();
  ctx.globalAlpha = 1;
}

function drawTurner(side, s, col) {
  const x = side * 52, a = s.p * Math.PI * 2;
  const bob = Math.sin(a * 2) * 0.4;
  ctx.fillStyle = col;
  roundRect(sx(x - 4.5), sy(17 + bob), 9 * S, (17 + bob) * S, 4 * S); ctx.fill();
  ctx.beginPath(); ctx.arc(sx(x), sy(21 + bob), 4.2 * S, 0, 7); ctx.fill();
  // arm to hand
  const hx = sx(side * HAND_X + Math.cos(a) * 1.2 * side), hy = sy(HAND_Y + Math.sin(a) * 1.2);
  ctx.strokeStyle = col; ctx.lineWidth = 2 * S; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(sx(x - side * 3), sy(14 + bob)); ctx.lineTo(hx, hy); ctx.stroke();
  ctx.fillStyle = '#fff6e8';
  ctx.beginPath(); ctx.arc(sx(x - side * 1.3), sy(21.6 + bob), 0.6 * S, 0, 7); ctx.fill();
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function drawJumper(s) {
  // shadow
  const sh = Math.max(0.35, 1 - s.h / 14);
  ctx.fillStyle = 'rgba(10,6,25,.35)';
  ctx.beginPath(); ctx.ellipse(GX, GY + 1.2 * S, 5 * S * sh, 1.2 * S * sh, 0, 0, 7); ctx.fill();
  // squash & stretch
  let sxs = 1, sys = 1;
  if (!s.grounded) { const st = Math.min(0.22, Math.abs(s.vy) / 260); sys = 1 + st; sxs = 1 - st * 0.6; }
  if (landSquash > 0) { sys = 1 - landSquash * 0.35; sxs = 1 + landSquash * 0.3; }
  if (s.stun > 0) { sys = 0.8; sxs = 1.15; }
  const w = 8 * S * sxs, h = CFG.BODY * S * sys;
  const fx = GX, fy = sy(s.h);
  ctx.save();
  if (s.stun > 0) { ctx.translate(fx, fy); ctx.rotate(Math.sin(s.t * 30) * 0.08); ctx.translate(-fx, -fy); }
  // legs
  ctx.strokeStyle = '#2a2140'; ctx.lineWidth = 1.4 * S; ctx.lineCap = 'round';
  const tuck = s.grounded ? 0 : Math.min(1.6, s.h / 3);
  ctx.beginPath(); ctx.moveTo(fx - 2 * S, fy - 2.4 * S * sys); ctx.lineTo(fx - 2.4 * S, fy - tuck * S);
  ctx.moveTo(fx + 2 * S, fy - 2.4 * S * sys); ctx.lineTo(fx + 2.4 * S, fy - tuck * S); ctx.stroke();
  // body
  ctx.fillStyle = '#ff6f91';
  roundRect(fx - w / 2, fy - h, w, h - 2 * S * sys, 4 * S * sxs); ctx.fill();
  // face
  const ey = fy - h * 0.72;
  ctx.fillStyle = '#2a2140';
  const blink = s.stun > 0 ? 0.25 : 1;
  ctx.fillRect(fx - 2.2 * S, ey - 0.8 * S * blink, 1.1 * S, 1.6 * S * blink);
  ctx.fillRect(fx + 1.1 * S, ey - 0.8 * S * blink, 1.1 * S, 1.6 * S * blink);
  ctx.fillStyle = 'rgba(255,255,255,.35)';
  ctx.beginPath(); ctx.arc(fx - 3 * S, ey + 1.6 * S, 0.9 * S, 0, 7); ctx.arc(fx + 3 * S, ey + 1.6 * S, 0.9 * S, 0, 7); ctx.fill();
  // pigtails
  ctx.fillStyle = '#ffb454';
  const sw = s.grounded ? 0 : Math.max(-2, Math.min(2, -s.vy / 25));
  ctx.beginPath(); ctx.arc(fx - w / 2 - 1 * S, fy - h + 2 * S + sw * S, 1.6 * S, 0, 7);
  ctx.arc(fx + w / 2 + 1 * S, fy - h + 2 * S + sw * S, 1.6 * S, 0, 7); ctx.fill();
  ctx.restore();
}

function drawFly(s, now) {
  const f = s.fly; if (!f.active) return;
  const x = sx(f.x), y = sy(f.y), pulse = 0.7 + Math.sin(now * 0.012) * 0.3;
  const g = ctx.createRadialGradient(x, y, 0, x, y, 4 * S);
  g.addColorStop(0, 'rgba(255,243,160,' + (0.8 * pulse).toFixed(2) + ')'); g.addColorStop(1, 'rgba(255,243,160,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, 4 * S, 0, 7); ctx.fill();
  ctx.fillStyle = '#fffbe0'; ctx.beginPath(); ctx.arc(x, y, 0.9 * S, 0, 7); ctx.fill();
}

function render(s, now, dt) {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.drawImage(bg, 0, 0, W, H);
  if (shake > 0) ctx.translate((Math.random() - 0.5) * shake * S, (Math.random() - 0.5) * shake * S);
  if (flash > 0) {
    ctx.fillStyle = 'rgba(255,255,255,' + (flash * 0.18).toFixed(3) + ')';
    ctx.beginPath(); ctx.ellipse(GX, GY + S * 3, S * 18, S * 3.5, 0, 0, 7); ctx.fill();
  }
  const c2 = '#7fe3d2';
  drawRope(s, 0, false, '#ffb454'); if (s.ropes > 1) drawRope(s, 1, false, c2);
  drawTurner(-1, s, '#3c2f66'); drawTurner(1, s, '#3c2f66');
  drawFly(s, now);
  drawJumper(s);
  drawRope(s, 0, true, '#ffb454'); if (s.ropes > 1) drawRope(s, 1, true, c2);
  drawParticles();
  // popups
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (let k = 0; k < POP; k++) {
    if (popT[k] <= 0) continue;
    popT[k] -= dt;
    const t = popT[k] / 0.9;
    ctx.globalAlpha = Math.min(1, t * 2);
    ctx.font = '800 ' + Math.round(S * 4 * (1 + (1 - t) * 0.2)) + 'px "Trebuchet MS", system-ui, sans-serif';
    ctx.fillStyle = popCol[k];
    ctx.fillText(popText[k], GX, sy(popY[k] + (1 - t) * 6));
  }
  ctx.globalAlpha = 1;
  if (bannerT > 0 && mode === 'play') {
    bannerT -= dt;
    ctx.globalAlpha = Math.min(1, bannerT);
    ctx.font = '800 ' + Math.round(Math.max(22, S * 6)) + 'px "Trebuchet MS", system-ui, sans-serif';
    ctx.fillStyle = '#fff6e8';
    ctx.fillText(bannerText, GX, H * 0.2);
    ctx.globalAlpha = 1;
  }
  if (mode === 'play' && s.clears === 0 && s.stun <= 0) {
    ctx.font = '700 ' + Math.round(Math.max(14, S * 3)) + 'px "Trebuchet MS", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,246,232,.85)';
    ctx.fillText(matchMedia('(pointer: coarse)').matches ? 'Tap anywhere to jump — hold to float' : 'Press Space to jump — hold to float', GX, H * 0.9);
  }
}

// ---------- events → juice ----------
function handleEvents(s, live) {
  for (let i = 0; i < s.evN; i++) {
    const e = s.ev[i];
    if (e === EV.JUMP) { burst(0, 0.5, 6, 5, 18, true); if (live) sfx.jump(); }
    else if (e === EV.LAND) { landSquash = 1; burst(0, 0.3, 5, 5, 12, true); }
    else if (e === EV.TICK) { flash = 1; if (live) sfx.tick(); }
    else if (e === EV.CLEAR) { burst(0, 0, 8, 1, 22, true); if (live) { popup('Clear', '#fff6e8', 18); sfx.clear(); } }
    else if (e === EV.PERFECT) {
      burst(0, 0, 16, 2, 30, true); burst(0, 0, 8, 3, 26, true);
      if (live) { popup(s.combo >= 4 ? 'Perfect ' + MULT_TEXT[multiplier(s.combo)] : 'Perfect!', '#ffb454', 18); sfx.perfect(s.combo); }
    }
    else if (e === EV.TRIP) { shake = 3; burst(0, 1, 18, 0, 30, true); if (live) { popup('Tripped!', '#ff6f91', 18); sfx.trip(); if (navigator.vibrate) navigator.vibrate(60); } }
    else if (e === EV.FLY) { burst(0, s.h + 10, 20, 4, 28, false); if (live) { popup('+' + 5 * multiplier(s.combo) + ' firefly', '#fff3a0', 26); sfx.fly(); } }
    else if (e === EV.ROUND && live) {
      bannerT = 2; bannerText = s.round % 2 === 1 ? 'Double dutch!' : 'Faster!';
      sfx.round();
    }
    else if (e === EV.OVER && live) endGame();
  }
}

// ---------- demo autopilot (title screen) ----------
function autopilot(s) {
  const speed = speedFor(s.round, s.inRound);
  let soon = Infinity;
  for (let k = 0; k < s.ropes; k++) { const ph = ropePhase(s, k); const left = (Math.ceil(ph) - ph) / speed; if (left < soon) soon = left; }
  if (s.grounded && soon < 0.13) press(s); else if (!s.grounded && s.h > 3) release(s);
}

// ---------- HUD ----------
let shownScore = -1, shownMult = -1, shownLives = -1;
function updateHud() {
  if (game.score !== shownScore) { shownScore = game.score; $('score').textContent = String(game.score); }
  const m = multiplier(game.combo);
  if (m !== shownMult) { shownMult = m; $('mult').textContent = MULT_TEXT[m]; }
  if (game.lives !== shownLives) { shownLives = game.lives; $('lives').textContent = LIFE_TEXT[Math.max(0, game.lives)] || '—'; }
}

// ---------- loop ----------
function frame(now) {
  let dt = (now - lastT) / 1000; lastT = now;
  if (dt > 0.1) dt = 0.1;
  const s = mode === 'title' ? demo : game;
  if (mode === 'title') {
    autopilot(demo); step(demo, dt); handleEvents(demo, false);
    if (demo.over || demo.round > 1) reset(demo, 42);
  } else if (mode === 'play') {
    step(game, dt); handleEvents(game, true); updateHud();
  }
  if (mode !== 'paused') {
    updateParticles(dt);
    shake = Math.max(0, shake - dt * 10); flash = Math.max(0, flash - dt * 5); landSquash = Math.max(0, landSquash - dt * 6);
  }
  render(s, now, mode === 'paused' ? 0 : dt);
  requestAnimationFrame(frame);
}

// ---------- modes ----------
function show(id, on) { $(id).hidden = !on; }
function setMode(m) {
  mode = m;
  show('title', m === 'title'); show('paused', m === 'paused'); show('over', m === 'over'); show('hud', m === 'play' || m === 'paused');
  const focus = m === 'title' ? 'btnPlay' : m === 'paused' ? 'btnResume' : m === 'over' ? 'btnAgain' : null;
  if (focus) $(focus).focus(); else cv.focus?.();
}
function startGame() {
  sfx.unlock();
  reset(game, (Math.random() * 2 ** 32) >>> 0);
  shownScore = shownMult = shownLives = -1;
  bannerT = 0;
  setMode('play');
}
function endGame() {
  const s = game;
  const isBest = s.score > best;
  if (isBest) { best = s.score; localStorage.setItem(BEST_KEY, String(best)); }
  $('finalScore').textContent = String(s.score);
  $('finalStats').textContent = `${s.clears} skips · ${s.perfects} perfect · best streak ${s.bestCombo} · round ${s.round + 1}`;
  $('bestOver').textContent = isBest && s.score > 0 ? '★ New best!' : `Best: ${best}`;
  setTimeout(() => { if (mode === 'play-ending') setMode('over'); }, 700);
  mode = 'play-ending';
  sfx.over();
  updateTitleBest();
}
function updateTitleBest() { $('bestTitle').textContent = best > 0 ? `Best: ${best}` : ''; }
function pause() { if (mode === 'play') { release(game); setMode('paused'); } }
function resume() { if (mode === 'paused') { lastT = performance.now(); setMode('play'); } }
function setMuted(m) {
  sfx.muted = m; localStorage.setItem(MUTE_KEY, m ? '1' : '0');
  $('btnMute').textContent = m ? '🔇' : '🔊'; $('btnMute').setAttribute('aria-label', m ? 'Unmute sound' : 'Mute sound');
}

// ---------- input ----------
const JUMP_KEYS = new Set(['Space', 'ArrowUp', 'KeyW']);
window.addEventListener('keydown', (e) => {
  if (JUMP_KEYS.has(e.code)) {
    if (mode === 'play') { e.preventDefault(); if (!e.repeat) press(game); }
    else if (mode === 'title' && e.code === 'Space') { e.preventDefault(); startGame(); }
    return;
  }
  if (e.code === 'KeyP' || e.code === 'Escape') { if (mode === 'play') pause(); else if (mode === 'paused') resume(); }
  else if (e.code === 'KeyR') { if (mode === 'play' || mode === 'play-ending' || mode === 'paused' || mode === 'over') startGame(); }
  else if (e.code === 'KeyM') setMuted(!sfx.muted);
});
window.addEventListener('keyup', (e) => { if (JUMP_KEYS.has(e.code)) release(game); });
cv.addEventListener('pointerdown', (e) => { if (mode === 'play') { e.preventDefault(); sfx.unlock(); press(game); } });
const up = () => release(game);
window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
window.addEventListener('blur', () => { release(game); pause(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); else lastT = performance.now(); });
window.addEventListener('resize', resize);

$('btnPlay').addEventListener('click', startGame);
$('btnAgain').addEventListener('click', startGame);
$('btnRestart').addEventListener('click', startGame);
$('btnResume').addEventListener('click', resume);
$('btnMenu').addEventListener('click', () => setMode('title'));
$('btnPause').addEventListener('click', () => (mode === 'play' ? pause() : resume()));
$('btnMute').addEventListener('click', () => setMuted(!sfx.muted));

resize();
setMuted(sfx.muted);
updateTitleBest();
setMode('title');
requestAnimationFrame(frame);
