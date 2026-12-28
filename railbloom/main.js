// Railbloom — rendering, input and game flow. Rules live in logic.js.
import {
  W, H, SOURCE_Y, GARDEN_Y, MAX_LIVES, GROW_TIME, RAINBOW, EV,
  newGame, step, clearEvents, flip, flipByKey, nearestSwitch, cartPos, multiplier,
} from './logic.js';
import { sfx, unlock, isMuted, setMuted } from './sfx.js';

const $ = (id) => document.getElementById(id);
const canvas = $('board');
const ctx = canvas.getContext('2d');
const stage = $('stage');
const ui = {
  score: $('score'), level: $('level'), lives: $('lives'), best: $('best'),
  title: $('titleScreen'), pause: $('pauseScreen'), over: $('overScreen'),
  banner: $('banner'), final: $('finalScore'), finalInfo: $('finalInfo'), newBest: $('newBest'),
  muteBtn: $('muteBtn'), pauseBtn: $('pauseBtn'),
};

const BEST_KEY = 'railbloom.best';
let best = 0;
try { best = parseInt(localStorage.getItem(BEST_KEY), 10) || 0; } catch (e) { /* ignore */ }

// Cart/garden colours (readable on both themes) and matching shapes for colour-blind play.
const HUES = ['#ff6b6b', '#ffc145', '#4fd1a5', '#5aa9ff', '#b07cff', '#ff7ac6'];
const DARK = ['#a83a3a', '#a87a12', '#1f8a68', '#2a68b0', '#6b3fb5', '#b03c80'];
const SHAPES = ['circle', 'tri', 'square', 'diamond', 'star', 'hex'];
const RAINBOW_HUES = [];
for (let i = 0; i < 24; i++) RAINBOW_HUES.push(`hsl(${i * 15}, 90%, 65%)`);

const dark = window.matchMedia('(prefers-color-scheme: dark)');
let theme;
function readTheme() {
  theme = dark.matches
    ? { rail: '#e8b86a', railDim: 'rgba(232,184,106,0.22)', tie: 'rgba(246,239,224,0.13)', ink: '#f6efe0',
      soil: '#2b2450', soilEdge: 'rgba(246,239,224,0.18)', sw: '#f6efe0', swInk: '#16142e', glow: 'rgba(255,214,140,0.35)',
      star: 'rgba(246,239,224,0.5)' }
    : { rail: '#8a5a1c', railDim: 'rgba(138,90,28,0.22)', tie: 'rgba(43,36,64,0.14)', ink: '#2b2440',
      soil: '#d9c9a5', soilEdge: 'rgba(43,36,64,0.2)', sw: '#2b2440', swInk: '#f6efe0', glow: 'rgba(200,130,40,0.25)',
      star: 'rgba(43,36,64,0.18)' };
}
readTheme();
dark.addEventListener?.('change', readTheme);

// ---- state ----
let g = newGame((Math.random() * 1e9) | 0);
let mode = 'title'; // title | play | pause | over
let scale = 1, ox = 0, oy = 0, dpr = 1;
let shake = 0;
let bannerT = 0;
const flipAnim = new Float32Array(64);
const gardenPulse = new Float32Array(64);
const blooms = new Uint8Array(64);
const tmp = [0, 0];

// Particle pool (no per-frame allocation).
const PMAX = 260;
const parts = [];
for (let i = 0; i < PMAX; i++) parts.push({ on: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, color: '#fff', size: 3 });
function burst(x, y, color, n, speed, size = 4) {
  for (const p of parts) {
    if (n <= 0) break;
    if (p.on) continue;
    const a = Math.random() * Math.PI * 2;
    const s = speed * (0.35 + Math.random() * 0.75);
    p.on = true; p.x = x; p.y = y; p.vx = Math.cos(a) * s; p.vy = Math.sin(a) * s - speed * 0.4;
    p.max = p.life = 0.5 + Math.random() * 0.6; p.color = color; p.size = size * (0.6 + Math.random() * 0.8);
    n--;
  }
}
const POPS = [];
for (let i = 0; i < 16; i++) POPS.push({ on: false, x: 0, y: 0, text: '', life: 0, color: '#fff' });
function popup(x, y, text, color) {
  for (const p of POPS) if (!p.on) { p.on = true; p.x = x; p.y = y; p.text = text; p.life = 1; p.color = color; return; }
}

// Stars in the night sky (fixed positions).
const stars = [];
for (let i = 0; i < 40; i++) stars.push({ x: Math.random() * W, y: Math.random() * H * 0.9, r: Math.random() * 1.6 + 0.4, t: Math.random() * 6 });

