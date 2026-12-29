import * as L from './logic.js';
import { sfx, unlock, isMuted, setMuted } from './audio.js';

const $ = id => document.getElementById(id);
const cv = $('game'), ctx = cv.getContext('2d');
const stage = $('stage'), overlay = $('overlay');
const BEST_KEY = 'hushfoot.best';
const RAYS = 40, PR = 0.28, SPEED = 3.3, MAX_PARTS = 220;

let best = +localStorage.getItem(BEST_KEY) || 0;
let state = 'title'; // title | play | paused | caught | clear | over
let level = null, cones = [];
let floor = 1, score = 0, lives = 3, pebbles = 2, sus = 0, susMax = 0, floorTime = 0;
let gemsLeft = 0, gemCount = 0, exitOpen = false, grace = 0, timer = 0, clearInfo = null;
let shake = 0, flash = 0, tile = 40, offX = 0, offY = 0, dpr = 1, time = 0, stepT = 0, alerted = false;
let runSeed = 0, prevState = 'play';
const player = { x: 1.5, y: 9.5, angle: 0, moving: false, squash: 0 };
const peb = { active: false, x: 0, y: 0, sx: 0, sy: 0, tx: 0, ty: 0, t: 0, ring: 0, rx: 0, ry: 0 };

// particle pool (struct of arrays, no per-frame allocation)
const px = new Float32Array(MAX_PARTS), py = new Float32Array(MAX_PARTS), pvx = new Float32Array(MAX_PARTS),
  pvy = new Float32Array(MAX_PARTS), pl = new Float32Array(MAX_PARTS), pm = new Float32Array(MAX_PARTS), pc = new Uint8Array(MAX_PARTS);
const PCOL = ['#ffe28a', '#9ef0ff', '#ff6b7a', '#b9a8ff', '#ffffff'];
let pNext = 0;
function burst(x, y, n, col, spd = 3, life = 0.6) {
  for (let i = 0; i < n; i++) {
    const k = pNext; pNext = (pNext + 1) % MAX_PARTS;
    const a = Math.random() * Math.PI * 2, s = spd * (0.3 + Math.random());
    px[k] = x; py[k] = y; pvx[k] = Math.cos(a) * s; pvy[k] = Math.sin(a) * s;
    pl[k] = pm[k] = life * (0.6 + Math.random() * 0.6); pc[k] = col;
  }
}

// ---------- layout ----------
const cols = () => level ? level.w : L.COLS, rows = () => level ? level.h : L.ROWS;
let bgLayer = document.createElement('canvas'), bgCtx = bgLayer.getContext('2d');
let coneGrad, coneGradRed, vignette;
function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  const r = stage.getBoundingClientRect();
  tile = Math.max(16, Math.floor(Math.min((r.width - 12) / cols(), (r.height - 12) / rows())));
  const w = tile * cols(), h = tile * rows();
  cv.style.width = w + 'px'; cv.style.height = h + 'px';
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  offX = 0; offY = 0;
  const range = level ? level.guards[0]?.range || 4 : 4;
  coneGrad = ctx.createRadialGradient(0, 0, tile * 0.3, 0, 0, tile * range);
  coneGrad.addColorStop(0, 'rgba(255,214,120,0.7)'); coneGrad.addColorStop(1, 'rgba(255,190,90,0.08)');
  coneGradRed = ctx.createRadialGradient(0, 0, tile * 0.3, 0, 0, tile * range);
  coneGradRed.addColorStop(0, 'rgba(255,90,100,0.6)'); coneGradRed.addColorStop(1, 'rgba(255,80,90,0.06)');
  vignette = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75);
  vignette.addColorStop(0, 'rgba(0,0,0,0)'); vignette.addColorStop(1, 'rgba(0,0,10,0.55)');
  if (level) renderBg();
  draw();
}
window.addEventListener('resize', resize);

