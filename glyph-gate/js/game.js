// Glyph Gate — rendering, input and game flow.
import * as L from './logic.js';
import { sfx, unlock, isMuted, setMuted } from './audio.js';

const $ = (id) => document.getElementById(id);
const cv = $('game');
const ctx = cv.getContext('2d');
const BEST_KEY = 'glyph-gate:best';

// ---------- palette (light / dark aware) ----------
const DARK = {
  sky0: '#0d0820', sky1: '#2a1648', sky2: '#5a2a5e', star: '#ffffff', tunnel: 'rgba(190,160,255,0.14)',
  stone: '#6c5f86', stoneHi: '#9a8cb4', stoneLo: '#3e3456', seam: 'rgba(20,10,40,0.45)',
  voidC: '#0a0518', voidEdge: '#c7a8ff', glyph: '#ffc45c', glyphHi: '#fff1c9', glyphGlow: 'rgba(255,196,92,0.28)',
  lock: '#7dffc8', lockGlow: 'rgba(125,255,200,0.35)', frame: 'rgba(255,255,255,0.10)', danger: '#ff5d73', text: '#fff6e0',
};
const LIGHT = {
  sky0: '#fbe7c6', sky1: '#f4c99a', sky2: '#e79b7a', star: '#ffffff', tunnel: 'rgba(120,60,40,0.12)',
  stone: '#b99a78', stoneHi: '#e0c7a5', stoneLo: '#7d6248', seam: 'rgba(70,40,20,0.30)',
  voidC: '#3a2032', voidEdge: '#ffd9a0', glyph: '#e2582a', glyphHi: '#ffd2a8', glyphGlow: 'rgba(226,88,42,0.25)',
  lock: '#1f9e74', lockGlow: 'rgba(31,158,116,0.30)', frame: 'rgba(60,30,40,0.14)', danger: '#d32f4f', text: '#2b1d3a',
};
const mq = matchMedia('(prefers-color-scheme: light)');
let C = mq.matches ? LIGHT : DARK;
mq.addEventListener?.('change', () => { C = mq.matches ? LIGHT : DARK; buildBackground(); });

// ---------- layout ----------
let W = 0, H = 0, DPR = 1, cell = 40, bcx = 0, bcy = 0;
const bg = document.createElement('canvas');
const bgx = bg.getContext('2d');
const coarse = matchMedia('(pointer: coarse)').matches;

function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  const top = 64, bottom = coarse ? 140 : 24;
  const availH = Math.max(160, H - top - bottom);
  cell = Math.floor(Math.min((W - 16) / (L.COLS + 1.4), availH / (L.ROWS + 1.6)));
  bcx = W / 2; bcy = top + availH / 2;
  buildBackground();
}

function buildBackground() {
  bg.width = cv.width; bg.height = cv.height;
  bgx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const g = bgx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, C.sky0); g.addColorStop(0.6, C.sky1); g.addColorStop(1, C.sky2);
  bgx.fillStyle = g; bgx.fillRect(0, 0, W, H);
  const r = L.makeRng(1234);
  bgx.fillStyle = C.star;
  for (let i = 0; i < 90; i++) {
    bgx.globalAlpha = 0.15 + r() * 0.5;
    const s = r() < 0.15 ? 2 : 1;
    bgx.fillRect(r() * W, r() * H * 0.8, s, s);
  }
  bgx.globalAlpha = 1;
  // Tunnel rays toward the vanishing point.
  bgx.strokeStyle = C.tunnel; bgx.lineWidth = 1;
  bgx.beginPath();
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    bgx.moveTo(bcx, bcy);
    bgx.lineTo(bcx + Math.cos(a) * W * 1.5, bcy + Math.sin(a) * H * 1.5);
  }
  bgx.stroke();
}

