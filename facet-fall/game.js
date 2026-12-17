import {
  W, H, GROUND, DISSOLVE_AREA, START_LIVES, mulberry32, centroid, pointInConvex,
  segmentCrossCount, splitConvex, rollSpawn, difficulty, dissolveScore, maxY,
} from './logic.js';
import { sfx, unlock, isMuted, setMuted } from './audio.js';

const cv = document.getElementById('cv');
const g = cv.getContext('2d');
const $ = (id) => document.getElementById(id);
const scoreEl = $('score'), bestEl = $('best'), livesEl = $('lives');
const titleOv = $('title'), pauseOv = $('pause'), overOv = $('over');
const muteBtn = $('muteBtn'), pauseBtn = $('pauseBtn');
const BEST_KEY = 'facetfall.best';

let best = +localStorage.getItem(BEST_KEY) || 0;
bestEl.textContent = best;

const HUES = [
  { fill: '#5fd4f4', edge: '#d8f6ff', deep: '#1d7ea6' },
  { fill: '#f27bd0', edge: '#ffe0f6', deep: '#a3288a' },
  { fill: '#9be36b', edge: '#eaffd9', deep: '#4b8f2a' },
  { fill: '#a78bfa', edge: '#efe9ff', deep: '#5b3fc2' },
];
const GOLD = { fill: '#ffc94a', edge: '#fff4cf', deep: '#b07a0c' };

// ---------- state ----------
let state = 'title';
let rng = mulberry32(Date.now());
let shards = [];
let score = 0, lives = START_LIVES, elapsed = 0, spawnT = 0.6;
let shake = 0, flash = 0, flashColor = '255,80,60', cracks = [];
let combo = 0;

// particle pool (struct of arrays, no per-frame allocation)
const PMAX = 600;
const px = new Float32Array(PMAX), py = new Float32Array(PMAX), pvx = new Float32Array(PMAX),
  pvy = new Float32Array(PMAX), plife = new Float32Array(PMAX), pmax = new Float32Array(PMAX),
  psize = new Float32Array(PMAX);
const pcol = new Array(PMAX).fill('#fff');
let pNext = 0;
function emit(x, y, n, color, speed = 160, size = 3, life = 0.6) {
  for (let i = 0; i < n; i++) {
    const k = pNext; pNext = (pNext + 1) % PMAX;
    const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.7);
    px[k] = x; py[k] = y; pvx[k] = Math.cos(a) * s; pvy[k] = Math.sin(a) * s - speed * 0.2;
    plife[k] = pmax[k] = life * (0.6 + Math.random() * 0.6); psize[k] = size * (0.5 + Math.random());
    pcol[k] = color;
  }
}

// floating texts
const TMAX = 14;
const texts = [];
for (let i = 0; i < TMAX; i++) texts.push({ x: 0, y: 0, life: 0, s: '', color: '#fff', big: false });
let tNext = 0;
function floatText(x, y, s, color, big = false) {
  const t = texts[tNext]; tNext = (tNext + 1) % TMAX;
  t.x = x; t.y = y; t.s = s; t.color = color; t.life = 1; t.big = big;
}

// blade trail ring buffer
const TRAIL = 18;
const trX = new Float32Array(TRAIL), trY = new Float32Array(TRAIL), trT = new Float32Array(TRAIL);
let trHead = 0, now = 0;
let bladeDown = false, lastX = 0, lastY = 0;
let kbX = W / 2, kbY = H * 0.55, kbActive = false, kbCut = false;
const keys = Object.create(null);

function makeShard(kind, hue, x, y, local, vx, vy, spin) {
  const n = local.length >> 1;
  return {
    kind, hue, x, y, vx, vy, ang: 0, spin, n,
    local: Float64Array.from(local), world: new Float64Array(local.length),
    area: centroid(local).area, inside: false, ex: 0, ey: 0, flash: 0, pop: 0, dead: false,
  };
}

function updateWorld(s) {
  const c = Math.cos(s.ang), si = Math.sin(s.ang), L = s.local, Wd = s.world;
  for (let i = 0; i < L.length; i += 2) {
    Wd[i] = s.x + L[i] * c - L[i + 1] * si;
    Wd[i + 1] = s.y + L[i] * si + L[i + 1] * c;
  }
}

