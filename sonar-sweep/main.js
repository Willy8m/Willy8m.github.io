import {
  H, SEG, NSEG, SUB_R, MAX_HULL, MAX_CHARGE, PING_MAX, NEAR_LIGHT, MAX_ROCKS, MAX_PEARLS, MAX_PINGS,
  EV_PING, EV_ECHO, EV_PEARL, EV_HIT, EV_DEAD, EV_DRY,
  createGame, step, ping, score, brightness,
} from './game.js';
import { Sfx } from './audio.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');
const BEST_KEY = 'sonar-sweep.best';
const MUTE_KEY = 'sonar-sweep.muted';

const sfx = new Sfx(localStorage.getItem(MUTE_KEY) === '1');
let best = Number(localStorage.getItem(BEST_KEY)) || 0;

let game = createGame((Math.random() * 2 ** 31) | 0);
let mode = 'title'; // title | play | pause | over
const input = { dir: 0, targetY: NaN };
const keys = { up: false, down: false };

// ---------- layout ----------
let W = 0, Hpx = 0, dpr = 1, scale = 1, viewW = 120, offY = 0;
function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  W = Math.floor(innerWidth * dpr);
  Hpx = Math.floor(innerHeight * dpr);
  canvas.width = W; canvas.height = Hpx;
  // keep at least 120 units of cave visible horizontally (letterbox on portrait screens)
  scale = Math.min(Hpx / (H + 8), W / 100);
  viewW = W / scale;
  offY = (Hpx - H * scale) / 2;
  buildGlow();
}
addEventListener('resize', resize);

// pre-rendered glow sprites (no per-frame gradients)
let glowLamp, glowPearl;
function makeGlow(size, color) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gr.addColorStop(0, color);
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, size, size);
  return c;
}
function buildGlow() {
  glowLamp = makeGlow(256, 'rgba(94,242,214,0.20)');
  glowPearl = makeGlow(64, 'rgba(255,200,87,0.9)');
}

// ---------- particles (fixed pool) ----------
const PN = 220;
const pX = new Float32Array(PN), pY = new Float32Array(PN), pVX = new Float32Array(PN), pVY = new Float32Array(PN);
const pL = new Float32Array(PN), pM = new Float32Array(PN), pK = new Uint8Array(PN); // kind: 1 bubble, 2 spark, 3 pearl
let pNext = 0;
function spawn(kind, x, y, vx, vy, life) {
  const i = pNext; pNext = (pNext + 1) % PN;
  pK[i] = kind; pX[i] = x; pY[i] = y; pVX[i] = vx; pVY[i] = vy; pL[i] = life; pM[i] = life;
}
function burst(kind, x, y, n, sp, life) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = sp * (0.3 + Math.random() * 0.7);
    spawn(kind, x, y, Math.cos(a) * v, Math.sin(a) * v, life * (0.6 + Math.random() * 0.4));
  }
}
function updateParticles(dt) {
  for (let i = 0; i < PN; i++) {
    if (pL[i] <= 0) continue;
    pL[i] -= dt;
    pX[i] += pVX[i] * dt; pY[i] += pVY[i] * dt;
    if (pK[i] === 1) { pVY[i] -= 9 * dt; pVX[i] *= 0.97; } else { pVX[i] *= 0.93; pVY[i] *= 0.93; }
  }
}

// ---------- juice state ----------
let shake = 0, flash = 0, squash = 0, bubbleT = 0;

// ---------- HUD ----------
const hullEl = $('hull'), chargeEl = $('charge'), scoreEl = $('score'), bestEl = $('best');
for (let i = 0; i < MAX_HULL; i++) hullEl.appendChild(document.createElement('i')).className = 'pip on';
for (let i = 0; i < MAX_CHARGE; i++) chargeEl.appendChild(document.createElement('i')).className = 'pip on';
let lastScore = -1, lastHull = -1, lastCharge = -1;
function updateHud() {
  const sc = score(game);
  if (sc !== lastScore) { scoreEl.textContent = sc; lastScore = sc; }
  if (game.hull !== lastHull) {
    lastHull = game.hull;
    for (let i = 0; i < MAX_HULL; i++) hullEl.children[i].className = i < game.hull ? 'pip on' : 'pip';
  }
  const q = Math.floor(game.charge * 10);
  if (q !== lastCharge) {
    lastCharge = q;
    for (let i = 0; i < MAX_CHARGE; i++) {
      const el = chargeEl.children[i];
      const f = game.charge - i;
      if (f >= 1) el.className = 'pip on';
      else if (f > 0) { el.className = 'pip part'; el.style.setProperty('--p', Math.round(f * 100) + '%'); }
      else el.className = 'pip';
    }
    $('pingBtn').classList.toggle('dry', game.charge < 1);
  }
}
function showBest() { bestEl.textContent = best; $('titleBest').textContent = best; }
showBest();

