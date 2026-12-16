import * as L from './logic.js';
import { sfx, unlock, suspend, isMuted, setMuted } from './audio.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');
const BEST_KEY = 'polarity-drift.best';

let best = 0;
try { best = parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0; } catch { /* ignore */ }

// ---------- theme colours (read from CSS so light/dark both work)
const C = { bg: '', ink: '', muted: '', plus: '', minus: '', gold: '', dark: false };
const mq = window.matchMedia('(prefers-color-scheme: dark)');
function readTheme() {
  const cs = getComputedStyle(document.documentElement);
  C.bg = cs.getPropertyValue('--bg').trim();
  C.ink = cs.getPropertyValue('--ink').trim();
  C.muted = cs.getPropertyValue('--muted').trim();
  C.plus = cs.getPropertyValue('--plus').trim();
  C.minus = cs.getPropertyValue('--minus').trim();
  C.gold = cs.getPropertyValue('--gold').trim();
  C.dark = mq.matches;
  buildBackdrop();
}
mq.addEventListener('change', readTheme);
const col = (charge) => (charge > 0 ? C.plus : charge < 0 ? C.minus : C.gold);

// ---------- sizing
let cssW = 0, cssH = 0, dpr = 1, scale = 1;
let game = L.createGame(Date.now() >>> 0);
const backdrop = document.createElement('canvas');
const bctx = backdrop.getContext('2d');

function resize() {
  cssW = window.innerWidth; cssH = window.innerHeight;
  dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr);
  const ws = L.worldSize(cssW / cssH);
  scale = Math.min(cssW, cssH) / L.VIEW;
  L.resize(game, ws.w, ws.h);
  buildBackdrop();
}

function buildBackdrop() {
  if (!cssW) return;
  backdrop.width = canvas.width; backdrop.height = canvas.height;
  const w = backdrop.width, h = backdrop.height;
  bctx.fillStyle = C.bg; bctx.fillRect(0, 0, w, h);
  // soft colour washes
  const g1 = bctx.createRadialGradient(w * 0.15, h * 0.2, 0, w * 0.15, h * 0.2, Math.max(w, h) * 0.6);
  g1.addColorStop(0, C.dark ? 'rgba(255,93,115,0.10)' : 'rgba(226,58,85,0.08)'); g1.addColorStop(1, 'rgba(0,0,0,0)');
  bctx.fillStyle = g1; bctx.fillRect(0, 0, w, h);
  const g2 = bctx.createRadialGradient(w * 0.85, h * 0.85, 0, w * 0.85, h * 0.85, Math.max(w, h) * 0.6);
  g2.addColorStop(0, C.dark ? 'rgba(63,208,255,0.10)' : 'rgba(10,150,201,0.08)'); g2.addColorStop(1, 'rgba(0,0,0,0)');
  bctx.fillStyle = g2; bctx.fillRect(0, 0, w, h);
  // dot grid
  const step = 40 * scale * dpr;
  bctx.fillStyle = C.dark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.08)';
  for (let y = step / 2; y < h; y += step) for (let x = step / 2; x < w; x += step) bctx.fillRect(x - 1, y - 1, 2 * dpr, 2 * dpr);
}

// ---------- particles (struct-of-arrays, no per-frame allocation)
const PMAX = 500;
const px = new Float32Array(PMAX), py = new Float32Array(PMAX), pvx = new Float32Array(PMAX), pvy = new Float32Array(PMAX);
const plife = new Float32Array(PMAX), pmax = new Float32Array(PMAX), psize = new Float32Array(PMAX);
const pcol = new Int8Array(PMAX); // -1 minus, 1 plus, 0 gold, 2 ink
let pNext = 0;
function burst(x, y, charge, n, speed, life, size) {
  for (let i = 0; i < n; i++) {
    const k = pNext; pNext = (pNext + 1) % PMAX;
    const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.7);
    px[k] = x; py[k] = y; pvx[k] = Math.cos(a) * s; pvy[k] = Math.sin(a) * s;
    plife[k] = pmax[k] = life * (0.6 + Math.random() * 0.4); psize[k] = size * (0.5 + Math.random() * 0.8); pcol[k] = charge;
  }
}
function ring(x, y, charge) { // a shockwave ring is drawn as particles on a circle
  for (let i = 0; i < 24; i++) {
    const k = pNext; pNext = (pNext + 1) % PMAX;
    const a = (i / 24) * Math.PI * 2;
    px[k] = x; py[k] = y; pvx[k] = Math.cos(a) * 420; pvy[k] = Math.sin(a) * 420;
    plife[k] = pmax[k] = 0.35; psize[k] = 3; pcol[k] = charge;
  }
}

