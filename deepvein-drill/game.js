// Deepvein Drill — rendering, input and game flow.
import {
  COLS, T, EV, MAX_FUEL, KEEP_ABOVE, createState, getCell, move, tick, clearEvents,
  tickInterval, layerOf,
} from './logic.js';
import { sfx, unlock, isMuted, setMuted } from './audio.js';

const BEST_KEY = 'deepvein-drill:best';
const $ = (id) => document.getElementById(id);
const canvas = $('stage');
const g = canvas.getContext('2d', { alpha: false });
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- strata palettes ----------
const LAYERS = [
  { name: 'Topsoil', dirt: '#7a5236', dirt2: '#5f3f29', speck: '#9a6c48', tunnel: '#1f140e', wall: '#2c1c13', rock: '#8b8178' },
  { name: 'Red clay', dirt: '#9a5435', dirt2: '#7a3f27', speck: '#c07a52', tunnel: '#22110c', wall: '#331810', rock: '#93766a' },
  { name: 'Slate', dirt: '#4a5a74', dirt2: '#3a4760', speck: '#6c7f9c', tunnel: '#11151d', wall: '#1b2230', rock: '#8d96a6' },
  { name: 'Basalt', dirt: '#3f3b48', dirt2: '#302d38', speck: '#ff7b3a', tunnel: '#120f15', wall: '#1d1820', rock: '#7d7584' },
  { name: 'Crystal deep', dirt: '#5a3f7a', dirt2: '#46305f', speck: '#b58ef0', tunnel: '#140d1d', wall: '#21152e', rock: '#9a8bb0' },
];
const layerAt = (row) => LAYERS[layerOf(row) % LAYERS.length];
const GEM_COLORS = ['#5ef2d6', '#7fb8ff', '#ff7ad9'];
const GEM_LIGHT = ['#d6fff6', '#e0eeff', '#ffe0f5'];

// particle palette (index -> color)
const PCOL = ['#c7a27c', '#8b8178', '#5ef2d6', '#ffd36a', '#ff5a1f', '#ffe9c2', '#b58ef0', '#7fb8ff', '#ff7ad9'];
const GEM_PCOL = [2, 7, 8]; // particle colors matching GEM_COLORS
const P = { DIRT: 0, ROCK: 1, GEM: 2, FUEL: 3, LAVA: 4, SPARK: 5, CRYSTAL: 6 };

// ---------- state ----------
let s = createState(1);
let mode = 'title'; // title | play | paused | over
let acc = 0;
let cam = 0, px = s.col;
let shake = 0, squashY = 0, squashX = 0, flash = 0, flashColor = '#ff5a1f';
let time = 0, lowBeep = 0;
let dashHeld = false;
let layerBanner = 0, layerBannerText = '';
let W = 0, H = 0, dpr = 1, cs = 40, gridX = 0, drillY = 0;
let floatFont = '', bannerFont = '';
let best = loadBest();

function loadBest() {
  try {
    const v = JSON.parse(localStorage.getItem(BEST_KEY));
    if (v && typeof v.score === 'number') return v;
  } catch { /* ignore */ }
  return { score: 0, depth: 0 };
}
function saveBest() {
  try { localStorage.setItem(BEST_KEY, JSON.stringify(best)); } catch { /* ignore */ }
}

// ---------- particles (struct of arrays, no per-frame allocation) ----------
const PMAX = 500;
const pxs = new Float32Array(PMAX), pys = new Float32Array(PMAX), pvx = new Float32Array(PMAX), pvy = new Float32Array(PMAX);
const plife = new Float32Array(PMAX), pmax = new Float32Array(PMAX), psize = new Float32Array(PMAX);
const pcol = new Uint8Array(PMAX), pgrav = new Float32Array(PMAX);
let pnext = 0;
function emit(x, y, n, color, speed, size, life, grav = 1) {
  for (let i = 0; i < n; i++) {
    const k = pnext; pnext = (pnext + 1) % PMAX;
    const a = Math.random() * Math.PI * 2, v = speed * (0.35 + Math.random() * 0.65);
    pxs[k] = x; pys[k] = y; pvx[k] = Math.cos(a) * v; pvy[k] = Math.sin(a) * v - speed * 0.3;
    plife[k] = pmax[k] = life * (0.6 + Math.random() * 0.4);
    psize[k] = size * (0.5 + Math.random() * 0.7);
    pcol[k] = color; pgrav[k] = grav;
  }
}