// ---------- particles (preallocated pool) ----------
const PMAX = 360;
const px = new Float32Array(PMAX), py = new Float32Array(PMAX), pvx = new Float32Array(PMAX), pvy = new Float32Array(PMAX);
const plife = new Float32Array(PMAX), pmax = new Float32Array(PMAX), psize = new Float32Array(PMAX), pcol = new Uint8Array(PMAX);
let pHead = 0;
function spawn(x, y, vx, vy, life, size, col) {
  const i = pHead; pHead = (pHead + 1) % PMAX;
  px[i] = x; py[i] = y; pvx[i] = vx; pvy[i] = vy; plife[i] = life; pmax[i] = life; psize[i] = size; pcol[i] = col;
}
function burst(x, y, n, speed, col, size = 4, life = 0.7) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.7);
    spawn(x, y, Math.cos(a) * s, Math.sin(a) * s, life * (0.6 + Math.random() * 0.6), size * (0.5 + Math.random()), col);
  }
}
function colorOf(i) { return i === 0 ? C.glyph : i === 1 ? C.lock : i === 2 ? C.stone : i === 3 ? C.stoneHi : C.danger; }

// Floating texts (small fixed pool).
const texts = [];
for (let i = 0; i < 6; i++) texts.push({ s: '', x: 0, y: 0, t: 0, col: 0, big: false });
let tHead = 0;
function floatText(s, x, y, col, big = false) {
  const o = texts[tHead]; tHead = (tHead + 1) % texts.length;
  o.s = s; o.x = x; o.y = y; o.t = 1.1; o.col = col; o.big = big;
}

// ---------- game state ----------
let state = 'title'; // title | play | paused | over
let rng = Math.random;
let level = 0, score = 0, shields = L.MAX_SHIELDS, streak = 0, bestStreak = 0, best = 0;
let gate = null, piece = null, t = 0, dur = 5, phase = 'approach', phaseT = 0;
let dashing = false, dashFrac = 0, fitIdx = -1, passedHole = -1;
let shake = 0, flash = 0, flashCol = 0;
// tweens for juice
let rotAnim = 0, offX = 0, offY = 0, squash = 0, crashSquash = 0, time = 0;

try { best = parseInt(localStorage.getItem(BEST_KEY), 10) || 0; } catch { best = 0; }

function setHud() {
  $('score').textContent = score;
  $('gate').textContent = level + 1;
  $('lives').textContent = '◆'.repeat(shields) + '◇'.repeat(Math.max(0, L.MAX_SHIELDS - shields));
}

function show(id) {
  for (const o of ['title', 'paused', 'over']) $(o).classList.toggle('show', o === id);
  const btn = id && $(id).querySelector('button.primary');
  if (btn) btn.focus({ preventScroll: true });
}

function startGame() {
  unlock();
  rng = L.makeRng((Math.random() * 2 ** 32) >>> 0);
  level = 0; score = 0; shields = L.MAX_SHIELDS; streak = 0; bestStreak = 0;
  pHead = 0; plife.fill(0);
  for (const o of texts) o.t = 0;
  newGate();
  state = 'play';
  show(null);
  setHud();
  sfx.start();
}

function newGate() {
  gate = L.generateGate(rng, level);
  piece = { cells: gate.piece.cells, x: gate.piece.x, y: gate.piece.y };
  t = 0; dur = gate.time; phase = 'approach'; phaseT = 0;
  dashing = false; dashFrac = 0; passedHole = -1; crashSquash = 0;
  fitIdx = L.checkFit(piece, gate);
  setHud();
}

function pause() {
  if (state !== 'play') return;
  state = 'paused'; show('paused');
}
function resume() {
  if (state !== 'paused') return;
  unlock(); state = 'play'; show(null); last = performance.now();
}
function toTitle() {
  state = 'title'; $('bestTitle').textContent = best; show('title');
}
function gameOver() {
  state = 'over';
  const isBest = score > best;
  if (isBest) { best = score; try { localStorage.setItem(BEST_KEY, String(best)); } catch { /* ignore */ } }
  $('finalScore').textContent = score;
  $('overInfo').textContent = `${level} gate${level === 1 ? '' : 's'} reached · best streak ${bestStreak} · best ${best}`;
  $('newBest').hidden = !isBest;
  show('over');
  sfx.over();
}