function spawn() {
  const sp = rollSpawn(rng, elapsed);
  const s = makeShard(sp.kind, sp.hue, sp.x, sp.y, sp.shape, sp.vx, sp.vy, sp.spin);
  s.pop = 1;
  updateWorld(s);
  shards.push(s);
}

// ---------- slicing ----------
function slice(s, ax, ay, bx, by) {
  if (s.dead) return;
  if (s.kind === 'cinder') {
    s.dead = true;
    emit(s.x, s.y, 70, '#ff6a3d', 320, 4, 0.9);
    emit(s.x, s.y, 40, '#3a1a22', 200, 5, 1);
    sfx.boom();
    loseLife(s.x, s.y, 'CINDER!');
    shake = Math.max(shake, 18);
    return;
  }
  const parts = splitConvex(s.world, s.n, ax, ay, bx, by);
  if (!parts) return;
  s.dead = true;
  const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;
  const pal = s.kind === 'gold' ? GOLD : HUES[s.hue];
  // sparks along the cut
  emit(s.x, s.y, 10, pal.edge, 140, 2, 0.4);
  sfx.slice();
  score += 1;
  shake = Math.max(shake, 3);
  for (let k = 0; k < 2; k++) {
    const p = parts[k];
    const c = centroid(p);
    const side = k === 0 ? 1 : -1;
    // splitConvex puts the left side (positive cross) in parts[0]
    const push = 70 * side;
    if (c.area < DISSOLVE_AREA) {
      combo++;
      const pts = dissolveScore(combo, s.kind === 'gold');
      score += pts;
      emit(c.x, c.y, 18 + combo * 2, pal.fill, 180, 3, 0.7);
      emit(c.x, c.y, 8, '#ffffff', 120, 2, 0.5);
      floatText(c.x, c.y, '+' + pts + (combo > 1 ? ' ×' + combo : ''), pal.edge, combo > 2);
      if (s.kind === 'gold') sfx.gold(); else sfx.dissolve(combo);
    } else {
      for (let i = 0; i < p.length; i += 2) { p[i] -= c.x; p[i + 1] -= c.y; }
      const ns = makeShard(s.kind, s.hue, c.x, c.y, p,
        s.vx + nx * push * 0.9, s.vy * 0.4 + ny * push * 0.9 - 30,
        s.spin + side * (1 + Math.random() * 1.5));
      ns.flash = 1;
      updateWorld(ns);
      shards.push(ns);
    }
  }
  updateHud();
}

function bladeTo(x, y) {
  trHead = (trHead + 1) % TRAIL; trX[trHead] = x; trY[trHead] = y; trT[trHead] = now;
  if (state !== 'play') { lastX = x; lastY = y; return; }
  const count = shards.length;
  for (let i = 0; i < count; i++) {
    const s = shards[i];
    if (s.dead) continue;
    const crosses = segmentCrossCount(s.world, s.n, lastX, lastY, x, y);
    if (crosses >= 2) { s.inside = false; slice(s, lastX, lastY, x, y); continue; }
    const inside = pointInConvex(s.world, s.n, x, y);
    if (inside && !s.inside) { s.inside = true; s.ex = lastX; s.ey = lastY; }
    else if (!inside && s.inside) { s.inside = false; slice(s, s.ex, s.ey, x, y); }
  }
  lastX = x; lastY = y;
}

function bladeStart(x, y) {
  bladeDown = true; combo = 0; lastX = x; lastY = y;
  for (const s of shards) s.inside = pointInConvex(s.world, s.n, x, y) && false;
  trHead = (trHead + 1) % TRAIL; trX[trHead] = x; trY[trHead] = y; trT[trHead] = now;
}
function bladeEnd() {
  bladeDown = false;
  for (const s of shards) s.inside = false;
  if (combo >= 3) floatText(W / 2, H * 0.3, combo + ' in one stroke!', '#fff', true);
  combo = 0;
}

function loseLife(x, y, label) {
  lives--;
  flash = 1;
  cracks.push({ x: Math.max(30, Math.min(W - 30, x)), seed: Math.random() * 1000 });
  floatText(x, Math.min(y, GROUND - 30), label, '#ff8a70', true);
  updateHud();
  if (lives <= 0) gameOver();
}