// ---------- screens ----------
function show(id) {
  for (const o of ['title', 'pause', 'over']) $(o).classList.toggle('hidden', o !== id);
  const btn = id && $(id).querySelector('.primary');
  if (btn) btn.focus({ preventScroll: true });
}
function start() {
  sfx.unlock();
  game = createGame((Math.random() * 2 ** 31) | 0);
  lastScore = lastHull = lastCharge = -1;
  for (let i = 0; i < PN; i++) pL[i] = 0;
  shake = flash = squash = 0;
  mode = 'play';
  show(null);
  sfx.start();
}
function pause() { if (mode === 'play') { mode = 'pause'; show('pause'); } }
function resume() { if (mode === 'pause') { mode = 'play'; show(null); last = performance.now(); } }
function gameOver() {
  mode = 'over';
  const sc = score(game);
  const isBest = sc > best;
  if (isBest) { best = sc; localStorage.setItem(BEST_KEY, String(best)); showBest(); }
  $('finalScore').textContent = sc;
  $('finalDetail').textContent = `${Math.floor(game.x / 5)} m deep · ${game.pearls} pearl${game.pearls === 1 ? '' : 's'} · ${game.pingsFired} pings`;
  $('newBest').classList.toggle('hidden', !isBest);
  setTimeout(() => { if (mode === 'over') show('over'); }, 700);
}
$('startBtn').onclick = start;
$('againBtn').onclick = start;
$('restartBtn').onclick = start;
$('resumeBtn').onclick = resume;
$('pauseBtn').onclick = () => (mode === 'pause' ? resume() : pause());
function setMuteIcon() { $('muteBtn').textContent = sfx.muted ? '🔇' : '🔊'; $('muteBtn').setAttribute('aria-label', sfx.muted ? 'Unmute sound' : 'Mute sound'); }
setMuteIcon();
$('muteBtn').onclick = () => { sfx.setMuted(!sfx.muted); localStorage.setItem(MUTE_KEY, sfx.muted ? '1' : '0'); setMuteIcon(); };
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
addEventListener('blur', pause);

// ---------- input ----------
function doPing() {
  if (mode !== 'play') return;
  sfx.unlock();
  if (ping(game)) squash = 1;
}
addEventListener('keydown', (e) => {
  const k = e.key;
  if (k === 'ArrowUp' || k === 'w' || k === 'W') { keys.up = true; e.preventDefault(); }
  else if (k === 'ArrowDown' || k === 's' || k === 'S') { keys.down = true; e.preventDefault(); }
  else if (k === ' ' || k === 'Enter') {
    if (e.target instanceof HTMLButtonElement && mode !== 'play') return; // let the focused button act
    e.preventDefault();
    if (mode === 'play') { if (!e.repeat) doPing(); }
    else if (mode === 'title' || mode === 'over') start();
    else if (mode === 'pause') resume();
  }
  else if (k === 'p' || k === 'P' || k === 'Escape') { mode === 'pause' ? resume() : pause(); }
  else if (k === 'r' || k === 'R') { if (mode !== 'title') start(); }
  else if (k === 'm' || k === 'M') $('muteBtn').click();
});
addEventListener('keyup', (e) => {
  const k = e.key;
  if (k === 'ArrowUp' || k === 'w' || k === 'W') keys.up = false;
  else if (k === 'ArrowDown' || k === 's' || k === 'S') keys.down = false;
});