// floating score text
const TMAX = 16;
const texts = [];
for (let i = 0; i < TMAX; i++) texts.push({ x: 0, y: 0, life: 0, str: '', charge: 0 });
let tNext = 0;
const numStr = []; for (let i = 0; i <= 400; i++) numStr.push('+' + i);
function floatText(x, y, v, charge) {
  const t = texts[tNext]; tNext = (tNext + 1) % TMAX;
  t.x = x; t.y = y; t.life = 0.8; t.charge = charge; t.str = v <= 400 ? numStr[v] : '+' + v;
}

// ---------- state machine
let mode = 'title'; // title | play | pause | over
let shake = 0, squash = 0, flash = 0, hitFlash = 0;
let demoFlipT = 2;
let levelBanner = 0, bannerLevel = 1;

const ui = {
  hud: $('hud'), score: $('score'), mult: $('mult'), level: $('level'), lives: $('lives'),
  title: $('title'), pause: $('pause'), over: $('over'), flipBtn: $('flipBtn'),
  bestTitle: $('bestTitle'), finalScore: $('finalScore'), newBest: $('newBest'), stats: $('stats'),
  muteBtn: $('muteBtn'), muteTitle: $('muteTitle'),
};

function show(el, on) { el.hidden = !on; }
function setMode(m) {
  mode = m;
  show(ui.title, m === 'title');
  show(ui.pause, m === 'pause');
  show(ui.over, m === 'over');
  show(ui.hud, m === 'play' || m === 'pause');
  show(ui.flipBtn, m === 'play');
  const focusTarget = m === 'title' ? $('playBtn') : m === 'pause' ? $('resumeBtn') : m === 'over' ? $('againBtn') : null;
  if (focusTarget) focusTarget.focus({ preventScroll: true });
  else if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
}

function newGame(demo) {
  const ws = L.worldSize(cssW / cssH);
  game = L.createGame((Date.now() ^ (Math.random() * 1e9)) >>> 0, ws.w, ws.h);
  if (demo) game.player.invuln = 1e9;
  lastScore = -1; lastMult = -1; lastLives = -1; lastLevel = -1;
  shake = squash = flash = hitFlash = 0;
}

function startGame() {
  unlock();
  sfx.click();
  newGame(false);
  touch.active = false;
  setMode('play');
  levelBanner = 1.6; bannerLevel = 1;
}

function pauseGame() { if (mode === 'play') { setMode('pause'); suspend(); } }
function resumeGame() { if (mode === 'pause') { unlock(); setMode('play'); last = performance.now(); } }

function gameOver() {
  const s = game.score;
  const isBest = s > best;
  if (isBest) { best = s; try { localStorage.setItem(BEST_KEY, String(best)); } catch { /* ignore */ } }
  ui.finalScore.textContent = String(s);
  show(ui.newBest, isBest && s > 0);
  ui.stats.textContent = `Level ${game.level} · ${game.collected} ore · ${Math.round(game.time)}s · best ${best}`;
  ui.bestTitle.textContent = String(best);
  setTimeout(() => { if (mode === 'play') setMode('over'); }, 700);
}

// ---------- HUD (only touch the DOM when values change)
let lastScore = -1, lastMult = -1, lastLives = -1, lastLevel = -1;
const hearts = ['', '●', '●●', '●●●', '●●●●', '●●●●●'];
function updateHud() {
  if (game.score !== lastScore) { lastScore = game.score; ui.score.textContent = String(game.score); }
  if (game.mult !== lastMult) {
    if (game.mult > lastMult && lastMult > 0) { ui.mult.classList.add('pop'); setTimeout(() => ui.mult.classList.remove('pop'), 140); }
    lastMult = game.mult; ui.mult.textContent = '×' + game.mult;
  }
  if (game.lives !== lastLives) { lastLives = game.lives; ui.lives.textContent = hearts[Math.max(0, Math.min(5, game.lives))]; }
  if (game.level !== lastLevel) { lastLevel = game.level; ui.level.textContent = 'Level ' + game.level; }
}

