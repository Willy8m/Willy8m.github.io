import { W, H, GUST_R, STAR_R, THORN_R, createState, step, gust, thornY } from './logic.js';
import { sfx, unlock, isMuted, setMuted } from './audio.js';

const BEST_KEY = 'cloudkeeper.best';
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const $ = (id) => document.getElementById(id);
const hudScore = $('score');
const hudBest = $('best');
const hudLives = $('lives');
const hudCombo = $('combo');
const titleEl = $('title');
const pauseEl = $('pause');
const overEl = $('over');
const muteBtn = $('mute');
const pauseBtn = $('pauseBtn');

let best = Number(localStorage.getItem(BEST_KEY)) || 0;
let state = null;
let mode = 'title'; // title | play | pause | over
let scale = 1, offX = 0, offY = 0, dpr = 1;
let shake = 0;
let flash = 0;
let levelBanner = 0;
const cursor = { x: W / 2, y: H * 0.7, show: false };
const keys = { left: false, right: false, up: false, down: false };
const dark = window.matchMedia('(prefers-color-scheme: dark)');

// ---------- pools ----------
const MAXP = 320;
const parts = [];
for (let i = 0; i < MAXP; i++) parts.push({ x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 2, color: '#fff', g: 0 });
let partIdx = 0;
function burst(x, y, n, color, speed, size, g = 0) {
  for (let i = 0; i < n; i++) {
    const p = parts[partIdx];
    partIdx = (partIdx + 1) % MAXP;
    const a = Math.random() * Math.PI * 2;
    const sp = speed * (0.3 + Math.random() * 0.7);
    p.x = x; p.y = y;
    p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp;
    p.max = p.life = 0.4 + Math.random() * 0.5;
    p.size = size * (0.5 + Math.random() * 0.8);
    p.color = color; p.g = g;
  }
}
const rings = [];
for (let i = 0; i < 12; i++) rings.push({ x: 0, y: 0, life: 0, max: 0.35, r: GUST_R, color: '#fff' });
let ringIdx = 0;
function ring(x, y, r, color, max = 0.35) {
  const g = rings[ringIdx];
  ringIdx = (ringIdx + 1) % rings.length;
  g.x = x; g.y = y; g.r = r; g.color = color; g.life = g.max = max;
}
const texts = [];
for (let i = 0; i < 16; i++) texts.push({ x: 0, y: 0, life: 0, text: '', color: '#fff', big: false });
let textIdx = 0;
function floatText(x, y, text, color, big = false) {
  const t = texts[textIdx];
  textIdx = (textIdx + 1) % texts.length;
  t.x = x; t.y = y; t.text = text; t.color = color; t.life = 1; t.big = big;
}

// ---------- palette ----------
const HUES = ['#fff4f0', '#f0f7ff', '#f6fff0', '#fff9e6'];
const CHEEKS = ['#ff9db0', '#8ec5ff', '#9be39b', '#ffc977'];
let sky = null;
function buildSky() {
  sky = document.createElement('canvas');
  sky.width = 4; sky.height = 256;
  const g = sky.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 256);
  if (dark.matches) {
    grad.addColorStop(0, '#141a3a'); grad.addColorStop(0.6, '#2b2f63'); grad.addColorStop(1, '#5a3f73');
  } else {
    grad.addColorStop(0, '#5fb4ff'); grad.addColorStop(0.65, '#a7dcff'); grad.addColorStop(1, '#ffe2c4');
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 256);
}
buildSky();
dark.addEventListener?.('change', buildSky);

// static background specks (stars at night, distant birds/dots by day)
const specks = [];
for (let i = 0; i < 40; i++) specks.push({ x: Math.random() * W, y: Math.random() * H * 0.75, s: 0.6 + Math.random() * 1.6, t: Math.random() * 6 });
const bgClouds = [];
for (let i = 0; i < 5; i++) bgClouds.push({ x: Math.random() * W, y: 40 + Math.random() * H * 0.6, s: 0.6 + Math.random() * 0.9, v: 4 + Math.random() * 8 });