// ---------- actions ----------
function afterMove() {
  const f = L.checkFit(piece, gate);
  if (f >= 0 && fitIdx < 0) {
    sfx.lock();
    const cx = bx() + (piece.x + 0.5) * cell, cy = by() + (piece.y + 0.5) * cell;
    burst(cx, cy, 10, 160, 1, 3, 0.4);
  }
  fitIdx = f;
}
function canAct() { return state === 'play' && phase === 'approach'; }

function move(dx, dy) {
  if (!canAct()) return;
  const m = L.movePiece(piece, dx, dy);
  if (!m) { sfx.bump(); offX = -dx * cell * 0.12; offY = -dy * cell * 0.12; return; }
  piece = m;
  offX -= dx * cell; offY -= dy * cell;
  squash = dx ? 0.18 : -0.18;
  sfx.move();
  afterMove();
}
function rotate() {
  if (!canAct()) return;
  const before = piece;
  piece = L.rotatePiece(piece);
  // Keep the visual centre continuous; the angle tween does the rest.
  const ob = L.bounds(before.cells), nb = L.bounds(piece.cells);
  offX += ((before.x + ob.w / 2) - (piece.x + nb.w / 2)) * cell;
  offY += ((before.y + ob.h / 2) - (piece.y + nb.h / 2)) * cell;
  rotAnim = -Math.PI / 2;
  sfx.rotate();
  afterMove();
}
function dash() {
  if (!canAct() || dashing) return;
  dashing = true;
  dashFrac = 1 - t / dur;
  sfx.dash();
  shake = Math.max(shake, 4);
}

function resolve() {
  const idx = L.checkFit(piece, gate);
  const cx = bx() + piece.x * cell, cy = by() + piece.y * cell;
  if (idx >= 0) {
    const pts = L.scoreFor(level, streak, dashing ? dashFrac : 0);
    score += pts; streak++; bestStreak = Math.max(bestStreak, streak);
    const before = shields;
    shields = L.shieldsAfterPass(shields, streak);
    passedHole = idx; phase = 'pass'; phaseT = 0;
    for (const [x, y] of piece.cells) burst(cx + (x + 0.5) * cell, cy + (y + 0.5) * cell, 9, 320, 0, 5, 0.8);
    const label = dashing && dashFrac > 0.4 ? `DASH +${pts}` : `+${pts}`;
    floatText(label, bcx, by() - cell * 0.4, 0, dashing);
    if (streak > 1) floatText(`streak ×${streak}`, bcx, by() + L.ROWS * cell + cell * 0.6, 1);
    if (shields > before) { floatText('+ shield', bcx, bcy, 1, true); sfx.shield(); }
    flash = 0.35; flashCol = 0;
    shake = Math.max(shake, dashing ? 9 : 4);
    sfx.pass(streak);
  } else {
    shields--; streak = 0;
    phase = 'crash'; phaseT = 0;
    shake = 22; flash = 0.5; flashCol = 4; crashSquash = 1;
    for (let i = 0; i < 40; i++) {
      const gx = bx() + Math.random() * L.COLS * cell, gy = by() + Math.random() * L.ROWS * cell;
      spawn(gx, gy, (gx - bcx) * 3 + (Math.random() - 0.5) * 200, (gy - bcy) * 3 - 120 * Math.random(), 0.9, 4 + Math.random() * 9, Math.random() < 0.5 ? 2 : 3);
    }
    for (const [x, y] of piece.cells) burst(cx + (x + 0.5) * cell, cy + (y + 0.5) * cell, 5, 220, 4, 4, 0.6);
    floatText('CRACK!', bcx, bcy, 4, true);
    sfx.crash();
    if (navigator.vibrate) { try { navigator.vibrate(80); } catch { /* ignore */ } }
  }
  setHud();
}