function hash(x, y) { let h = (x * 374761393 + y * 668265263 + (level ? level.seed : 0)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }

function renderBg() {
  const w = tile * cols(), h = tile * rows();
  bgLayer.width = Math.round(w * dpr); bgLayer.height = Math.round(h * dpr);
  const c = bgCtx; c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.fillStyle = '#151a30'; c.fillRect(0, 0, w, h);
  for (let y = 0; y < level.h; y++) for (let x = 0; x < level.w; x++) {
    const t = level.tiles[y * level.w + x], X = x * tile, Y = y * tile;
    if (t === L.WALL) continue;
    c.fillStyle = (x + y) % 2 ? '#1b2140' : '#1e2546';
    c.fillRect(X, Y, tile, tile);
    if (hash(x, y) > 0.8) { c.fillStyle = 'rgba(255,255,255,0.03)'; c.fillRect(X + tile * 0.2, Y + tile * 0.6, tile * 0.4, tile * 0.08); }
    if (t === L.GRASS) {
      c.fillStyle = '#16352e'; c.fillRect(X, Y, tile, tile);
      c.strokeStyle = '#2f6f52'; c.lineWidth = Math.max(1, tile * 0.05); c.lineCap = 'round';
      for (let k = 0; k < 7; k++) {
        const bx = X + tile * (0.12 + 0.76 * hash(x * 7 + k, y)), by = Y + tile * (0.3 + 0.65 * hash(x, y * 5 + k));
        c.beginPath(); c.moveTo(bx, by); c.lineTo(bx + tile * (hash(k, x + y) - 0.5) * 0.25, by - tile * 0.28); c.stroke();
      }
    }
  }
  // walls: shadow, side and top face
  for (let y = 0; y < level.h; y++) for (let x = 0; x < level.w; x++) {
    if (level.tiles[y * level.w + x] !== L.WALL) continue;
    const X = x * tile, Y = y * tile;
    c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(X + tile * 0.12, Y + tile * 0.18, tile, tile);
  }
  for (let y = 0; y < level.h; y++) for (let x = 0; x < level.w; x++) {
    if (level.tiles[y * level.w + x] !== L.WALL) continue;
    const X = x * tile, Y = y * tile;
    c.fillStyle = '#2b2f55'; c.fillRect(X, Y, tile, tile);
    c.fillStyle = '#3a3f72'; c.fillRect(X, Y, tile, tile * 0.78);
    c.fillStyle = 'rgba(255,255,255,0.05)';
    c.fillRect(X + tile * 0.08, Y + tile * 0.08, tile * 0.84, tile * 0.08);
    c.strokeStyle = 'rgba(0,0,0,0.18)'; c.lineWidth = 1;
    c.strokeRect(X + 0.5, Y + 0.5, tile - 1, tile * 0.78);
  }
}

// ---------- game flow ----------
function newRun() {
  floor = 1; score = 0; lives = 3; runSeed = (Math.random() * 1e9) | 0;
  startFloor();
}
function startFloor() {
  const sr = stage.getBoundingClientRect(), portrait = sr.height > sr.width * 1.15;
  level = portrait ? L.generateLevel(floor, runSeed + floor * 1013, L.ROWS, L.COLS) : L.generateLevel(floor, runSeed + floor * 1013);
  cones = level.guards.map(() => new Float32Array(RAYS));
  gemCount = gemsLeft = level.gems.length;
  exitOpen = false; pebbles = 2; sus = 0; susMax = 0; floorTime = 0; peb.active = false; peb.ring = 0;
  placePlayer(); grace = 1.2;
  state = 'play'; hideOverlay();
  resize(); hud();
}
function placePlayer() {
  player.x = level.start.x + 0.5; player.y = level.start.y + 0.5; player.angle = -Math.PI / 4;
  sus = 0; alerted = false;
}

function caught() {
  state = 'caught'; timer = 1.3; shake = 0.6; flash = 0.5; sus = 1;
  burst(player.x, player.y, 30, 2, 4, 0.8); sfx.caught();
  if (navigator.vibrate) navigator.vibrate(120);
}
function afterCaught() {
  lives--;
  hud();
  if (lives <= 0) return gameOver();
  placePlayer(); grace = 1.5; state = 'play';
}
function clearFloor() {
  const info = L.floorScore({ floor, seconds: floorTime, unseen: susMax < 0.35, pebblesLeft: pebbles });
  score += info.total; clearInfo = info;
  state = 'clear'; timer = 2.4; sfx.clear();
  burst(player.x, player.y, 40, 0, 5, 1);
  saveBest(); hud();
}
function saveBest() { if (score > best) { best = score; localStorage.setItem(BEST_KEY, String(best)); } }
function gameOver() {
  state = 'over'; saveBest(); sfx.over(); hud();
  showOverlay('Caught red-handed', `The wardens got you on floor ${floor}.`,
    `<p class="big">${score.toLocaleString()} pts</p><p>Best: ${best.toLocaleString()}</p>`, 'Try again', false);
}

// ---------- overlay ----------
function showOverlay(title, text, extra, btn, restart) {
  $('oTitle').textContent = title; $('oText').textContent = text; $('oExtra').innerHTML = extra || '';
  $('bStart').textContent = btn; $('bRestart').hidden = !restart;
  overlay.hidden = false; $('bStart').focus();
}
function hideOverlay() { overlay.hidden = true; cv.focus?.(); }
function pause() {
  if (state !== 'play' && state !== 'caught' && state !== 'clear') return;
  prevState = state; state = 'paused';
  showOverlay('Paused', 'Holding your breath…', '', 'Resume', true);
}
function resume() { if (state !== 'paused') return; state = prevState; hideOverlay(); last = performance.now(); }
$('bStart').addEventListener('click', () => {
  unlock(); sfx.click();
  if (state === 'paused') resume(); else newRun();
});
$('bRestart').addEventListener('click', () => { unlock(); sfx.click(); newRun(); });
$('bPause').addEventListener('click', () => { state === 'paused' ? resume() : pause(); });
function setMuteIcon() { $('bMute').textContent = isMuted() ? '🔇' : '🔊'; $('bMute').setAttribute('aria-label', isMuted() ? 'Unmute sound' : 'Mute sound'); }
$('bMute').addEventListener('click', () => { unlock(); setMuted(!isMuted()); setMuteIcon(); });
setMuteIcon();
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

// ---------- HUD ----------
const hudCache = {};
function setText(id, v) { if (hudCache[id] !== v) { hudCache[id] = v; $(id).textContent = v; } }
function hud() {
  setText('hFloor', String(floor));
  setText('hScore', score.toLocaleString());
  setText('hGems', `${gemCount - gemsLeft}/${gemCount}`);
  setText('hLives', '●'.repeat(Math.max(0, lives)) + '○'.repeat(Math.max(0, 3 - lives)));
  setText('hBest', best.toLocaleString());
  setText('hPebbles', '●'.repeat(pebbles) + '○'.repeat(2 - pebbles));
}

// ---------- input ----------
const keys = { up: false, down: false, left: false, right: false };
const KEYMAP = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };
window.addEventListener('keydown', e => {
  const k = KEYMAP[e.code];
  if (k) { keys[k] = true; e.preventDefault(); return; }
  if (e.code === 'Space') { if (state === 'play') { e.preventDefault(); toss(); } return; }
  if (e.code === 'KeyP' || e.code === 'Escape') { e.preventDefault(); state === 'paused' ? resume() : pause(); }
  if (e.code === 'KeyM') { setMuted(!isMuted()); setMuteIcon(); }
  if (e.code === 'KeyR' && (state === 'over' || state === 'paused')) newRun();
  if (e.code === 'Enter' && state === 'title' && document.activeElement !== $('bStart')) { unlock(); newRun(); }
});
window.addEventListener('keyup', e => { const k = KEYMAP[e.code]; if (k) keys[k] = false; });
window.addEventListener('blur', () => { keys.up = keys.down = keys.left = keys.right = false; });

