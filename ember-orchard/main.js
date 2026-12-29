import {
  createGame, step, chooseBoon, EV, ARENA_R, ORB_RADIUS, MAX_ENEMIES, MAX_SHOTS, MAX_SAP,
  MITE, DARTER, BEETLE, CLUSTER,
} from './logic.js';
import { sfx, unlock, isMuted, setMuted } from './audio.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d', { alpha: false });
const BEST_KEY = 'ember-orchard:best';
const HINT_KEY = 'ember-orchard:seen';

// ---------- persistent best ----------
function loadBest() {
  try { return JSON.parse(localStorage.getItem(BEST_KEY)) || { score: 0, time: 0, level: 1 }; }
  catch { return { score: 0, time: 0, level: 1 }; }
}
let best = loadBest();
function saveBest() { try { localStorage.setItem(BEST_KEY, JSON.stringify(best)); } catch { /* ignore */ } }

// ---------- canvas sizing ----------
let W = 0, H = 0, dpr = 1, scale = 1;
function resize() {
  W = window.innerWidth; H = window.innerHeight;
  dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  scale = Math.min(W, H) / 600;
  if (Math.max(W, H) / scale > 1300) scale = Math.max(W, H) / 1300;
}
window.addEventListener('resize', resize);
resize();

// ---------- sprites (made once) ----------
function glowSprite(inner, outer) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, inner); gr.addColorStop(0.35, outer); gr.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  return c;
}
const GLOW_EMBER = glowSprite('rgba(255,236,190,1)', 'rgba(255,128,40,0.45)');
const GLOW_SAP = glowSprite('rgba(240,255,190,1)', 'rgba(160,230,80,0.4)');
const GLOW_FROST = glowSprite('rgba(220,245,255,0.9)', 'rgba(110,190,255,0.3)');
const arenaGrad = ctx.createRadialGradient(0, 0, 40, 0, 0, ARENA_R);
arenaGrad.addColorStop(0, '#1d2a3a'); arenaGrad.addColorStop(0.7, '#152033'); arenaGrad.addColorStop(1, '#0f1728');