// floating texts
const FMAX = 12;
const ftext = new Array(FMAX).fill(''), fx = new Float32Array(FMAX), fy = new Float32Array(FMAX), flife = new Float32Array(FMAX);
const fcolor = new Array(FMAX).fill('#fff');
let fnext = 0;
function floatText(text, x, y, color) {
  const k = fnext; fnext = (fnext + 1) % FMAX;
  ftext[k] = text; fx[k] = Math.max(cs * 1.4, Math.min(W - cs * 1.4, x)); fy[k] = y; flife[k] = 1; fcolor[k] = color;
}

// ---------- layout ----------
function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  const touch = $('touchControls');
  const bottomPad = touch.classList.contains('on') && matchMedia('(pointer: coarse)').matches ? 96 : 10;
  cs = Math.floor(Math.min((W - 16) / COLS, (H - 70 - bottomPad) / 11.5));
  cs = Math.max(28, Math.min(cs, 84));
  gridX = Math.round((W - cs * COLS) / 2);
  drillY = 64 + cs * 2.6;
  floatFont = '800 ' + Math.round(cs * 0.42) + 'px "Trebuchet MS", system-ui, sans-serif';
  bannerFont = '800 ' + Math.round(Math.min(34, cs * 0.7)) + 'px "Trebuchet MS", system-ui, sans-serif';
}
window.addEventListener('resize', resize);