const joy = { id: -1, ox: 0, oy: 0, dx: 0, dy: 0, tapT: 0 };
stage.addEventListener('pointerdown', e => {
  if (e.target !== cv && e.target !== stage) return;
  unlock();
  if (state !== 'play' || joy.id !== -1) return;
  joy.id = e.pointerId; joy.ox = e.clientX; joy.oy = e.clientY; joy.dx = joy.dy = 0; joy.tapT = performance.now();
  stage.setPointerCapture?.(e.pointerId);
});
stage.addEventListener('pointermove', e => {
  if (e.pointerId !== joy.id) return;
  const dx = e.clientX - joy.ox, dy = e.clientY - joy.oy, d = Math.hypot(dx, dy), R = 50;
  if (d > R) { joy.ox = e.clientX - (dx / d) * R; joy.oy = e.clientY - (dy / d) * R; }
  joy.dx = d > 6 ? Math.max(-1, Math.min(1, dx / R)) : 0;
  joy.dy = d > 6 ? Math.max(-1, Math.min(1, dy / R)) : 0;
});
function endJoy(e) {
  if (e.pointerId !== joy.id) return;
  const quick = performance.now() - joy.tapT < 220 && Math.abs(joy.dx) + Math.abs(joy.dy) < 0.15;
  joy.id = -1; joy.dx = joy.dy = 0;
  if (quick && e.pointerType === 'mouse' && state === 'play') toss();
}
stage.addEventListener('pointerup', endJoy);
stage.addEventListener('pointercancel', endJoy);
$('bPebble').addEventListener('pointerdown', e => { e.preventDefault(); unlock(); if (state === 'play') toss(); });

