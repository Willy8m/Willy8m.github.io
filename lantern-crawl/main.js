import { COLS, ROWS, WALL, MAX_FLARES, createGame, step, threatMap, idx } from './logic.js';
import { sfx, unlock, setMuted, isMuted } from './audio.js';

const $ = (id) => document.getElementById(id);
const canvas = $('c');
const g = canvas.getContext('2d');
const stage = $('stage');
const KEY_BEST = 'lanternCrawl.best', KEY_MUTE = 'lanternCrawl.muted';

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
};

// ---------- state ----------
let game = createGame((Math.random() * 1e9) | 0);
let mode = 'title'; // title | play | pause | over
let best = JSON.parse(store.get(KEY_BEST) || 'null') || { score: 0, floor: 0 };
let threat = threatMap(game);
const vis = new Map(); // id -> {rx, ry, bx, by, flash, sq}
const pv = { rx: game.player.x, ry: game.player.y, bx: 0, by: 0, sq: 0, hurt: 0 };
let shake = 0, fade = 0, flareFx = 0, lastInput = 0, time = 0;

// ---------- layout ----------
let cell = 40, W = 280, H = 360, dpr = 1;
const boardCv = document.createElement('canvas');
const maskCv = document.createElement('canvas');

function resize() {
  const r = stage.getBoundingClientRect();
  cell = Math.max(16, Math.floor(Math.min((r.width - 4) / COLS, (r.height - 4) / ROWS)));
  W = cell * COLS; H = cell * ROWS;
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = W * dpr; canvas.height = H * dpr;
  canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  buildMask();
  buildBoard();
}