const cellX = (c) => gridX + c * cs;
const rowY = (r) => drillY + (r - cam) * cs;
function hash(r, c) {
  let h = Math.imul(r, 374761393) ^ Math.imul(c + 7, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// ---------- drawing ----------
function drawCell(t, r, c, x, y, L) {
  const h = hash(r, c);
  switch (t) {
    case T.DIRT: {
      g.fillStyle = h < 0.5 ? L.dirt : L.dirt2;
      g.fillRect(x, y, cs + 0.5, cs + 0.5);
      g.fillStyle = L.speck;
      const s1 = cs * 0.08;
      g.fillRect(x + cs * (0.15 + h * 0.6), y + cs * (0.2 + hash(c, r) * 0.5), s1, s1);
      g.fillRect(x + cs * (0.7 - h * 0.4), y + cs * (0.65 + h * 0.2), s1 * 0.8, s1 * 0.8);
      break;
    }
    case T.ROCK: {
      g.fillStyle = L.dirt2;
      g.fillRect(x, y, cs + 0.5, cs + 0.5);
      const m = cs * 0.1;
      g.fillStyle = L.rock;
      g.beginPath();
      g.moveTo(x + m + h * m, y + cs * 0.35);
      g.lineTo(x + cs * 0.4, y + m);
      g.lineTo(x + cs - m, y + cs * 0.3 + h * m);
      g.lineTo(x + cs - m * 1.5, y + cs - m);
      g.lineTo(x + m * 1.5, y + cs - m * 1.2);
      g.closePath();
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.22)';
      g.beginPath();
      g.moveTo(x + cs * 0.4, y + m);
      g.lineTo(x + cs - m, y + cs * 0.3 + h * m);
      g.lineTo(x + cs * 0.5, y + cs * 0.4);
      g.closePath();
      g.fill();
      break;
    }
    case T.GEM: {
      const k = (h * 3) | 0;
      const pulse = 1 + Math.sin(time * 5 + h * 9) * 0.06;
      const cx = x + cs / 2, cy = y + cs / 2, rr = cs * 0.32 * pulse;
      g.fillStyle = 'rgba(94,242,214,0.12)';
      g.beginPath(); g.arc(cx, cy, rr * 1.6, 0, Math.PI * 2); g.fill();
      g.fillStyle = GEM_COLORS[k];
      g.beginPath();
      g.moveTo(cx, cy - rr); g.lineTo(cx + rr * 0.8, cy); g.lineTo(cx, cy + rr); g.lineTo(cx - rr * 0.8, cy);
      g.closePath(); g.fill();
      g.fillStyle = GEM_LIGHT[k];
      g.beginPath();
      g.moveTo(cx, cy - rr); g.lineTo(cx + rr * 0.4, cy - rr * 0.1); g.lineTo(cx - rr * 0.2, cy);
      g.closePath(); g.fill();
      break;
    }
    case T.FUEL: {
      const cx = x + cs / 2, cy = y + cs / 2, rr = cs * 0.3;
      g.fillStyle = 'rgba(255,181,58,0.18)';
      g.beginPath(); g.arc(cx, cy, rr * (1.5 + Math.sin(time * 6) * 0.15), 0, Math.PI * 2); g.fill();
      g.fillStyle = '#ffb53a';
      g.beginPath(); g.arc(cx, cy, rr, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#7a3e00';
      g.fillRect(cx - rr * 0.12, cy - rr * 0.55, rr * 0.24, rr * 1.1);
      g.fillRect(cx - rr * 0.55, cy - rr * 0.12, rr * 1.1, rr * 0.24);
      break;
    }
    case T.LAVA: {
      g.fillStyle = '#c2340f';
      g.fillRect(x, y, cs + 0.5, cs + 0.5);
      g.fillStyle = '#ff6a1f';
      const wob = Math.sin(time * 3 + h * 6) * cs * 0.06;
      g.fillRect(x + cs * 0.1, y + cs * 0.25 + wob, cs * 0.8, cs * 0.5);
      g.fillStyle = '#ffd36a';
      const b = (time * 0.8 + h) % 1;
      g.beginPath(); g.arc(x + cs * (0.25 + h * 0.5), y + cs * (0.8 - b * 0.6), cs * 0.08 * (1 - b), 0, Math.PI * 2); g.fill();
      break;
    }
    case T.BED: {
      g.fillStyle = '#211c27';
      g.fillRect(x, y, cs + 0.5, cs + 0.5);
      g.strokeStyle = '#4b4257';
      g.lineWidth = Math.max(1, cs * 0.05);
      g.beginPath();
      g.moveTo(x + cs * 0.1, y + cs * 0.1); g.lineTo(x + cs * 0.9, y + cs * 0.9);
      g.moveTo(x + cs * 0.9, y + cs * 0.1); g.lineTo(x + cs * 0.1, y + cs * 0.9);
      g.stroke();
      g.strokeStyle = '#15111a';
      g.strokeRect(x + 1, y + 1, cs - 2, cs - 2);
      break;
    }
    default: break;
  }
}

function drawWorld() {
  const firstRow = Math.max(0, Math.floor(cam - (drillY / cs)) - 1, s.depth - KEEP_ABOVE + 1);
  const lastRow = Math.min(s.generated, Math.ceil(cam + (H - drillY) / cs) + 1);

  // sky above the surface
  const surfY = rowY(0);
  if (surfY > 0) {
    g.fillStyle = '#2b4a6a';
    g.fillRect(0, 0, W, surfY);
    g.fillStyle = '#3f6d4a';
    g.fillRect(0, surfY - cs * 0.15, W, cs * 0.15);
  }

  // side walls and tunnel background, row by row so strata colors follow depth
  const topRowForBg = Math.floor(cam - drillY / cs) - 1;
  for (let r = Math.max(0, topRowForBg); r <= lastRow; r++) {
    const y = rowY(r);
    const L = layerAt(r);
    g.fillStyle = L.wall;
    g.fillRect(0, y, W, cs + 1);
    g.fillStyle = (r & 1) ? L.dirt2 : L.dirt;
    g.globalAlpha = 0.25;
    g.fillRect(0, y + cs * 0.3, gridX - 4, cs * 0.12);
    g.fillRect(gridX + cs * COLS + 4, y + cs * 0.6, W, cs * 0.12);
    g.globalAlpha = 1;
    if (r >= firstRow) {
      g.fillStyle = L.tunnel;
      g.fillRect(gridX, y, cs * COLS, cs + 1);
    } else {
      // rows we no longer keep: draw as dug-out shaft above the drill
      g.fillStyle = L.dirt2;
      g.fillRect(gridX, y, cs * COLS, cs + 1);
    }
  }
  // stratum boundary lines
  const firstLayer = layerOf(Math.max(0, topRowForBg));
  const lastLayer = layerOf(lastRow);
  for (let l = firstLayer + 1; l <= lastLayer; l++) {
    const y = rowY(l * 100);
    g.fillStyle = 'rgba(255,255,255,0.08)';
    g.fillRect(0, y - 1, W, 2);
  }

  for (let r = firstRow; r <= lastRow; r++) {
    const y = rowY(r);
    const L = layerAt(r);
    for (let c = 0; c < COLS; c++) {
      const t = getCell(s, r, c);
      if (t !== T.EMPTY) drawCell(t, r, c, cellX(c), y, L);
    }
  }

  // shaft edges
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.fillRect(gridX - 4, 0, 4, H);
  g.fillRect(gridX + cs * COLS, 0, 4, H);
}

function drawDrill() {
  const x = gridX + (px + 0.5) * cs;
  const y = drillY + cs * 0.5;
  const sx = 1 + squashX - squashY * 0.5, sy = 1 + squashY - squashX * 0.5;
  g.save();
  g.translate(x, y);
  // headlight
  g.fillStyle = 'rgba(255,230,160,0.08)';
  g.beginPath();
  g.moveTo(-cs * 0.2, cs * 0.3);
  g.lineTo(cs * 0.2, cs * 0.3);
  g.lineTo(cs * 0.9, cs * 3.2);
  g.lineTo(-cs * 0.9, cs * 3.2);
  g.closePath(); g.fill();
  g.scale(sx, sy);
  const w = cs * 0.62;
  // cab
  g.fillStyle = '#e0a64a';
  g.beginPath();
  g.roundRect(-w / 2, -cs * 0.52, w, cs * 0.5, cs * 0.1);
  g.fill();
  g.fillStyle = '#2a1a10';
  g.fillRect(-w * 0.3, -cs * 0.42, w * 0.6, cs * 0.14);
  g.fillStyle = s.fuel < 20 && ((time * 6) | 0) % 2 ? '#ff5a36' : '#9ff3e2';
  g.fillRect(-w * 0.26, -cs * 0.39, w * 0.52, cs * 0.08);
  // cone
  g.fillStyle = '#c9d3dc';
  g.beginPath();
  g.moveTo(-w / 2, -cs * 0.04);
  g.lineTo(w / 2, -cs * 0.04);
  g.lineTo(0, cs * 0.5);
  g.closePath(); g.fill();
  // spinning thread
  g.strokeStyle = '#53606c';
  g.lineWidth = Math.max(1.5, cs * 0.06);
  const spin = (time * (dashHeld ? 30 : 14)) % 1;
  g.beginPath();
  for (let i = 0; i < 3; i++) {
    const f = (i + spin) / 3;
    const yy = -cs * 0.04 + f * cs * 0.5;
    const hw = (w / 2) * (1 - f);
    g.moveTo(-hw, yy);
    g.lineTo(hw, yy + cs * 0.06);
  }
  g.stroke();
  g.restore();
}

function drawParticles(dt) {
  for (let k = 0; k < PMAX; k++) {
    if (plife[k] <= 0) continue;
    plife[k] -= dt;
    pvy[k] += 900 * pgrav[k] * dt;
    pxs[k] += pvx[k] * dt; pys[k] += pvy[k] * dt;
    const a = plife[k] / pmax[k];
    if (a <= 0) continue;
    g.globalAlpha = a;
    g.fillStyle = PCOL[pcol[k]];
    const sz = psize[k] * (0.4 + a * 0.6);
    g.fillRect(pxs[k] - sz / 2, pys[k] - sz / 2, sz, sz);
  }
  g.globalAlpha = 1;
}

function drawFloats(dt) {
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let k = 0; k < FMAX; k++) {
    if (flife[k] <= 0) continue;
    flife[k] -= dt * 1.1;
    fy[k] -= dt * 60;
    g.globalAlpha = Math.max(0, Math.min(1, flife[k] * 2));
    g.font = floatFont;
    g.fillStyle = '#000';
    g.fillText(ftext[k], fx[k] + 2, fy[k] + 2);
    g.fillStyle = fcolor[k];
    g.fillText(ftext[k], fx[k], fy[k]);
  }
  g.globalAlpha = 1;
}

function drawBanner(dt) {
  if (layerBanner <= 0) return;
  layerBanner -= dt;
  const a = Math.min(1, layerBanner, (2.6 - layerBanner) * 3);
  g.globalAlpha = Math.max(0, a);
  g.textAlign = 'center';
  g.font = bannerFont;
  g.fillStyle = '#000';
  g.fillText(layerBannerText, W / 2 + 2, H * 0.55 + 2);
  g.fillStyle = '#ffe9c2';
  g.fillText(layerBannerText, W / 2, H * 0.55);
  g.globalAlpha = 1;
}

// ---------- events -> juice ----------
function handleEvents() {
  for (let i = 0; i < s.evCount; i++) {
    const type = s.evType[i], r = s.evRow[i], c = s.evCol[i], v = s.evVal[i];
    const x = cellX(c) + cs / 2, y = rowY(r) + cs / 2;
    switch (type) {
      case EV.DIG:
        emit(x, y, 6, P.DIRT, 160, cs * 0.14, 0.45);
        if (Math.random() < 0.5) sfx.dig();
        break;
      case EV.ROCK:
        emit(x, y, 14, P.ROCK, 260, cs * 0.16, 0.6);
        emit(x, y, 6, P.SPARK, 300, cs * 0.08, 0.3, 0.3);
        shake = Math.max(shake, 5);
        squashY = -0.25;
        floatText('-' + v, x, y, '#c9c1b8');
        sfx.rock();
        break;
      case EV.GEM:
        emit(x, y, 18, GEM_PCOL[(hash(r, c) * 3) | 0], 280, cs * 0.12, 0.7, 0.4);
        emit(x, y, 8, P.SPARK, 200, cs * 0.07, 0.5, 0.2);
        floatText('+' + v, x, y, '#5ef2d6');
        squashY = 0.2;
        sfx.gem(s.mult);
        popMult();
        break;
      case EV.FUEL:
        emit(x, y, 24, P.FUEL, 300, cs * 0.13, 0.7, 0.3);
        floatText('+' + v + ' fuel', x, y, '#ffd36a');
        flash = 0.25; flashColor = '#ffb53a';
        sfx.fuel();
        break;
      case EV.LAVA:
        emit(x, y, 30, P.LAVA, 380, cs * 0.16, 0.8);
        floatText('-' + v, x, y, '#ff5a36');
        shake = Math.max(shake, 14);
        flash = 0.45; flashColor = '#ff3a12';
        sfx.lava();
        popMult();
        break;
      case EV.BUMP:
        squashX = -0.22;
        shake = Math.max(shake, 3);
        emit(x - v * cs * 0.5, y, 4, P.SPARK, 140, cs * 0.06, 0.25, 0.2);
        sfx.bump();
        break;
      case EV.GRIND:
        emit(x, y - cs * 0.5, 10, P.SPARK, 340, cs * 0.07, 0.35, 0.5);
        shake = Math.max(shake, 4);
        squashY = -0.18;
        sfx.grind();
        break;
      case EV.BREAK:
        emit(x, y, 26, P.CRYSTAL, 360, cs * 0.16, 0.7);
        shake = Math.max(shake, 10);
        floatText('CRACK!', x, y, '#e6d6ff');
        sfx.breakRock();
        break;
      case EV.MOVE:
        squashX = 0.12;
        sfx.move();
        break;
      case EV.LAYER:
        layerBannerText = (v * 100) + ' m — ' + LAYERS[v % LAYERS.length].name;
        layerBanner = 2.6;
        sfx.layer();
        break;
      case EV.DEAD:
        emit(gridX + (px + 0.5) * cs, drillY + cs * 0.3, 40, P.SPARK, 420, cs * 0.12, 1.0);
        emit(gridX + (px + 0.5) * cs, drillY + cs * 0.3, 20, P.ROCK, 300, cs * 0.18, 1.0);
        shake = 18;
        sfx.dead();
        break;
      default: break;
    }
  }
  clearEvents(s);
}

// ---------- HUD ----------
const scoreEl = $('score'), depthEl = $('depth'), multEl = $('mult'), multBox = $('multBox');
const fuelFill = $('fuelFill'), fuelMeter = $('fuelMeter');
let hudScore = -1, hudDepth = -1, hudMult = -1, hudFuel = -1;
let multPopTimer = 0;
function popMult() {
  multBox.classList.add('pop');
  clearTimeout(multPopTimer);
  multPopTimer = setTimeout(() => multBox.classList.remove('pop'), 120);
}
function updateHud() {
  if (s.score !== hudScore) { hudScore = s.score; scoreEl.textContent = hudScore; }
  if (s.depth !== hudDepth) { hudDepth = s.depth; depthEl.textContent = hudDepth + ' m'; }
  if (s.mult !== hudMult) { hudMult = s.mult; multEl.textContent = '×' + hudMult; }
  const f = Math.round(s.fuel);
  if (f !== hudFuel) {
    hudFuel = f;
    fuelFill.style.transform = 'scaleX(' + (f / MAX_FUEL) + ')';
    fuelMeter.setAttribute('aria-valuenow', f);
    fuelMeter.classList.toggle('low', f < 20);
  }
}

// ---------- flow ----------
const screens = { title: $('titleScreen'), paused: $('pauseScreen'), over: $('overScreen') };
function show(name) {
  for (const k in screens) screens[k].classList.toggle('hidden', k !== name);
  const btn = name === 'title' ? $('startBtn') : name === 'paused' ? $('resumeBtn') : name === 'over' ? $('againBtn') : null;
  if (btn) setTimeout(() => btn.focus(), 30);
}

function bestText() {
  return best.score > 0 ? 'Best: ' + best.score + ' pts · ' + best.depth + ' m' : 'No best yet — set one!';
}

function startGame() {
  unlock();
  s = createState((Math.random() * 2 ** 31) | 0);
  acc = 0; cam = 0; px = s.col; shake = 0; flash = 0; layerBanner = 0;
  dashHeld = false;
  hudScore = hudDepth = hudMult = hudFuel = -1;
  plife.fill(0); flife.fill(0);
  mode = 'play';
  show(null);
  sfx.start();
}

function pauseGame() {
  if (mode !== 'play') return;
  mode = 'paused';
  dashHeld = false;
  show('paused');
}
function resumeGame() {
  if (mode !== 'paused') return;
  unlock();
  mode = 'play';
  acc = 0;
  show(null);
}
function toTitle() {
  mode = 'title';
  $('titleBest').textContent = bestText();
  show('title');
}
function gameOver() {
  mode = 'over';
  const isBest = s.score > best.score;
  if (isBest) { best = { score: s.score, depth: s.depth }; saveBest(); }
  $('newBest').classList.toggle('hidden', !isBest);
  $('finalScore').textContent = s.score;
  $('finalDepth').textContent = s.depth + ' m';
  $('finalGems').textContent = s.gems;
  $('overHeading').textContent = 'Out of fuel at ' + s.depth + ' m';
  $('overBest').textContent = bestText();
  setTimeout(() => { if (mode === 'over') show('over'); }, 900);
}

// ---------- input ----------
function doMove(dir) {
  if (mode !== 'play') return;
  move(s, dir);
}

const KEYS_LEFT = ['ArrowLeft', 'a', 'A', 'q', 'Q'];
const KEYS_RIGHT = ['ArrowRight', 'd', 'D'];
const KEYS_DOWN = ['ArrowDown', 's', 'S'];
window.addEventListener('keydown', (e) => {
  const k = e.key;
  if (k === 'm' || k === 'M') { toggleMute(); return; }
  if (mode === 'play') {
    if (KEYS_LEFT.includes(k)) { doMove(-1); e.preventDefault(); }
    else if (KEYS_RIGHT.includes(k)) { doMove(1); e.preventDefault(); }
    else if (KEYS_DOWN.includes(k)) { dashHeld = true; e.preventDefault(); }
    else if (k === 'p' || k === 'P' || k === 'Escape') pauseGame();
    else if (k === 'r' || k === 'R') startGame();
  } else if (mode === 'paused') {
    if (k === 'p' || k === 'P' || k === 'Escape') resumeGame();
    else if (k === 'r' || k === 'R') startGame();
  } else if (mode === 'over') {
    if (k === 'r' || k === 'R' || (k === 'Enter' && document.activeElement === document.body)) startGame();
  } else if (mode === 'title') {
    if ((k === 'Enter' || k === ' ') && document.activeElement === document.body) { e.preventDefault(); startGame(); }
  }
});
window.addEventListener('keyup', (e) => {
  if (KEYS_DOWN.includes(e.key)) dashHeld = false;
});
window.addEventListener('blur', () => { dashHeld = false; });

// touch pads
const touch = $('touchControls');
function enableTouchUi() {
  if (!touch.classList.contains('on')) { touch.classList.add('on'); resize(); }
}
window.addEventListener('touchstart', enableTouchUi, { once: true, passive: true });
if (matchMedia('(pointer: coarse)').matches) touch.classList.add('on');
for (const pad of touch.querySelectorAll('.pad')) {
  const act = pad.dataset.act;
  pad.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    pad.setPointerCapture?.(e.pointerId);
    pad.classList.add('active');
    unlock();
    if (act === 'left') doMove(-1);
    else if (act === 'right') doMove(1);
    else dashHeld = true;
  });
  const up = () => {
    pad.classList.remove('active');
    if (act === 'dash') dashHeld = false;
  };
  pad.addEventListener('pointerup', up);
  pad.addEventListener('pointercancel', up);
  pad.addEventListener('lostpointercapture', up);
}

