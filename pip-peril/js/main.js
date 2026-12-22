import * as L from './logic.js';
import { sfx, unlock, isMuted, setMuted } from './audio.js';

const $ = (id) => document.getElementById(id);
const canvas = $('arena');
const cx = canvas.getContext('2d');
const stage = $('stage');
const tray = $('tray');
const slotEls = {};
document.querySelectorAll('.slot').forEach((el) => { slotEls[el.dataset.slot] = el; });
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const BEST_KEY = 'pip-peril-best';
let best = { score: 0, floor: 0 };
try { best = { ...best, ...JSON.parse(localStorage.getItem(BEST_KEY) || '{}') }; } catch { /* ignore */ }

let run = null;
let mode = 'title'; // title | play | anim | reward | over
let paused = false;
let selected = -1;
let rewardOpts = [];
let rolledIdx = null; // dice indexes to animate on next render
let guardPreview = 0;

// ---------- timers (game-time, freeze while paused) ----------
const timers = [];
function after(ms, fn) { timers.push({ t: ms, fn }); }
function tickTimers(dtMs) {
  for (let i = 0; i < timers.length; i++) {
    const tm = timers[i];
    tm.t -= dtMs;
    if (tm.t <= 0) { timers.splice(i, 1); i--; tm.fn(); }
  }
}

// ---------- visual state ----------
let W = 300, H = 200, DPR = 1;
const fx = {
  shake: 0, flashRed: 0, flashWhite: 0,
  enemyHit: 0, enemyLunge: 0, enemyDie: 0, enemyIn: 0,
  heroLunge: 0, heroGlow: 0, shieldT: 0,
  shownEnemyHp: 0, shownHp: 0, time: 0,
};

// pooled particles and floating texts (no per-frame allocation)
const P_MAX = 240;
const parts = Array.from({ length: P_MAX }, () => ({ on: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, r: 2, c: '#fff' }));
function burst(x, y, n, color, speed = 220, size = 3) {
  if (reduceMotion) n = Math.ceil(n / 3);
  for (let k = 0, i = 0; i < P_MAX && k < n; i++) {
    const p = parts[i];
    if (p.on) continue;
    const a = Math.random() * Math.PI * 2;
    const s = speed * (0.3 + Math.random() * 0.7);
    p.on = true; p.x = x; p.y = y; p.vx = Math.cos(a) * s; p.vy = Math.sin(a) * s - speed * 0.3;
    p.life = p.max = 0.5 + Math.random() * 0.5; p.r = size * (0.5 + Math.random()); p.c = color;
    k++;
  }
}
const T_MAX = 16;
const texts = Array.from({ length: T_MAX }, () => ({ on: false, x: 0, y: 0, s: '', c: '#fff', life: 0, size: 20 }));
function floatText(x, y, s, c, size = 22) {
  let t = texts.find((q) => !q.on) || texts[0];
  t.on = true; t.x = x; t.y = y; t.s = s; t.c = c; t.life = 1.1; t.size = size;
}