// ---------- layout ----------
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  const vw = window.innerWidth, vh = window.innerHeight;
  canvas.width = Math.round(vw * dpr);
  canvas.height = Math.round(vh * dpr);
  canvas.style.width = vw + 'px';
  canvas.style.height = vh + 'px';
  scale = Math.min(vw / W, vh / H);
  offX = (vw - W * scale) / 2;
  offY = (vh - H * scale) / 2;
}
window.addEventListener('resize', resize);
resize();

// ---------- game flow ----------
function newGame() {
  state = createState((Date.now() ^ (Math.random() * 1e9)) >>> 0);
  for (const p of parts) p.life = 0;
  for (const t of texts) t.life = 0;
  shake = 0; flash = 0; levelBanner = 0;
  setMode('play');
  updateHud();
}

function setMode(m) {
  mode = m;
  titleEl.hidden = m !== 'title';
  pauseEl.hidden = m !== 'pause';
  overEl.hidden = m !== 'over';
  pauseBtn.textContent = m === 'pause' ? '▶' : '❚❚';
  pauseBtn.setAttribute('aria-label', m === 'pause' ? 'Resume' : 'Pause');
  const focusTarget = m === 'title' ? $('playBtn') : m === 'pause' ? $('resumeBtn') : m === 'over' ? $('againBtn') : null;
  if (focusTarget) focusTarget.focus();
  else canvas.focus();
}

function togglePause() {
  if (mode === 'play') setMode('pause');
  else if (mode === 'pause') { setMode('play'); last = performance.now(); }
}

let lastHud = '';
function updateHud() {
  if (!state) return;
  const key = state.score + '|' + state.lives + '|' + state.combo + '|' + best;
  if (key === lastHud) return;
  lastHud = key;
  hudScore.textContent = state.score;
  hudBest.textContent = best;
  hudLives.textContent = '☁'.repeat(state.lives) + '·'.repeat(Math.max(0, 3 - state.lives));
  hudLives.setAttribute('aria-label', state.lives + ' lives');
  hudCombo.textContent = state.combo >= 2 ? '×' + state.combo : '';
}

function gameOver() {
  const isBest = state.score > best;
  if (isBest) { best = state.score; localStorage.setItem(BEST_KEY, String(best)); }
  $('finalScore').textContent = state.score;
  $('finalCombo').textContent = state.bestCombo;
  $('finalLevel').textContent = state.level;
  $('newBest').hidden = !isBest;
  $('overBest').textContent = best;
  setTimeout(() => { if (mode === 'ending') setMode('over'); }, 700);
  mode = 'ending';
}