function buildMask() {
  maskCv.width = W * 2 * dpr; maskCv.height = H * 2 * dpr;
  const m = maskCv.getContext('2d');
  m.scale(dpr, dpr);
  m.fillStyle = 'rgba(6,3,12,0.72)';
  m.fillRect(0, 0, W * 2, H * 2);
  m.globalCompositeOperation = 'destination-out';
  const gr = m.createRadialGradient(W, H, cell * 0.6, W, H, cell * 3.6);
  gr.addColorStop(0, 'rgba(0,0,0,1)');
  gr.addColorStop(0.55, 'rgba(0,0,0,0.75)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  m.fillStyle = gr;
  m.fillRect(0, 0, W * 2, H * 2);
}

// Deterministic per-cell noise for stone texture
const hash = (x, y, f) => { let h = (x * 374761393 + y * 668265263 + f * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

function rr(c, x, y, w, h, r) { c.beginPath(); c.roundRect ? c.roundRect(x, y, w, h, r) : c.rect(x, y, w, h); }

function buildBoard() {
  boardCv.width = W * dpr; boardCv.height = H * dpr;
  const b = boardCv.getContext('2d');
  b.scale(dpr, dpr);
  b.fillStyle = '#1a1424';
  b.fillRect(0, 0, W, H);
  const f = game.floor;
  const hue = (28 + f * 23) % 360; // each floor has its own tint
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const n = hash(x, y, f);
    const px = x * cell, py = y * cell;
    if (game.grid[idx(x, y)] === WALL) {
      b.fillStyle = `hsl(${hue} 16% ${27 + n * 4}%)`;
      rr(b, px + 1, py + 1, cell - 2, cell - 2, cell * 0.22); b.fill();
      b.fillStyle = `hsl(${hue} 18% ${38 + n * 6}%)`;
      rr(b, px + 3, py + 2, cell - 6, cell * 0.55, cell * 0.18); b.fill();
      b.fillStyle = 'rgba(0,0,0,.3)';
      b.beginPath(); b.arc(px + cell * (0.3 + n * 0.4), py + cell * 0.7, cell * 0.08, 0, 7); b.fill();
    } else {
      b.fillStyle = `hsl(${hue} 14% ${14 + n * 4}%)`;
      rr(b, px + 2, py + 2, cell - 4, cell - 4, cell * 0.16); b.fill();
      if (n > 0.6) {
        b.fillStyle = 'rgba(255,255,255,.04)';
        b.beginPath(); b.arc(px + cell * n, py + cell * (1 - n), cell * 0.12, 0, 7); b.fill();
      }
    }
  }
}

// ---------- particles & floaters (preallocated pools) ----------
const PMAX = 400;
const P = { x: new Float32Array(PMAX), y: new Float32Array(PMAX), vx: new Float32Array(PMAX), vy: new Float32Array(PMAX), life: new Float32Array(PMAX), max: new Float32Array(PMAX), size: new Float32Array(PMAX), col: new Array(PMAX).fill('#fff') };
let pNext = 0;
function burst(cx, cy, n, col, speed = 3, size = 0.08) {
  for (let i = 0; i < n; i++) {
    const k = pNext; pNext = (pNext + 1) % PMAX;
    const a = Math.random() * Math.PI * 2, s = (0.3 + Math.random()) * speed;
    P.x[k] = cx; P.y[k] = cy; P.vx[k] = Math.cos(a) * s; P.vy[k] = Math.sin(a) * s;
    P.max[k] = P.life[k] = 0.35 + Math.random() * 0.45; P.size[k] = size * (0.5 + Math.random()); P.col[k] = col;
  }
}
const FMAX = 16;
const floaters = Array.from({ length: FMAX }, () => ({ x: 0, y: 0, t: 0, text: '', col: '#fff' }));
let fNext = 0;
function floatText(x, y, text, col) { const f = floaters[fNext]; fNext = (fNext + 1) % FMAX; f.x = x; f.y = y; f.t = 1; f.text = text; f.col = col; }

// ---------- visuals bookkeeping ----------
function syncVis(snap) {
  vis.clear();
  for (const e of game.enemies) vis.set(e.id, { rx: e.x, ry: e.y, bx: 0, by: 0, flash: 0, sq: 0 });
  if (snap) { pv.rx = game.player.x; pv.ry = game.player.y; }
}
syncVis(true);

const COLORS = { crawler: '#6fcf6a', brute: '#b276e8', wisp: '#57c7f0' };

function handleEvents(evs) {
  for (const e of evs) {
    switch (e.type) {
      case 'move': pv.sq = 1; sfx.step(); burst((e.fx + 0.5), (e.fy + 0.85), 3, 'rgba(220,200,170,.6)', 1, 0.05); break;
      case 'blocked':
        if (e.reason === 'wall') { pv.bx = e.dx * 0.18; pv.by = e.dy * 0.18; shake = Math.max(shake, 0.06); }
        else floatText(game.player.x + 0.5, game.player.y, 'no flares', '#ffb547');
        sfx.blocked(); break;
      case 'attack': pv.bx = e.dx * 0.4; pv.by = e.dy * 0.4; break;
      case 'hit': { const v = vis.get(e.id); if (v) v.flash = 1; burst(e.x + 0.5, e.y + 0.5, 8, '#fff2c4', 3); shake = Math.max(shake, 0.12); sfx.hit(); break; }
      case 'kill':
        burst(e.x + 0.5, e.y + 0.5, 26, COLORS[e.enemy], 4.5, 0.1);
        floatText(e.x + 0.5, e.y + 0.3, '+' + e.points, COLORS[e.enemy]);
        vis.delete(e.id); shake = Math.max(shake, 0.2); sfx.kill(); break;
      case 'emove': { const v = vis.get(e.id); if (v) v.sq = 1; break; }
      case 'hurt': {
        const v = vis.get(e.id);
        if (v) { v.bx = (game.player.x - e.x) * 0.4; v.by = (game.player.y - e.y) * 0.4; }
        pv.hurt = 1; shake = Math.max(shake, 0.45);
        burst(game.player.x + 0.5, game.player.y + 0.5, 16, '#e5484d', 3.5);
        floatText(game.player.x + 0.5, game.player.y + 0.2, '−1', '#ff6b6b');
        sfx.hurt(); if (navigator.vibrate) navigator.vibrate(40); break;
      }
      case 'pickup':
        if (e.kind === 'gem') { burst(e.x + 0.5, e.y + 0.5, 14, '#ffd84d', 3); floatText(e.x + 0.5, e.y + 0.2, '+25', '#ffd84d'); sfx.gem(); }
        else if (e.kind === 'heart') { burst(e.x + 0.5, e.y + 0.5, 14, '#ff6b81', 3); floatText(e.x + 0.5, e.y + 0.2, '+♥', '#ff6b81'); sfx.heart(); }
        else { burst(e.x + 0.5, e.y + 0.5, 14, '#ffb547', 3); floatText(e.x + 0.5, e.y + 0.2, '+flare', '#ffb547'); sfx.flareGet(); }
        break;
      case 'flare': flareFx = 1; shake = Math.max(shake, 0.5); burst(e.x + 0.5, e.y + 0.5, 60, '#ffcf70', 7, 0.1); sfx.flare(); break;
      case 'descend':
        fade = 1; sfx.descend(); syncVis(true); buildBoard();
        floatText(game.player.x + 0.5, game.player.y - 0.2, `Floor ${e.floor} · +${e.bonus}`, '#ffcf70');
        break;
      case 'gameover': setTimeout(gameOver, 650); sfx.over(); break;
    }
  }
  threat = threatMap(game);
  updateHud();
}

function act(a) {
  if (mode !== 'play') return;
  const now = performance.now();
  if (now - lastInput < 85) return;
  lastInput = now;
  handleEvents(step(game, a));
}

// ---------- HUD & screens ----------
function updateHud() {
  $('hFloor').textContent = game.floor;
  $('hHp').textContent = '♥'.repeat(game.hp) + '·'.repeat(Math.max(0, 3 - game.hp));
  $('hHp').setAttribute('aria-label', `${game.hp} of ${game.maxHp} life`);
  $('hFlare').textContent = '✦'.repeat(game.flares) || '–';
  $('hFlare').setAttribute('aria-label', `${game.flares} of ${MAX_FLARES} flares`);
  $('hScore').textContent = game.score;
}
function bestText() { return best.score ? `Best: ${best.score} pts · floor ${best.floor}` : 'No runs yet — how deep can you go?'; }

function show(id) { for (const s of ['title', 'pause', 'over']) $(s).hidden = s !== id; }

function newRun() {
  unlock();
  game = createGame((Math.random() * 1e9) | 0);
  syncVis(true); buildBoard(); threat = threatMap(game); updateHud();
  fade = 1; mode = 'play'; show(null); canvas.focus(); sfx.descend();
  kick();
}
function pause() { if (mode !== 'play') return; mode = 'pause'; show('pause'); $('resumeBtn').focus(); }
function resume() { if (mode !== 'pause') return; mode = 'play'; show(null); canvas.focus(); kick(); }
function gameOver() {
  if (mode !== 'play') return;
  mode = 'over';
  const isBest = game.score > best.score;
  if (isBest) { best = { score: game.score, floor: game.floor }; store.set(KEY_BEST, JSON.stringify(best)); }
  $('finalLine').textContent = `${game.score} points · reached floor ${game.floor} · ${game.kills} foes · ${game.gems} gems`;
  $('overBest').textContent = isBest ? '★ New best!' : bestText();
  show('over'); $('againBtn').focus();
}

$('playBtn').onclick = newRun;
$('againBtn').onclick = newRun;
$('resumeBtn').onclick = resume;
$('restartBtn').onclick = newRun;
$('pauseBtn').onclick = () => (mode === 'pause' ? resume() : pause());
function renderMute() { $('muteBtn').classList.toggle('muted', isMuted()); $('muteBtn').setAttribute('aria-label', isMuted() ? 'Unmute sound' : 'Mute sound'); $('muteIcon').setAttribute('d', isMuted() ? 'M4 9h4l5-4v14l-5-4H4z M16 9l5 6 M21 9l-5 6' : 'M4 9h4l5-4v14l-5-4H4z M16 8a5 5 0 0 1 0 8 M18.5 5.5a8.5 8.5 0 0 1 0 13'); }
function toggleMute() { setMuted(!isMuted()); store.set(KEY_MUTE, isMuted() ? '1' : '0'); renderMute(); unlock(); sfx.click(); }
$('muteBtn').onclick = toggleMute;
setMuted(store.get(KEY_MUTE) === '1');
renderMute();
$('bestLine').textContent = bestText();

// ---------- input ----------
const KEYMAP = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Space: 'flare', KeyF: 'flare', Period: 'wait', KeyZ: 'wait' };
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyM') { toggleMute(); return; }
  if (e.code === 'KeyP' || e.code === 'Escape') { e.preventDefault(); mode === 'pause' ? resume() : pause(); return; }
  if (e.code === 'KeyR' && (mode === 'play' || mode === 'pause' || mode === 'over')) { newRun(); return; }
  if ((e.code === 'Enter' || e.code === 'Space') && (mode === 'title' || mode === 'over') && document.activeElement?.tagName !== 'BUTTON') { e.preventDefault(); newRun(); return; }
  const a = KEYMAP[e.code];
  if (a && mode === 'play') { e.preventDefault(); act(a); }
});
document.querySelectorAll('.pb').forEach((b) => b.addEventListener('pointerdown', (e) => { e.preventDefault(); unlock(); act(b.dataset.act); }));