// ---------- game flow ----------
function reset() {
  shards = []; score = 0; lives = START_LIVES; elapsed = 0; spawnT = 0.6;
  cracks = []; shake = 0; flash = 0; combo = 0; rng = mulberry32(Date.now());
  for (let i = 0; i < PMAX; i++) plife[i] = 0;
  for (const t of texts) t.life = 0;
  updateHud();
}
function startGame() {
  unlock(); reset(); state = 'play';
  titleOv.hidden = true; overOv.hidden = true; pauseOv.hidden = true;
  sfx.start(); cv.focus();
}
function pause() {
  if (state !== 'play') return;
  state = 'paused'; pauseOv.hidden = false; if (bladeDown) bladeEnd();
  $('resumeBtn').focus();
}
function resume() {
  if (state !== 'paused') return;
  state = 'play'; pauseOv.hidden = true; last = performance.now(); cv.focus();
}
function gameOver() {
  state = 'over';
  if (bladeDown) bladeEnd();
  const isBest = score > best;
  if (isBest) { best = score; localStorage.setItem(BEST_KEY, String(best)); }
  bestEl.textContent = best;
  $('finalScore').textContent = score;
  $('finalNote').textContent = isBest && score > 0 ? 'New best!' : 'Best: ' + best;
  $('finalTime').textContent = Math.floor(elapsed) + 's survived';
  sfx.over();
  setTimeout(() => { if (state === 'over') { overOv.hidden = false; $('againBtn').focus(); } }, 700);
}
function updateHud() {
  scoreEl.textContent = score;
  livesEl.textContent = '◆'.repeat(Math.max(0, lives)) + '◇'.repeat(Math.max(0, START_LIVES - lives));
  livesEl.setAttribute('aria-label', lives + ' lives left');
}

// ---------- update ----------
function update(dt) {
  elapsed += dt;
  const d = difficulty(elapsed);
  spawnT -= dt;
  if (spawnT <= 0) {
    spawn();
    if (Math.random() < d.multi) spawn();
    spawnT = d.spawnEvery * (0.8 + Math.random() * 0.4);
  }
  // keyboard blade
  if (kbActive) {
    const sp = 560 * dt;
    let mx = 0, my = 0;
    if (keys.ArrowLeft || keys.KeyA) mx -= 1;
    if (keys.ArrowRight || keys.KeyD) mx += 1;
    if (keys.ArrowUp || keys.KeyW) my -= 1;
    if (keys.ArrowDown || keys.KeyS) my += 1;
    if (mx || my) {
      const l = Math.hypot(mx, my);
      kbX = Math.max(0, Math.min(W, kbX + mx / l * sp));
      kbY = Math.max(0, Math.min(H, kbY + my / l * sp));
      if (kbCut) bladeTo(kbX, kbY);
    }
  }
  for (let i = 0; i < shards.length; i++) {
    const s = shards[i];
    if (s.dead) continue;
    const fall = d.speed;
    s.vy += (fall - s.vy) * Math.min(1, dt * 1.6);
    s.vx *= 1 - Math.min(1, dt * 0.8);
    s.x += s.vx * dt; s.y += s.vy * dt; s.ang += s.spin * dt;
    s.spin *= 1 - Math.min(1, dt * 0.3);
    if (s.flash > 0) s.flash -= dt * 4;
    if (s.pop > 0) s.pop -= dt * 3;
    updateWorld(s);
    // side walls
    let mnx = Infinity, mxx = -Infinity;
    for (let k = 0; k < s.n; k++) { const v = s.world[2 * k]; if (v < mnx) mnx = v; if (v > mxx) mxx = v; }
    if (mnx < 0 && s.vx < 0) { s.vx = -s.vx * 0.7; s.x -= mnx; }
    else if (mxx > W && s.vx > 0) { s.vx = -s.vx * 0.7; s.x -= mxx - W; }
    if (maxY(s.world, s.n) > GROUND) {
      s.dead = true;
      if (s.kind === 'cinder') {
        emit(s.x, GROUND, 14, '#ff6a3d', 90, 2, 0.5); sfx.fizz();
      } else {
        const pal = s.kind === 'gold' ? GOLD : HUES[s.hue];
        emit(s.x, GROUND, 40, pal.fill, 260, 4, 0.8);
        shake = Math.max(shake, 14); sfx.crack();
        if (state === 'play') loseLife(s.x, GROUND, 'CRACK');
      }
    }
  }
  // compact
  let j = 0;
  for (let i = 0; i < shards.length; i++) if (!shards[i].dead) shards[j++] = shards[i];
  shards.length = j;
}