// ---------- update ----------
function update(dt) {
  time += dt;
  if (state === 'play') {
    if (phase === 'approach') {
      t += dt * (dashing ? 7 : 1);
      if (dashing && Math.random() < 0.9) {
        const a = Math.random() * Math.PI * 2, r = Math.max(W, H) * 0.25;
        spawn(bcx + Math.cos(a) * r, bcy + Math.sin(a) * r, Math.cos(a) * 1400, Math.sin(a) * 1400, 0.35, 2, 3);
      }
      if (t >= dur) { t = dur; resolve(); }
    } else {
      phaseT += dt;
      if (phaseT >= 0.65) {
        level++;
        if (shields <= 0) { gameOver(); } else newGate();
      }
    }
  }
  const k = Math.exp(-dt * 18);
  offX *= k; offY *= k; rotAnim *= Math.exp(-dt * 16); squash *= Math.exp(-dt * 12);
  crashSquash *= Math.exp(-dt * 6);
  shake *= Math.exp(-dt * 9); if (shake < 0.2) shake = 0;
  flash = Math.max(0, flash - dt * 1.6);
  for (let i = 0; i < PMAX; i++) {
    if (plife[i] <= 0) continue;
    plife[i] -= dt;
    px[i] += pvx[i] * dt; py[i] += pvy[i] * dt;
    pvx[i] *= 0.96; pvy[i] = pvy[i] * 0.96 + 420 * dt;
  }
  for (const o of texts) if (o.t > 0) { o.t -= dt; o.y -= 40 * dt; }
}

// ---------- drawing ----------
function bx() { return bcx - (L.COLS * cell) / 2; }
function by() { return bcy - (L.ROWS * cell) / 2; }