function handleEvents() {
  const ev = state.events;
  for (let i = 0; i < ev.length; i++) {
    const e = ev[i];
    switch (e.type) {
      case 'hit':
        sfx.gust(e.value);
        ring(e.x, e.y, GUST_R, 'rgba(255,255,255,0.9)');
        burst(e.x, e.y, 10, '#ffffff', 220, 3);
        if (e.value >= 5 && e.value % 5 === 0) floatText(e.x, e.y - 30, '×' + e.value + '!', '#ffe066', true);
        shake = Math.max(shake, 2);
        break;
      case 'whiff':
        sfx.whiff();
        ring(e.x, e.y, GUST_R * 0.6, 'rgba(255,120,120,0.7)', 0.25);
        floatText(e.x, e.y - 20, 'combo lost', '#ffb3b3');
        break;
      case 'wall': sfx.wall(); burst(e.x, e.y, 4, '#ffffff', 90, 2); break;
      case 'bump': sfx.bump(); burst(e.x, e.y, 6, '#ffffff', 120, 2.5); break;
      case 'star':
        sfx.star();
        burst(e.x, e.y, 24, '#ffd84a', 260, 3.5);
        ring(e.x, e.y, 50, 'rgba(255,216,74,0.9)', 0.4);
        floatText(e.x, e.y - 10, '+' + e.value, '#ffe066', true);
        break;
      case 'drop':
        sfx.drop();
        shake = 12; flash = 0.5;
        burst(e.x, H - 4, 26, '#ffffff', 300, 4, 500);
        floatText(e.x, H - 60, 'lost!', '#ff7a7a', true);
        if (navigator.vibrate) navigator.vibrate(60);
        break;
      case 'pop':
        sfx.pop();
        shake = 14; flash = 0.6;
        burst(e.x, e.y, 34, '#ffffff', 340, 4);
        burst(e.x, e.y, 14, '#7a3b8f', 240, 3);
        floatText(e.x, e.y - 20, 'popped!', '#ff7a7a', true);
        if (navigator.vibrate) navigator.vibrate(80);
        break;
      case 'level':
        sfx.level();
        levelBanner = 1.6;
        break;
      case 'spawn': sfx.spawn(); break;
      case 'over': sfx.over(); gameOver(); break;
    }
  }
  ev.length = 0;
}

// ---------- input ----------
function toWorld(cx, cy) {
  return [(cx - offX) / scale, (cy - offY) / scale];
}
function doGust(x, y) {
  if (mode !== 'play') return;
  gust(state, x, y);
}
canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  unlock();
  if (mode === 'title') { newGame(); return; }
  if (mode !== 'play') return;
  cursor.show = false;
  const [x, y] = toWorld(e.clientX, e.clientY);
  doGust(x, y);
});
window.addEventListener('keydown', (e) => {
  const k = e.key;
  if (e.target instanceof HTMLButtonElement && (k === ' ' || k === 'Enter')) return;
  if (k === 'm' || k === 'M') { toggleMute(); return; }
  if (k === 'p' || k === 'P' || k === 'Escape') { if (mode === 'play' || mode === 'pause') { togglePause(); e.preventDefault(); } return; }
  if (k === 'r' || k === 'R') { if (mode !== 'title') { unlock(); newGame(); } return; }
  if (mode === 'title' && (k === ' ' || k === 'Enter')) { unlock(); newGame(); e.preventDefault(); return; }
  if (mode !== 'play') return;
  let handled = true;
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') keys.left = true;
  else if (k === 'ArrowRight' || k === 'd' || k === 'D') keys.right = true;
  else if (k === 'ArrowUp' || k === 'w' || k === 'W') keys.up = true;
  else if (k === 'ArrowDown' || k === 's' || k === 'S') keys.down = true;
  else if (k === ' ' || k === 'Enter') { if (!e.repeat) { unlock(); doGust(cursor.x, cursor.y); } }
  else handled = false;
  if (handled) { cursor.show = true; e.preventDefault(); }
});
window.addEventListener('keyup', (e) => {
  const k = e.key;
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') keys.left = false;
  else if (k === 'ArrowRight' || k === 'd' || k === 'D') keys.right = false;
  else if (k === 'ArrowUp' || k === 'w' || k === 'W') keys.up = false;
  else if (k === 'ArrowDown' || k === 's' || k === 'S') keys.down = false;
});

function toggleMute() {
  setMuted(!isMuted());
  muteBtn.textContent = isMuted() ? '🔇' : '🔊';
  muteBtn.setAttribute('aria-pressed', String(isMuted()));
}
muteBtn.textContent = isMuted() ? '🔇' : '🔊';
muteBtn.setAttribute('aria-pressed', String(isMuted()));
muteBtn.addEventListener('click', () => { unlock(); toggleMute(); });
pauseBtn.addEventListener('click', () => { if (mode === 'title') return; togglePause(); });
$('playBtn').addEventListener('click', () => { unlock(); newGame(); });
$('resumeBtn').addEventListener('click', togglePause);
$('restartBtn').addEventListener('click', () => { unlock(); newGame(); });
$('againBtn').addEventListener('click', () => { unlock(); newGame(); });
$('menuBtn').addEventListener('click', () => { setMode('title'); $('titleBest').textContent = best; });
$('titleBest').textContent = best;