function css(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
let C = {};
function readColors() {
  C = { strike: css('--strike'), guard: css('--guard'), mend: css('--mend'), gold: css('--gold'), ink: css('--ink'), muted: css('--muted'), panel: css('--panel'), panel2: css('--panel2'), line: css('--line') };
}
readColors();
matchMedia('(prefers-color-scheme: light)').addEventListener('change', readColors);

function resize() {
  const r = stage.getBoundingClientRect();
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = Math.max(1, r.width); H = Math.max(1, r.height);
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  cx.setTransform(DPR, 0, 0, DPR, 0, 0);
}
new ResizeObserver(resize).observe(stage);
resize();

// layout helpers
const enemyPos = () => ({ x: W * 0.66, y: H * 0.52, r: Math.min(W * 0.17, H * 0.27) });
const heroPos = () => ({ x: W * 0.2, y: H * 0.62, r: Math.min(W * 0.09, H * 0.16) });

// ---------- drawing ----------
function drawBackground(t) {
  const g = cx.createLinearGradient(0, 0, 0, H);
  const dark = !matchMedia('(prefers-color-scheme: light)').matches;
  g.addColorStop(0, dark ? '#221827' : '#efe2cf');
  g.addColorStop(1, dark ? '#140e18' : '#e2d1ba');
  cx.fillStyle = g;
  cx.fillRect(0, 0, W, H);
  // flagstones
  cx.strokeStyle = dark ? '#ffffff0d' : '#5a3d2a14';
  cx.lineWidth = 1;
  const fy = H * 0.72;
  cx.beginPath();
  for (let i = 0; i < 4; i++) { const y = fy + i * (H - fy) / 3.2; cx.moveTo(0, y); cx.lineTo(W, y); }
  for (let i = -6; i <= 6; i++) { cx.moveTo(W / 2 + i * W * 0.06, fy); cx.lineTo(W / 2 + i * W * 0.16, H); }
  cx.stroke();
  // torch glows
  for (let i = 0; i < 2; i++) {
    const x = i ? W * 0.92 : W * 0.08;
    const fl = 0.85 + Math.sin(t * 9 + i * 3) * 0.08 + Math.sin(t * 23 + i) * 0.05;
    const rg = cx.createRadialGradient(x, H * 0.22, 2, x, H * 0.22, H * 0.5 * fl);
    rg.addColorStop(0, dark ? '#ffb45a55' : '#ffb45a44');
    rg.addColorStop(1, '#ffb45a00');
    cx.fillStyle = rg;
    cx.fillRect(x - H * 0.5, 0, H, H);
    cx.fillStyle = '#ffcf7a';
    cx.beginPath(); cx.ellipse(x, H * 0.22 - 4 * fl, 4, 8 * fl, 0, 0, Math.PI * 2); cx.fill();
  }
}

function drawBar(x, y, w, h, frac, color, label) {
  cx.fillStyle = '#00000055';
  roundRect(x, y, w, h, h / 2); cx.fill();
  cx.fillStyle = color;
  roundRect(x, y, Math.max(h, w * Math.max(0, Math.min(1, frac))), h, h / 2);
  if (frac > 0) cx.fill();
  cx.fillStyle = '#fff';
  cx.font = `800 ${Math.round(h * 0.75)}px system-ui, sans-serif`;
  cx.textAlign = 'center'; cx.textBaseline = 'middle';
  cx.fillText(label, x + w / 2, y + h / 2 + 1);
}
function roundRect(x, y, w, h, r) {
  cx.beginPath();
  cx.moveTo(x + r, y); cx.arcTo(x + w, y, x + w, y + h, r); cx.arcTo(x + w, y + h, x, y + h, r);
  cx.arcTo(x, y + h, x, y, r); cx.arcTo(x, y, x + w, y, r); cx.closePath();
}

function drawEnemy(t) {
  const e = run.enemy;
  const p = enemyPos();
  const appear = Math.min(1, fx.enemyIn);
  const die = fx.enemyDie;
  const scale = appear * (1 - die);
  if (scale <= 0.01) return;
  const bob = Math.sin(t * 2.4) * p.r * 0.05;
  const squash = 1 + Math.sin(t * 4.8) * 0.03 + fx.enemyHit * 0.18;
  const x = p.x - fx.enemyLunge * W * 0.22 + (fx.enemyHit > 0 ? (Math.random() - 0.5) * 8 * fx.enemyHit : 0);
  const y = p.y + bob;
  const r = p.r * scale;
  // shadow
  cx.fillStyle = '#0005';
  cx.beginPath(); cx.ellipse(x, p.y + p.r * 0.95, r * 0.9, r * 0.18, 0, 0, Math.PI * 2); cx.fill();
  cx.save();
  cx.translate(x, y);
  cx.scale(squash, 2 - squash);
  const hue = e.hue;
  // horns
  cx.fillStyle = `hsl(${hue} 30% 82%)`;
  for (let i = 0; i < e.horns; i++) {
    const a = -Math.PI / 2 + (i - (e.horns - 1) / 2) * 0.6;
    const hx = Math.cos(a) * r * 0.85, hy = Math.sin(a) * r * 0.85;
    cx.beginPath();
    cx.moveTo(hx + Math.cos(a + 1.4) * r * 0.16, hy + Math.sin(a + 1.4) * r * 0.16);
    cx.lineTo(hx + Math.cos(a) * r * 0.5, hy + Math.sin(a) * r * 0.5);
    cx.lineTo(hx + Math.cos(a - 1.4) * r * 0.16, hy + Math.sin(a - 1.4) * r * 0.16);
    cx.fill();
  }
  // wobbly body
  const g = cx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r * 1.1);
  g.addColorStop(0, `hsl(${hue} 70% 68%)`);
  g.addColorStop(1, `hsl(${hue} 55% 34%)`);
  cx.fillStyle = g;
  cx.beginPath();
  const N = 28;
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    const w = 1 + Math.sin(a * 3 + t * 3) * 0.04 + Math.sin(a * 5 - t * 2) * 0.03;
    const px = Math.cos(a) * r * w, py = Math.sin(a) * r * w * (a > 0 && a < Math.PI ? 0.92 : 1);
    if (i) cx.lineTo(px, py); else cx.moveTo(px, py);
  }
  cx.fill();
  // armor ring
  if (e.armor > 0) {
    cx.strokeStyle = C.guard; cx.lineWidth = 4; cx.setLineDash([10, 6]);
    cx.lineDashOffset = -t * 20;
    cx.beginPath(); cx.arc(0, 0, r * 1.15, 0, Math.PI * 2); cx.stroke();
    cx.setLineDash([]);
  }
  // eyes
  const blink = (Math.sin(t * 1.3 + hue) > 0.97) ? 0.15 : 1;
  for (let i = 0; i < e.eyes; i++) {
    const ex = (i - (e.eyes - 1) / 2) * r * 0.36;
    const ey = -r * 0.12 + (e.eyes > 2 && i % 2 ? -r * 0.14 : 0);
    cx.fillStyle = '#fff';
    cx.beginPath(); cx.ellipse(ex, ey, r * 0.13, r * 0.15 * blink, 0, 0, Math.PI * 2); cx.fill();
    cx.fillStyle = '#1b1420';
    cx.beginPath(); cx.arc(ex - r * 0.04, ey + r * 0.02, r * 0.06 * blink, 0, Math.PI * 2); cx.fill();
  }
  // mouth
  cx.strokeStyle = '#1b1420'; cx.lineWidth = Math.max(2, r * 0.05); cx.lineCap = 'round';
  cx.beginPath();
  const angry = e.intent && (e.intent.kind === 'heavy' || e.intent.kind === 'attack');
  cx.arc(0, r * (angry ? 0.5 : 0.25), r * 0.22, angry ? Math.PI * 1.15 : Math.PI * 0.15, angry ? Math.PI * 1.85 : Math.PI * 0.85);
  cx.stroke();
  if (fx.enemyHit > 0) {
    cx.globalAlpha = fx.enemyHit * 0.8;
    cx.fillStyle = '#fff';
    cx.beginPath(); cx.arc(0, 0, r, 0, Math.PI * 2); cx.fill();
    cx.globalAlpha = 1;
  }
  cx.restore();

  // HUD over enemy
  const bw = Math.min(W * 0.36, 220);
  const by = Math.max(8, p.y - p.r - 56);
  cx.fillStyle = C.ink; cx.font = `800 ${Math.max(12, Math.min(16, W / 30))}px system-ui, sans-serif`;
  cx.textAlign = 'center'; cx.textBaseline = 'alphabetic';
  cx.fillText(e.name, p.x, by - 6);
  drawBar(p.x - bw / 2, by, bw, 16, fx.shownEnemyHp / e.maxHp, C.strike, `${Math.max(0, Math.round(fx.shownEnemyHp))} / ${e.maxHp}${e.armor ? `  ⛨${e.armor}` : ''}`);
  // intent bubble
  if (e.intent && mode !== 'reward' && e.hp > 0) {
    const s = intentLabel(e.intent);
    cx.font = `800 ${Math.max(13, Math.min(17, W / 26))}px system-ui, sans-serif`;
    const tw = cx.measureText(s).width + 20;
    const iy = by + 22;
    const pulse = 1 + Math.sin(t * 5) * 0.04;
    cx.save(); cx.translate(p.x, iy + 14); cx.scale(pulse, pulse);
    cx.fillStyle = intentColor(e.intent.kind);
    roundRect(-tw / 2, -13, tw, 26, 13); cx.fill();
    cx.fillStyle = '#fff'; cx.textBaseline = 'middle';
    cx.fillText(s, 0, 1);
    cx.restore();
  }
}
function intentLabel(it) {
  switch (it.kind) {
    case 'heavy': return `💥 Smash ${it.value}`;
    case 'fortify': return `⛨ Armor +${it.value} · ⚔ ${it.hit}`;
    case 'drain': return `🩸 Drain ${it.value}`;
    default: return `⚔ Attack ${it.value}`;
  }
}
function intentText(it) {
  switch (it.kind) {
    case 'heavy': return `will smash for ${it.value}`;
    case 'fortify': return `will gain ${it.value} armor and hit for ${it.hit}`;
    case 'drain': return `will drain ${it.value} health`;
    default: return `will attack for ${it.value}`;
  }
}
function intentColor(k) { return k === 'heavy' ? '#b8323f' : k === 'fortify' ? '#3b6fae' : k === 'drain' ? '#7b3fa8' : '#c0573a'; }