function drawWall(s, alpha) {
  if (!gate || alpha <= 0) return;
  const cs = cell * s;
  const ox = bcx - (L.COLS * cs) / 2, oy = bcy - (L.ROWS * cs) / 2;
  const m = cs * 0.7;
  ctx.globalAlpha = alpha;
  // stone slab with bevel
  ctx.fillStyle = C.stoneLo;
  ctx.fillRect(ox - m, oy - m + cs * 0.12, L.COLS * cs + 2 * m, L.ROWS * cs + 2 * m);
  ctx.fillStyle = C.stone;
  ctx.fillRect(ox - m, oy - m, L.COLS * cs + 2 * m, L.ROWS * cs + 2 * m);
  ctx.fillStyle = C.stoneHi;
  ctx.fillRect(ox - m, oy - m, L.COLS * cs + 2 * m, Math.max(1, cs * 0.08));
  // brick seams (offset every other row)
  ctx.strokeStyle = C.seam; ctx.lineWidth = Math.max(1, cs * 0.05);
  ctx.beginPath();
  for (let r = 0; r <= L.ROWS; r++) { ctx.moveTo(ox - m, oy + r * cs); ctx.lineTo(ox + L.COLS * cs + m, oy + r * cs); }
  for (let r = -1; r <= L.ROWS; r++) {
    const off = (r & 1) ? cs : 0;
    const y0 = Math.max(oy - m, oy + r * cs), y1 = Math.min(oy + L.ROWS * cs + m, oy + (r + 1) * cs);
    for (let c = -1; c <= L.COLS; c += 2) {
      const x = ox + c * cs + off;
      if (x < ox - m || x > ox + L.COLS * cs + m) continue;
      ctx.moveTo(x, y0); ctx.lineTo(x, y1);
    }
  }
  ctx.stroke();
  // holes
  const pulse = 0.5 + 0.5 * Math.sin(time * 6);
  for (let h = 0; h < gate.holes.length; h++) {
    const hole = gate.holes[h];
    const lit = h === fitIdx && phase === 'approach';
    for (const [x, y] of hole.cells) {
      const hx = ox + (hole.x + x) * cs, hy = oy + (hole.y + y) * cs;
      ctx.fillStyle = C.voidC;
      ctx.fillRect(hx - 0.5, hy - 0.5, cs + 1, cs + 1);
    }
    // inner rim: draw edges that border stone
    ctx.strokeStyle = lit ? C.lock : C.voidEdge;
    ctx.globalAlpha = alpha * (lit ? 0.7 + 0.3 * pulse : 0.55);
    ctx.lineWidth = Math.max(1, cs * 0.07);
    ctx.beginPath();
    for (const [x, y] of hole.cells) {
      const hx = ox + (hole.x + x) * cs, hy = oy + (hole.y + y) * cs;
      if (!hasCell(hole.cells, x, y - 1)) { ctx.moveTo(hx, hy); ctx.lineTo(hx + cs, hy); }
      if (!hasCell(hole.cells, x, y + 1)) { ctx.moveTo(hx, hy + cs); ctx.lineTo(hx + cs, hy + cs); }
      if (!hasCell(hole.cells, x - 1, y)) { ctx.moveTo(hx, hy); ctx.lineTo(hx, hy + cs); }
      if (!hasCell(hole.cells, x + 1, y)) { ctx.moveTo(hx + cs, hy); ctx.lineTo(hx + cs, hy + cs); }
    }
    ctx.stroke();
    ctx.globalAlpha = alpha;
  }
  ctx.globalAlpha = 1;
}
function hasCell(cells, x, y) {
  for (let i = 0; i < cells.length; i++) if (cells[i][0] === x && cells[i][1] === y) return true;
  return false;
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function drawPiece() {
  if (!piece) return;
  const b = L.bounds(piece.cells);
  const ox = bx() + piece.x * cell + offX, oy = by() + piece.y * cell + offY;
  const cx = ox + b.w * cell / 2, cy = oy + b.h * cell / 2;
  const locked = fitIdx >= 0 && phase === 'approach';
  const breathe = 1 + Math.sin(time * 5) * 0.02;
  let sx = (1 + squash) * breathe, sy = (1 - squash) * breathe;
  if (crashSquash > 0.01) { sx *= 1 + crashSquash * 0.35; sy *= 1 - crashSquash * 0.35; }
  let alpha = 1;
  if (phase === 'pass') { const k = Math.min(1, phaseT / 0.5); sx *= 1 - k * 0.6; sy *= 1 - k * 0.6; alpha = 1 - k; }
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(cx, cy); ctx.rotate(rotAnim); ctx.scale(sx, sy); ctx.translate(-cx, -cy);
  const pad = cell * 0.08, rr = cell * 0.18;
  // glow
  ctx.fillStyle = locked ? C.lockGlow : C.glyphGlow;
  for (const [x, y] of piece.cells) {
    roundRect(ox + x * cell - cell * 0.02, oy + y * cell - cell * 0.02, cell * 1.04, cell * 1.04, cell * 0.26); ctx.fill();
  }
  for (const [x, y] of piece.cells) {
    const gx = ox + x * cell + pad, gy = oy + y * cell + pad, s = cell - pad * 2;
    ctx.fillStyle = locked ? C.lock : C.glyph;
    roundRect(gx, gy, s, s, rr); ctx.fill();
    ctx.fillStyle = C.glyphHi;
    ctx.globalAlpha = alpha * 0.55;
    roundRect(gx + s * 0.18, gy + s * 0.14, s * 0.64, s * 0.2, s * 0.1); ctx.fill();
    ctx.globalAlpha = alpha;
  }
  ctx.restore();
}

function drawFrame(p) {
  const x0 = bx(), y0 = by();
  // faint grid dots on the front plane
  ctx.fillStyle = C.frame;
  for (let r = 0; r <= L.ROWS; r++) for (let c = 0; c <= L.COLS; c++) {
    ctx.fillRect(x0 + c * cell - 1.5, y0 + r * cell - 1.5, 3, 3);
  }
  // timer bar
  const w = L.COLS * cell, left = Math.max(0, 1 - p);
  ctx.fillStyle = C.frame;
  ctx.fillRect(x0, y0 - cell * 0.42, w, 5);
  const danger = left < 0.25;
  ctx.fillStyle = danger ? C.danger : (fitIdx >= 0 ? C.lock : C.glyph);
  ctx.fillRect(x0 + (w - w * left) / 2, y0 - cell * 0.42, w * left, 5);
  if (danger && phase === 'approach' && fitIdx < 0) {
    ctx.strokeStyle = C.danger;
    ctx.globalAlpha = 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(time * 20));
    ctx.lineWidth = 3;
    ctx.strokeRect(x0 - 6, y0 - 6, w + 12, L.ROWS * cell + 12);
    ctx.globalAlpha = 1;
  }
}