function updateMuteUi() {
  const m = isMuted();
  ui.muteBtn.textContent = m ? '🔇' : '🔊';
  ui.muteBtn.setAttribute('aria-label', m ? 'Unmute sound' : 'Mute sound');
  ui.muteTitle.textContent = m ? 'Sound: off' : 'Sound: on';
}
function toggleMute() { unlock(); setMuted(!isMuted()); updateMuteUi(); sfx.click(); }

// ---------- input
const keys = new Set();
const input = { ax: 0, ay: 0, tx: null, ty: null };
const touch = { active: false, id: -1, sx: 0, sy: 0, ox: 0, oy: 0, cx: 0, cy: 0, t0: 0, moved: false };

function doFlip() {
  if (mode !== 'play') return;
  if (L.flip(game)) { squash = 1; }
}

window.addEventListener('keydown', (e) => {
  const k = e.key;
  if (k === 'm' || k === 'M') { toggleMute(); return; }
  if (mode === 'play') {
    if (k === ' ' || k === 'j' || k === 'J' || k === 'Shift' || k === 'x' || k === 'X') { e.preventDefault(); if (!e.repeat) doFlip(); return; }
    if (k === 'p' || k === 'P' || k === 'Escape') { pauseGame(); return; }
    if (k === 'r' || k === 'R') { startGame(); return; }
    keys.add(k.length === 1 ? k.toLowerCase() : k);
    if (k.startsWith('Arrow')) e.preventDefault();
  } else if (mode === 'pause') {
    if (k === 'p' || k === 'P' || k === 'Escape') resumeGame();
    else if (k === 'r' || k === 'R') startGame();
  } else if (mode === 'over') {
    if (k === 'Enter' || k === 'r' || k === 'R') { e.preventDefault(); startGame(); }
    else if (k === 'Escape') setMode('title');
  } else if (mode === 'title') {
    if (k === ' ' && document.activeElement === document.body) { e.preventDefault(); startGame(); }
  }
});
window.addEventListener('keyup', (e) => { keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key); });
window.addEventListener('blur', () => { keys.clear(); pauseGame(); });

function toWorld(clientX, clientY, out) {
  const ox = (cssW - game.w * scale) / 2, oy = (cssH - game.h * scale) / 2;
  out.x = (clientX - ox) / scale; out.y = (clientY - oy) / scale;
  return out;
}
const tp = { x: 0, y: 0 };
canvas.addEventListener('pointerdown', (e) => {
  if (mode !== 'play') return;
  unlock();
  if (touch.active && e.pointerId !== touch.id) { doFlip(); return; } // second finger flips
  touch.active = true; touch.id = e.pointerId; touch.moved = false; touch.t0 = performance.now();
  toWorld(e.clientX, e.clientY, tp);
  touch.sx = tp.x; touch.sy = tp.y; touch.cx = tp.x; touch.cy = tp.y;
  touch.ox = game.player.x; touch.oy = game.player.y;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!touch.active || e.pointerId !== touch.id) return;
  toWorld(e.clientX, e.clientY, tp);
  touch.cx = tp.x; touch.cy = tp.y;
  if (Math.abs(tp.x - touch.sx) + Math.abs(tp.y - touch.sy) > 8) touch.moved = true;
});
function endPointer(e) {
  if (!touch.active || e.pointerId !== touch.id) return;
  touch.active = false;
  if (!touch.moved && performance.now() - touch.t0 < 250 && e.type === 'pointerup') doFlip(); // quick tap flips
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

ui.flipBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); unlock(); doFlip(); });
ui.flipBtn.addEventListener('click', (e) => { if (e.detail === 0) doFlip(); }); // keyboard activation
$('playBtn').addEventListener('click', startGame);
$('againBtn').addEventListener('click', startGame);
$('restartBtn').addEventListener('click', startGame);
$('resumeBtn').addEventListener('click', resumeGame);
$('quitBtn').addEventListener('click', () => { newGame(true); setMode('title'); });
$('toTitleBtn').addEventListener('click', () => { newGame(true); setMode('title'); });
$('pauseBtn').addEventListener('click', pauseGame);
ui.muteBtn.addEventListener('click', toggleMute);
ui.muteTitle.addEventListener('click', toggleMute);

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { pauseGame(); suspend(); }
  else last = performance.now();
});