function drawHero(t) {
  const h = heroPos();
  const x = h.x + fx.heroLunge * W * 0.25;
  const y = h.y + Math.sin(t * 2) * 2;
  const r = h.r;
  // lantern glow
  const gl = cx.createRadialGradient(x + r * 0.9, y, 1, x + r * 0.9, y, r * (3 + fx.heroGlow * 2));
  gl.addColorStop(0, `rgba(255,200,110,${0.35 + fx.heroGlow * 0.4})`);
  gl.addColorStop(1, 'rgba(255,200,110,0)');
  cx.fillStyle = gl; cx.fillRect(x - r * 4, y - r * 4, r * 8, r * 8);
  cx.fillStyle = '#0005';
  cx.beginPath(); cx.ellipse(x, h.y + r * 1.3, r * 0.9, r * 0.2, 0, 0, Math.PI * 2); cx.fill();
  // cloak body
  cx.fillStyle = '#5a3b6b';
  cx.beginPath();
  cx.moveTo(x - r * 0.8, y + r * 1.3); cx.quadraticCurveTo(x, y - r * 1.7, x + r * 0.8, y + r * 1.3); cx.closePath(); cx.fill();
  // hood face
  cx.fillStyle = '#2a1d2f';
  cx.beginPath(); cx.arc(x + r * 0.1, y - r * 0.35, r * 0.42, 0, Math.PI * 2); cx.fill();
  cx.fillStyle = '#ffd98a';
  cx.beginPath(); cx.arc(x + r * 0.22, y - r * 0.38, r * 0.07, 0, Math.PI * 2); cx.arc(x + r * 0.42, y - r * 0.38, r * 0.07, 0, Math.PI * 2); cx.fill();
  // lantern
  cx.strokeStyle = '#2a1d2f'; cx.lineWidth = 2;
  cx.beginPath(); cx.moveTo(x + r * 0.6, y + r * 0.1); cx.lineTo(x + r * 0.9, y - r * 0.1); cx.stroke();
  cx.fillStyle = '#ffcf6a';
  roundRect(x + r * 0.75, y - r * 0.05, r * 0.32, r * 0.42, 3); cx.fill();
  // shield shimmer when guarding
  const pv = mode === 'play' ? guardPreview : 0;
  if (pv > 0 || fx.shieldT > 0) {
    cx.strokeStyle = C.guard; cx.lineWidth = 3 + fx.shieldT * 4;
    cx.globalAlpha = 0.5 + fx.shieldT * 0.5;
    cx.beginPath(); cx.arc(x + r * 0.2, y, r * 1.45, -1.1, 1.1); cx.stroke();
    cx.globalAlpha = 1;
  }
  const bw = Math.min(W * 0.32, 190);
  const by = Math.min(H - 24, h.y + r * 1.55);
  drawBar(h.x - bw / 2 + 8, by, bw, 16, fx.shownHp / run.maxHp, '#3fa865', `♥ ${Math.round(fx.shownHp)} / ${run.maxHp}`);
}