let sw = null;
canvas.addEventListener('pointerdown', (e) => { sw = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture?.(e.pointerId); });
canvas.addEventListener('pointerup', (e) => {
  if (!sw || mode !== 'play') { sw = null; return; }
  unlock();
  const dx = e.clientX - sw.x, dy = e.clientY - sw.y; sw = null;
  if (Math.hypot(dx, dy) > 22) { act(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up')); return; }
  // tap: step toward the tapped cell, or wait when tapping yourself
  const r = canvas.getBoundingClientRect();
  const cx = Math.floor((e.clientX - r.left) / cell), cy = Math.floor((e.clientY - r.top) / cell);
  const ddx = cx - game.player.x, ddy = cy - game.player.y;
  if (!ddx && !ddy) act('wait');
  else act(Math.abs(ddx) > Math.abs(ddy) ? (ddx > 0 ? 'right' : 'left') : (ddy > 0 ? 'down' : 'up'));
});
canvas.addEventListener('pointercancel', () => { sw = null; });

document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); else kick(); });
window.addEventListener('resize', resize);

// ---------- drawing ----------
function drawEnemy(e, v, t) {
  const c = cell, x = (v.rx + v.bx + 0.5) * c, y = (v.ry + v.by + 0.5) * c;
  const sq = Math.sin(v.sq * Math.PI) * 0.18;
  const col = v.flash > 0.5 ? '#ffffff' : COLORS[e.type];
  const look = Math.atan2(game.player.y - e.y, game.player.x - e.x);
  g.save();
  g.translate(x, y);
  // shadow
  g.fillStyle = 'rgba(0,0,0,.35)';
  g.beginPath(); g.ellipse(0, c * 0.3, c * 0.3, c * 0.09, 0, 0, 7); g.fill();
  if (e.type === 'crawler') {
    const wob = Math.sin(t * 6 + e.id) * 0.04;
    g.scale(1 + sq + wob, 1 - sq - wob);
    g.fillStyle = col;
    g.beginPath(); g.arc(0, 0, c * 0.3, Math.PI, 0); g.lineTo(c * 0.3, c * 0.22);
    for (let i = 0; i < 4; i++) g.quadraticCurveTo(c * (0.3 - (i + 0.5) * 0.15), c * (0.34), c * (0.3 - (i + 1) * 0.15), c * 0.22);
    g.closePath(); g.fill();
  } else if (e.type === 'brute') {
    const tired = !e.ready;
    g.scale(1 + sq, 1 - sq);
    g.globalAlpha = tired ? 0.6 : 1;
    g.fillStyle = col;
    rr(g, -c * 0.34, -c * 0.32, c * 0.68, c * 0.6, c * 0.16); g.fill();
    g.fillStyle = 'rgba(0,0,0,.2)';
    rr(g, -c * 0.34, c * 0.12, c * 0.68, c * 0.16, c * 0.08); g.fill();
    g.globalAlpha = 1;
    if (tired) { g.fillStyle = '#e9dcff'; g.font = `700 ${c * 0.22}px system-ui`; g.fillText('z', c * 0.22, -c * 0.3 - Math.sin(t * 3) * c * 0.05); }
    for (let i = 0; i < e.hp; i++) { g.fillStyle = '#fff'; g.beginPath(); g.arc(-c * 0.1 + i * c * 0.2, -c * 0.42, c * 0.05, 0, 7); g.fill(); }
  } else {
    const bob = Math.sin(t * 4 + e.id) * c * 0.05;
    g.translate(0, bob - c * 0.05);
    g.rotate(Math.sin(t * 2 + e.id) * 0.15);
    g.fillStyle = col;
    g.globalAlpha = 0.3;
    g.beginPath(); g.arc(0, 0, c * 0.36, 0, 7); g.fill();
    g.globalAlpha = 1;
    g.beginPath(); g.moveTo(0, -c * 0.3); g.lineTo(c * 0.24, 0); g.lineTo(0, c * 0.3); g.lineTo(-c * 0.24, 0); g.closePath(); g.fill();
    g.rotate(-Math.sin(t * 2 + e.id) * 0.15);
  }
  // eyes looking at the player
  const ex = Math.cos(look) * c * 0.05, ey = Math.sin(look) * c * 0.05;
  const eyeY = e.type === 'brute' ? -c * 0.1 : -c * 0.05;
  g.fillStyle = '#fff';
  g.beginPath(); g.arc(-c * 0.1, eyeY, c * 0.07, 0, 7); g.arc(c * 0.1, eyeY, c * 0.07, 0, 7); g.fill();
  g.fillStyle = '#1a1424';
  g.beginPath(); g.arc(-c * 0.1 + ex, eyeY + ey, c * 0.035, 0, 7); g.arc(c * 0.1 + ex, eyeY + ey, c * 0.035, 0, 7); g.fill();
  g.restore();
}