function readInput() {
  if (touch.active) {
    input.tx = touch.ox + (touch.cx - touch.sx) * 1.5;
    input.ty = touch.oy + (touch.cy - touch.sy) * 1.5;
    input.ax = input.ay = 0;
    return;
  }
  input.tx = input.ty = null;
  let ax = 0, ay = 0;
  if (keys.has('ArrowLeft') || keys.has('a')) ax -= 1;
  if (keys.has('ArrowRight') || keys.has('d')) ax += 1;
  if (keys.has('ArrowUp') || keys.has('w')) ay -= 1;
  if (keys.has('ArrowDown') || keys.has('s')) ay += 1;
  if (ax && ay) { ax *= 0.7071; ay *= 0.7071; }
  input.ax = ax; input.ay = ay;
}

// ---------- events -> juice
function handleEvents(demo) {
  for (let i = 0; i < game.eventCount; i++) {
    const ev = game.events[i];
    switch (ev.type) {
      case L.EV_FLIP: ring(ev.x, ev.y, ev.charge); if (!demo) sfx.flip(ev.charge); break;
      case L.EV_COLLECT:
        burst(ev.x, ev.y, ev.charge, 14, 220, 0.5, 4); floatText(ev.x, ev.y, ev.value, ev.charge);
        if (!demo) { sfx.collect(game.combo); shake = Math.max(shake, 2); }
        break;
      case L.EV_BOUNCE: burst(ev.x, ev.y, ev.charge, 5, 120, 0.25, 3); if (!demo) sfx.bounce(); break;
      case L.EV_STAR:
        burst(ev.x, ev.y, 0, 30, 300, 0.8, 5); floatText(ev.x, ev.y, ev.value, 0); flash = 0.35;
        if (!demo) { sfx.star(); shake = Math.max(shake, 5); }
        break;
      case L.EV_HIT:
        burst(ev.x, ev.y, ev.charge, 40, 380, 0.9, 6); burst(ev.x, ev.y, 2, 16, 200, 0.6, 4);
        if (!demo) { sfx.hit(); shake = 14; hitFlash = 0.5; if (navigator.vibrate) navigator.vibrate(60); }
        break;
      case L.EV_LEVEL: if (!demo) { sfx.level(); levelBanner = 1.6; bannerLevel = ev.value; } break;
      case L.EV_MISS: if (!demo) sfx.miss(); break;
      case L.EV_SHIFT: burst(ev.x, ev.y, ev.charge, 6, 90, 0.3, 3); if (!demo) sfx.shift(); break;
      case L.EV_OVER: burst(ev.x, ev.y, 2, 60, 420, 1.2, 6); if (!demo) { sfx.over(); gameOver(); } break;
    }
  }
}

// ---------- drawing
function drawGlyph(x, y, charge, size) {
  ctx.fillRect(x - size, y - size * 0.18, size * 2, size * 0.36);
  if (charge > 0) ctx.fillRect(x - size * 0.18, y - size, size * 0.36, size * 2);
}

function drawStar(x, y, r, rot) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = rot + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? r : r * 0.45;
    if (i === 0) ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    else ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath(); ctx.fill();
}