function updateFx(dt) {
  for (let i = 0; i < PMAX; i++) {
    if (plife[i] <= 0) continue;
    plife[i] -= dt;
    pvy[i] += 360 * dt;
    pvx[i] *= 1 - dt * 1.5;
    px[i] += pvx[i] * dt; py[i] += pvy[i] * dt;
  }
  for (const t of texts) if (t.life > 0) { t.life -= dt * 0.9; t.y -= 40 * dt; }
  shake *= Math.pow(0.002, dt);
  if (shake < 0.2) shake = 0;
  if (flash > 0) flash -= dt * 2.5;
}

// ---------- render ----------
let cw = 0, ch = 0, dpr = 1, scale = 1, ox = 0, oy = 0;
let bgGrad = null, dark = true;
const stars = [];
for (let i = 0; i < 70; i++) stars.push({ x: Math.random(), y: Math.random(), r: Math.random() * 1.4 + 0.3, tw: Math.random() * 6 });
const mq = matchMedia('(prefers-color-scheme: light)');

function resize() {
  const r = cv.getBoundingClientRect();
  dpr = Math.min(2, window.devicePixelRatio || 1);
  cw = r.width; ch = r.height;
  cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr);
  scale = Math.min(cw / W, ch / H);
  ox = (cw - W * scale) / 2; oy = (ch - H * scale) / 2;
  dark = !mq.matches;
  bgGrad = g.createLinearGradient(0, 0, 0, ch);
  if (dark) { bgGrad.addColorStop(0, '#120d2b'); bgGrad.addColorStop(1, '#2a1640'); }
  else { bgGrad.addColorStop(0, '#dfe6ff'); bgGrad.addColorStop(1, '#f6e3f1'); }
}
window.addEventListener('resize', resize);
mq.addEventListener?.('change', resize);

function drawShard(s, t) {
  const Wd = s.world, n = s.n;
  const pal = s.kind === 'gold' ? GOLD : s.kind === 'cinder' ? null : HUES[s.hue];
  g.beginPath();
  g.moveTo(Wd[0], Wd[1]);
  for (let k = 1; k < n; k++) g.lineTo(Wd[2 * k], Wd[2 * k + 1]);
  g.closePath();
  if (!pal) {
    const pulse = 0.5 + 0.5 * Math.sin(t * 8 + s.x);
    g.fillStyle = dark ? '#1b0f18' : '#2d1a22';
    g.fill();
    g.lineWidth = 2.5; g.strokeStyle = `rgba(255,${90 + pulse * 60 | 0},50,${0.6 + pulse * 0.4})`;
    g.stroke();
    g.fillStyle = `rgba(255,${80 + pulse * 80 | 0},40,0.9)`;
    g.beginPath(); g.arc(s.x, s.y, 5 + pulse * 4, 0, Math.PI * 2); g.fill();
    // spikes
    g.strokeStyle = 'rgba(255,120,60,0.7)'; g.lineWidth = 1.5;
    g.beginPath();
    for (let k = 0; k < n; k++) {
      const vx = Wd[2 * k], vy = Wd[2 * k + 1];
      g.moveTo(vx, vy); g.lineTo(vx + (vx - s.x) * 0.25, vy + (vy - s.y) * 0.25);
    }
    g.stroke();
    return;
  }
  g.fillStyle = pal.fill; g.globalAlpha = 0.88; g.fill(); g.globalAlpha = 1;
  // facets: triangles from centroid alternate shading
  for (let k = 0; k < n; k += 2) {
    const j = (k + 1) % n;
    g.beginPath(); g.moveTo(s.x, s.y); g.lineTo(Wd[2 * k], Wd[2 * k + 1]); g.lineTo(Wd[2 * j], Wd[2 * j + 1]); g.closePath();
    g.fillStyle = pal.deep; g.globalAlpha = 0.28; g.fill(); g.globalAlpha = 1;
  }
  g.beginPath();
  g.moveTo(Wd[0], Wd[1]);
  for (let k = 1; k < n; k++) g.lineTo(Wd[2 * k], Wd[2 * k + 1]);
  g.closePath();
  g.lineWidth = 2; g.strokeStyle = pal.edge; g.stroke();
  if (s.flash > 0) { g.fillStyle = `rgba(255,255,255,${s.flash * 0.7})`; g.fill(); }
  if (s.kind === 'gold') {
    const tw = 0.5 + 0.5 * Math.sin(t * 6 + s.y * 0.05);
    g.fillStyle = `rgba(255,255,255,${tw})`;
    g.beginPath(); g.arc(s.x + 6, s.y - 6, 2 + tw * 2, 0, Math.PI * 2); g.fill();
  }
}