function drawPlayer(t) {
  const c = cell, x = (pv.rx + pv.bx + 0.5) * c, y = (pv.ry + pv.by + 0.5) * c;
  const sq = Math.sin(pv.sq * Math.PI) * 0.2;
  g.save(); g.translate(x, y);
  g.fillStyle = 'rgba(0,0,0,.35)';
  g.beginPath(); g.ellipse(0, c * 0.32, c * 0.26, c * 0.08, 0, 0, 7); g.fill();
  g.scale(1 - sq * 0.6, 1 + sq);
  // cloak
  g.fillStyle = pv.hurt > 0.5 ? '#ff6b6b' : '#e9dcc6';
  g.beginPath(); g.moveTo(-c * 0.26, c * 0.3); g.quadraticCurveTo(-c * 0.28, -c * 0.34, 0, -c * 0.36); g.quadraticCurveTo(c * 0.28, -c * 0.34, c * 0.26, c * 0.3); g.closePath(); g.fill();
  // hood shadow & eyes
  g.fillStyle = '#2a2233';
  g.beginPath(); g.ellipse(0, -c * 0.12, c * 0.16, c * 0.12, 0, 0, 7); g.fill();
  g.fillStyle = '#ffcf70';
  g.beginPath(); g.arc(-c * 0.06, -c * 0.12, c * 0.03, 0, 7); g.arc(c * 0.06, -c * 0.12, c * 0.03, 0, 7); g.fill();
  // lantern
  const sw = Math.sin(t * 3) * 0.2;
  g.rotate(sw);
  g.strokeStyle = '#8a6a4a'; g.lineWidth = Math.max(1, c * 0.03);
  g.beginPath(); g.moveTo(c * 0.2, c * 0.0); g.lineTo(c * 0.28, c * 0.1); g.stroke();
  g.fillStyle = 'rgba(255,190,90,.35)';
  g.beginPath(); g.arc(c * 0.3, c * 0.2, c * 0.16, 0, 7); g.fill();
  g.fillStyle = '#ffcf70';
  rr(g, c * 0.23, c * 0.1, c * 0.14, c * 0.18, c * 0.04); g.fill();
  g.fillStyle = '#fff6dd';
  g.beginPath(); g.arc(c * 0.3, c * 0.19, c * 0.04, 0, 7); g.fill();
  g.restore();
}