// ---- layout ----
function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  const r = stage.getBoundingClientRect();
  canvas.width = Math.max(1, Math.round(r.width * dpr));
  canvas.height = Math.max(1, Math.round(r.height * dpr));
  const pad = 8 * dpr;
  scale = Math.min((canvas.width - pad * 2) / W, (canvas.height - pad * 2) / H);
  ox = (canvas.width - W * scale) / 2;
  oy = (canvas.height - H * scale) / 2;
}
window.addEventListener('resize', resize);
resize();

// ---- HUD ----
function hud() {
  ui.score.textContent = g.score;
  ui.level.textContent = g.level;
  const l = Math.max(0, g.lives);
  ui.lives.textContent = '♥'.repeat(l) + '♡'.repeat(MAX_LIVES - l);
  ui.lives.setAttribute('aria-label', `${l} lives`);
  ui.best.textContent = Math.max(best, g.score);
}
function banner(text) {
  ui.banner.textContent = text;
  ui.banner.classList.remove('show');
  void ui.banner.offsetWidth;
  ui.banner.classList.add('show');
  bannerT = 1.4;
}
function show(el, on) { el.classList.toggle('hidden', !on); }

// ---- flow ----
function start() {
  unlock();
  g = newGame((Math.random() * 1e9) | 0);
  flipAnim.fill(0); gardenPulse.fill(0); blooms.fill(0);
  for (const p of parts) p.on = false;
  for (const p of POPS) p.on = false;
  mode = 'play';
  show(ui.title, false); show(ui.pause, false); show(ui.over, false);
  hud();
  banner('Level 1');
  sfx.level();
  canvas.focus?.();
}
function pause() {
  if (mode !== 'play') return;
  mode = 'pause';
  show(ui.pause, true);
  $('resumeBtn').focus();
}
function resume() {
  if (mode !== 'pause') return;
  unlock();
  mode = 'play';
  show(ui.pause, false);
  last = performance.now();
}
function gameOver() {
  mode = 'over';
  const isBest = g.score > best;
  if (isBest) {
    best = g.score;
    try { localStorage.setItem(BEST_KEY, String(best)); } catch (e) { /* ignore */ }
  }
  ui.final.textContent = g.score;
  ui.finalInfo.textContent = `Level ${g.level} · ${g.delivered} cart${g.delivered === 1 ? '' : 's'} delivered · best streak ${g.bestStreak}`;
  show(ui.newBest, isBest);
  setTimeout(() => { if (mode === 'over') { show(ui.over, true); $('againBtn').focus(); } }, 700);
  hud();
}

// ---- events from logic ----
function handleEvents() {
  for (const e of g.events) {
    switch (e.type) {
      case EV.FLIP: flipAnim[e.a] = 1; sfx.flip(); break;
      case EV.PASS: { const n = g.nodes[e.a]; burst(n.x, n.y, theme.rail, 3, 70, 2.5); sfx.pass(); break; }
      case EV.SPAWN: sfx.spawn(); break;
      case EV.DELIVER: {
        const n = g.nodes[e.a];
        gardenPulse[e.a] = 1;
        if (blooms[e.a] < 9) blooms[e.a]++;
        burst(n.x, n.y - 20, HUES[n.color], 22, 220, 5);
        popup(n.x, n.y - 46, `+${e.b}`, HUES[n.color]);
        sfx.deliver(e.c);
        if (e.c > 0 && e.c % 5 === 0) banner(`Streak ${e.c}! ×${multiplier(e.c)}`);
        hud();
        break;
      }
      case EV.WRONG: {
        const n = g.nodes[e.a];
        shake = 14;
        gardenPulse[e.a] = -1;
        burst(n.x, n.y - 20, '#ff4d4d', 26, 260, 4);
        popup(n.x, n.y - 46, 'wrong garden', '#ff6b6b');
        sfx.wrong();
        if (navigator.vibrate) navigator.vibrate(60);
        hud();
        break;
      }
      case EV.LEVEL:
        blooms.fill(0); gardenPulse.fill(0); flipAnim.fill(0);
        banner(`Level ${e.a}`);
        sfx.level();
        hud();
        break;
      case EV.OVER: sfx.over(); gameOver(); break;
    }
  }
  clearEvents(g);
}