function crackPath(c) {
  let x = c.x, y = GROUND;
  g.moveTo(x, y);
  let seed = c.seed;
  for (let i = 0; i < 5; i++) {
    seed = (seed * 9301 + 49297) % 233280;
    x += (seed / 233280 - 0.5) * 30; y += 7;
    g.lineTo(x, y);
  }
}

function render(t) {
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = bgGrad; g.fillRect(0, 0, cw, ch);
  // stars across the whole screen
  g.fillStyle = dark ? '#ffffff' : '#7a6aa8';
  for (const s of stars) {
    g.globalAlpha = (dark ? 0.25 : 0.18) + 0.25 * Math.sin(t * 1.3 + s.tw);
    g.fillRect(s.x * cw, s.y * ch, s.r, s.r);
  }
  g.globalAlpha = 1;
  const sx = shake ? (Math.random() - 0.5) * shake : 0, sy = shake ? (Math.random() - 0.5) * shake : 0;
  g.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * (ox + sx), dpr * (oy + sy));
  // field frame
  g.fillStyle = dark ? 'rgba(255,255,255,0.03)' : 'rgba(40,20,80,0.04)';
  g.fillRect(0, 0, W, H);
  // ground
  const grd = dark ? '#3b2a63' : '#b8a8de';
  g.fillStyle = grd; g.fillRect(0, GROUND, W, H - GROUND);
  g.fillStyle = dark ? 'rgba(160,140,255,0.6)' : 'rgba(90,60,170,0.6)';
  g.fillRect(0, GROUND - 2, W, 3);
  if (cracks.length) {
    g.strokeStyle = '#ff7a5c'; g.lineWidth = 2.5; g.beginPath();
    for (const c of cracks) crackPath(c);
    g.stroke();
  }
  for (let i = 0; i < shards.length; i++) {
    const s = shards[i];
    if (s.pop > 0) {
      const k = 1 + s.pop * 0.25;
      g.save(); g.translate(s.x, s.y); g.scale(1 / k, k); g.translate(-s.x, -s.y);
      drawShard(s, t); g.restore();
    } else drawShard(s, t);
  }
  // particles
  for (let i = 0; i < PMAX; i++) {
    if (plife[i] <= 0) continue;
    g.globalAlpha = plife[i] / pmax[i];
    g.fillStyle = pcol[i];
    const z = psize[i];
    g.fillRect(px[i] - z / 2, py[i] - z / 2, z, z);
  }
  g.globalAlpha = 1;
  // blade trail
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (let k = 0; k < TRAIL - 1; k++) {
    const a = (trHead - k + TRAIL) % TRAIL, b = (a - 1 + TRAIL) % TRAIL;
    const age = now - trT[a];
    if (age > 0.16 || now - trT[b] > 0.2) break;
    const f = 1 - age / 0.16;
    g.strokeStyle = dark ? `rgba(255,255,255,${f})` : `rgba(60,30,120,${f})`;
    g.lineWidth = 1 + f * 6;
    g.beginPath(); g.moveTo(trX[a], trY[a]); g.lineTo(trX[b], trY[b]); g.stroke();
  }
  if (kbActive && state === 'play') {
    g.strokeStyle = kbCut ? '#ffd36b' : (dark ? 'rgba(255,255,255,0.7)' : 'rgba(60,30,120,0.7)');
    g.lineWidth = 2;
    g.beginPath(); g.arc(kbX, kbY, kbCut ? 7 : 10, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(kbX - 15, kbY); g.lineTo(kbX - 11, kbY); g.moveTo(kbX + 11, kbY); g.lineTo(kbX + 15, kbY);
    g.moveTo(kbX, kbY - 15); g.lineTo(kbX, kbY - 11); g.moveTo(kbX, kbY + 11); g.lineTo(kbX, kbY + 15); g.stroke();
  }
  // texts
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const tx of texts) {
    if (tx.life <= 0) continue;
    g.globalAlpha = Math.min(1, tx.life * 2);
    g.font = (tx.big ? '800 26px' : '700 16px') + ' system-ui, sans-serif';
    g.lineWidth = 4; g.strokeStyle = dark ? 'rgba(10,5,30,0.7)' : 'rgba(255,255,255,0.8)';
    g.strokeText(tx.s, tx.x, tx.y); g.fillStyle = dark ? tx.color : '#3a1f6e'; g.fillText(tx.s, tx.x, tx.y);
  }
  g.globalAlpha = 1;
  if (flash > 0) {
    g.fillStyle = `rgba(${flashColor},${flash * 0.25})`; g.fillRect(0, 0, W, H);
  }
}