// relative drag: the sub moves by how far the finger moves (finger never hides the sub)
let dragId = -1, dragStartY = 0, dragSubY = 0, dragMoved = false, dragT = 0;
canvas.addEventListener('pointerdown', (e) => {
  if (mode !== 'play') return;
  sfx.unlock();
  dragId = e.pointerId; dragStartY = e.clientY; dragSubY = game.y; dragMoved = false; dragT = performance.now();
  canvas.setPointerCapture(e.pointerId);
  if (e.pointerType === 'mouse') { input.targetY = NaN; }
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId !== dragId) return;
  const dy = (e.clientY - dragStartY) * dpr / scale;
  if (Math.abs(dy) > 1.5) dragMoved = true;
  input.targetY = dragSubY + dy * 1.25;
});
function endDrag(e) {
  if (e.pointerId !== dragId) return;
  dragId = -1;
  input.targetY = NaN;
  // a quick tap without movement also pings
  if (!dragMoved && performance.now() - dragT < 250) doPing();
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
$('pingBtn').addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); doPing(); });

// ---------- events from logic ----------
function handleEvents() {
  for (let i = 0; i < game.evN; i++) {
    const t = game.ev[i], v = game.evV[i];
    if (t === EV_PING) { sfx.ping(); }
    else if (t === EV_ECHO) { sfx.echo(v); }
    else if (t === EV_DRY) { sfx.dry(); }
    else if (t === EV_PEARL) {
      sfx.pearl(game.pearls);
      burst(3, game.x, v, 16, 30, 0.6);
      flash = Math.max(flash, 0.25);
    } else if (t === EV_HIT) {
      sfx.hit();
      shake = 1; flash = 0.6;
      burst(2, game.x + SUB_R, game.y, 26, 45, 0.7);
      // a crash lights up the walls around you a little
      ping(game);
      if (navigator.vibrate) navigator.vibrate(60);
    } else if (t === EV_DEAD) {
      sfx.dead();
      burst(2, game.x, game.y, 50, 60, 1.2);
      burst(1, game.x, game.y, 30, 25, 1.6);
      gameOver();
    }
  }
}