// ---------- scenery ----------
const decoRand = (() => { let s = 99; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
const TUFTS = 360;
const tuftX = new Float32Array(TUFTS), tuftY = new Float32Array(TUFTS);
for (let i = 0; i < TUFTS; i++) {
  const r = Math.sqrt(decoRand()) * (ARENA_R - 10), a = decoRand() * 6.283;
  tuftX[i] = Math.cos(a) * r; tuftY[i] = Math.sin(a) * r;
}
const TREES = 64;
const treeX = new Float32Array(TREES), treeY = new Float32Array(TREES), treeR = new Float32Array(TREES);
for (let i = 0; i < TREES; i++) {
  const a = (i / TREES) * 6.283 + decoRand() * 0.05, r = ARENA_R + 34 + decoRand() * 60;
  treeX[i] = Math.cos(a) * r; treeY[i] = Math.sin(a) * r; treeR[i] = 36 + decoRand() * 26;
}

// ---------- particles & rings (pooled) ----------
const MAXP = 700;
const pX = new Float32Array(MAXP), pY = new Float32Array(MAXP), pVX = new Float32Array(MAXP), pVY = new Float32Array(MAXP);
const pLife = new Float32Array(MAXP), pMax = new Float32Array(MAXP), pSize = new Float32Array(MAXP);
const pCol = new Uint8Array(MAXP);
const PCOLS = ['#ffb347', '#ffe9a8', '#bfe9ff', '#7fd3ff', '#c7b8ff', '#d4f57a', '#ff6b4a', '#ffffff'];
let pNext = 0;
function burst(x, y, n, col, speed, size, life) {
  for (let k = 0; k < n; k++) {
    const i = pNext; pNext = (pNext + 1) % MAXP;
    const a = Math.random() * 6.283, s = speed * (0.3 + Math.random() * 0.7);
    pX[i] = x; pY[i] = y; pVX[i] = Math.cos(a) * s; pVY[i] = Math.sin(a) * s;
    pMax[i] = pLife[i] = life * (0.6 + Math.random() * 0.4); pSize[i] = size * (0.6 + Math.random() * 0.6); pCol[i] = col;
  }
}
const MAXR = 10;
const rX = new Float32Array(MAXR), rY = new Float32Array(MAXR), rR = new Float32Array(MAXR), rLife = new Float32Array(MAXR), rCol = new Uint8Array(MAXR);
let rNext = 0;
function ring(x, y, radius, col) {
  const i = rNext; rNext = (rNext + 1) % MAXR;
  rX[i] = x; rY[i] = y; rR[i] = radius; rLife[i] = 1; rCol[i] = col;
}
function updateFx(dt) {
  const drag = Math.pow(0.04, dt);
  for (let i = 0; i < MAXP; i++) {
    if (pLife[i] <= 0) continue;
    pLife[i] -= dt;
    pX[i] += pVX[i] * dt; pY[i] += pVY[i] * dt;
    pVX[i] *= drag; pVY[i] *= drag;
  }
  for (let i = 0; i < MAXR; i++) if (rLife[i] > 0) rLife[i] -= dt * 2.2;
  if (shake > 0) shake = Math.max(0, shake - dt * 30);
}

// ---------- state ----------
let g = createGame(1);
let ui = 'title'; // title | play | paused | choose | dying | over
let camX = 0, camY = 0, shake = 0, hitStop = 0, dyingT = 0, titleT = 0, lastT = performance.now();
let newBest = false;

// ---------- input ----------
const keys = new Set();
const stick = { active: false, id: -1, ox: 0, oy: 0, x: 0, y: 0, dx: 0, dy: 0 };
const STICK_R = 48;
function inputAxis() {
  let x = 0, y = 0;
  if (keys.has('ArrowLeft') || keys.has('KeyA')) x -= 1;
  if (keys.has('ArrowRight') || keys.has('KeyD')) x += 1;
  if (keys.has('ArrowUp') || keys.has('KeyW')) y -= 1;
  if (keys.has('ArrowDown') || keys.has('KeyS')) y += 1;
  if (stick.active) { x += stick.dx; y += stick.dy; }
  inX = x; inY = y;
}
let inX = 0, inY = 0;

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLButtonElement && (e.code === 'Space' || e.code === 'Enter')) return;
  const c = e.code;
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(c)) e.preventDefault();
  keys.add(c);
  if (c === 'KeyM') toggleMute();
  if (ui === 'play' && (c === 'Escape' || c === 'KeyP')) pause();
  else if (ui === 'paused' && (c === 'Escape' || c === 'KeyP' || c === 'Space')) resume();
  else if ((ui === 'paused' || ui === 'over') && c === 'KeyR') start();
  else if ((ui === 'title' || ui === 'over') && (c === 'Enter' || c === 'Space')) start();
  else if (ui === 'choose' && /^Digit[1-3]$/.test(c)) pick(+c.slice(5) - 1);
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

canvas.addEventListener('pointerdown', (e) => {
  unlock();
  if (ui !== 'play' || stick.active) return;
  stick.active = true; stick.id = e.pointerId;
  stick.ox = stick.x = e.clientX; stick.oy = stick.y = e.clientY; stick.dx = stick.dy = 0;
  canvas.setPointerCapture(e.pointerId);
  hideHint();
});
canvas.addEventListener('pointermove', (e) => {
  if (!stick.active || e.pointerId !== stick.id) return;
  let dx = e.clientX - stick.ox, dy = e.clientY - stick.oy;
  const d = Math.hypot(dx, dy);
  if (d > STICK_R) { // let the base trail the finger so direction changes stay quick
    stick.ox += (dx / d) * (d - STICK_R); stick.oy += (dy / d) * (d - STICK_R);
    dx = e.clientX - stick.ox; dy = e.clientY - stick.oy;
  }
  stick.x = e.clientX; stick.y = e.clientY;
  stick.dx = dx / STICK_R; stick.dy = dy / STICK_R;
});
function endStick(e) { if (e.pointerId === stick.id) { stick.active = false; stick.id = -1; stick.dx = stick.dy = 0; } }
canvas.addEventListener('pointerup', endStick);
canvas.addEventListener('pointercancel', endStick);