function render() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.drawImage(bg, 0, 0, W, H);
  let sxs = 0, sys = 0;
  if (shake > 0) { sxs = (Math.random() - 0.5) * shake; sys = (Math.random() - 0.5) * shake; }
  ctx.translate(sxs, sys);

  if (state === 'title' && !gate) {
    // Attract mode: a demo gate drifting in.
    demoTick();
  }
  if (gate) {
    const p = t / dur;
    if (phase === 'approach') {
      drawWall(L.wallScale(p), Math.min(1, 0.25 + p * 1.5));
      drawFrame(p);
      drawPiece();
    } else if (phase === 'pass') {
      drawFrame(1);
      drawPiece();
      drawWall(1 + phaseT * phaseT * 9, 1 - phaseT / 0.65);
    } else {
      drawFrame(1);
      drawWall(1 + Math.sin(phaseT * 40) * 0.01, 1 - phaseT / 0.65);
      drawPiece();
    }
  }

  // particles
  for (let i = 0; i < PMAX; i++) {
    if (plife[i] <= 0) continue;
    ctx.globalAlpha = Math.min(1, plife[i] / pmax[i] * 1.5);
    ctx.fillStyle = colorOf(pcol[i]);
    const s = psize[i];
    ctx.fillRect(px[i] - s / 2, py[i] - s / 2, s, s);
  }
  ctx.globalAlpha = 1;

  // floating texts
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const o of texts) {
    if (o.t <= 0) continue;
    ctx.globalAlpha = Math.min(1, o.t * 2);
    const sc = o.big ? 1 + Math.max(0, o.t - 0.9) * 2 : 1;
    ctx.font = `900 ${Math.round((o.big ? 30 : 20) * sc)}px ui-rounded, system-ui, sans-serif`;
    ctx.fillStyle = colorOf(o.col);
    ctx.fillText(o.s, o.x, o.y);
  }
  ctx.globalAlpha = 1;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

  if (flash > 0) {
    ctx.globalAlpha = flash * 0.5;
    ctx.fillStyle = flashCol === 4 ? C.danger : C.glyphHi;
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;
  }
}

// Title-screen attract loop (uses its own little gate so the screen isn't empty).
let demo = null, demoT = 0;
const demoRng = L.makeRng(42);
function demoTick() {
  if (!demo) { demo = L.generateGate(demoRng, 4 + Math.floor(demoRng() * 6)); demoT = 0; }
  demoT += 1 / 60;
  const p = (demoT % 4) / 4;
  if (demoT >= 4) demo = null;
  if (!demo) return;
  const saveGate = gate, saveFit = fitIdx;
  gate = demo; fitIdx = -1;
  drawWall(L.wallScale(p), Math.min(0.6, p));
  gate = saveGate; fitIdx = saveFit;
}

// ---------- loop ----------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  render();
  requestAnimationFrame(frame);
}