function toss() {
  if (pebbles <= 0 || peb.active) return;
  pebbles--; hud();
  const land = L.pebbleLanding(level, player.x, player.y, player.angle, 4);
  peb.active = true; peb.sx = player.x; peb.sy = player.y; peb.tx = land.x; peb.ty = land.y; peb.t = 0;
  player.squash = 0.35; sfx.toss();
}

// ---------- update ----------
function update(dt) {
  time += dt;
  if (shake > 0) shake = Math.max(0, shake - dt * 1.6);
  if (flash > 0) flash = Math.max(0, flash - dt * 2);
  for (let k = 0; k < MAX_PARTS; k++) {
    if (pl[k] <= 0) continue;
    pl[k] -= dt; px[k] += pvx[k] * dt; py[k] += pvy[k] * dt; pvx[k] *= 0.92; pvy[k] *= 0.92;
  }
  if (peb.ring > 0) peb.ring -= dt;
  if (state === 'caught') { timer -= dt; if (timer <= 0) afterCaught(); return; }
  if (state === 'clear') { timer -= dt; if (timer <= 0) { floor++; startFloor(); } return; }
  if (state !== 'play') return;

  floorTime += dt;
  if (grace > 0) grace -= dt;
  // movement
  let mx = (keys.right ? 1 : 0) - (keys.left ? 1 : 0) + joy.dx;
  let my = (keys.down ? 1 : 0) - (keys.up ? 1 : 0) + joy.dy;
  const m = Math.hypot(mx, my);
  player.moving = m > 0.1;
  if (player.moving) {
    if (m > 1) { mx /= m; my /= m; }
    L.moveCircle(level, player, mx * SPEED * dt, my * SPEED * dt, PR);
    player.angle = Math.atan2(my, mx);
    stepT -= dt * Math.min(1, m);
    if (stepT <= 0) { stepT = 0.26; sfx.step(); }
  }
  player.squash *= Math.pow(0.002, dt);

  // gems
  for (const g of level.gems) {
    if (g.taken) continue;
    if (Math.hypot(g.x - player.x, g.y - player.y) < 0.55) {
      g.taken = true; gemsLeft--; score += L.GEM_POINTS; player.squash = 0.4;
      burst(g.x, g.y, 16, 1, 3.5, 0.6); sfx.gem(gemCount - gemsLeft);
      if (gemsLeft === 0) { exitOpen = true; sfx.open(); burst(level.exit.x + 0.5, level.exit.y + 0.5, 30, 0, 4, 0.9); }
      hud();
    }
  }
  // pebble flight
  if (peb.active) {
    peb.t += dt / 0.45;
    if (peb.t >= 1) {
      peb.active = false; peb.ring = 0.7; peb.rx = peb.tx; peb.ry = peb.ty;
      sfx.clink(); burst(peb.tx, peb.ty, 10, 4, 2, 0.4);
      L.hearNoise(level, level.guards, peb.tx, peb.ty, 5.5);
    }
  }
  // guards and detection
  let vis = 0;
  for (let i = 0; i < level.guards.length; i++) {
    const g = level.guards[i];
    L.updateGuard(level, g, dt);
    const v = grace > 0 ? 0 : L.visibility(level, g, player.x, player.y);
    g.alert = v > 0 ? Math.min(1, g.alert + dt * 3) : Math.max(0, g.alert - dt * 1.5);
    if (v > 0 && sus > 0.45 && g.lookT <= 0.1) { g.lookAngle = Math.atan2(player.y - g.y, player.x - g.x); g.lookT = 0.8; }
    if (v > vis) vis = v;
  }
  sus = L.suspicionStep(sus, vis, dt, floor);
  if (sus > susMax) susMax = sus;
  if (vis > 0 && !alerted) { alerted = true; sfx.alert(); }
  if (vis === 0 && sus < 0.05) alerted = false;
  if (sus >= 1) return caught();
  // exit
  if (exitOpen && Math.floor(player.x) === level.exit.x && Math.floor(player.y) === level.exit.y) clearFloor();
}