function drawFx(dt) {
  for (let i = 0; i < P_MAX; i++) {
    const p = parts[i];
    if (!p.on) continue;
    p.life -= dt;
    if (p.life <= 0) { p.on = false; continue; }
    p.vy += 500 * dt; p.vx *= 0.98;
    p.x += p.vx * dt; p.y += p.vy * dt;
    cx.globalAlpha = p.life / p.max;
    cx.fillStyle = p.c;
    cx.beginPath(); cx.arc(p.x, p.y, p.r, 0, Math.PI * 2); cx.fill();
  }
  cx.globalAlpha = 1;
  cx.textAlign = 'center'; cx.textBaseline = 'middle';
  for (let i = 0; i < T_MAX; i++) {
    const t = texts[i];
    if (!t.on) continue;
    t.life -= dt;
    if (t.life <= 0) { t.on = false; continue; }
    t.y -= 40 * dt;
    const pop = t.life > 0.95 ? 1 + (t.life - 0.95) * 6 : 1;
    cx.globalAlpha = Math.min(1, t.life * 2);
    cx.font = `900 ${Math.round(t.size * pop)}px system-ui, sans-serif`;
    cx.lineWidth = 4; cx.strokeStyle = '#000a';
    cx.strokeText(t.s, t.x, t.y);
    cx.fillStyle = t.c; cx.fillText(t.s, t.x, t.y);
  }
  cx.globalAlpha = 1;
}