function drawItem(it, t) {
  const c = cell, x = (it.x + 0.5) * c, y = (it.y + 0.5) * c + Math.sin(t * 3 + it.id) * c * 0.05;
  g.save(); g.translate(x, y);
  if (it.kind === 'gem') {
    g.fillStyle = 'rgba(255,216,77,.2)'; g.beginPath(); g.arc(0, 0, c * 0.26, 0, 7); g.fill();
    g.fillStyle = '#ffd84d';
    g.beginPath(); g.moveTo(0, -c * 0.18); g.lineTo(c * 0.15, -c * 0.04); g.lineTo(0, c * 0.2); g.lineTo(-c * 0.15, -c * 0.04); g.closePath(); g.fill();
    g.fillStyle = '#fff4b8'; g.beginPath(); g.moveTo(0, -c * 0.18); g.lineTo(c * 0.06, -c * 0.04); g.lineTo(-c * 0.06, -c * 0.04); g.closePath(); g.fill();
  } else if (it.kind === 'heart') {
    const s = c * (0.011 + Math.sin(t * 5) * 0.001);
    g.scale(s, s);
    g.fillStyle = '#ff6b81';
    g.beginPath(); g.moveTo(0, 6); g.bezierCurveTo(-14, -4, -8, -16, 0, -8); g.bezierCurveTo(8, -16, 14, -4, 0, 6); g.fill();
  } else {
    g.rotate(t);
    g.fillStyle = '#ffb547';
    for (let i = 0; i < 4; i++) { g.rotate(Math.PI / 2); g.beginPath(); g.moveTo(0, -c * 0.22); g.lineTo(c * 0.06, 0); g.lineTo(-c * 0.06, 0); g.closePath(); g.fill(); }
  }
  g.restore();
}