function draw(t, demo) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.drawImage(backdrop, 0, 0);
  let sx = 0, sy = 0;
  if (shake > 0) { sx = (Math.random() * 2 - 1) * shake; sy = (Math.random() * 2 - 1) * shake; }
  const ox = (cssW - game.w * scale) / 2 + sx, oy = (cssH - game.h * scale) / 2 + sy;
  ctx.setTransform(scale * dpr, 0, 0, scale * dpr, ox * dpr, oy * dpr);

  const p = game.player;
  const pc = col(p.charge);

  // field radius
  ctx.strokeStyle = pc;
  ctx.lineWidth = 1.5;
  ctx.globalAlpha = 0.16 + 0.06 * Math.sin(t * 4);
  ctx.beginPath(); ctx.arc(p.x, p.y, L.FIELD_R, 0, Math.PI * 2); ctx.stroke();
  ctx.globalAlpha = 0.05;
  ctx.fillStyle = pc;
  ctx.beginPath(); ctx.arc(p.x, p.y, L.FIELD_R, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(p.x, p.y, L.FIELD_R * 0.55, 0, Math.PI * 2); ctx.fill();

  // tethers to entities inside the field
  ctx.lineWidth = 2;
  for (let i = 0; i < L.MAX_ENTITIES; i++) {
    const e = game.entities[i];
    if (!e.active || !e.charge) continue;
    const dx = e.x - p.x, dy = e.y - p.y;
    const d2 = dx * dx + dy * dy;
    if (d2 > L.FIELD_R * L.FIELD_R) continue;
    const k = 1 - Math.sqrt(d2) / L.FIELD_R;
    const attract = e.charge !== p.charge;
    ctx.globalAlpha = k * (attract ? 0.55 : 0.25);
    ctx.strokeStyle = col(e.charge);
    ctx.setLineDash(attract ? [] : [4, 6]);
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(e.x, e.y); ctx.stroke();
  }
  ctx.setLineDash([]);

  // entities
  for (let i = 0; i < L.MAX_ENTITIES; i++) {
    const e = game.entities[i];
    if (!e.active) continue;
    const c = col(e.charge);
    ctx.globalAlpha = Math.min(1, e.age * 4);
    if (e.kind === L.KIND_ORE) {
      ctx.fillStyle = c;
      ctx.save(); ctx.translate(e.x, e.y); ctx.rotate(e.spin);
      ctx.fillRect(-e.r * 0.8, -e.r * 0.8, e.r * 1.6, e.r * 1.6);
      ctx.restore();
      ctx.fillStyle = C.bg;
      drawGlyph(e.x, e.y, e.charge, e.r * 0.5);
    } else if (e.kind === L.KIND_MINE) {
      ctx.fillStyle = c;
      ctx.beginPath();
      for (let j = 0; j < 16; j++) {
        const a = e.spin + (j * Math.PI) / 8;
        const rr = j % 2 === 0 ? e.r * 1.35 : e.r * 0.95;
        if (j === 0) ctx.moveTo(e.x + Math.cos(a) * rr, e.y + Math.sin(a) * rr);
        else ctx.lineTo(e.x + Math.cos(a) * rr, e.y + Math.sin(a) * rr);
      }
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = C.dark ? '#121633' : '#2a2f52';
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r * 0.72, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = c;
      drawGlyph(e.x, e.y, e.charge, e.r * 0.42);
      if (e.shiftT > 0) {
        // unstable mine: a ring that blinks faster just before it flips
        const blink = e.shiftT < 1.2 ? (Math.sin(t * 30) > 0 ? 1 : 0.2) : 0.5;
        ctx.globalAlpha *= blink;
        ctx.strokeStyle = col(-e.charge); ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(e.x, e.y, e.r * 1.75, 0, Math.PI * 2); ctx.stroke();
      }
    } else {
      ctx.fillStyle = C.gold;
      drawStar(e.x, e.y, e.r * 1.3, e.spin);
      ctx.globalAlpha *= 0.3;
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r * 2 + Math.sin(t * 6) * 3, 0, Math.PI * 2); ctx.fill();
    }
  }

  // player
  if (!game.over) {
    const blink = p.invuln > 0 && p.invuln < 100 && Math.sin(t * 40) > 0 ? 0.35 : 1;
    ctx.globalAlpha = blink;
    const sq = squash * 0.35;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.scale(1 + sq, 1 - sq);
    ctx.fillStyle = pc;
    ctx.beginPath(); ctx.arc(0, 0, L.PLAYER_R, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = C.bg;
    ctx.beginPath(); ctx.arc(0, 0, L.PLAYER_R * 0.62, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = pc;
    drawGlyph(0, 0, p.charge, L.PLAYER_R * 0.4);
    // orbiting sparks
    for (let j = 0; j < 3; j++) {
      const a = t * 3 * p.charge + (j * Math.PI * 2) / 3;
      ctx.beginPath(); ctx.arc(Math.cos(a) * (L.PLAYER_R + 7), Math.sin(a) * (L.PLAYER_R + 7), 2.5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  // particles
  for (let k = 0; k < PMAX; k++) {
    if (plife[k] <= 0) continue;
    const a = plife[k] / pmax[k];
    ctx.globalAlpha = a;
    ctx.fillStyle = pcol[k] === 2 ? C.ink : col(pcol[k]);
    const s = psize[k] * (0.4 + 0.6 * a);
    ctx.fillRect(px[k] - s / 2, py[k] - s / 2, s, s);
  }

  // floating texts
  ctx.font = '800 18px ui-rounded, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < TMAX; i++) {
    const tx = texts[i];
    if (tx.life <= 0) continue;
    ctx.globalAlpha = Math.min(1, tx.life * 2);
    ctx.fillStyle = tx.charge === 0 ? C.gold : C.ink;
    ctx.fillText(tx.str, tx.x, tx.y);
  }

  // level banner
  if (levelBanner > 0 && !demo) {
    ctx.globalAlpha = Math.min(1, levelBanner * 1.5);
    ctx.fillStyle = C.ink;
    ctx.font = '900 44px ui-rounded, system-ui, sans-serif';
    ctx.fillText(bannerTexts[Math.min(bannerTexts.length - 1, bannerLevel)], game.w / 2, game.h / 2 - 60 - (1.6 - levelBanner) * 20);
    if (bannerLevel === 3) {
      ctx.font = '700 18px ui-rounded, system-ui, sans-serif';
      ctx.fillStyle = C.muted;
      ctx.fillText('Ringed mines now switch charge!', game.w / 2, game.h / 2 - 20 - (1.6 - levelBanner) * 20);
    }
  }

  // screen flashes
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (flash > 0) { ctx.globalAlpha = flash * 0.5; ctx.fillStyle = C.gold; ctx.fillRect(0, 0, canvas.width, canvas.height); }
  if (hitFlash > 0) { ctx.globalAlpha = hitFlash * 0.5; ctx.fillStyle = C.plus; ctx.fillRect(0, 0, canvas.width, canvas.height); }
  ctx.globalAlpha = 1;
}
const bannerTexts = []; for (let i = 0; i <= 99; i++) bannerTexts.push('Level ' + i);

// ---------- loop
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - last) / 1000; last = now;
  if (dt > 0.1) dt = 0.1;
  const t = now / 1000;
  const demo = mode === 'title';

  if (mode === 'play' || demo) {
    if (demo) {
      demoFlipT -= dt;
      if (demoFlipT <= 0) { demoFlipT = 1.5 + Math.random() * 2; L.flip(game); }
      input.tx = game.w / 2 + Math.cos(t * 0.5) * game.w * 0.2; input.ty = game.h / 2 + Math.sin(t * 0.7) * game.h * 0.2;
    } else readInput();
    // fixed-ish sub-steps for stable physics
    let remaining = dt;
    while (remaining > 0) {
      const h = remaining > 1 / 60 ? 1 / 60 : remaining;
      L.step(game, input, h);
      handleEvents(demo);
      remaining -= h;
    }
    if (!demo) updateHud();
  }
  const fxDt = mode === 'pause' ? 0 : dt;
  for (let k = 0; k < PMAX; k++) {
    if (plife[k] <= 0) continue;
    plife[k] -= fxDt; px[k] += pvx[k] * fxDt; py[k] += pvy[k] * fxDt;
    pvx[k] *= 1 - 3 * fxDt; pvy[k] *= 1 - 3 * fxDt;
  }
  for (let i = 0; i < TMAX; i++) { const tx = texts[i]; if (tx.life > 0) { tx.life -= fxDt; tx.y -= 40 * fxDt; } }
  shake = Math.max(0, shake - 40 * fxDt);
  squash = Math.max(0, squash - 6 * fxDt);
  flash = Math.max(0, flash - fxDt);
  hitFlash = Math.max(0, hitFlash - fxDt * 1.5);
  levelBanner = Math.max(0, levelBanner - fxDt);

  draw(mode === 'pause' ? 0 : t, demo);
}

// ---------- boot
readTheme();
resize();
window.addEventListener('resize', resize);
newGame(true);
ui.bestTitle.textContent = String(best);
updateMuteUi();
setMode('title');
requestAnimationFrame(frame);