let last = 0;
let rafId = 0;
function frame(now) {
  rafId = requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - (last || now)) / 1000);
  last = now;
  if (!paused) {
    fx.time += dt;
    tickTimers(dt * 1000);
    const k = (v, rate) => Math.max(0, v - dt * rate);
    fx.shake = k(fx.shake, 30); fx.flashRed = k(fx.flashRed, 2.5); fx.flashWhite = k(fx.flashWhite, 3);
    fx.enemyHit = k(fx.enemyHit, 4); fx.enemyLunge = k(fx.enemyLunge, 4); fx.heroLunge = k(fx.heroLunge, 4);
    fx.heroGlow = k(fx.heroGlow, 1.5); fx.shieldT = k(fx.shieldT, 2.5);
    if (fx.enemyIn < 1) fx.enemyIn = Math.min(1, fx.enemyIn + dt * 3);
    if (run) {
      fx.shownEnemyHp += (run.enemy.hp - fx.shownEnemyHp) * Math.min(1, dt * 8);
      fx.shownHp += (run.hp - fx.shownHp) * Math.min(1, dt * 8);
      if (mode === 'reward' || (mode === 'anim' && run.enemy.hp <= 0)) fx.enemyDie = Math.min(1, fx.enemyDie + dt * 2.5);
    }
  }
  const t = fx.time;
  cx.save();
  if (fx.shake > 0 && !reduceMotion) cx.translate((Math.random() - 0.5) * fx.shake, (Math.random() - 0.5) * fx.shake);
  drawBackground(t);
  if (run) { drawHero(t); drawEnemy(t); }
  else drawTitleArt(t);
  drawFx(paused ? 0 : dt);
  cx.restore();
  if (fx.flashRed > 0) { cx.fillStyle = `rgba(220,40,60,${fx.flashRed * 0.35})`; cx.fillRect(0, 0, W, H); }
  if (fx.flashWhite > 0) { cx.fillStyle = `rgba(255,240,200,${fx.flashWhite * 0.3})`; cx.fillRect(0, 0, W, H); }
}

const titleDice = [3, 5, 6];
function drawTitleArt(t) {
  for (let i = 0; i < 3; i++) {
    const s = Math.min(W, H) * 0.14;
    const x = W * (0.3 + i * 0.2), y = H * 0.82 + Math.sin(t * 2 + i) * 6;
    cx.save(); cx.translate(x, y); cx.rotate(Math.sin(t + i * 2) * 0.25);
    cx.fillStyle = '#f6ead2'; roundRect(-s / 2, -s / 2, s, s, s * 0.22); cx.fill();
    cx.fillStyle = '#2a1d2f';
    pipXY(titleDice[i], (px, py) => { cx.beginPath(); cx.arc(px * s * 0.28, py * s * 0.28, s * 0.08, 0, Math.PI * 2); cx.fill(); });
    cx.restore();
  }
}
const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
function pipXY(v, fn) { for (const i of PIPS[v]) fn((i % 3) - 1, Math.floor(i / 3) - 1); }

// ---------- DOM dice ----------
function makeDie(i, d, animate) {
  const b = document.createElement('button');
  b.className = 'die' + (i === selected ? ' sel' : '') + (animate ? ' roll' : '');
  b.dataset.i = i; b.dataset.v = d.value;
  b.setAttribute('aria-label', `Die ${i + 1}: ${d.value}${d.slot ? `, in ${d.slot}` : ''}`);
  b.setAttribute('aria-pressed', i === selected ? 'true' : 'false');
  const on = PIPS[d.value];
  for (let k = 0; k < 9; k++) {
    const pip = document.createElement('i');
    if (on.includes(k)) pip.className = 'on';
    b.appendChild(pip);
  }
  const key = document.createElement('span');
  key.className = 'key'; key.textContent = i + 1;
  b.appendChild(key);
  return b;
}