// ---------- render ----------
const COL_BG = '#03070d', COL_ROCKFILL = '#050b14', COL_SONAR = '#5ef2d6';
function render(camX) {
  const sx = (shake > 0 ? (Math.random() - 0.5) * shake * 14 : 0) * dpr;
  const sy = (shake > 0 ? (Math.random() - 0.5) * shake * 14 : 0) * dpr;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = COL_BG;
  ctx.fillRect(0, 0, W, Hpx);
  ctx.setTransform(scale, 0, 0, scale, sx - camX * scale, offY + sy);
  const g = game;

  // faint drifting motes in the water (parallax)
  ctx.fillStyle = '#123040';
  for (let i = 0; i < 40; i++) {
    const px = ((i * 97.3 - camX * 0.5) % (viewW + 20) + viewW + 20) % (viewW + 20) - 10 + camX;
    const py = (i * 53.7) % H;
    ctx.fillRect(px, py, 0.5, 0.5);
  }

  // cave silhouettes (barely visible)
  const k0 = Math.max(0, Math.floor(camX / SEG) - 1, g.genK - NSEG + 1);
  const x0 = Math.min(k0 * SEG, camX - 10);
  const k1 = Math.min(Math.ceil((camX + viewW) / SEG) + 1, g.genK);
  const farTop = -offY / scale - 20, farBot = H + offY / scale + 20;
  ctx.fillStyle = COL_ROCKFILL;
  ctx.beginPath();
  ctx.moveTo(x0, farTop);
  ctx.lineTo(x0, g.top[k0 % NSEG]);
  for (let k = k0; k <= k1; k++) ctx.lineTo(k * SEG, g.top[k % NSEG]);
  ctx.lineTo(k1 * SEG, farTop);
  ctx.closePath();
  ctx.moveTo(x0, farBot);
  ctx.lineTo(x0, g.bot[k0 % NSEG]);
  for (let k = k0; k <= k1; k++) ctx.lineTo(k * SEG, g.bot[k % NSEG]);
  ctx.lineTo(k1 * SEG, farBot);
  ctx.closePath();
  ctx.fill();

  // lit wall edges
  ctx.strokeStyle = COL_SONAR;
  ctx.fillStyle = COL_SONAR;
  ctx.lineWidth = 0.7;
  ctx.lineCap = 'round';
  for (let k = k0; k < k1; k++) {
    const i = k % NSEG, j = (k + 1) % NSEG, x = k * SEG;
    for (let side = 0; side < 2; side++) {
      const ya = side ? g.bot[i] : g.top[i], yb = side ? g.bot[j] : g.top[j];
      const la = side ? g.litBot[i] : g.litTop[i], lb = side ? g.litBot[j] : g.litTop[j];
      let b = Math.max(brightness(g, la), brightness(g, lb));
      const dx = x + SEG / 2 - g.x, dy = (ya + yb) / 2 - g.y;
      const near = 1 - Math.sqrt(dx * dx + dy * dy) / NEAR_LIGHT;
      if (near > 0) b = Math.max(b, near * 0.7);
      if (b <= 0.01) continue;
      ctx.globalAlpha = b;
      ctx.beginPath(); ctx.moveTo(x, ya); ctx.lineTo(x + SEG, yb); ctx.stroke();
      // sonar point cloud
      ctx.globalAlpha = b * 0.6;
      const off = side ? 1.6 : -1.6;
      ctx.fillRect(x + 2, ya + off * 0.8, 0.5, 0.5);
      ctx.fillRect(x + 4, (ya + yb) / 2 + off * 1.6, 0.4, 0.4);
    }
  }

  // rocks
  for (let j = 0; j < MAX_ROCKS; j++) {
    if (!g.ron[j]) continue;
    const x = g.rx[j];
    if (x < camX - 10 || x > camX + viewW + 10) continue;
    const y = g.ry[j], r = g.rr[j];
    let b = brightness(g, g.rlit[j]);
    const dx = x - g.x, dy = y - g.y;
    const near = 1 - (Math.sqrt(dx * dx + dy * dy) - r) / NEAR_LIGHT;
    if (near > 0) b = Math.max(b, Math.min(1, near) * 0.7);
    ctx.globalAlpha = 1;
    ctx.fillStyle = COL_ROCKFILL;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    if (b > 0.01) {
      ctx.globalAlpha = b;
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      // knobbly outline from a fixed per-rock pattern
      for (let a = 0; a <= 10; a++) {
        const ang = (a / 10) * Math.PI * 2;
        const rr = r * (0.88 + 0.12 * Math.sin(ang * 3 + j * 1.7));
        const px = x + Math.cos(ang) * rr, py = y + Math.sin(ang) * rr;
        a === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.globalAlpha = b * 0.12;
      ctx.fillStyle = COL_SONAR;
      ctx.fill();
    }
  }

  // pearls: always a faint shimmer, bright when pinged
  const pulse = 0.5 + 0.5 * Math.sin(g.time * 4);
  for (let j = 0; j < MAX_PEARLS; j++) {
    if (!g.pon[j]) continue;
    const x = g.px[j];
    if (x < camX - 10 || x > camX + viewW + 10) continue;
    const y = g.py[j];
    const b = Math.max(0.28 + 0.15 * pulse, brightness(g, g.plit[j]));
    ctx.globalAlpha = b;
    ctx.drawImage(glowPearl, x - 5, y - 5, 10, 10);
    ctx.fillStyle = '#fff1c9';
    ctx.beginPath(); ctx.arc(x, y, 1.1, 0, Math.PI * 2); ctx.fill();
  }

  // sonar rings
  ctx.strokeStyle = COL_SONAR;
  for (let p = 0; p < MAX_PINGS; p++) {
    if (!g.gon[p]) continue;
    const r = g.gr[p], f = 1 - r / PING_MAX;
    ctx.globalAlpha = f * 0.8;
    ctx.lineWidth = 0.4 + f * 1.2;
    ctx.beginPath(); ctx.arc(g.gx[p], g.gy[p], r, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = f * 0.25;
    ctx.lineWidth = 0.3;
    ctx.beginPath(); ctx.arc(g.gx[p], g.gy[p], r * 0.82, 0, Math.PI * 2); ctx.stroke();
  }

  // particles
  for (let i = 0; i < PN; i++) {
    if (pL[i] <= 0) continue;
    const f = pL[i] / pM[i];
    ctx.globalAlpha = f;
    if (pK[i] === 1) { ctx.strokeStyle = '#6fb6c4'; ctx.lineWidth = 0.25; ctx.beginPath(); ctx.arc(pX[i], pY[i], 0.5 + (1 - f) * 0.6, 0, Math.PI * 2); ctx.stroke(); }
    else { ctx.fillStyle = pK[i] === 2 ? '#ff8a5c' : '#ffd77a'; ctx.fillRect(pX[i] - 0.4, pY[i] - 0.4, 0.8, 0.8); }
  }

  // the sub's lamp glow
  ctx.globalAlpha = 1;
  ctx.drawImage(glowLamp, g.x - NEAR_LIGHT * 1.3, g.y - NEAR_LIGHT * 1.3, NEAR_LIGHT * 2.6, NEAR_LIGHT * 2.6);

  // the sub
  if (!g.dead && !(g.invuln > 0 && Math.floor(g.time * 14) % 2 === 0)) {
    const tilt = Math.max(-0.35, Math.min(0.35, g.vy / 120));
    const sq = squash;
    ctx.save();
    ctx.translate(g.x, g.y);
    ctx.rotate(tilt);
    ctx.scale(1 + sq * 0.25, 1 - sq * 0.2);
    ctx.globalAlpha = 1;
    // headlight cone
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = '#ffe6a0';
    ctx.beginPath(); ctx.moveTo(SUB_R, 0); ctx.lineTo(SUB_R + 14, -4); ctx.lineTo(SUB_R + 14, 4); ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#ffc857';
    ctx.beginPath(); ctx.ellipse(0, 0, SUB_R * 1.25, SUB_R * 0.8, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(-SUB_R * 0.4, -SUB_R * 1.3, SUB_R * 0.8, SUB_R * 0.7);           // tower
    ctx.fillStyle = '#e09a2c';
    ctx.beginPath(); ctx.moveTo(-SUB_R * 1.2, 0); ctx.lineTo(-SUB_R * 1.8, -SUB_R * 0.7); ctx.lineTo(-SUB_R * 1.8, SUB_R * 0.7); ctx.closePath(); ctx.fill(); // tail
    ctx.fillStyle = '#103040';
    ctx.beginPath(); ctx.arc(SUB_R * 0.45, -SUB_R * 0.05, SUB_R * 0.32, 0, Math.PI * 2); ctx.fill(); // porthole
    ctx.fillStyle = '#9ff7e6';
    ctx.beginPath(); ctx.arc(SUB_R * 0.38, -SUB_R * 0.14, SUB_R * 0.12, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  // hit flash
  if (flash > 0) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = flash * 0.35;
    ctx.fillStyle = '#ff5d73';
    ctx.fillRect(0, 0, W, Hpx);
  }
  ctx.globalAlpha = 1;
}

// ---------- loop ----------
let last = performance.now();
let titleT = 0;
function frame(now) {
  const dt = Math.min(1 / 30, (now - last) / 1000);
  last = now;
  if (mode === 'play' || mode === 'over') {
    input.dir = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
    if (mode === 'play') {
      step(game, dt, input);
      handleEvents();
      updateHud();
      bubbleT -= dt;
      if (bubbleT <= 0 && !game.dead) { bubbleT = 0.08; spawn(1, game.x - SUB_R * 1.8, game.y + (Math.random() - 0.5), -8 - Math.random() * 6, (Math.random() - 0.5) * 4, 1.2); }
    } else {
      step(game, dt, input);
    }
    updateParticles(dt);
    shake = Math.max(0, shake - dt * 3);
    flash = Math.max(0, flash - dt * 2);
    squash = Math.max(0, squash - dt * 5);
  } else if (mode === 'title') {
    // attract mode: the sub idles and pings on its own so the cave glows behind the menu
    titleT += dt;
    if (titleT > 1.6) { titleT = 0; game.charge = MAX_CHARGE; game.cooldown = 0; ping(game); }
    stepAttract(dt);
  }
  const camX = game.x - viewW * 0.28;
  if (mode !== 'pause') render(camX);
  requestAnimationFrame(frame);
}

// advance time, rings and reveals, then undo movement so the sub stays put
function stepAttract(dt) {
  const s = game, keepX = s.x, keepY = s.y;
  step(s, dt, { dir: 0, targetY: NaN });
  s.x = keepX; s.y = keepY; s.vy = 0; s.hull = MAX_HULL; s.invuln = 0; s.dead = false; s.evN = 0;
}

resize();
show('title');
requestAnimationFrame(frame);