// ---------- draw ----------
const TAU = Math.PI * 2;
function draw() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const w = tile * cols(), h = tile * rows();
  ctx.fillStyle = '#0b0d1a'; ctx.fillRect(0, 0, w, h);
  if (!level) { drawTitleScene(w, h); return; }
  let sx = 0, sy = 0;
  if (shake > 0) { sx = (Math.random() - 0.5) * shake * tile * 0.5; sy = (Math.random() - 0.5) * shake * tile * 0.5; }
  ctx.save(); ctx.translate(sx, sy);
  ctx.drawImage(bgLayer, 0, 0, w, h);
  const T = tile;

  // exit door
  const ex = (level.exit.x + 0.5) * T, ey = (level.exit.y + 0.5) * T;
  ctx.fillStyle = exitOpen ? '#7df2c0' : '#3a3550';
  ctx.globalAlpha = exitOpen ? 0.25 + 0.15 * Math.sin(time * 5) : 1;
  ctx.beginPath(); ctx.arc(ex, ey, T * 0.55, 0, TAU); ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = exitOpen ? '#7df2c0' : '#4d476b';
  roundRect(ex - T * 0.28, ey - T * 0.36, T * 0.56, T * 0.72, T * 0.26); ctx.fill();
  ctx.fillStyle = exitOpen ? '#0f2b22' : '#2a2640';
  roundRect(ex - T * 0.18, ey - T * 0.24, T * 0.36, T * 0.56, T * 0.17); ctx.fill();
  if (!exitOpen) { ctx.fillStyle = '#ffc861'; ctx.fillRect(ex - T * 0.05, ey, T * 0.1, T * 0.12); }

  // gems
  for (const g of level.gems) {
    if (g.taken) continue;
    const gx = g.x * T, gy = (g.y + Math.sin(time * 3 + g.x) * 0.06) * T, r = T * 0.2;
    ctx.fillStyle = 'rgba(120,230,255,0.18)'; ctx.beginPath(); ctx.arc(gx, gy, r * 2, 0, TAU); ctx.fill();
    ctx.fillStyle = '#8ee9ff';
    ctx.beginPath(); ctx.moveTo(gx, gy - r * 1.2); ctx.lineTo(gx + r, gy); ctx.lineTo(gx, gy + r * 1.2); ctx.lineTo(gx - r, gy); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e8fbff';
    ctx.beginPath(); ctx.moveTo(gx, gy - r * 1.2); ctx.lineTo(gx + r * 0.4, gy - r * 0.1); ctx.lineTo(gx - r * 0.3, gy - r * 0.1); ctx.closePath(); ctx.fill();
  }

  // vision cones
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < level.guards.length; i++) {
    const g = level.guards[i], out = cones[i];
    L.castCone(level, g, out, RAYS);
    const a0 = g.angle - g.fov / 2;
    ctx.save(); ctx.translate(g.x * T, g.y * T);
    ctx.beginPath(); ctx.moveTo(0, 0);
    for (let k = 0; k < RAYS; k++) { const a = a0 + (g.fov * k) / (RAYS - 1); ctx.lineTo(Math.cos(a) * out[k] * T, Math.sin(a) * out[k] * T); }
    ctx.closePath();
    ctx.fillStyle = coneGrad; ctx.fill();
    if (g.alert > 0) { ctx.globalAlpha = g.alert; ctx.fillStyle = coneGradRed; ctx.fill(); ctx.globalAlpha = 1; }
    ctx.restore();
  }
  ctx.globalCompositeOperation = 'source-over';

  // pebble + noise ring
  if (peb.ring > 0) {
    const k = 1 - peb.ring / 0.7;
    ctx.strokeStyle = `rgba(255,255,255,${0.6 * (1 - k)})`; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(peb.rx * T, peb.ry * T, k * 5.5 * T, 0, TAU); ctx.stroke();
  }
  if (peb.active) {
    const t = peb.t, x = peb.sx + (peb.tx - peb.sx) * t, y = peb.sy + (peb.ty - peb.sy) * t - Math.sin(t * Math.PI) * 0.8;
    ctx.fillStyle = '#d9d4f0'; ctx.beginPath(); ctx.arc(x * T, y * T, T * 0.09, 0, TAU); ctx.fill();
  }

  // guards
  for (const g of level.guards) drawGuard(g, T);
  // player
  drawPlayer(T);

  // particles
  for (let k = 0; k < MAX_PARTS; k++) {
    if (pl[k] <= 0) continue;
    ctx.globalAlpha = pl[k] / pm[k]; ctx.fillStyle = PCOL[pc[k]];
    const s = T * 0.08 * (0.5 + pl[k] / pm[k]);
    ctx.fillRect(px[k] * T - s / 2, py[k] * T - s / 2, s, s);
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  ctx.fillStyle = vignette; ctx.fillRect(0, 0, w, h);
  if (flash > 0) { ctx.fillStyle = `rgba(255,60,80,${flash * 0.5})`; ctx.fillRect(0, 0, w, h); }

  // detection meter bar
  if (sus > 0.01 && state === 'play') {
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; roundRect(w / 2 - T * 2, T * 0.15, T * 4, T * 0.24, T * 0.12); ctx.fill();
    ctx.fillStyle = sus > 0.6 ? '#ff5d6c' : '#ffc861'; roundRect(w / 2 - T * 2, T * 0.15, T * 4 * sus, T * 0.24, T * 0.12); ctx.fill();
  }
  if (state === 'clear' && clearInfo) banner(w, h, `Floor ${floor} cleared!`,
    `+${clearInfo.total}${clearInfo.ghost ? '  · unseen bonus!' : ''}  · time +${clearInfo.time}`);
  else if (state === 'caught') banner(w, h, 'Spotted!', lives > 1 ? 'Back to the entrance…' : 'Last chance gone…');
  else if (state === 'play' && floorTime < 2.2) banner(w, h, `Floor ${floor}`, `${gemCount} gems · ${level.guards.length} warden${level.guards.length > 1 ? 's' : ''}`, Math.min(1, (2.2 - floorTime) * 2));
}