function render() {
  if (!run) return;
  $('floor').textContent = run.floor;
  $('score').textContent = run.score;
  $('best').textContent = Math.max(best.score, run.score);
  tray.textContent = '';
  tray.dataset.state = 'run';
  for (const k of L.SLOTS) slotEls[k].querySelector('.sdice').textContent = '';
  run.dice.forEach((d, i) => {
    const el = makeDie(i, d, rolledIdx && rolledIdx.includes(i));
    if (d.slot) slotEls[d.slot].querySelector('.sdice').appendChild(el);
    else tray.appendChild(el);
  });
  rolledIdx = null;
  const pv = L.preview(run);
  guardPreview = pv.guard.total;
  for (const k of L.SLOTS) {
    const el = slotEls[k];
    el.querySelector('.sval').textContent = pv[k].total ? (k === 'mend' ? '+' : '') + pv[k].total : '0';
    el.classList.toggle('match', pv[k].match);
    el.classList.toggle('ready', selected >= 0);
  }
  const playing = mode === 'play' && !paused;
  $('rerolls').textContent = run.rerollsLeft;
  $('reroll-btn').disabled = !playing || run.rerollsLeft <= 0 || !run.dice.some((d) => !d.slot);
  $('end-btn').disabled = !playing;
  const free = run.dice.filter((d) => !d.slot).length;
  let hint;
  if (mode !== 'play') hint = '…';
  else if (selected >= 0) hint = 'Now tap a slot (A / S / D).';
  else if (free === run.dice.length) hint = run.turn === 1 && run.floor === 1 ? 'Tap a die, then a slot. Matching dice double!' : 'Tap a die, then a slot.';
  else if (free > 0) hint = `${free} ${free > 1 ? 'dice' : 'die'} unused — they'll be wasted.`;
  else hint = 'Ready — end your turn.';
  $('hint').textContent = hint;
}

function announce(s) { $('sr-status').textContent = s; }

// ---------- actions ----------
function selectDie(i) {
  if (mode !== 'play' || paused || !run.dice[i]) return;
  unlock();
  const d = run.dice[i];
  if (d.slot) { L.assign(run, i, null); selected = i; sfx.select(); }
  else if (selected === i) selected = -1;
  else { selected = i; sfx.select(); }
  render();
  focusDie(i);
}
function placeIn(slot) {
  if (mode !== 'play' || paused) return;
  unlock();
  let i = selected;
  if (i < 0) i = run.dice.findIndex((d) => !d.slot);
  if (i < 0) return;
  const before = L.preview(run)[slot].match;
  L.assign(run, i, slot);
  selected = -1;
  const after = L.preview(run)[slot].match;
  sfx.place(slot);
  if (after && !before) {
    sfx.match();
    floatText(W * 0.5, H * 0.3, 'MATCH ×2', C.gold, 24);
    burst(W * 0.5, H * 0.3, 14, C.gold, 160, 3);
    fx.heroGlow = 1;
  }
  render();
  const el = slotEls[slot].querySelector(`.die[data-i="${i}"]`);
  if (el) el.classList.add('pop');
}
function focusDie(i) {
  const el = document.querySelector(`.die[data-i="${i}"]`);
  if (el && document.activeElement && document.activeElement.classList.contains('die')) el.focus();
}
function doReroll() {
  if (mode !== 'play' || paused) return;
  unlock();
  const idx = L.reroll(run);
  if (!idx.length) return;
  selected = -1;
  rolledIdx = idx;
  sfx.roll(idx.length);
  render();
}

function endTurn() {
  if (mode !== 'play' || paused) return;
  unlock();
  mode = 'anim';
  selected = -1;
  render();
  const events = L.resolveTurn(run);
  let delay = 120;
  const e = enemyPos(), h = heroPos();
  for (const ev of events) {
    after(delay, () => playEvent(ev, e, h));
    delay += ev.type === 'intent' ? 0 : ev.type === 'victory' ? 900 : 520;
  }
  const lastEv = events[events.length - 1];
  after(delay + 60, () => {
    if (lastEv.type === 'victory') openReward();
    else if (lastEv.type === 'defeat') gameOver();
    else {
      L.startTurn(run);
      rolledIdx = run.dice.map((_, i) => i);
      sfx.roll(run.dice.length);
      mode = 'play';
      announce(`Turn ${run.turn}. ${run.enemy.name} ${intentText(run.enemy.intent)}. You rolled ${run.dice.map((d) => d.value).join(', ')}.`);
      render();
    }
  });
}

