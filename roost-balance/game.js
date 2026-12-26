import {
  createGame, step, drop, setAim, clearEvents, resolvePerch, birdRadius,
  CONFIG, KINDS, EV, KNOT,
} from './logic.js';
import { sfx, unlock, isMuted, setMuted } from './audio.js';

const BEST_KEY = 'roost-balance.best';
const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');
const ui = {
  score: $('score'), level: $('level'), lives: $('lives'), best: $('best'), titleBest: $('titleBest'),
  title: $('title'), paused: $('paused'), over: $('over'),
  finalScore: $('finalScore'), overInfo: $('overInfo'), newBest: $('newBest'), overH: $('o-h'),
  mute: $('muteBtn'), pause: $('pauseBtn'),
};

let best = 0;
try { best = parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0; } catch { /* ignore */ }

// ---------- state ----------
let mode = 'title'; // title | play | paused | over
let game = createGame((Math.random() * 1e9) | 0);
let W = 0, H = 0, DPR = 1, L = 200, PX = 0, PY = 0, GROUND = 0, BEAM_T = 12;
let shake = 0, time = 0, flash = 0, creakClock = 0;
let dark = matchMedia('(prefers-color-scheme: dark)').matches;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- palettes ----------
const BIRD = [
  { body: '#f2c94c', belly: '#fff2b8', wing: '#d9a520', beak: '#e07a2f' },  // finch
  { body: '#6b5446', belly: '#e8673f', wing: '#4d3a30', beak: '#f2c94c' },  // robin
  { body: '#34313f', belly: '#4a4658', wing: '#22202b', beak: '#d6b24a' },  // crow
  { body: '#b98a5a', belly: '#efd9b8', wing: '#8a6038', beak: '#f2c94c' },  // hopper (sparrow)
  { body: '#8b6f4e', belly: '#d8c2a0', wing: '#6a5238', beak: '#e8b04a' },  // owl
];
const P_COLORS = ['#f2c94c', '#e8673f', '#6fae5a', '#4f8f3f', '#ffffff', '#b98a5a', '#34313f', '#8b6f4e', '#fff2b8'];

// ---------- pools (no per-frame allocation) ----------
const MAXP = 240;
const parts = [];
for (let i = 0; i < MAXP; i++) parts.push({ on: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 3, c: 0, leaf: false, rot: 0, vr: 0 });
function spawnPart(x, y, vx, vy, life, size, c, leaf) {
  for (let i = 0; i < MAXP; i++) {
    const p = parts[i];
    if (p.on) continue;
    p.on = true; p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.life = p.max = life;
    p.size = size; p.c = c; p.leaf = leaf; p.rot = Math.random() * 6.28; p.vr = (Math.random() - 0.5) * 8;
    return;
  }
}
function burst(x, y, n, c1, c2, speed, leaf) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = speed * (0.3 + Math.random());
    spawnPart(x, y, Math.cos(a) * v, Math.sin(a) * v - speed * 0.4, 0.6 + Math.random() * 0.7,
      leaf ? 4 + Math.random() * 3 : 2 + Math.random() * 3, Math.random() < 0.5 ? c1 : c2, leaf);
  }
}

const MAXF = 16; // birds flying off or falling
const flyers = [];
for (let i = 0; i < MAXF; i++) flyers.push({ on: false, x: 0, y: 0, vx: 0, vy: 0, kind: 0, r: 10, t: 0, fall: false, rot: 0, face: 1 });
function spawnFlyer(x, y, kind, r, fall, dir) {
  for (let i = 0; i < MAXF; i++) {
    const f = flyers[i];
    if (f.on) continue;
    f.on = true; f.x = x; f.y = y; f.kind = kind; f.r = r; f.fall = fall; f.t = 0; f.rot = 0; f.face = dir;
    f.vx = fall ? dir * 120 : dir * (90 + Math.random() * 80);
    f.vy = fall ? -160 : -60;
    return;
  }
}

const MAXT = 12; // floating texts
const texts = [];
for (let i = 0; i < MAXT; i++) texts.push({ on: false, x: 0, y: 0, s: '', t: 0, color: '#fff', size: 18 });
function floatText(x, y, s, color, size) {
  let slot = texts[0];
  for (let i = 0; i < MAXT; i++) { if (!texts[i].on) { slot = texts[i]; break; } }
  slot.on = true; slot.x = x; slot.y = y; slot.s = s; slot.t = 0; slot.color = color; slot.size = size || 18;
}

const STREAKS = 26;
const streaks = [];
for (let i = 0; i < STREAKS; i++) streaks.push({ x: Math.random(), y: Math.random(), len: 0.05 + Math.random() * 0.1, sp: 0.6 + Math.random() * 0.8 });

// per-bird visual extras indexed by pool slot
const vis = game.birds.map(() => ({ id: -1, blink: Math.random() * 4, face: 1 }));