function banner(w, h, title, sub, alpha = 1) {
  ctx.globalAlpha = alpha;
  ctx.fillStyle = 'rgba(10,10,25,0.7)'; ctx.fillRect(0, h / 2 - tile * 1.1, w, tile * 2.2);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffe9a8'; ctx.font = `800 ${Math.round(tile * 0.8)}px ui-rounded, system-ui, sans-serif`;
  ctx.fillText(title, w / 2, h / 2 - tile * 0.3);
  ctx.fillStyle = '#c9c4ef'; ctx.font = `600 ${Math.round(tile * 0.38)}px ui-rounded, system-ui, sans-serif`;
  ctx.fillText(sub, w / 2, h / 2 + tile * 0.5);
  ctx.globalAlpha = 1;
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function drawGuard(g, T) {
  const x = g.x * T, y = g.y * T, bob = g.wait > 0 || g.lookT > 0 ? 0 : Math.sin(time * 10) * T * 0.03;
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(x, y + T * 0.28, T * 0.3, T * 0.1, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = '#c85a3c'; ctx.beginPath(); ctx.arc(x, y + bob, T * 0.3, 0, TAU); ctx.fill();
  ctx.fillStyle = '#e8875f'; ctx.beginPath(); ctx.arc(x - T * 0.06, y + bob - T * 0.08, T * 0.2, 0, TAU); ctx.fill();
  // hat brim
  ctx.fillStyle = '#4a2a20'; ctx.beginPath(); ctx.arc(x, y + bob - T * 0.06, T * 0.16, 0, TAU); ctx.fill();
  // lantern held forward
  const lx = x + Math.cos(g.angle) * T * 0.36, ly = y + bob + Math.sin(g.angle) * T * 0.36;
  ctx.fillStyle = 'rgba(255,210,110,0.35)'; ctx.beginPath(); ctx.arc(lx, ly, T * 0.2, 0, TAU); ctx.fill();
  ctx.fillStyle = '#ffd77a'; ctx.beginPath(); ctx.arc(lx, ly, T * 0.09, 0, TAU); ctx.fill();
  // eyes
  const ea = g.angle, ecx = x + Math.cos(ea) * T * 0.14, ecy = y + bob + Math.sin(ea) * T * 0.14;
  ctx.fillStyle = '#2b1712';
  ctx.beginPath(); ctx.arc(ecx + Math.cos(ea + 1.57) * T * 0.08, ecy + Math.sin(ea + 1.57) * T * 0.08, T * 0.035, 0, TAU);
  ctx.arc(ecx - Math.cos(ea + 1.57) * T * 0.08, ecy - Math.sin(ea + 1.57) * T * 0.08, T * 0.035, 0, TAU); ctx.fill();
  if (g.alert > 0.2 || g.lookT > 0) {
    const mark = state === 'caught' && g.alert > 0.2 ? '!' : '?';
    ctx.fillStyle = mark === '!' ? '#ff5d6c' : '#ffe9a8';
    ctx.font = `900 ${Math.round(T * 0.5)}px ui-rounded, system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.fillText(mark, x, y - T * 0.32 + Math.sin(time * 12) * T * 0.03);
  }
}

function drawPlayer(T) {
  if (grace > 0 && state === 'play' && Math.floor(time * 12) % 2) return;
  const hidden = L.tileAt(level, player.x, player.y) === L.GRASS;
  const x = player.x * T, y = player.y * T;
  const step = player.moving ? Math.sin(time * 16) : 0;
  const sq = player.squash + step * 0.06;
  const rx = T * PR * (1 + sq), ry = T * PR * (1 - sq);
  ctx.globalAlpha = hidden ? 0.5 : 1;
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(x, y + T * 0.24, T * 0.26, T * 0.09, 0, 0, TAU); ctx.fill();
  // scarf tail
  ctx.strokeStyle = '#ff7aa8'; ctx.lineWidth = T * 0.08; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x, y);
  ctx.quadraticCurveTo(x - Math.cos(player.angle) * T * 0.4, y - Math.sin(player.angle) * T * 0.4 + step * T * 0.05,
    x - Math.cos(player.angle + 0.4) * T * 0.55, y - Math.sin(player.angle + 0.4) * T * 0.55);
  ctx.stroke();
  ctx.fillStyle = '#7b6cf6'; ctx.beginPath(); ctx.ellipse(x, y - step * T * 0.02, rx, ry, 0, 0, TAU); ctx.fill();
  // mask band
  ctx.save(); ctx.translate(x, y); ctx.rotate(player.angle);
  ctx.fillStyle = '#1a1630'; roundRect(T * 0.02, -T * 0.2, T * 0.18, T * 0.4, T * 0.08); ctx.fill();
  ctx.fillStyle = '#ffe9a8';
  ctx.beginPath(); ctx.arc(T * 0.12, -T * 0.09, T * 0.045, 0, TAU); ctx.arc(T * 0.12, T * 0.09, T * 0.045, 0, TAU); ctx.fill();
  ctx.restore();
  // suspicion ring above
  if (sus > 0.02 && state === 'play') {
    ctx.strokeStyle = sus > 0.6 ? '#ff5d6c' : '#ffc861'; ctx.lineWidth = T * 0.07;
    ctx.beginPath(); ctx.arc(x, y, T * 0.44, -Math.PI / 2, -Math.PI / 2 + TAU * sus); ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawTitleScene(w, h) {
  // gentle animated lantern glow behind the title card
  const g = ctx.createRadialGradient(w / 2 + Math.sin(time) * w * 0.2, h * 0.6, 10, w / 2, h * 0.6, w * 0.6);
  g.addColorStop(0, 'rgba(255,200,110,0.25)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
}

// ---------- loop ----------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (state !== 'paused') update(dt);
  if (state !== 'paused' || !level) draw();
  requestAnimationFrame(frame);
}
hud(); resize();
requestAnimationFrame(frame);