function playEvent(ev, e, h) {
  switch (ev.type) {
    case 'mend':
      if (ev.amount > 0) { sfx.heal(); floatText(h.x, h.y - h.r * 1.6, `+${ev.amount}`, C.mend); burst(h.x, h.y, 18, C.mend, 140, 3); fx.heroGlow = 1; }
      break;
    case 'strike':
      fx.heroLunge = 1;
      if (ev.soaked) { floatText(e.x + e.r * 0.8, e.y - e.r * 0.4, `⛨${ev.soaked}`, C.guard, 18); sfx.block(); }
      if (ev.dmg > 0) {
        sfx.hit(ev.dmg >= 15);
        fx.enemyHit = 1; fx.shake = Math.min(26, 6 + ev.dmg * 0.8);
        if (ev.match) fx.flashWhite = 1;
        floatText(e.x, e.y - e.r * 0.3, `-${ev.dmg}`, C.strike, ev.dmg >= 15 ? 34 : 26);
        burst(e.x, e.y, Math.min(40, 8 + ev.dmg * 2), `hsl(${run.enemy.hue} 70% 60%)`, 260, 4);
      }
      break;
    case 'thorns':
      sfx.hit(false); fx.enemyHit = 0.7;
      floatText(e.x, e.y - e.r * 0.6, `🌿-${ev.dmg}`, C.mend, 20);
      break;
    case 'victory':
      sfx.win(); fx.flashWhite = 1; fx.shake = 14;
      burst(e.x, e.y, 70, `hsl(${run.enemy.hue} 80% 65%)`, 380, 5);
      burst(e.x, e.y, 30, C.gold, 300, 3);
      floatText(e.x, e.y - e.r, `+${ev.bonus}`, C.gold, 28);
      render();
      break;
    case 'attack': case 'heavy': case 'drain': case 'fortify':
      fx.enemyLunge = ev.type === 'fortify' ? 0.4 : 1;
      if (ev.type === 'fortify') { sfx.armor(); floatText(e.x, e.y - e.r * 1.1, `⛨+${ev.armor}`, C.guard, 22); }
      after(140, () => {
        if (ev.blocked > 0) { sfx.block(); fx.shieldT = 1; floatText(h.x + h.r, h.y - h.r * 1.2, `⛨${ev.blocked}`, C.guard, 20); burst(h.x + h.r * 1.4, h.y, 12, C.guard, 180, 3); }
        if (ev.dmg > 0) {
          sfx.hurt(); fx.flashRed = 1; fx.shake = Math.min(28, 8 + ev.dmg);
          floatText(h.x, h.y - h.r * 0.5, `-${ev.dmg}`, '#ff5d6c', 28);
          burst(h.x, h.y, 10 + ev.dmg, '#ff5d6c', 220, 3);
          if (navigator.vibrate && !reduceMotion) navigator.vibrate(Math.min(80, 20 + ev.dmg * 4));
        }
        if (ev.type === 'drain' && ev.healed > 0) floatText(e.x, e.y - e.r, `+${ev.healed}`, '#c58cff', 20);
        render();
      });
      break;
    case 'defeat':
      sfx.lose();
      break;
    default: break;
  }
  render();
}

function openReward() {
  mode = 'reward';
  rewardOpts = L.rewardChoices(run);
  $('reward-title').textContent = L.isBossFloor(run.floor) ? `${run.enemy.name} falls!` : `${run.enemy.name} defeated!`;
  const box = $('cards');
  box.textContent = '';
  rewardOpts.forEach((r, i) => {
    const b = document.createElement('button');
    b.className = 'card';
    b.innerHTML = `<kbd>${i + 1}</kbd><b></b><span></span>`;
    b.querySelector('b').textContent = r.title;
    b.querySelector('span').textContent = r.text;
    b.addEventListener('click', () => takeReward(i));
    box.appendChild(b);
  });
  saveBest();
  $('reward-screen').classList.remove('hidden');
  box.firstChild && box.firstChild.focus();
  announce(`Victory. Choose a reward: ${rewardOpts.map((r) => r.title).join(', ')}.`);
  render();
}
function takeReward(i) {
  if (mode !== 'reward' || paused || !rewardOpts[i]) return;
  sfx.click();
  L.applyReward(run, rewardOpts[i].id);
  $('reward-screen').classList.add('hidden');
  L.nextFloor(run);
  fx.enemyDie = 0; fx.enemyIn = 0;
  fx.shownEnemyHp = run.enemy.hp;
  rolledIdx = run.dice.map((_, k) => k);
  sfx.roll(run.dice.length);
  mode = 'play';
  announce(`Floor ${run.floor}: ${run.enemy.name}, ${run.enemy.hp} health, ${intentText(run.enemy.intent)}.`);
  render();
  const first = tray.querySelector('.die');
  if (first) first.focus();
}