// ---------- background prerender ----------
const bg = document.createElement('canvas');
const bgx = bg.getContext('2d');
const leafSpots = [];
function renderBackground() {
  bg.width = Math.round(W * DPR); bg.height = Math.round(H * DPR);
  bgx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const g = bgx.createLinearGradient(0, 0, 0, H);
  if (dark) { g.addColorStop(0, '#141631'); g.addColorStop(0.6, '#2d2a5a'); g.addColorStop(1, '#4b3a6e'); }
  else { g.addColorStop(0, '#9fd3f0'); g.addColorStop(0.55, '#fbe2b8'); g.addColorStop(1, '#f6b77f'); }
  bgx.fillStyle = g; bgx.fillRect(0, 0, W, H);
  if (dark) {
    let seed = 7;
    const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    bgx.fillStyle = '#fff';
    for (let i = 0; i < 90; i++) { bgx.globalAlpha = 0.3 + r() * 0.7; bgx.fillRect(r() * W, r() * H * 0.6, 1.5, 1.5); }
    bgx.globalAlpha = 1;
    bgx.fillStyle = '#f7f1d8';
    bgx.beginPath(); bgx.arc(W * 0.8, H * 0.18, Math.min(W, H) * 0.06, 0, 7); bgx.fill();
    bgx.fillStyle = '#2d2a5a';
    bgx.beginPath(); bgx.arc(W * 0.8 + Math.min(W, H) * 0.025, H * 0.18 - 6, Math.min(W, H) * 0.055, 0, 7); bgx.fill();
  } else {
    const sr = Math.min(W, H) * 0.09;
    const sg = bgx.createRadialGradient(W * 0.78, H * 0.2, 0, W * 0.78, H * 0.2, sr * 3);
    sg.addColorStop(0, 'rgba(255,240,200,0.9)'); sg.addColorStop(0.3, 'rgba(255,220,150,0.4)'); sg.addColorStop(1, 'rgba(255,220,150,0)');
    bgx.fillStyle = sg; bgx.fillRect(0, 0, W, H);
    bgx.fillStyle = '#fff4d6';
    bgx.beginPath(); bgx.arc(W * 0.78, H * 0.2, sr, 0, 7); bgx.fill();
  }
  // far hills
  const hills = dark ? ['#3a3468', '#2a2550'] : ['#e9a676', '#c98a63'];
  for (let k = 0; k < 2; k++) {
    bgx.fillStyle = hills[k];
    bgx.beginPath();
    const base = GROUND - (k === 0 ? H * 0.12 : H * 0.05);
    bgx.moveTo(0, H);
    for (let x = 0; x <= W + 20; x += 20) bgx.lineTo(x, base - Math.sin(x * 0.006 + k * 2) * H * 0.04 - Math.sin(x * 0.017 + k) * H * 0.015);
    bgx.lineTo(W, H); bgx.closePath(); bgx.fill();
  }
  // ground
  bgx.fillStyle = dark ? '#1f2a3a' : '#7da35a';
  bgx.fillRect(0, GROUND, W, H - GROUND);
  bgx.fillStyle = dark ? '#273548' : '#8fb866';
  for (let x = 0; x < W; x += 9) bgx.fillRect(x, GROUND - 3 - ((x * 13) % 5), 3, 6);
  // trunk
  const tw = Math.max(18, L * 0.09);
  bgx.fillStyle = dark ? '#2b1d24' : '#5a3a26';
  bgx.beginPath();
  bgx.moveTo(PX - tw * 0.45, PY + 4);
  bgx.quadraticCurveTo(PX - tw * 0.6, (PY + GROUND) / 2, PX - tw * 1.1, GROUND + 6);
  bgx.lineTo(PX + tw * 1.1, GROUND + 6);
  bgx.quadraticCurveTo(PX + tw * 0.6, (PY + GROUND) / 2, PX + tw * 0.45, PY + 4);
  bgx.closePath(); bgx.fill();
  bgx.strokeStyle = dark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.15)';
  bgx.lineWidth = 2;
  for (let i = -1; i <= 1; i++) {
    bgx.beginPath(); bgx.moveTo(PX + i * tw * 0.2, PY + 20); bgx.lineTo(PX + i * tw * 0.35, GROUND - 4); bgx.stroke();
  }
  // leaf clusters along branch (relative positions, drawn each frame in branch frame)
  leafSpots.length = 0;
  let seed = 3;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 14; i++) leafSpots.push({ x: (r() * 2 - 1) * 1.05, y: (r() < 0.5 ? -1 : 1), a: r() * 6.28, s: 0.6 + r() * 0.6 });
}

function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  L = Math.min(W * 0.43, H * 0.5, 480);
  PX = W / 2;
  PY = H * 0.62;
  GROUND = Math.min(H - 20, PY + Math.max(80, H * 0.24));
  BEAM_T = Math.max(9, L * 0.05);
  renderBackground();
}
window.addEventListener('resize', resize);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => { dark = e.matches; renderBackground(); });