// tap / swipe on the playfield: tap left or right of the drill to step that way, hold below to dash
let canvasPointer = -1, downX = 0, downY = 0, swiped = false;
canvas.addEventListener('pointerdown', (e) => {
  if (mode !== 'play') return;
  unlock();
  canvasPointer = e.pointerId; downX = e.clientX; downY = e.clientY; swiped = false;
  const drillX = gridX + (px + 0.5) * cs;
  if (Math.abs(e.clientX - drillX) < cs * 0.6 && e.clientY > drillY) { dashHeld = true; swiped = true; }
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId !== canvasPointer || mode !== 'play') return;
  const dx = e.clientX - downX, dy = e.clientY - downY;
  if (Math.abs(dx) > cs * 0.7) { doMove(dx > 0 ? 1 : -1); downX = e.clientX; downY = e.clientY; swiped = true; }
  else if (dy > cs * 0.7) { dashHeld = true; swiped = true; }
});
function canvasUp(e) {
  if (e.pointerId !== canvasPointer) return;
  canvasPointer = -1;
  if (!swiped && mode === 'play') {
    const drillX = gridX + (px + 0.5) * cs;
    doMove(e.clientX < drillX ? -1 : 1);
  }
  dashHeld = false;
}
canvas.addEventListener('pointerup', canvasUp);
canvas.addEventListener('pointercancel', canvasUp);