function saveBest() {
  let changed = false;
  if (run.score > best.score) { best.score = run.score; changed = true; }
  if (run.floor > best.floor) { best.floor = run.floor; changed = true; }
  if (changed) try { localStorage.setItem(BEST_KEY, JSON.stringify(best)); } catch { /* ignore */ }
  return changed;
}

function gameOver() {
  mode = 'over';
  const prevBest = best.score;
  saveBest();
  $('final-floor').textContent = run.floor;
  $('final-score').textContent = run.score;
  $('final-note').textContent = run.score > prevBest ? '★ New best score!' : `Best: ${best.score} · deepest floor ${best.floor}`;
  $('over-screen').classList.remove('hidden');
  $('again-btn').focus();
  announce(`Defeated on floor ${run.floor} with ${run.score} points.`);
  render();
}

function startRun() {
  unlock();
  timers.length = 0;
  for (const p of parts) p.on = false;
  for (const t of texts) t.on = false;
  run = L.newRun((Date.now() ^ (Math.random() * 1e9)) >>> 0);
  fx.shownHp = run.hp; fx.shownEnemyHp = run.enemy.hp; fx.enemyDie = 0; fx.enemyIn = 0;
  selected = -1; paused = false; mode = 'play';
  for (const id of ['title-screen', 'pause-screen', 'over-screen', 'reward-screen']) $(id).classList.add('hidden');
  rolledIdx = run.dice.map((_, i) => i);
  sfx.roll(3);
  announce(`Floor 1: ${run.enemy.name}, ${intentText(run.enemy.intent)}. You rolled ${run.dice.map((d) => d.value).join(', ')}.`);
  render();
  const first = tray.querySelector('.die');
  if (first) first.focus();
}

function setPaused(p) {
  if (!run || mode === 'over' || mode === 'title') return;
  paused = p;
  $('pause-screen').classList.toggle('hidden', !p);
  if (p) $('resume-btn').focus();
  render();
}

// ---------- input ----------
tray.addEventListener('click', (ev) => { const d = ev.target.closest('.die'); if (d) selectDie(+d.dataset.i); });
for (const k of L.SLOTS) {
  slotEls[k].addEventListener('click', (ev) => {
    const d = ev.target.closest('.die');
    if (d && selected < 0) { selectDie(+d.dataset.i); return; }
    placeIn(k);
  });
}
$('reroll-btn').addEventListener('click', doReroll);
$('end-btn').addEventListener('click', endTurn);
$('play-btn').addEventListener('click', startRun);
$('again-btn').addEventListener('click', startRun);
$('restart-btn').addEventListener('click', startRun);
$('resume-btn').addEventListener('click', () => setPaused(false));
$('pause-btn').addEventListener('click', () => setPaused(!paused));
const muteBtn = $('mute-btn');
function syncMute() { muteBtn.textContent = isMuted() ? '🔇' : '🔊'; muteBtn.setAttribute('aria-pressed', isMuted() ? 'true' : 'false'); }
muteBtn.addEventListener('click', () => { setMuted(!isMuted()); unlock(); syncMute(); sfx.click(); });
syncMute();

window.addEventListener('keydown', (ev) => {
  if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
  const k = ev.key.toLowerCase();
  if (k === 'm') { muteBtn.click(); return; }
  if (k === 'escape' || k === 'p') { if (run && mode !== 'over') { ev.preventDefault(); setPaused(!paused); } return; }
  if (paused) return;
  if (mode === 'title' && (k === 'enter' || k === ' ')) { ev.preventDefault(); startRun(); return; }
  if (mode === 'reward' && k >= '1' && k <= '3') { ev.preventDefault(); takeReward(+k - 1); return; }
  if (mode !== 'play') return;
  if (k >= '1' && k <= '6') { ev.preventDefault(); selectDie(+k - 1); }
  else if (k === 'a') placeIn('strike');
  else if (k === 's') placeIn('guard');
  else if (k === 'd') placeIn('mend');
  else if (k === 'r') doReroll();
  else if (k === 'enter' && !(document.activeElement && document.activeElement.tagName === 'BUTTON' && document.activeElement !== $('end-btn'))) { ev.preventDefault(); endTurn(); }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    cancelAnimationFrame(rafId);
    if (run && (mode === 'play' || mode === 'anim')) setPaused(true);
  } else { last = 0; rafId = requestAnimationFrame(frame); }
});

$('title-best').textContent = best.score ? `Best: ${best.score} points · deepest floor ${best.floor}` : 'Every foe shows its next move. Plan around it.';
$('best').textContent = best.score;
rafId = requestAnimationFrame(frame);