// ---------- geometry helpers ----------
let cosA = 1, sinA = 0;
function beamX(x, up) { return PX + cosA * x * L + sinA * up; }
function beamY(x, up) { return PY + sinA * x * L - cosA * up; }
const pxR = (w) => birdRadius(w) * L * 0.95;

// ---------- drawing ----------
function drawBird(kind, x, y, r, face, flap, squash, blink, alarm) {
  const c = BIRD[kind];
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(face * (1 + (1 - squash) * 0.6), squash);
  // tail
  ctx.fillStyle = c.wing;
  ctx.beginPath(); ctx.moveTo(-r * 0.7, -r * 0.1); ctx.lineTo(-r * 1.45, -r * 0.45); ctx.lineTo(-r * 1.35, r * 0.15); ctx.closePath(); ctx.fill();
  // body
  ctx.fillStyle = c.body;
  ctx.beginPath(); ctx.ellipse(0, 0, r, r * 0.88, 0, 0, Math.PI * 2); ctx.fill();
  // belly
  ctx.fillStyle = c.belly;
  ctx.beginPath(); ctx.ellipse(r * 0.25, r * 0.28, r * 0.6, r * 0.52, 0, 0, Math.PI * 2); ctx.fill();
  // wing
  ctx.fillStyle = c.wing;
  ctx.save();
  ctx.translate(-r * 0.15, -r * 0.05);
  ctx.rotate(-0.3 - flap * 1.1);
  ctx.beginPath(); ctx.ellipse(-r * 0.25, 0, r * 0.62, r * 0.34, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  // eye(s)
  const owl = kind === 4;
  const ey = -r * 0.25, ex = r * 0.45;
  if (owl) {
    ctx.fillStyle = '#f6e7c1';
    ctx.beginPath(); ctx.arc(ex - r * 0.28, ey, r * 0.27, 0, 7); ctx.arc(ex + r * 0.22, ey, r * 0.27, 0, 7); ctx.fill();
    ctx.fillStyle = '#1b1b1b';
    if (blink > 0.12) { ctx.beginPath(); ctx.arc(ex - r * 0.24, ey, r * 0.12, 0, 7); ctx.arc(ex + r * 0.26, ey, r * 0.12, 0, 7); ctx.fill(); }
    else ctx.fillRect(ex - r * 0.5, ey - 1, r * 0.95, 2);
    // ear tufts
    ctx.fillStyle = c.body;
    ctx.beginPath(); ctx.moveTo(-r * 0.2, -r * 0.7); ctx.lineTo(-r * 0.1, -r * 1.15); ctx.lineTo(r * 0.15, -r * 0.75); ctx.fill();
    ctx.beginPath(); ctx.moveTo(r * 0.45, -r * 0.75); ctx.lineTo(r * 0.7, -r * 1.12); ctx.lineTo(r * 0.8, -r * 0.6); ctx.fill();
  } else {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(ex, ey, r * 0.22, 0, 7); ctx.fill();
    ctx.fillStyle = '#1b1b1b';
    if (blink > 0.12) { ctx.beginPath(); ctx.arc(ex + r * 0.05, ey, alarm ? r * 0.08 : r * 0.12, 0, 7); ctx.fill(); }
    else ctx.fillRect(ex - r * 0.2, ey - 1, r * 0.4, 2);
  }
  // beak
  ctx.fillStyle = c.beak;
  ctx.beginPath();
  const bx = owl ? r * 0.55 : r * 0.82, by = owl ? r * 0.05 : -r * 0.08;
  ctx.moveTo(bx, by - r * 0.13); ctx.lineTo(bx + r * (owl ? 0.18 : 0.42), by + r * 0.02); ctx.lineTo(bx, by + r * 0.15); ctx.closePath(); ctx.fill();
  ctx.restore();
}

function drawBranch() {
  const s = game;
  ctx.save();
  ctx.translate(PX, PY);
  ctx.rotate(s.angle);
  const len = L * 1.08;
  // leaves under
  for (let i = 0; i < leafSpots.length; i++) {
    const lf = leafSpots[i];
    ctx.save();
    ctx.translate(lf.x * L, lf.y * BEAM_T * 0.7);
    ctx.rotate(lf.a + Math.sin(time * 2 + i) * 0.08 + s.gust.cur * 0.4);
    ctx.fillStyle = i % 3 === 0 ? (dark ? '#3c6a45' : '#4f8f3f') : (dark ? '#4f8456' : '#6fae5a');
    ctx.beginPath(); ctx.ellipse(BEAM_T * 0.8 * lf.s, 0, BEAM_T * 0.9 * lf.s, BEAM_T * 0.38 * lf.s, 0, 0, 7); ctx.fill();
    ctx.restore();
  }
  // wood
  const crack = s.creak;
  ctx.fillStyle = dark ? '#3b2830' : '#6b4630';
  ctx.beginPath();
  ctx.moveTo(-len, -BEAM_T * 0.3);
  ctx.quadraticCurveTo(0, -BEAM_T * 0.65, len, -BEAM_T * 0.3);
  ctx.quadraticCurveTo(len + BEAM_T * 0.4, 0, len, BEAM_T * 0.3);
  ctx.quadraticCurveTo(0, BEAM_T * 0.65, -len, BEAM_T * 0.3);
  ctx.quadraticCurveTo(-len - BEAM_T * 0.4, 0, -len, -BEAM_T * 0.3);
  ctx.fill();
  ctx.strokeStyle = dark ? 'rgba(255,255,255,0.08)' : 'rgba(255,230,200,0.25)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-len * 0.9, -BEAM_T * 0.2); ctx.lineTo(len * 0.9, -BEAM_T * 0.2); ctx.stroke();
  // knot / pivot
  ctx.fillStyle = dark ? '#2b1d24' : '#4a2f20';
  ctx.beginPath(); ctx.arc(0, 0, KNOT * L * 0.6, 0, 7); ctx.fill();
  ctx.fillStyle = dark ? '#5a4250' : '#8a5f42';
  ctx.beginPath(); ctx.arc(0, 0, KNOT * L * 0.28, 0, 7); ctx.fill();
  // cracks near the pivot when creaking
  if (crack > 0.05) {
    ctx.strokeStyle = 'rgba(30,10,5,' + (0.3 + crack * 0.7).toFixed(2) + ')';
    ctx.lineWidth = 1.5 + crack * 2;
    const side = s.angle > 0 ? 1 : -1;
    ctx.beginPath();
    ctx.moveTo(side * L * 0.1, -BEAM_T * 0.45);
    ctx.lineTo(side * L * (0.13 + crack * 0.03), -BEAM_T * 0.05);
    ctx.lineTo(side * L * (0.16 + crack * 0.08), -BEAM_T * 0.3 * crack);
    ctx.stroke();
  }
  ctx.restore();
}

function drawLevelVial() {
  // a spirit level set into the trunk: the bubble shows the tilt
  const vw = Math.max(70, L * 0.42), vh = Math.max(14, L * 0.07);
  const vx = PX - vw / 2, vy = Math.min(GROUND - vh - 14, PY + (GROUND - PY) * 0.55);
  ctx.fillStyle = dark ? 'rgba(20,20,40,0.75)' : 'rgba(60,35,20,0.55)';
  roundRect(vx - 4, vy - 4, vw + 8, vh + 8, (vh + 8) / 2); ctx.fill();
  const danger = Math.abs(game.angle) > CONFIG.CREAK_TILT;
  ctx.fillStyle = danger ? (Math.sin(time * 30) > 0 ? '#ff8a6a' : '#e8673f') : (dark ? '#9fe3c0' : '#c8f0a8');
  roundRect(vx, vy, vw, vh, vh / 2); ctx.fill();
  // red zones
  const zone = (1 - CONFIG.CREAK_TILT / CONFIG.MAX_TILT) * vw / 2;
  ctx.fillStyle = 'rgba(224,70,50,0.45)';
  ctx.fillRect(vx + vh / 2, vy, zone - vh / 2, vh);
  ctx.fillRect(vx + vw - zone, vy, zone - vh / 2, vh);
  // centre marks
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(PX - vh * 0.7, vy, 2, vh); ctx.fillRect(PX + vh * 0.7 - 2, vy, 2, vh);
  // bubble moves to the high side
  const t = -game.angle / CONFIG.MAX_TILT;
  const bx = PX + t * (vw / 2 - vh * 0.6);
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath(); ctx.ellipse(bx, vy + vh / 2, vh * 0.55, vh * 0.36, 0, 0, 7); ctx.fill();
  // creak meter
  if (game.creak > 0) {
    ctx.fillStyle = '#e0463a';
    ctx.fillRect(vx, vy + vh + 6, vw * game.creak, 4);
  }
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawWind() {
  const g = game.gust;
  const strength = g.phase === 1 ? 0.35 : Math.abs(g.cur) / 0.8;
  if (strength < 0.02) return;
  const dir = g.phase === 1 ? g.dir : Math.sign(g.cur) || g.dir;
  ctx.strokeStyle = dark ? 'rgba(220,230,255,0.5)' : 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 2;
  ctx.globalAlpha = Math.min(1, strength);
  ctx.beginPath();
  for (let i = 0; i < STREAKS; i++) {
    const s = streaks[i];
    const x = (dir > 0 ? s.x : 1 - s.x) * (W + 200) - 100;
    const y = s.y * PY * 1.1;
    ctx.moveTo(x, y); ctx.lineTo(x - dir * s.len * W, y);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
  if (g.phase === 1) {
    // telegraph arrow
    const ax = PX + dir * L * 0.9, ay = PY - L * 0.95;
    const pulse = 1 + Math.sin(time * 14) * 0.12;
    ctx.save(); ctx.translate(ax, ay); ctx.scale(dir * pulse, pulse);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.moveTo(-26, -8); ctx.lineTo(4, -8); ctx.lineTo(4, -18); ctx.lineTo(26, 0); ctx.lineTo(4, 18); ctx.lineTo(4, 8); ctx.lineTo(-26, 8); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
}

let ghostX = 0;
function drawPending() {
  const p = game.pending;
  if (!p.active || mode === 'over') return;
  const k = KINDS[p.kind];
  const r = pxR(k.w);
  const hx = PX + game.aimX * L;
  const hy = PY - L * 0.62 + Math.sin(time * 5) * 4;
  // where it would land
  ghostX = resolvePerch(game, game.aimX, k.w);
  const gx = beamX(ghostX, BEAM_T * 0.35 + r * 0.85), gy = beamY(ghostX, BEAM_T * 0.35 + r * 0.85);
  ctx.strokeStyle = dark ? 'rgba(255,255,255,0.45)' : 'rgba(80,40,20,0.4)';
  ctx.setLineDash(DASH); ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(hx, hy + r); ctx.lineTo(gx, gy - r); ctx.stroke();
  ctx.setLineDash(NODASH);
  ctx.globalAlpha = 0.3;
  ctx.fillStyle = BIRD[p.kind].body;
  ctx.beginPath(); ctx.ellipse(gx, gy, r, r * 0.88, 0, 0, 7); ctx.fill();
  ctx.globalAlpha = 1;
  // patience ring
  const frac = p.wait / p.waitMax;
  ctx.strokeStyle = frac < 0.3 ? '#e0463a' : (dark ? '#f2a65a' : '#ffffff');
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(hx, hy, r * 1.55, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac); ctx.stroke();
  // weight pips
  const pips = Math.round(k.w / 0.6);
  ctx.fillStyle = dark ? '#f3e8ff' : '#3b2418';
  for (let i = 0; i < pips; i++) { ctx.beginPath(); ctx.arc(hx - (pips - 1) * 5 + i * 10, hy - r * 1.55 - 9, 3, 0, 7); ctx.fill(); }
  const flap = Math.abs(Math.sin(time * 22));
  drawBird(p.kind, hx, hy, r, game.aimX > 0 ? -1 : 1, flap, 1, 1, frac < 0.3);
}
const DASH = [5, 7], NODASH = [];

function drawBirds() {
  const s = game;
  for (let i = 0; i < s.birds.length; i++) {
    const b = s.birds[i];
    if (!b.active) continue;
    const v = vis[i];
    if (v.id !== b.id) { v.id = b.id; v.face = b.x > 0 ? -1 : 1; v.blink = 1 + Math.random() * 3; }
    if (KINDS[b.kind].walk > 0) v.face = b.dir;
    v.blink -= 1 / 60; if (v.blink < 0) v.blink = 2 + Math.random() * 3;
    const r = pxR(b.w);
    const up = BEAM_T * 0.35 + r * 0.85;
    let x = beamX(b.x, up), y = beamY(b.x, up);
    let squash = 1;
    if (b.age < 0.22) {
      const e = 1 - b.age / 0.22;
      y -= e * e * L * 0.5;
    } else if (b.age < 0.45) {
      const t = (b.age - 0.22) / 0.23;
      squash = 1 - Math.sin(t * Math.PI) * 0.28;
      y += (1 - squash) * r * 0.8;
    }
    const leaving = b.stay < 1.4;
    let flap = 0;
    if (leaving) { flap = Math.abs(Math.sin(time * (10 + (1.4 - b.stay) * 14))); y -= flap * 3; }
    else if (KINDS[b.kind].walk > 0) { y -= Math.abs(Math.sin(time * 9 + i)) * 4; }
    const slipping = Math.abs(s.angle) > CONFIG.SLIP_TILT;
    if (slipping) { x += Math.sin(time * 40 + i) * 1.2; flap = Math.max(flap, 0.5 + Math.sin(time * 30) * 0.5); }
    ctx.save();
    ctx.translate(x, y); ctx.rotate(s.angle * 0.7);
    drawBird(b.kind, 0, 0, r, v.face, flap, squash, v.blink, slipping);
    ctx.restore();
    // patience bar for birds about to leave
    if (leaving) {
      ctx.fillStyle = dark ? 'rgba(255,255,255,0.7)' : 'rgba(60,30,20,0.55)';
      ctx.fillRect(x - r, y - r * 1.5, 2 * r * (b.stay / 1.4), 3);
    }
  }
}

function drawFlyers(dt) {
  for (let i = 0; i < MAXF; i++) {
    const f = flyers[i];
    if (!f.on) continue;
    f.t += dt;
    if (f.fall) { f.vy += 900 * dt; f.rot += dt * 8 * f.face; }
    else { f.vy -= 120 * dt; f.vx *= 1 + dt * 0.5; }
    f.x += f.vx * dt; f.y += f.vy * dt;
    if (f.fall && f.y > GROUND - f.r * 0.5) {
      f.on = false;
      burst(f.x, GROUND - 4, 14, 4, f.kind === 2 ? 6 : 5, 160, true);
      shake = Math.max(shake, 6);
      continue;
    }
    if (f.y < -60 || f.x < -60 || f.x > W + 60 || f.t > 4) { f.on = false; continue; }
    ctx.save();
    ctx.translate(f.x, f.y);
    ctx.rotate(f.rot);
    drawBird(f.kind, 0, 0, f.r, f.vx > 0 ? 1 : -1, f.fall ? 0.9 : Math.abs(Math.sin(time * 26 + i)), 1, f.fall ? 0 : 1, f.fall);
    ctx.restore();
  }
}

function drawParticles(dt) {
  for (let i = 0; i < MAXP; i++) {
    const p = parts[i];
    if (!p.on) continue;
    p.life -= dt;
    if (p.life <= 0) { p.on = false; continue; }
    p.vy += (p.leaf ? 160 : 420) * dt;
    if (p.leaf) { p.vx *= 1 - dt * 2; p.vy *= 1 - dt * 2.5; p.x += Math.sin(time * 4 + i) * 20 * dt + game.gust.cur * 120 * dt; }
    p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
    ctx.globalAlpha = Math.min(1, p.life / p.max * 1.5);
    ctx.fillStyle = P_COLORS[p.c];
    if (p.leaf) {
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.beginPath(); ctx.ellipse(0, 0, p.size, p.size * 0.4, 0, 0, 7); ctx.fill();
      ctx.restore();
    } else {
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
  }
  ctx.globalAlpha = 1;
}

function drawTexts(dt) {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < MAXT; i++) {
    const t = texts[i];
    if (!t.on) continue;
    t.t += dt;
    if (t.t > 1.1) { t.on = false; continue; }
    const pop = t.t < 0.12 ? t.t / 0.12 : 1;
    ctx.globalAlpha = t.t > 0.7 ? (1.1 - t.t) / 0.4 : 1;
    ctx.font = FONTS[Math.min(FONTS.length - 1, Math.round(t.size * (0.6 + pop * 0.4) / 2))];
    ctx.lineWidth = 4;
    ctx.strokeStyle = dark ? 'rgba(20,15,40,0.8)' : 'rgba(60,30,15,0.6)';
    const y = t.y - t.t * 40;
    ctx.strokeText(t.s, t.x, y);
    ctx.fillStyle = t.color;
    ctx.fillText(t.s, t.x, y);
  }
  ctx.globalAlpha = 1;
}
const FONTS = [];
for (let i = 0; i <= 24; i++) FONTS.push(`800 ${i * 2}px ui-rounded, system-ui, sans-serif`);

function render(dt) {
  cosA = Math.cos(game.angle); sinA = Math.sin(game.angle);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  let sx = 0, sy = 0;
  if (shake > 0.1 && !reduceMotion) { sx = (Math.random() - 0.5) * shake; sy = (Math.random() - 0.5) * shake; }
  shake *= Math.pow(0.002, dt);
  ctx.drawImage(bg, 0, 0, W, H);
  ctx.translate(sx, sy);
  drawWind();
  drawLevelVial();
  drawBranch();
  drawBirds();
  drawPending();
  drawFlyers(dt);
  drawParticles(dt);
  drawTexts(dt);
  if (flash > 0) {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.fillStyle = 'rgba(255,255,255,' + (flash * 0.5).toFixed(3) + ')';
    ctx.fillRect(0, 0, W, H);
    flash = Math.max(0, flash - dt * 3);
  }
}

// ---------- events → juice ----------
function handleEvents() {
  const ev = game.ev;
  for (let i = 0; i < ev.n; i++) {
    const type = ev.type[i], x = ev.x[i], v = ev.v[i];
    if (type === EV.LAND) {
      const r = pxR(v);
      const bx = beamX(x, BEAM_T * 0.4), by = beamY(x, BEAM_T * 0.4);
      burst(bx, by, 6 + Math.round(v * 4), 2, 3, 90 + v * 40, true);
      shake = Math.max(shake, 2 + v * 3);
      sfx.land(v);
      const pts = Math.round(10 * v * (1 + Math.abs(x))) * game.level;
      floatText(bx, by - r * 2.5, '+' + pts, dark ? '#fff2b8' : '#ffffff', 20);
    } else if (type === EV.NICE) {
      floatText(beamX(x, 0), beamY(x, 0) - L * 0.3, 'Balanced! +' + v, '#9ff0b0', 22);
      sfx.nice();
    } else if (type === EV.LEAVE) {
      const idx = findKind(x, v);
      const r = pxR(v);
      spawnFlyer(beamX(x, r), beamY(x, r), idx, r, false, x > 0 ? 1 : -1);
      burst(beamX(x, r), beamY(x, r), 4, 4, 8, 60, false);
      sfx.leave();
    } else if (type === EV.FALL) {
      const idx = findKind(x, v);
      const r = pxR(v);
      spawnFlyer(beamX(Math.sign(x), r), beamY(Math.sign(x), r), idx, r, true, Math.sign(x));
      floatText(beamX(Math.sign(x), 0), beamY(Math.sign(x), 0) - 30, '−1 feather', '#ff9a8a', 20);
      shake = Math.max(shake, 10);
      sfx.fall();
      updateHud(true);
    } else if (type === EV.CALM) {
      floatText(PX, PY - L * 0.2, 'Steady +' + v, '#bff5c8', 16);
      sfx.calm(game.calmStreak);
    } else if (type === EV.LEVEL) {
      floatText(PX, PY - L * 0.85, 'Level ' + v + '!', '#ffd36a', 34);
      sfx.level();
      if (v === 2) floatText(PX, PY - L * 0.7, 'Crows arrive', '#ffffff', 18);
      if (v === 3) floatText(PX, PY - L * 0.7, 'Hoppers & wind', '#ffffff', 18);
      if (v === 4) floatText(PX, PY - L * 0.7, 'Owls!', '#ffffff', 18);
    } else if (type === EV.GUST) {
      floatText(PX + x * L * 0.6, PY - L * 0.75, 'Gust!', '#ffffff', 24);
      sfx.gust();
    } else if (type === EV.SPAWN) {
      sfx.chirp(v);
    } else if (type === EV.SNAP || type === EV.GAMEOVER) {
      if (type === EV.SNAP) {
        sfx.snap(); flash = 1; shake = 22;
        for (let j = 0; j < game.birds.length; j++) {
          const b = game.birds[j];
          if (!b.active) continue;
          const r = pxR(b.w);
          spawnFlyer(beamX(b.x, r), beamY(b.x, r), b.kind, r, false, b.x > 0 ? 1 : -1);
          b.active = false;
        }
        burst(PX + Math.sign(game.angle) * L * 0.12, PY, 40, 5, 6, 260, true);
        game.angle *= 1.3;
      } else { shake = 12; }
      setTimeout(gameOver, 900);
    }
  }
  clearEvents(game);
}
function findKind(x, w) {
  for (let k = 0; k < KINDS.length; k++) if (KINDS[k].w === w) return k;
  return 0;
}

// ---------- HUD ----------
let shownScore = -1, shownLives = -1, shownLevel = -1;
function updateHud(force) {
  const sc = Math.floor(game.score);
  if (sc !== shownScore || force) { ui.score.textContent = sc; shownScore = sc; }
  if (game.level !== shownLevel) { ui.level.textContent = game.level; shownLevel = game.level; }
  if (game.lives !== shownLives) {
    shownLives = game.lives;
    ui.lives.textContent = '🪶'.repeat(Math.max(0, game.lives)) || '—';
    ui.lives.setAttribute('aria-label', game.lives + ' lives');
  }
  ui.best.textContent = Math.max(best, sc);
}

function show(el, on) { el.classList.toggle('hidden', !on); }

function startGame() {
  unlock();
  sfx.click();
  game = createGame((Math.random() * 1e9) | 0);
  for (let i = 0; i < vis.length; i++) vis[i].id = -1;
  for (let i = 0; i < MAXF; i++) flyers[i].on = false;
  shownScore = shownLives = shownLevel = -1;
  mode = 'play';
  show(ui.title, false); show(ui.paused, false); show(ui.over, false);
  updateHud(true);
  canvas.focus();
}

function pauseGame() {
  if (mode !== 'play') return;
  mode = 'paused';
  show(ui.paused, true);
  $('resumeBtn').focus();
}
function resumeGame() {
  if (mode !== 'paused') return;
  unlock();
  mode = 'play';
  show(ui.paused, false);
  last = performance.now();
}
function gameOver() {
  if (mode !== 'play') return;
  mode = 'over';
  const sc = Math.floor(game.score);
  const isBest = sc > best;
  if (isBest) { best = sc; try { localStorage.setItem(BEST_KEY, String(best)); } catch { /* ignore */ } }
  ui.overH.textContent = game.reason === 'snap' ? 'The branch snapped!' : 'Out of feathers!';
  ui.finalScore.textContent = sc;
  ui.overInfo.textContent = `${game.landed} birds perched · reached level ${game.level} · ${Math.round(game.t)}s on the branch`;
  show(ui.newBest, isBest);
  ui.titleBest.textContent = best;
  sfx.over();
  show(ui.over, true);
  updateHud(true);
  $('againBtn').focus();
}

// ---------- input ----------
const keys = { left: false, right: false };
let aimVel = 0;
window.addEventListener('keydown', (e) => {
  const k = e.key;
  if (k === 'm' || k === 'M') { toggleMute(); return; }
  if (mode === 'title' || mode === 'over') {
    if ((k === ' ' || k === 'Enter') && document.activeElement.tagName !== 'BUTTON') { e.preventDefault(); startGame(); }
    return;
  }
  if (k === 'p' || k === 'P' || k === 'Escape') { e.preventDefault(); mode === 'play' ? pauseGame() : resumeGame(); return; }
  if (mode === 'paused') { if (k === 'r' || k === 'R') startGame(); return; }
  if (k === 'r' || k === 'R') { startGame(); return; }
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') { keys.left = true; e.preventDefault(); }
  else if (k === 'ArrowRight' || k === 'd' || k === 'D') { keys.right = true; e.preventDefault(); }
  else if (k === ' ' || k === 'ArrowDown' || k === 's' || k === 'S' || k === 'Enter') {
    e.preventDefault();
    if (!e.repeat) { unlock(); drop(game); }
  }
});
window.addEventListener('keyup', (e) => {
  const k = e.key;
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') keys.left = false;
  if (k === 'ArrowRight' || k === 'd' || k === 'D') keys.right = false;
});

let pointerDown = false;
function aimFromPointer(e) { setAim(game, (e.clientX - PX) / L); }
canvas.addEventListener('pointerdown', (e) => {
  if (mode !== 'play') return;
  unlock();
  pointerDown = true;
  canvas.setPointerCapture(e.pointerId);
  aimFromPointer(e);
});
canvas.addEventListener('pointermove', (e) => {
  if (mode !== 'play') return;
  if (pointerDown || e.pointerType === 'mouse') aimFromPointer(e);
});
canvas.addEventListener('pointerup', (e) => {
  if (!pointerDown) return;
  pointerDown = false;
  if (mode !== 'play') return;
  aimFromPointer(e);
  drop(game);
});
canvas.addEventListener('pointercancel', () => { pointerDown = false; });

function toggleMute() {
  setMuted(!isMuted());
  ui.mute.textContent = isMuted() ? '🔇' : '🔊';
  ui.mute.setAttribute('aria-label', isMuted() ? 'Unmute sound' : 'Mute sound');
  if (!isMuted()) { unlock(); sfx.click(); }
}
ui.mute.addEventListener('click', toggleMute);
ui.pause.addEventListener('click', () => (mode === 'play' ? pauseGame() : resumeGame()));
$('playBtn').addEventListener('click', startGame);
$('againBtn').addEventListener('click', startGame);
$('resumeBtn').addEventListener('click', resumeGame);
$('restartBtn').addEventListener('click', startGame);

document.addEventListener('visibilitychange', () => { if (document.hidden) pauseGame(); });
window.addEventListener('blur', () => { keys.left = keys.right = false; });

// ---------- loop ----------
let last = performance.now();
function frame(now) {
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.05) dt = 0.05;
  if (dt < 0) dt = 0;
  time += dt;

  for (let i = 0; i < STREAKS; i++) {
    const s = streaks[i];
    s.x += s.sp * dt * (0.4 + Math.abs(game.gust.cur));
    if (s.x > 1.1) { s.x = -0.1; s.y = Math.random(); }
  }

  if (mode === 'play') {
    const dir = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    if (dir) { aimVel += dir * dt * 9; aimVel = Math.max(-2.2, Math.min(2.2, aimVel)); }
    else aimVel = 0;
    if (dir) setAim(game, game.aimX + aimVel * dt);
    step(game, dt);
    handleEvents();
    if (Math.abs(game.angle) > CONFIG.CREAK_TILT) {
      creakClock -= dt;
      if (creakClock <= 0) { sfx.creak(); creakClock = 0.28; shake = Math.max(shake, 2); }
    }
    if (Math.random() < dt * 0.6) burst(PX + (Math.random() * 2 - 1) * L, PY - 10, 1, 2, 3, 20, true);
    updateHud(false);
  } else if (mode === 'title') {
    game.angle = Math.sin(time * 0.8) * 0.06;
  }
  render(mode === 'paused' ? 0 : dt);
  requestAnimationFrame(frame);
}

// title-screen scene: a few perched birds
function setupTitleScene() {
  const demo = [[-0.6, 1], [-0.28, 0], [0.35, 3], [0.72, 0]];
  for (let i = 0; i < demo.length; i++) {
    const b = game.birds[i];
    b.active = true; b.x = demo[i][0]; b.kind = demo[i][1]; b.w = KINDS[b.kind].w; b.age = 1; b.stay = 99; b.id = 1000 + i;
  }
}

ui.best.textContent = best;
ui.titleBest.textContent = best;
ui.mute.textContent = isMuted() ? '🔇' : '🔊';
canvas.tabIndex = 0;
resize();
setupTitleScene();
requestAnimationFrame(frame);