// buttons
$('startBtn').addEventListener('click', startGame);
$('againBtn').addEventListener('click', startGame);
$('restartBtn').addEventListener('click', startGame);
$('resumeBtn').addEventListener('click', resumeGame);
$('menuBtn').addEventListener('click', toTitle);
$('pauseBtn').addEventListener('click', () => (mode === 'play' ? pauseGame() : resumeGame()));
const muteBtn = $('muteBtn');
function syncMute() {
  muteBtn.setAttribute('aria-pressed', String(isMuted()));
  muteBtn.setAttribute('aria-label', isMuted() ? 'Unmute sound (M)' : 'Mute sound (M)');
}
function toggleMute() { unlock(); setMuted(!isMuted()); syncMute(); }
muteBtn.addEventListener('click', toggleMute);
syncMute();

document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseGame();
});

// ---------- main loop ----------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  time += dt;

  if (mode === 'play') {
    acc += dt * 1000;
    let guard = 0;
    while (acc >= tickInterval(s.depth, dashHeld) && guard++ < 4) {
      acc -= tickInterval(s.depth, dashHeld);
      tick(s, dashHeld);
      if (!s.alive) break;
    }
    if (guard >= 4) acc = 0;
    if (s.fuel < 20 && s.alive) {
      lowBeep -= dt;
      if (lowBeep <= 0) { sfx.lowFuel(); lowBeep = 0.6; }
    }
  }
  handleEvents();
  if (mode === 'play' && !s.alive) gameOver();

  // easing
  const kc = 1 - Math.exp(-dt * 16), kx = 1 - Math.exp(-dt * 28);
  cam += (s.depth - cam) * kc;
  px += (s.col - px) * kx;
  const decay = Math.exp(-dt * 12);
  squashX *= decay; squashY *= decay;
  shake *= Math.exp(-dt * 10);
  flash = Math.max(0, flash - dt);

  // render
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const sh = reduceMotion ? shake * 0.2 : shake;
  if (sh > 0.3) g.translate((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh);
  g.fillStyle = '#120c09';
  g.fillRect(-20, -20, W + 40, H + 40);
  drawWorld();
  drawDrill();
  drawParticles(dt);
  drawFloats(dt);
  if (dashHeld && mode === 'play') {
    g.fillStyle = 'rgba(255,233,194,0.25)';
    for (let i = 0; i < 6; i++) {
      const yy = (time * 900 + i * 137) % H;
      g.fillRect(gridX + ((i * 53) % (cs * COLS)), H - yy, 2, cs * 0.8);
    }
  }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawBanner(dt);
  if (flash > 0) {
    g.globalAlpha = Math.min(0.35, flash);
    g.fillStyle = flashColor;
    g.fillRect(0, 0, W, H);
    g.globalAlpha = 1;
  }
  if (mode === 'play' || mode === 'paused' || mode === 'over') updateHud();
  requestAnimationFrame(frame);
}

resize();
$('titleBest').textContent = bestText();
show('title');
updateHud();
requestAnimationFrame(frame);