// ---------- input ----------
const KEYMAP = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  Space: 'rotate', KeyZ: 'rotate', KeyX: 'rotate', KeyQ: 'rotate', KeyE: 'rotate',
  Enter: 'dash', ShiftLeft: 'dash', ShiftRight: 'dash',
};
function act(a) {
  switch (a) {
    case 'left': move(-1, 0); break;
    case 'right': move(1, 0); break;
    case 'up': move(0, -1); break;
    case 'down': move(0, 1); break;
    case 'rotate': rotate(); break;
    case 'dash': dash(); break;
  }
}

window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyM') { toggleMute(); return; }
  if (state === 'play') {
    if (e.code === 'KeyP' || e.code === 'Escape') { pause(); e.preventDefault(); return; }
    if (e.code === 'KeyR') { startGame(); return; }
    const a = KEYMAP[e.code];
    if (a) { e.preventDefault(); if (!e.repeat || a !== 'dash') act(a); }
    return;
  }
  if (state === 'paused') {
    if (e.code === 'KeyP' || e.code === 'Escape') { resume(); e.preventDefault(); }
    else if (e.code === 'KeyR') startGame();
    return;
  }
  if ((state === 'title' || state === 'over') && (e.code === 'Space' || e.code === 'Enter') && document.activeElement === document.body) {
    e.preventDefault(); startGame();
  }
});

// Drag on the canvas slides the glyph cell by cell; a quick tap rotates.
let drag = null;
cv.addEventListener('pointerdown', (e) => {
  if (state !== 'play') return;
  unlock();
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, ax: 0, ay: 0, t: performance.now(), moved: false };
  cv.setPointerCapture?.(e.pointerId);
});
cv.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const step = Math.max(24, cell * 0.8);
  const tx = Math.round((e.clientX - drag.x) / step), ty = Math.round((e.clientY - drag.y) / step);
  while (drag.ax < tx) { move(1, 0); drag.ax++; drag.moved = true; }
  while (drag.ax > tx) { move(-1, 0); drag.ax--; drag.moved = true; }
  while (drag.ay < ty) { move(0, 1); drag.ay++; drag.moved = true; }
  while (drag.ay > ty) { move(0, -1); drag.ay--; drag.moved = true; }
});
function endDrag(e) {
  if (!drag || e.pointerId !== drag.id) return;
  const d = Math.hypot(e.clientX - drag.x, e.clientY - drag.y);
  if (!drag.moved && d < 14 && performance.now() - drag.t < 350) rotate();
  drag = null;
}
cv.addEventListener('pointerup', endDrag);
cv.addEventListener('pointercancel', () => { drag = null; });

for (const b of document.querySelectorAll('#pad .k')) {
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); unlock(); act(b.dataset.act); });
}

function toggleMute() {
  setMuted(!isMuted());
  syncMute();
  if (!isMuted()) { unlock(); sfx.move(); }
}
function syncMute() {
  const m = isMuted();
  $('muteBtn').classList.toggle('off', m);
  $('muteBtn').setAttribute('aria-label', m ? 'Unmute sound' : 'Mute sound');
  $('muteBtn').setAttribute('aria-pressed', String(m));
}

$('muteBtn').addEventListener('click', (e) => { toggleMute(); e.currentTarget.blur(); });
$('pauseBtn').addEventListener('click', (e) => { e.currentTarget.blur(); state === 'paused' ? resume() : pause(); });
$('playBtn').addEventListener('click', startGame);
$('resumeBtn').addEventListener('click', resume);
$('restartBtn').addEventListener('click', startGame);
$('quitBtn').addEventListener('click', () => { gate = null; toTitle(); });
$('againBtn').addEventListener('click', startGame);
$('overQuit').addEventListener('click', () => { gate = null; toTitle(); });

document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); else last = performance.now(); });
window.addEventListener('blur', pause);
window.addEventListener('resize', resize);

resize();
syncMute();
setHud();
$('bestTitle').textContent = best;
requestAnimationFrame(frame);