// ---------- loop ----------
let last = performance.now();
function frame(ts) {
  let dt = (ts - last) / 1000; last = ts;
  if (dt > 0.05) dt = 0.05;
  now = ts / 1000;
  if (state === 'play') update(dt);
  if (state !== 'paused') updateFx(dt);
  render(now);
  requestAnimationFrame(frame);
}

// ---------- input ----------
function toWorld(e) {
  const r = cv.getBoundingClientRect();
  return [(e.clientX - r.left - ox) / scale, (e.clientY - r.top - oy) / scale];
}
cv.addEventListener('pointerdown', (e) => {
  if (state !== 'play') return;
  e.preventDefault();
  kbActive = false;
  cv.setPointerCapture?.(e.pointerId);
  const [x, y] = toWorld(e); bladeStart(x, y);
});
cv.addEventListener('pointermove', (e) => {
  if (!bladeDown || kbCut) return;
  const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : null;
  if (evs && evs.length > 1) for (const ce of evs) { const [x, y] = toWorld(ce); bladeTo(x, y); }
  else { const [x, y] = toWorld(e); bladeTo(x, y); }
});
const endPtr = () => { if (bladeDown && !kbCut) bladeEnd(); };
cv.addEventListener('pointerup', endPtr);
cv.addEventListener('pointercancel', endPtr);

window.addEventListener('keydown', (e) => {
  const c = e.code;
  if (c === 'KeyM') { toggleMute(); return; }
  if (state === 'title' || state === 'over') {
    if ((c === 'Enter' || c === 'Space') && document.activeElement?.tagName !== 'BUTTON') { e.preventDefault(); startGame(); }
    return;
  }
  if (c === 'Escape' || c === 'KeyP') { e.preventDefault(); state === 'paused' ? resume() : pause(); return; }
  if (c === 'KeyR') { startGame(); return; }
  if (state !== 'play') return;
  if (c.startsWith('Arrow') || c === 'KeyW' || c === 'KeyA' || c === 'KeyS' || c === 'KeyD' || c === 'Space') {
    e.preventDefault();
    keys[c] = true;
    if (!kbActive) { kbActive = true; }
    if (c === 'Space' && !kbCut) { kbCut = true; bladeStart(kbX, kbY); }
  }
});
window.addEventListener('keyup', (e) => {
  keys[e.code] = false;
  if (e.code === 'Space' && kbCut) { kbCut = false; bladeEnd(); }
});

function toggleMute() {
  setMuted(!isMuted());
  muteBtn.textContent = isMuted() ? '🔇' : '🔊';
  muteBtn.setAttribute('aria-label', isMuted() ? 'Unmute sound' : 'Mute sound');
  if (!isMuted()) unlock();
}
muteBtn.textContent = isMuted() ? '🔇' : '🔊';
muteBtn.setAttribute('aria-label', isMuted() ? 'Unmute sound' : 'Mute sound');
muteBtn.addEventListener('click', toggleMute);
pauseBtn.addEventListener('click', () => (state === 'paused' ? resume() : pause()));
$('playBtn').addEventListener('click', startGame);
$('againBtn').addEventListener('click', startGame);
$('resumeBtn').addEventListener('click', resume);
$('restartBtn').addEventListener('click', startGame);
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; if (kbCut) { kbCut = false; bladeEnd(); } });

// title-screen demo crystals drift by in the background
function demo() {
  if (state === 'title' && shards.length < 4) {
    const sp = rollSpawn(rng, 0);
    const s = makeShard(sp.kind, sp.hue, sp.x, sp.y, sp.shape, sp.vx, 30, sp.spin);
    shards.push(s);
  }
  if (state === 'title') {
    for (const s of shards) { s.y += 30 * 0.05; s.ang += s.spin * 0.05; updateWorld(s); if (s.y > H + 80) s.dead = true; }
    shards = shards.filter((s) => !s.dead);
  }
}
setInterval(demo, 50);

resize();
updateHud();
requestAnimationFrame(frame);