// ---------- UI ----------
const hud = $('hud'), hearts = $('hearts'), xpFill = $('xpFill'), scoreEl = $('score'), timeEl = $('time'), lvlEl = $('lvl');
const overlays = { title: $('title'), paused: $('pause'), choose: $('choose'), over: $('over') };
const hint = $('hint');
function show(name) {
  for (const k in overlays) overlays[k].hidden = k !== name;
  hud.hidden = name === 'title';
  const panel = overlays[name];
  if (panel) {
    const f = panel.querySelector('[data-autofocus]') || panel.querySelector('button');
    if (f) setTimeout(() => f.focus({ preventScroll: true }), 30);
  }
}
function fmtTime(t) { const s = Math.floor(t); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
let hudScore = -1, hudTime = -1, hudHp = -1, hudMax = -1, hudLvl = -1, hudXp = -1;
function updateHud() {
  const sc = Math.floor(g.score), tm = Math.floor(g.time), p = g.player;
  if (sc !== hudScore) { hudScore = sc; scoreEl.textContent = sc.toLocaleString(); }
  if (tm !== hudTime) { hudTime = tm; timeEl.textContent = fmtTime(tm); }
  if (p.hp !== hudHp || p.maxHp !== hudMax) {
    hudHp = p.hp; hudMax = p.maxHp;
    let s = '';
    for (let i = 0; i < p.maxHp; i++) s += `<span class="${i < p.hp ? 'on' : 'off'}">♥</span>`;
    hearts.innerHTML = s;
    hearts.setAttribute('aria-label', `${p.hp} of ${p.maxHp} hearts`);
  }
  if (g.level !== hudLvl) { hudLvl = g.level; lvlEl.textContent = 'Lv ' + g.level; }
  const xp = Math.round((g.xp / g.xpNeed) * 200) / 2;
  if (xp !== hudXp) { hudXp = xp; xpFill.style.width = xp + '%'; }
}
function renderBest() {
  $('bestTitle').textContent = best.score ? `Best ${best.score.toLocaleString()} · ${fmtTime(best.time)} · Lv ${best.level}` : 'No best yet — light the first ember';
}
renderBest();

function start() {
  unlock();
  g = createGame((Math.random() * 2 ** 31) | 0);
  camX = camY = 0; shake = 0; newBest = false;
  for (let i = 0; i < MAXP; i++) pLife[i] = 0;
  for (let i = 0; i < MAXR; i++) rLife[i] = 0;
  hudScore = hudTime = hudHp = hudMax = hudLvl = hudXp = -1;
  ui = 'play';
  show(null);
  updateHud();
  sfx.click();
  let seen = false;
  try { seen = localStorage.getItem(HINT_KEY) === '1'; } catch { /* ignore */ }
  if (!seen) { hint.hidden = false; setTimeout(hideHint, 6000); }
}
function hideHint() {
  if (hint.hidden) return;
  hint.hidden = true;
  try { localStorage.setItem(HINT_KEY, '1'); } catch { /* ignore */ }
}
function pause() { if (ui !== 'play') return; ui = 'paused'; stick.active = false; show('paused'); }
function resume() { if (ui !== 'paused') return; ui = 'play'; show(null); lastT = performance.now(); }
function quit() { ui = 'title'; renderBest(); show('title'); }
function toggleMute() {
  setMuted(!isMuted());
  const m = isMuted();
  for (const b of document.querySelectorAll('[data-mute]')) {
    b.textContent = b.dataset.mute === 'icon' ? (m ? '🔇' : '🔊') : `Sound: ${m ? 'off' : 'on'}`;
    b.setAttribute('aria-pressed', String(m));
  }
}
toggleMute(); toggleMute(); // sync labels with the stored setting

function openChoose() {
  ui = 'choose';
  stick.active = false;
  const box = $('choices');
  box.innerHTML = '';
  g.choices.forEach((b, i) => {
    const btn = document.createElement('button');
    btn.className = 'boon';
    const lv = g.boonLv[b.id] || 0;
    const pips = Number.isFinite(b.max) ? Array.from({ length: b.max }, (_, k) => `<i class="${k < lv ? 'on' : k === lv ? 'next' : ''}"></i>`).join('') : '';
    btn.innerHTML = `<kbd>${i + 1}</kbd><strong>${b.name}</strong><span>${b.desc}</span><em>${pips}</em>`;
    btn.addEventListener('click', () => pick(i));
    box.appendChild(btn);
  });
  $('chooseLvl').textContent = g.level;
  overlays.choose.classList.add('guard');
  setTimeout(() => overlays.choose.classList.remove('guard'), 350);
  show('choose');
}
function pick(i) {
  if (ui !== 'choose' || overlays.choose.classList.contains('guard')) return;
  if (!chooseBoon(g, i)) return;
  sfx.choose();
  ring(g.player.x, g.player.y, 80, 1);
  burst(g.player.x, g.player.y, 24, 1, 220, 3, 0.6);
  ui = 'play';
  show(null);
  lastT = performance.now();
}
function gameOver() {
  ui = 'over';
  const sc = Math.floor(g.score);
  if (sc > best.score) { best = { score: sc, time: Math.floor(g.time), level: g.level }; saveBest(); newBest = true; }
  $('finalScore').textContent = sc.toLocaleString();
  $('finalStats').textContent = `Survived ${fmtTime(g.time)} · level ${g.level} · ${g.kills} frost foes melted`;
  $('finalBest').textContent = newBest ? 'New best!' : `Best ${best.score.toLocaleString()}`;
  $('finalBest').classList.toggle('new', newBest);
  show('over');
}

$('playBtn').addEventListener('click', start);
$('againBtn').addEventListener('click', start);
$('restartBtn').addEventListener('click', start);
$('resumeBtn').addEventListener('click', resume);
$('quitBtn').addEventListener('click', quit);
$('menuBtn').addEventListener('click', quit);
$('pauseBtn').addEventListener('click', () => (ui === 'play' ? pause() : resume()));
for (const b of document.querySelectorAll('[data-mute]')) b.addEventListener('click', () => { unlock(); toggleMute(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

// ---------- events from the simulation ----------
function handleEvents() {
  for (let i = 0; i < g.evCount; i++) {
    const e = g.events[i];
    switch (e.type) {
      case EV.SHOOT: sfx.shoot(); burst(e.x + Math.cos(e.a) * 16, e.y + Math.sin(e.a) * 16, 2, 0, 90, 2, 0.15); break;
      case EV.HIT: sfx.hit(); burst(e.x, e.y, 4, 2, 140, 2, 0.25); break;
      case EV.KILL: {
        sfx.kill(e.a);
        const big = e.a === BEETLE;
        burst(e.x, e.y, big ? 30 : 14, e.a === CLUSTER ? 4 : 2, big ? 260 : 190, big ? 4 : 3, 0.5);
        burst(e.x, e.y, big ? 10 : 5, 7, 120, 2, 0.3);
        ring(e.x, e.y, big ? 55 : 30, 2);
        shake = Math.max(shake, big ? 7 : 2.5);
        if (big) hitStop = 0.05;
        break;
      }
      case EV.SPLIT: sfx.split(); break;
      case EV.PICK: sfx.pick(); burst(e.x, e.y, 3, 5, 80, 2, 0.25); break;
      case EV.HURT: sfx.hurt(); shake = 14; hitStop = 0.09; burst(e.x, e.y, 26, 6, 260, 3.5, 0.6); ring(e.x, e.y, 110, 0); flashRed = 1; break;
      case EV.NOVA: sfx.nova(); ring(e.x, e.y, e.a, 0); burst(e.x, e.y, 40, 0, e.a * 2.2, 3, 0.5); shake = Math.max(shake, 5); break;
      case EV.LEVEL: sfx.level(); ring(e.x, e.y, 70, 1); burst(e.x, e.y, 30, 1, 200, 3, 0.7); break;
      case EV.OVER: sfx.over(); burst(e.x, e.y, 80, 0, 360, 4, 1.2); burst(e.x, e.y, 40, 1, 200, 3, 1); ring(e.x, e.y, 160, 0); shake = 20; break;
    }
  }
}
let flashRed = 0;

// ---------- rendering ----------
const ENEMY_FILL = ['#bfe9ff', '#7fd3ff', '#8fa8ff', '#c9b8ff'];
const ENEMY_DARK = ['#2c4d7d', '#1d4f7a', '#2a3a86', '#4a3a8a'];
const RING_COL = ['rgba(255,170,80,', 'rgba(255,233,168,', 'rgba(191,233,255,'];
const RING_STR = [];
for (let c = 0; c < 3; c++) { RING_STR.push([]); for (let a = 0; a <= 20; a++) RING_STR[c].push(RING_COL[c] + (a / 20).toFixed(2) + ')'); }

function render(dt) {
  const p = g.player;
  // camera
  let tx = p.x, ty = p.y;
  if (ui === 'title') { titleT += dt; tx = Math.cos(titleT * 0.15) * 90; ty = Math.sin(titleT * 0.15) * 60; }
  const k = Math.min(1, dt * 6);
  camX += (tx - camX) * k; camY += (ty - camY) * k;
  const sx = shake ? (Math.random() - 0.5) * shake : 0, sy = shake ? (Math.random() - 0.5) * shake : 0;
  const s = scale * dpr;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#070a14';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(s, 0, 0, s, canvas.width / 2 - (camX + sx) * s, canvas.height / 2 - (camY + sy) * s);
  const vx0 = camX - W / 2 / scale - 80, vx1 = camX + W / 2 / scale + 80;
  const vy0 = camY - H / 2 / scale - 80, vy1 = camY + H / 2 / scale + 80;
  const now = performance.now() / 1000;

  // ground
  ctx.fillStyle = arenaGrad;
  ctx.beginPath(); ctx.arc(0, 0, ARENA_R, 0, 6.2832); ctx.fill();
  ctx.strokeStyle = 'rgba(140,190,170,0.16)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (let i = 0; i < TUFTS; i++) {
    const x = tuftX[i], y = tuftY[i];
    if (x < vx0 || x > vx1 || y < vy0 || y > vy1) continue;
    ctx.moveTo(x - 4, y - 5); ctx.lineTo(x, y); ctx.lineTo(x + 4, y - 6);
  }
  ctx.stroke();
  // light pool around the player
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 0.16 + 0.03 * Math.sin(now * 7);
  ctx.drawImage(GLOW_EMBER, p.x - 220, p.y - 220, 440, 440);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  // orchard edge
  ctx.strokeStyle = 'rgba(255,170,80,0.18)';
  ctx.lineWidth = 3;
  ctx.setLineDash([10, 14]);
  ctx.beginPath(); ctx.arc(0, 0, ARENA_R, 0, 6.2832); ctx.stroke();
  ctx.setLineDash([]);

  // sap
  for (let i = 0; i < MAX_SAP; i++) {
    const q = g.saps[i];
    if (!q.alive || q.x < vx0 || q.x > vx1 || q.y < vy0 || q.y > vy1) continue;
    const r = 4 + Math.min(4, q.value) + Math.sin(now * 6 + i) * 0.8;
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(GLOW_SAP, q.x - r * 3, q.y - r * 3, r * 6, r * 6);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#e7ff9e';
    ctx.beginPath(); ctx.moveTo(q.x, q.y - r); ctx.lineTo(q.x + r * 0.7, q.y); ctx.lineTo(q.x, q.y + r); ctx.lineTo(q.x - r * 0.7, q.y); ctx.fill();
  }

  // enemies
  ctx.lineWidth = 2.5;
  for (let i = 0; i < MAX_ENEMIES; i++) {
    const e = g.enemies[i];
    if (!e.alive || e.x < vx0 || e.x > vx1 || e.y < vy0 || e.y > vy1) continue;
    const fl = e.flash > 0;
    ctx.fillStyle = fl ? '#ffffff' : ENEMY_FILL[e.type];
    ctx.strokeStyle = ENEMY_DARK[e.type];
    const ang = Math.atan2(p.y - e.y, p.x - e.x);
    const wob = Math.sin(now * 10 + e.phase);
    if (e.type === MITE) {
      const r = e.r * (1 + wob * 0.06);
      ctx.beginPath();
      for (let j = 0; j < 8; j++) {
        const a = e.phase + now * 1.5 + j * 0.785, rr = j % 2 ? r * 0.82 : r * 1.12;
        if (j) ctx.lineTo(e.x + Math.cos(a) * rr, e.y + Math.sin(a) * rr); else ctx.moveTo(e.x + Math.cos(a) * rr, e.y + Math.sin(a) * rr);
      }
      ctx.closePath(); ctx.fill(); ctx.stroke();
    } else if (e.type === DARTER) {
      const a = Math.atan2(e.vy, e.vx), c = Math.cos(a), sn = Math.sin(a), L = e.r * 1.9, Wd = e.r * 0.85;
      ctx.beginPath();
      ctx.moveTo(e.x + c * L, e.y + sn * L);
      ctx.lineTo(e.x - sn * Wd, e.y + c * Wd);
      ctx.lineTo(e.x - c * L * 0.8, e.y - sn * L * 0.8);
      ctx.lineTo(e.x + sn * Wd, e.y - c * Wd);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    } else if (e.type === BEETLE) {
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r, 0, 6.2832); ctx.fill(); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(e.x + Math.cos(ang) * e.r * 0.2, e.y + Math.sin(ang) * e.r * 0.2);
      ctx.lineTo(e.x - Math.cos(ang) * e.r, e.y - Math.sin(ang) * e.r);
      ctx.stroke();
      ctx.fillStyle = fl ? '#ffffff' : ENEMY_DARK[e.type];
      ctx.beginPath(); ctx.arc(e.x + Math.cos(ang) * e.r * 0.8, e.y + Math.sin(ang) * e.r * 0.8, e.r * 0.42, 0, 6.2832); ctx.fill();
      if (e.hp < e.maxHp) {
        ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(e.x - 18, e.y - e.r - 10, 36, 4);
        ctx.fillStyle = '#ffb347'; ctx.fillRect(e.x - 18, e.y - e.r - 10, 36 * Math.max(0, e.hp / e.maxHp), 4);
      }
    } else {
      for (let j = 0; j < 3; j++) {
        const a = e.phase + now * 2 + j * 2.094;
        ctx.beginPath(); ctx.arc(e.x + Math.cos(a) * e.r * 0.45, e.y + Math.sin(a) * e.r * 0.45, e.r * 0.62, 0, 6.2832); ctx.fill(); ctx.stroke();
      }
    }
    if (e.type !== DARTER) { // eyes
      const ex = Math.cos(ang), ey = Math.sin(ang), er = e.type === BEETLE ? e.r * 0.8 : e.r * 0.45;
      ctx.fillStyle = e.type === BEETLE ? '#bfe9ff' : '#13213d';
      const cx = e.x + ex * er, cy = e.y + ey * er;
      ctx.beginPath();
      ctx.arc(cx - ey * 3.5, cy + ex * 3.5, 2, 0, 6.2832);
      ctx.arc(cx + ey * 3.5, cy - ex * 3.5, 2, 0, 6.2832);
      ctx.fill();
    }
  }

  // player: an ember spirit
  if (ui !== 'dying' && ui !== 'over') {
    const blink = p.inv > 0 && Math.floor(now * 16) % 2 === 0;
    const mv = Math.min(1, Math.hypot(p.mx, p.my));
    const squash = 1 + mv * 0.12 + Math.sin(now * 9) * 0.04;
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(GLOW_EMBER, p.x - 46, p.y - 46, 92, 92);
    ctx.globalCompositeOperation = 'source-over';
    if (!blink) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(mv > 0.1 ? Math.atan2(p.my, p.mx) + 1.5708 : 0);
      ctx.scale(1 / squash, squash);
      ctx.fillStyle = '#ff8a3d';
      ctx.beginPath();
      ctx.moveTo(0, -p.r * 2 - Math.sin(now * 14) * 3);
      ctx.quadraticCurveTo(p.r * 1.1, -p.r * 0.6, p.r, 0);
      ctx.arc(0, 0, p.r, 0, Math.PI);
      ctx.quadraticCurveTo(-p.r * 1.1, -p.r * 0.6, 0, -p.r * 2 - Math.sin(now * 14) * 3);
      ctx.fill();
      ctx.fillStyle = '#ffd27a';
      ctx.beginPath(); ctx.arc(0, 1, p.r * 0.68, 0, 6.2832); ctx.fill();
      ctx.fillStyle = '#fff6e0';
      ctx.beginPath(); ctx.arc(0, 2, p.r * 0.34, 0, 6.2832); ctx.fill();
      ctx.restore();
    }
    // lantern moths
    const st = g.stats;
    for (let k2 = 0; k2 < st.orbs; k2++) {
      const a = g.orbAngle + (k2 * 6.283) / st.orbs;
      const ox = p.x + Math.cos(a) * ORB_RADIUS, oy = p.y + Math.sin(a) * ORB_RADIUS;
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(GLOW_EMBER, ox - 18, oy - 18, 36, 36);
      ctx.globalCompositeOperation = 'source-over';
      const flap = 4 + Math.abs(Math.sin(now * 22 + k2)) * 5;
      ctx.fillStyle = '#ffe9a8';
      ctx.beginPath();
      ctx.ellipse(ox - Math.sin(a) * 0, oy, flap, 3.5, a, 0, 6.2832);
      ctx.fill();
      ctx.fillStyle = '#fff6e0';
      ctx.beginPath(); ctx.arc(ox, oy, 2.6, 0, 6.2832); ctx.fill();
    }
  }

  // embers
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < MAX_SHOTS; i++) {
    const q = g.shots[i];
    if (!q.alive) continue;
    ctx.drawImage(GLOW_EMBER, q.x - 13, q.y - 13, 26, 26);
  }
  ctx.fillStyle = '#fff3d0';
  ctx.beginPath();
  for (let i = 0; i < MAX_SHOTS; i++) {
    const q = g.shots[i];
    if (!q.alive) continue;
    ctx.moveTo(q.x + 3.2, q.y); ctx.arc(q.x, q.y, 3.2, 0, 6.2832);
  }
  ctx.fill();

  // particles
  for (let i = 0; i < MAXP; i++) {
    if (pLife[i] <= 0) continue;
    const x = pX[i], y = pY[i];
    if (x < vx0 || x > vx1 || y < vy0 || y > vy1) continue;
    const f = pLife[i] / pMax[i], sz = pSize[i] * (0.4 + f * 0.6);
    ctx.globalAlpha = f;
    ctx.fillStyle = PCOLS[pCol[i]];
    ctx.fillRect(x - sz / 2, y - sz / 2, sz, sz);
  }
  ctx.globalAlpha = 1;
  // shock rings
  ctx.lineWidth = 3;
  for (let i = 0; i < MAXR; i++) {
    if (rLife[i] <= 0) continue;
    const f = rLife[i];
    ctx.strokeStyle = RING_STR[rCol[i]][Math.max(0, Math.min(20, Math.round(f * 20)))];
    ctx.beginPath(); ctx.arc(rX[i], rY[i], rR[i] * (1.1 - f * 0.7), 0, 6.2832); ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';

  // trees at the orchard edge (drawn over things wandering in from outside)
  for (let i = 0; i < TREES; i++) {
    const x = treeX[i], y = treeY[i], r = treeR[i];
    if (x + r < vx0 || x - r > vx1 || y + r < vy0 || y - r > vy1) continue;
    ctx.fillStyle = '#0b1620';
    ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#13262d';
    ctx.beginPath(); ctx.arc(x - r * 0.2, y - r * 0.25, r * 0.7, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#ff9b45';
    for (let j = 0; j < 3; j++) {
      const a = i * 2.4 + j * 2.1;
      ctx.globalAlpha = 0.55 + 0.45 * Math.sin(now * 2 + i + j);
      ctx.beginPath(); ctx.arc(x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55, 3, 0, 6.2832); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // screen space: hurt flash + joystick
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (flashRed > 0) {
    ctx.fillStyle = 'rgba(255,60,40,' + (flashRed * 0.25).toFixed(2) + ')';
    ctx.fillRect(0, 0, W, H);
    flashRed = Math.max(0, flashRed - dt * 3);
  }
  if (stick.active && ui === 'play') {
    ctx.strokeStyle = 'rgba(255,220,170,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(stick.ox, stick.oy, STICK_R, 0, 6.2832); ctx.stroke();
    ctx.fillStyle = 'rgba(255,200,140,0.35)';
    const d = Math.min(1, Math.hypot(stick.dx, stick.dy)), a = Math.atan2(stick.dy, stick.dx);
    ctx.beginPath(); ctx.arc(stick.ox + Math.cos(a) * d * STICK_R, stick.oy + Math.sin(a) * d * STICK_R, 20, 0, 6.2832); ctx.fill();
  }
}

// ---------- main loop ----------
function frame(nowMs) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.033, Math.max(0, (nowMs - lastT) / 1000));
  lastT = nowMs;
  if (ui === 'paused' || ui === 'choose') return; // frozen scene stays on the canvas
  if (ui === 'play') {
    if (hitStop > 0) { hitStop -= dt; }
    else {
      inputAxis();
      step(g, dt, inX, inY);
      handleEvents();
      updateHud();
      if (g.state === 'choose') { updateFx(dt); render(dt); openChoose(); return; }
      if (g.state === 'over') { ui = 'dying'; dyingT = 1.2; }
    }
  } else if (ui === 'dying') {
    dyingT -= dt;
    if (dyingT <= 0) gameOver();
  }
  updateFx(dt);
  render(dt);
}
show('title');
requestAnimationFrame(frame);