function drawExit(t) {
  const c = cell, x = game.exit.x * c, y = game.exit.y * c;
  g.fillStyle = '#0b0812';
  rr(g, x + 3, y + 3, c - 6, c - 6, c * 0.14); g.fill();
  for (let i = 0; i < 3; i++) {
    g.fillStyle = `rgba(170,140,255,${0.18 + i * 0.14})`;
    rr(g, x + c * (0.2 + i * 0.05), y + c * (0.22 + i * 0.2), c * (0.6 - i * 0.1), c * 0.13, c * 0.04); g.fill();
  }
  const pulse = 0.5 + Math.sin(t * 3) * 0.5;
  g.strokeStyle = `rgba(190,160,255,${0.35 + pulse * 0.4})`;
  g.lineWidth = 2;
  rr(g, x + 3, y + 3, c - 6, c - 6, c * 0.14); g.stroke();
}

let last = 0, running = false;
function kick() { if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame); } }

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (mode === 'pause' || document.hidden) { running = false; return; }
  time += dt;
  const k = 1 - Math.pow(0.0005, dt * 1.6);
  pv.rx += (game.player.x - pv.rx) * k; pv.ry += (game.player.y - pv.ry) * k;
  pv.bx *= 1 - k; pv.by *= 1 - k;
  pv.sq = Math.max(0, pv.sq - dt * 5); pv.hurt = Math.max(0, pv.hurt - dt * 4);
  for (const e of game.enemies) {
    const v = vis.get(e.id); if (!v) continue;
    v.rx += (e.x - v.rx) * k; v.ry += (e.y - v.ry) * k;
    v.bx *= 1 - k; v.by *= 1 - k;
    v.sq = Math.max(0, v.sq - dt * 5); v.flash = Math.max(0, v.flash - dt * 6);
  }
  shake = Math.max(0, shake - dt * 1.8);
  fade = Math.max(0, fade - dt * 2.2);
  flareFx = Math.max(0, flareFx - dt * 2.5);

  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const s = shake * shake * cell * 0.35;
  g.translate((Math.random() * 2 - 1) * s, (Math.random() * 2 - 1) * s);
  g.drawImage(boardCv, 0, 0, W, H);
  drawExit(time);
  // threat tiles
  const pulse = 0.55 + Math.sin(time * 5) * 0.2;
  for (let i = 0; i < threat.length; i++) {
    if (!threat[i]) continue;
    const x = (i % COLS) * cell, y = ((i / COLS) | 0) * cell;
    g.fillStyle = `rgba(229,72,77,${0.16 * pulse + 0.06})`;
    rr(g, x + 3, y + 3, cell - 6, cell - 6, cell * 0.14); g.fill();
    g.strokeStyle = `rgba(255,107,107,${0.45 * pulse})`; g.lineWidth = 1.5; g.stroke();
  }
  for (const it of game.items) drawItem(it, time);
  for (const e of game.enemies) { const v = vis.get(e.id); if (v) drawEnemy(e, v, time); }
  drawPlayer(time);
  // particles
  for (let i = 0; i < PMAX; i++) {
    if (P.life[i] <= 0) continue;
    P.life[i] -= dt;
    P.x[i] += P.vx[i] * dt; P.y[i] += P.vy[i] * dt; P.vx[i] *= 0.92; P.vy[i] = P.vy[i] * 0.92 + dt * 2;
    g.globalAlpha = Math.max(0, P.life[i] / P.max[i]);
    g.fillStyle = P.col[i];
    const sz = P.size[i] * cell;
    g.fillRect(P.x[i] * cell - sz / 2, P.y[i] * cell - sz / 2, sz, sz);
  }
  g.globalAlpha = 1;
  // lantern darkness
  const fl = 1 + Math.sin(time * 9) * 0.015 + Math.sin(time * 23) * 0.01 + flareFx * 0.8;
  const mx = (pv.rx + 0.5) * cell, my = (pv.ry + 0.5) * cell;
  g.drawImage(maskCv, mx - W * fl, my - H * fl, W * 2 * fl, H * 2 * fl);
  // floaters
  g.textAlign = 'center'; g.font = `800 ${Math.round(cell * 0.32)}px ui-rounded, system-ui, sans-serif`;
  for (const f of floaters) {
    if (f.t <= 0) continue;
    f.t -= dt * 1.1;
    g.globalAlpha = Math.min(1, f.t * 2);
    g.fillStyle = 'rgba(0,0,0,.5)'; g.fillText(f.text, f.x * cell + 1, (f.y - (1 - f.t) * 0.8) * cell + 2);
    g.fillStyle = f.col; g.fillText(f.text, f.x * cell, (f.y - (1 - f.t) * 0.8) * cell);
  }
  g.globalAlpha = 1;
  if (flareFx > 0) { g.fillStyle = `rgba(255,214,140,${flareFx * 0.35})`; g.fillRect(-20, -20, W + 40, H + 40); }
  if (pv.hurt > 0) { g.fillStyle = `rgba(229,72,77,${pv.hurt * 0.18})`; g.fillRect(-20, -20, W + 40, H + 40); }
  if (fade > 0) { g.fillStyle = `rgba(10,6,16,${fade})`; g.fillRect(-20, -20, W + 40, H + 40); }
  requestAnimationFrame(frame);
}

resize();
updateHud();
kick();