// ---- drawing ----
function shapePath(kind, x, y, r) {
  ctx.beginPath();
  switch (kind) {
    case 'circle': ctx.arc(x, y, r, 0, Math.PI * 2); break;
    case 'square': ctx.rect(x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7); break;
    case 'tri': ctx.moveTo(x, y - r); ctx.lineTo(x + r, y + r * 0.8); ctx.lineTo(x - r, y + r * 0.8); ctx.closePath(); break;
    case 'diamond': ctx.moveTo(x, y - r * 1.1); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r * 1.1); ctx.lineTo(x - r, y); ctx.closePath(); break;
    case 'star':
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const rr = i % 2 ? r * 0.45 : r * 1.05;
        if (i) ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); else ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
      }
      ctx.closePath(); break;
    case 'hex':
      for (let i = 0; i < 6; i++) {
        const a = Math.PI / 6 + (i * Math.PI) / 3;
        if (i) ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); else ctx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
      }
      ctx.closePath(); break;
  }
}

function edgeProgress(n) {
  if (g.phase !== 'grow') return 1;
  const p = g.phaseT / GROW_TIME;
  const v = p * (maxDepth + 1.2) - (n.depth - 1);
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
let maxDepth = 1;

function isActiveEdge(n) {
  const p = g.nodes[n.parent];
  if (p.kind === 'source') return true;
  return (p.state ? p.right : p.left) === n.id;
}

function drawRails(time) {
  const nodes = g.nodes;
  maxDepth = 1;
  for (const n of nodes) if (n.depth > maxDepth) maxDepth = n.depth;
  // ties
  ctx.strokeStyle = theme.tie;
  ctx.lineWidth = 3;
  for (const n of nodes) {
    if (n.parent < 0) continue;
    const p = nodes[n.parent];
    const k = edgeProgress(n);
    if (k <= 0) continue;
    const dx = (n.x - p.x) / n.len, dy = (n.y - p.y) / n.len;
    const L = n.len * k;
    ctx.beginPath();
    for (let s = 14; s < L - 6; s += 16) {
      const cx = p.x + dx * s, cy = p.y + dy * s;
      ctx.moveTo(cx - dy * 9, cy + dx * 9); ctx.lineTo(cx + dy * 9, cy - dx * 9);
    }
    ctx.stroke();
  }
  // dim rails then active route
  for (let pass = 0; pass < 2; pass++) {
    ctx.lineCap = 'round';
    for (const n of nodes) {
      if (n.parent < 0) continue;
      const act = isActiveEdge(n);
      if ((pass === 1) !== act) continue;
      const p = nodes[n.parent];
      const k = edgeProgress(n);
      if (k <= 0) continue;
      const ex = p.x + (n.x - p.x) * k, ey = p.y + (n.y - p.y) * k;
      if (act) {
        ctx.strokeStyle = theme.glow; ctx.lineWidth = 14;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(ex, ey); ctx.stroke();
      }
      ctx.strokeStyle = act ? theme.rail : theme.railDim;
      ctx.lineWidth = act ? 5 : 4;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(ex, ey); ctx.stroke();
    }
  }
  // flowing light along active route
  if (g.phase !== 'grow') {
    ctx.fillStyle = theme.rail;
    for (const n of nodes) {
      if (n.parent < 0 || !isActiveEdge(n)) continue;
      const p = nodes[n.parent];
      const off = (time * 60) % 40;
      for (let s = off; s < n.len; s += 40) {
        const t = s / n.len;
        ctx.globalAlpha = 0.5 * Math.sin(Math.PI * t);
        ctx.beginPath(); ctx.arc(p.x + (n.x - p.x) * t, p.y + (n.y - p.y) * t, 2.2, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }
}

function drawSource(time) {
  const s = g.nodes[0];
  ctx.fillStyle = theme.soil;
  ctx.strokeStyle = theme.rail;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(s.x - 34, s.y + 18); ctx.lineTo(s.x - 34, s.y - 6);
  ctx.arc(s.x, s.y - 6, 34, Math.PI, 0); ctx.lineTo(s.x + 34, s.y + 18);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  // next cart preview
  const soon = g.phase === 'play' ? Math.max(0, 1 - g.spawnT / g.params.interval) : 0;
  const bob = Math.sin(time * 6) * soon * 2;
  drawCart(s.x, s.y - 2 + bob, g.nextColor, 0.75 + soon * 0.2, time, 0.85);
  ctx.fillStyle = theme.ink;
  ctx.globalAlpha = 0.6;
  ctx.font = '600 11px "Trebuchet MS", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('NEXT', s.x, s.y - 46);
  ctx.globalAlpha = 1;
}

function drawCart(x, y, color, k, time, alpha = 1) {
  const r = 15 * k;
  ctx.globalAlpha = alpha;
  const fill = color === RAINBOW ? RAINBOW_HUES[((time * 20) | 0) % 24] : HUES[color];
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath(); ctx.ellipse(x, y + r * 0.9, r * 0.9, r * 0.35, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = fill;
  ctx.strokeStyle = color === RAINBOW ? '#fff' : DARK[color];
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  shapePath(color === RAINBOW ? 'star' : SHAPES[color], x, y, r * 0.45);
  ctx.fill();
  ctx.globalAlpha = 1;
}

function drawGardens(time, dt) {
  for (const n of g.nodes) {
    if (n.kind !== 'garden') continue;
    const k = edgeProgress(n);
    if (k < 1 && g.phase === 'grow') { if (k <= 0) continue; }
    const pulse = gardenPulse[n.id];
    if (pulse > 0) gardenPulse[n.id] = Math.max(0, pulse - dt * 2.5);
    else if (pulse < 0) gardenPulse[n.id] = Math.min(0, pulse + dt * 2);
    const sq = 1 + Math.abs(pulse) * 0.18 * Math.sin(Math.abs(pulse) * 12);
    const w = 76 * sq, h = 50 / sq;
    const x = n.x, y = n.y + 18;
    ctx.save();
    ctx.globalAlpha = k;
    ctx.fillStyle = pulse < 0 ? 'rgba(255,77,77,0.35)' : theme.soil;
    ctx.strokeStyle = HUES[n.color];
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x - w / 2, y - h / 2, w, h, 14) : ctx.rect(x - w / 2, y - h / 2, w, h);
    ctx.fill(); ctx.stroke();
    // furrows
    ctx.strokeStyle = theme.soilEdge; ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = -1; i <= 1; i++) { ctx.moveTo(x - w / 2 + 10, y + i * 11); ctx.lineTo(x + w / 2 - 10, y + i * 11); }
    ctx.stroke();
    // sign
    ctx.fillStyle = HUES[n.color];
    ctx.strokeStyle = DARK[n.color]; ctx.lineWidth = 2;
    shapePath(SHAPES[n.color], x, y + 1, 11);
    ctx.fill(); ctx.stroke();
    // blooms
    const b = blooms[n.id];
    for (let i = 0; i < b; i++) {
      const fx = x - 30 + (i % 5) * 15 + (i >= 5 ? 7 : 0);
      const fy = y - h / 2 - 6 - (i >= 5 ? 12 : 0);
      const sway = Math.sin(time * 2 + i + n.id) * 2;
      ctx.strokeStyle = '#4fa36a'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(fx, fy + 6); ctx.lineTo(fx + sway, fy - 4); ctx.stroke();
      ctx.fillStyle = HUES[n.color];
      ctx.beginPath(); ctx.arc(fx + sway, fy - 6, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff6d0';
      ctx.beginPath(); ctx.arc(fx + sway, fy - 6, 1.6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
}

function drawSwitches(dt) {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const n of g.nodes) {
    if (n.kind !== 'switch') continue;
    const k = edgeProgress(n);
    if (k <= 0) continue;
    const a = flipAnim[n.id];
    if (a > 0) flipAnim[n.id] = Math.max(0, a - dt * 4);
    const s = (1 + a * 0.35) * Math.min(1, k * 1.5);
    const target = g.nodes[n.state ? n.right : n.left];
    const ang = Math.atan2(target.y - n.y, target.x - n.x);
    ctx.save();
    ctx.translate(n.x, n.y);
    ctx.scale(s, s);
    ctx.fillStyle = theme.glow;
    ctx.beginPath(); ctx.arc(0, 0, 30, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = theme.sw;
    ctx.beginPath(); ctx.arc(0, 0, 21, 0, Math.PI * 2); ctx.fill();
    // lever arrow
    ctx.rotate(ang);
    ctx.fillStyle = theme.rail;
    ctx.beginPath();
    ctx.moveTo(19, 0); ctx.lineTo(4, -9); ctx.lineTo(4, -4); ctx.lineTo(-12, -4);
    ctx.lineTo(-12, 4); ctx.lineTo(4, 4); ctx.lineTo(4, 9); ctx.closePath(); ctx.fill();
    ctx.rotate(-ang);
    // key badge
    ctx.fillStyle = theme.swInk;
    ctx.strokeStyle = theme.sw; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(-22, -20, 10, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = theme.sw;
    ctx.font = '700 12px "Trebuchet MS", system-ui, sans-serif';
    ctx.fillText(String(n.key), -22, -19);
    ctx.restore();
  }
  ctx.textBaseline = 'alphabetic';
}

function drawCarts(time) {
  for (const c of g.carts) {
    if (!c.active) continue;
    cartPos(g, c, tmp);
    drawCart(tmp[0], tmp[1], c.color, 1, time);
  }
}

function updateParticles(dt) {
  for (const p of parts) {
    if (!p.on) continue;
    p.life -= dt;
    if (p.life <= 0) { p.on = false; continue; }
    p.vy += 420 * dt;
    p.vx *= 0.985;
    p.x += p.vx * dt; p.y += p.vy * dt;
    ctx.globalAlpha = p.life / p.max;
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center';
  ctx.font = '800 20px "Trebuchet MS", system-ui, sans-serif';
  for (const p of POPS) {
    if (!p.on) continue;
    p.life -= dt * 1.1;
    if (p.life <= 0) { p.on = false; continue; }
    p.y -= 40 * dt;
    ctx.globalAlpha = Math.min(1, p.life * 2);
    ctx.fillStyle = p.color;
    ctx.fillText(p.text, p.x, p.y);
  }
  ctx.globalAlpha = 1;
}

function render(time, dt) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  let sx = 0, sy = 0;
  if (shake > 0) {
    sx = (Math.random() - 0.5) * shake * dpr; sy = (Math.random() - 0.5) * shake * dpr;
    shake = Math.max(0, shake - dt * 50);
  }
  ctx.setTransform(scale, 0, 0, scale, ox + sx, oy + sy);
  // stars
  ctx.fillStyle = theme.star;
  for (const s of stars) {
    ctx.globalAlpha = 0.4 + 0.6 * Math.abs(Math.sin(time * 0.8 + s.t));
    ctx.fillRect(s.x, s.y, s.r, s.r);
  }
  ctx.globalAlpha = 1;
  drawRails(time);
  drawGardens(time, dt);
  drawSource(time);
  drawSwitches(dt);
  drawCarts(time);
  updateParticles(dt);
}

// ---- loop ----
let last = performance.now();
let clock = 0;
function frame(now) {
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.05) dt = 0.05;
  if (dt < 0) dt = 0;
  if (mode === 'play') {
    step(g, dt);
    handleEvents();
  } else if (mode === 'title' && g.phase === 'grow') {
    step(g, dt); clearEvents(g);
  }
  if (mode !== 'pause') clock += dt;
  if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) ui.banner.classList.remove('show'); }
  render(clock, mode === 'pause' ? 0 : dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---- input ----
function toWorld(e) {
  const r = canvas.getBoundingClientRect();
  tmp[0] = ((e.clientX - r.left) * dpr - ox) / scale;
  tmp[1] = ((e.clientY - r.top) * dpr - oy) / scale;
}
canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (mode !== 'play') return;
  unlock();
  toWorld(e);
  // Generous touch radius on small screens.
  const radius = Math.max(56, 26 / (scale / dpr));
  const id = nearestSwitch(g, tmp[0], tmp[1], radius);
  if (id >= 0) flip(g, id);
});

window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k >= '1' && k <= '9' && mode === 'play') { flipByKey(g, +k); e.preventDefault(); return; }
  if (k === 'p' || k === 'escape') { if (mode === 'play') pause(); else if (mode === 'pause') resume(); e.preventDefault(); return; }
  if (k === 'm') { toggleMute(); return; }
  if (k === 'r' && (mode === 'play' || mode === 'pause' || mode === 'over')) { start(); return; }
  if ((k === 'enter' || k === ' ') && (mode === 'title' || mode === 'over') && document.activeElement?.tagName !== 'BUTTON') {
    e.preventDefault(); start();
  }
});

function toggleMute() {
  setMuted(!isMuted());
  ui.muteBtn.setAttribute('aria-pressed', String(isMuted()));
  ui.muteBtn.setAttribute('aria-label', isMuted() ? 'Unmute sound' : 'Mute sound');
  if (!isMuted()) { unlock(); sfx.click(); }
}
ui.muteBtn.setAttribute('aria-pressed', String(isMuted()));
ui.muteBtn.setAttribute('aria-label', isMuted() ? 'Unmute sound' : 'Mute sound');
ui.muteBtn.addEventListener('click', toggleMute);
ui.pauseBtn.addEventListener('click', () => { if (mode === 'play') pause(); else if (mode === 'pause') resume(); });
$('playBtn').addEventListener('click', start);
$('resumeBtn').addEventListener('click', resume);
$('restartBtn').addEventListener('click', start);
$('againBtn').addEventListener('click', start);

document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); else last = performance.now(); });
window.addEventListener('blur', () => pause());

hud();
$('playBtn').focus();