document.addEventListener('visibilitychange', () => {
  if (document.hidden && mode === 'play') setMode('pause');
});

// ---------- drawing ----------
function drawCloud(cx, cy, r, sx, sy, fill) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(sx, sy);
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(0 + r * 0.78, r * 0.15); ctx.arc(0, r * 0.15, r * 0.78, 0, Math.PI * 2);
  ctx.moveTo(-r * 0.55 + r * 0.5, r * 0.25); ctx.arc(-r * 0.55, r * 0.25, r * 0.5, 0, Math.PI * 2);
  ctx.moveTo(r * 0.55 + r * 0.5, r * 0.25); ctx.arc(r * 0.55, r * 0.25, r * 0.5, 0, Math.PI * 2);
  ctx.moveTo(-r * 0.25 + r * 0.5, -r * 0.3); ctx.arc(-r * 0.25, -r * 0.3, r * 0.5, 0, Math.PI * 2);
  ctx.moveTo(r * 0.3 + r * 0.45, -r * 0.25); ctx.arc(r * 0.3, -r * 0.25, r * 0.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawPuff(p, t) {
  const sq = p.squash;
  const sx = 1 + sq * 0.28 + Math.min(Math.abs(p.vx) / 3000, 0.08);
  const sy = 1 - sq * 0.22 + Math.min(Math.max(p.vy, 0) / 3000, 0.12);
  // shadow-ish underside
  drawCloud(p.x, p.y + 4, p.r, sx, sy, 'rgba(60,80,140,0.25)');
  drawCloud(p.x, p.y, p.r, sx, sy, HUES[p.hue]);
  // face
  const danger = p.y > H - 140 && p.vy > 0;
  const lx = p.x + Math.max(-6, Math.min(6, p.vx / 60));
  const ly = p.y + 2 + Math.max(-4, Math.min(4, p.vy / 120));
  ctx.fillStyle = '#2a2f4a';
  const blink = (t * 0.7 + p.hue * 1.3) % 4 < 0.12;
  if (blink) {
    ctx.fillRect(lx - 10, ly - 1, 6, 2);
    ctx.fillRect(lx + 4, ly - 1, 6, 2);
  } else {
    const er = danger ? 4 : 3;
    ctx.beginPath();
    ctx.arc(lx - 7, ly, er, 0, Math.PI * 2);
    ctx.arc(lx + 7, ly, er, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = CHEEKS[p.hue];
  ctx.globalAlpha = 0.7;
  ctx.beginPath();
  ctx.arc(lx - 13, ly + 7, 3.5, 0, Math.PI * 2);
  ctx.arc(lx + 13, ly + 7, 3.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = '#2a2f4a';
  ctx.lineWidth = 2;
  ctx.beginPath();
  if (danger) ctx.arc(lx, ly + 10, 3.5, 0, Math.PI * 2);
  else if (sq > 0.3) ctx.arc(lx, ly + 6, 5, 0.1 * Math.PI, 0.9 * Math.PI);
  else ctx.arc(lx, ly + 5, 3.5, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();
}

function drawStar(st) {
  const a = Math.min(1, st.life) * (st.life < 2 ? 0.5 + 0.5 * Math.abs(Math.sin(st.life * 8)) : 1);
  ctx.save();
  ctx.translate(st.x, st.y + Math.sin(st.spin * 3) * 3);
  ctx.rotate(st.spin * 1.5);
  ctx.globalAlpha = a;
  ctx.fillStyle = 'rgba(255,224,102,0.25)';
  ctx.beginPath(); ctx.arc(0, 0, STAR_R * 1.6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffd84a';
  ctx.strokeStyle = '#c98a10';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? STAR_R * 0.45 : STAR_R;
    const ang = (i / 10) * Math.PI * 2 - Math.PI / 2;
    if (i === 0) ctx.moveTo(Math.cos(ang) * r, Math.sin(ang) * r);
    else ctx.lineTo(Math.cos(ang) * r, Math.sin(ang) * r);
  }
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
}

function drawThorn(th) {
  const y = thornY(th);
  ctx.save();
  ctx.translate(th.x, y);
  ctx.rotate(th.phase * 1.5);
  ctx.fillStyle = '#6b2f7d';
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const r = i % 2 ? THORN_R * 0.55 : THORN_R * 1.25;
    const ang = (i / 16) * Math.PI * 2;
    if (i === 0) ctx.moveTo(Math.cos(ang) * r, Math.sin(ang) * r);
    else ctx.lineTo(Math.cos(ang) * r, Math.sin(ang) * r);
  }
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#c45ad6';
  ctx.beginPath(); ctx.arc(0, 0, THORN_R * 0.45, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function render(t, dt) {
  const vw = canvas.width, vh = canvas.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(sky, 0, 0, 4, 256, 0, 0, vw, vh);

  let sx = 0, sy = 0;
  if (shake > 0) { sx = (Math.random() - 0.5) * shake; sy = (Math.random() - 0.5) * shake; }
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * (offX + sx * scale), dpr * (offY + sy * scale));

  // specks
  const isDark = dark.matches;
  ctx.fillStyle = isDark ? '#fff' : 'rgba(255,255,255,0.6)';
  for (const s of specks) {
    ctx.globalAlpha = isDark ? 0.4 + 0.4 * Math.sin(t * 2 + s.t) : 0.35;
    ctx.fillRect(s.x, s.y, s.s, s.s);
  }
  ctx.globalAlpha = 1;
  // distant clouds
  for (const c of bgClouds) {
    c.x += c.v * dt;
    if (c.x > W + 60) c.x = -60;
    drawCloud(c.x, c.y, 30 * c.s, 1.6, 0.8, isDark ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.35)');
  }
  // world frame (thin) for wide screens
  ctx.strokeStyle = 'rgba(255,255,255,0.15)';
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 0, W, H);
  // ground hills
  ctx.fillStyle = isDark ? '#2a4a3f' : '#7ccf8a';
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let x = 0; x <= W; x += 20) ctx.lineTo(x, H - 18 - Math.sin(x * 0.03 + 1) * 8);
  ctx.lineTo(W, H); ctx.closePath(); ctx.fill();

  if (state && mode !== 'title') {
    // danger glow
    let danger = 0;
    for (const p of state.puffs) if (p.alive && p.vy > 0) danger = Math.max(danger, (p.y - (H - 200)) / 200);
    if (danger > 0) {
      ctx.fillStyle = `rgba(255,70,90,${Math.min(0.35, danger * 0.35)})`;
      ctx.fillRect(0, H - 60, W, 60);
    }
    for (const st of state.stars) if (st.alive) drawStar(st);
    for (const th of state.thorns) if (th.alive) drawThorn(th);
    for (const p of state.puffs) {
      if (p.alive) drawPuff(p, t);
      else if (p.respawn > 0 && !state.over) {
        ctx.globalAlpha = 0.5 + 0.5 * Math.sin(t * 12);
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.moveTo(W / 2 - 8, 6); ctx.lineTo(W / 2 + 8, 6); ctx.lineTo(W / 2, 18); ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
  } else {
    // title idle puff
    drawPuff(titlePuff, t);
    titlePuff.y = H * 0.62 + Math.sin(t * 2) * 12;
    titlePuff.squash = Math.max(0, Math.sin(t * 2) * 0.4);
  }

  // rings
  for (const g of rings) {
    if (g.life <= 0) continue;
    g.life -= dt;
    const k = 1 - g.life / g.max;
    ctx.globalAlpha = Math.max(0, 1 - k);
    ctx.strokeStyle = g.color;
    ctx.lineWidth = 3 * (1 - k) + 1;
    ctx.beginPath(); ctx.arc(g.x, g.y, g.r * (0.3 + 0.7 * k), 0, Math.PI * 2); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // particles
  for (const p of parts) {
    if (p.life <= 0) continue;
    p.life -= dt;
    p.vy += p.g * dt;
    p.vx *= 0.96; p.vy *= 0.96;
    p.x += p.vx * dt; p.y += p.vy * dt;
    ctx.globalAlpha = Math.max(0, p.life / p.max);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // texts
  ctx.textAlign = 'center';
  for (const tx of texts) {
    if (tx.life <= 0) continue;
    tx.life -= dt;
    tx.y -= 40 * dt;
    ctx.globalAlpha = Math.max(0, Math.min(1, tx.life * 2));
    ctx.font = (tx.big ? '800 22px ' : '700 14px ') + FONT;
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(30,30,60,0.55)';
    ctx.strokeText(tx.text, tx.x, tx.y);
    ctx.fillStyle = tx.color;
    ctx.fillText(tx.text, tx.x, tx.y);
  }
  ctx.globalAlpha = 1;
  // keyboard cursor
  if (cursor.show && mode === 'play') {
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.setLineDash([6, 6]);
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cursor.x, cursor.y, GUST_R, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(cursor.x, cursor.y, 6, 0, Math.PI * 2); ctx.stroke();
  }
  // level banner
  if (levelBanner > 0 && state) {
    levelBanner -= dt;
    ctx.globalAlpha = Math.min(1, levelBanner);
    ctx.font = '800 34px ' + FONT;
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(30,30,60,0.5)';
    const msg = 'Level ' + state.level;
    ctx.strokeText(msg, W / 2, H * 0.33);
    ctx.fillStyle = '#fff';
    ctx.fillText(msg, W / 2, H * 0.33);
    const sub = state.level === 3 ? 'watch out for thistles!' : state.level === 2 || state.level === 4 || state.level === 7 ? 'another puff joins!' : 'the air grows heavy';
    ctx.font = '700 16px ' + FONT;
    ctx.lineWidth = 4;
    ctx.strokeText(sub, W / 2, H * 0.33 + 28);
    ctx.fillText(sub, W / 2, H * 0.33 + 28);
    ctx.globalAlpha = 1;
  }
  if (flash > 0) {
    flash -= dt;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = `rgba(255,80,100,${Math.max(0, flash * 0.4)})`;
    ctx.fillRect(0, 0, vw, vh);
  }
  if (shake > 0) shake = Math.max(0, shake - dt * 40);
}

const FONT = getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif';
const titlePuff = { x: W / 2, y: H * 0.62, vx: 0, vy: 0, r: 34, hue: 0, squash: 0 };

// ---------- loop ----------
let last = performance.now();
function frame(now) {
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.1) dt = 0.1;
  const t = now / 1000;
  if (mode === 'play') {
    if (cursor.show) {
      const sp = 380 * dt;
      if (keys.left) cursor.x -= sp;
      if (keys.right) cursor.x += sp;
      if (keys.up) cursor.y -= sp;
      if (keys.down) cursor.y += sp;
      cursor.x = Math.max(0, Math.min(W, cursor.x));
      cursor.y = Math.max(0, Math.min(H, cursor.y));
    }
    // fixed sub-steps for stable physics
    let rem = dt;
    while (rem > 0) {
      const h = Math.min(rem, 1 / 120);
      step(state, h);
      rem -= h;
    }
  }
  if (state && state.events.length) handleEvents();
  if (state) updateHud();
  render(t, mode === 'pause' ? 0 : dt);
  requestAnimationFrame(frame);
}
setMode('title');
requestAnimationFrame(frame);
