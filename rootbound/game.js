import {
  DIRS, DX, DY, makeRng, rotateMask, generateBoard, flood, levelConfig,
  scoreLevel, carryOver, isSprout, popcount,
} from './logic.js';
import { sfx, unlock, isMuted, setMuted } from './audio.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const g = canvas.getContext('2d');
const el = {
  title: $('titleScreen'), pause: $('pauseScreen'), over: $('overScreen'),
  play: $('playBtn'), resume: $('resumeBtn'), restart: $('restartBtn'), again: $('againBtn'),
  pauseBtn: $('pauseBtn'), muteBtn: $('muteBtn'), level: $('level'), score: $('score'),
  timeFill: $('timeFill'), timeText: $('timeText'), hint: $('hint'),
  best: $('bestLine'), overTitle: $('overTitle'), overStats: $('overStats'), overBest: $('overBest'),
};

const BEST_KEY = 'rootbound.best';
let best = { score: 0, level: 0 };
try { best = Object.assign(best, JSON.parse(localStorage.getItem(BEST_KEY) || '{}')); } catch (e) { /* ignore */ }

// ---------- palette (light / dark aware) ----------
const mq = window.matchMedia('(prefers-color-scheme: light)');
let C;
function setPalette() {
  C = mq.matches ? {
    bg: '#efe6d4', tileA: '#dccbad', tileB: '#d5c3a3', edge: '#c3ae8b', dry: '#a88d68', dryCore: '#8f7655',
    water: '#1c9bb3', shine: '#d9f7ff', stone: '#8c8273', leaf: '#3f9c55', seed: '#7a5b3a',
    leak: '#e0663a', cursor: '#2a1f14', text: '#2a1f14',
  } : {
    bg: '#15110d', tileA: '#2c241b', tileB: '#28211a', edge: '#3a3025', dry: '#5d4c38', dryCore: '#4a3c2c',
    water: '#46cde0', shine: '#c8f6ff', stone: '#6f675c', leaf: '#6fd384', seed: '#8d6a45',
    leak: '#ff8a5c', cursor: '#f4ead8', text: '#f4ead8',
  };
}
setPalette();
mq.addEventListener?.('change', setPalette);
const PETALS = ['#ff8fa3', '#ffd166', '#c3a6ff', '#ff9f68', '#9fe3a8'];

// ---------- state ----------
const MAXN = 64;
let state = 'title'; // title | play | paused | clear | over
let level = 1, score = 0, timeLeft = 0, timeMax = 1, turns = 0, levelSeed = 0;
let board = null, size = 4;
const tiles = new Uint8Array(MAXN);
const dist = new Int16Array(MAXN);
const queue = new Int16Array(MAXN);
const wet = new Float32Array(MAXN);      // 0..1 visual wetness
const wetDelay = new Float32Array(MAXN); // seconds until tile starts filling
const spin = new Float32Array(MAXN);     // visual rotation offset (radians)
const squash = new Float32Array(MAXN);   // tap pulse 0..1
const bloom = new Float32Array(MAXN);    // flower open 0..1
const shade = new Float32Array(MAXN);    // per-tile soil variation
const petal = new Uint8Array(MAXN);      // petal colour index
const leaks = new Uint8Array(MAXN);      // open sides spilling water
let watered = 0, sproutsWet = 0, sproutsTotal = 0;
let cursor = 0, showCursor = false;
let shake = 0, clearT = 0, lastTick = 0, flash = 0;
let lastGain = 0, gainT = 0;

// ---------- particles (fixed pool, no per-frame allocation) ----------
const PMAX = 260;
const px = new Float32Array(PMAX), py = new Float32Array(PMAX), pvx = new Float32Array(PMAX),
  pvy = new Float32Array(PMAX), plife = new Float32Array(PMAX), pmax = new Float32Array(PMAX),
  psize = new Float32Array(PMAX);
const pcol = new Uint8Array(PMAX); // 0 water, 1..5 petals, 6 leak
let pnext = 0;
function emit(x, y, n, speed, col, life = 0.8, sz = 3) {
  for (let k = 0; k < n; k++) {
    const i = pnext; pnext = (pnext + 1) % PMAX;
    const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.7);
    px[i] = x; py[i] = y; pvx[i] = Math.cos(a) * s; pvy[i] = Math.sin(a) * s - speed * 0.3;
    plife[i] = pmax[i] = life * (0.6 + Math.random() * 0.6);
    psize[i] = sz * (0.6 + Math.random() * 0.8);
    pcol[i] = col === -1 ? 1 + ((Math.random() * 5) | 0) : col;
  }
}

// ---------- layout ----------
let W = 0, H = 0, dpr = 1, cell = 40, ox = 0, oy = 0;
function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  layout();
}
function layout() {
  const top = 92, bottom = 44;
  const avail = Math.min(W - 24, H - top - bottom);
  cell = Math.max(24, Math.floor(avail / size));
  const span = cell * size;
  ox = Math.round((W - span) / 2);
  oy = Math.round(top + (H - top - bottom - span) / 2);
}
window.addEventListener('resize', resize);

// ---------- game flow ----------
function startRun() {
  unlock();
  level = 1; score = 0;
  levelSeed = (Date.now() ^ (Math.random() * 1e9)) >>> 0;
  startLevel(0);
  sfx.start();
  setState('play');
}

function startLevel(bonusTime) {
  const cfg = levelConfig(level);
  size = cfg.size;
  board = generateBoard(size, makeRng(levelSeed + level * 7919), cfg.branchy);
  const n = size * size;
  tiles.fill(0); tiles.set(board.tiles);
  wet.fill(0); spin.fill(0); squash.fill(0); bloom.fill(0);
  sproutsTotal = 0;
  for (let i = 0; i < n; i++) {
    shade[i] = Math.random();
    petal[i] = (Math.random() * PETALS.length) | 0;
    if (isSprout(tiles[i])) sproutsTotal++;
    squash[i] = 0.6 + Math.random() * 0.4; // board "pops" in
  }
  timeMax = cfg.time + bonusTime; timeLeft = timeMax; turns = 0;
  cursor = board.spring;
  lastTick = Math.ceil(timeLeft);
  layout();
  reflow(true);
  updateHud();
}

function reflow(silent) {
  const n = size * size;
  const prevWatered = watered;
  watered = flood(tiles, size, board.spring, dist, queue);
  let sw = 0;
  for (let i = 0; i < n; i++) {
    leaks[i] = 0;
    if (dist[i] < 0) continue;
    wetDelay[i] = wet[i] > 0.5 ? 0 : dist[i] * 0.045;
    const m = tiles[i], cx = i % size, cy = (i / size) | 0;
    for (let d = 0; d < 4; d++) {
      if (!(m & DIRS[d])) continue;
      const x = cx + DX[d], y = cy + DY[d];
      if (x < 0 || y < 0 || x >= size || y >= size || !(tiles[y * size + x] & DIRS[(d + 2) & 3])) leaks[i] |= DIRS[d];
    }
    if (isSprout(m)) sw++;
  }
  if (!silent && watered > prevWatered) sfx.flow(watered - prevWatered + Math.floor(watered / 4));
  sproutsWet = sw;
  if (watered === n && state === 'play') levelCleared();
}

function rotateTile(i, dir) {
  if (state !== 'play' || i < 0 || i >= size * size) return;
  const before = tiles[i];
  tiles[i] = rotateMask(before, dir);
  squash[i] = 1;
  if (tiles[i] === before) { sfx.turn(dir < 0); return; } // symmetric tile: just wobble
  spin[i] -= dir * Math.PI / 2;
  turns++;
  sfx.turn(dir < 0);
  reflow(false);
  updateHud();
}

function levelCleared() {
  const s = scoreLevel({ size, timeLeft, turns, par: board.par, level });
  score += s.total;
  lastGain = s.total; gainT = 1.8;
  clearT = 1.9;
  shake = Math.max(shake, 6);
  setState('clear');
  sfx.clear();
  const n = size * size;
  for (let i = 0; i < n; i++) {
    if (isSprout(tiles[i])) emit(ox + (i % size + 0.5) * cell, oy + (((i / size) | 0) + 0.5) * cell, 10, cell * 4, -1, 1.2, cell * 0.07);
  }
  el.hint.textContent = s.tidy ? `Tidy! ${turns} turns (par ${board.par}) +${s.tidy}` : `Level ${level} grown! +${s.total}`;
  updateHud();
}

function nextLevel() {
  const bonus = carryOver(timeLeft);
  level++;
  startLevel(bonus);
  setState('play');
}

function gameOver() {
  shake = 14; flash = 1;
  sfx.over();
  const isBest = score > best.score;
  if (isBest || level - 1 > best.level) {
    best = { score: Math.max(score, best.score), level: Math.max(level - 1, best.level) };
    try { localStorage.setItem(BEST_KEY, JSON.stringify(best)); } catch (e) { /* ignore */ }
  }
  el.overTitle.textContent = 'The spring ran dry';
  el.overStats.textContent = `Score ${score} · ${level - 1} garden${level - 1 === 1 ? '' : 's'} grown`;
  el.overBest.textContent = isBest && score > 0 ? 'New best score!' : best.score > 0 ? `Best: ${best.score} · level ${best.level}` : 'Grow a whole garden to set a best.';
  setState('over');
}

function setState(s) {
  state = s;
  el.title.hidden = s !== 'title';
  el.pause.hidden = s !== 'paused';
  el.over.hidden = s !== 'over';
  el.pauseBtn.disabled = !(s === 'play' || s === 'paused' || s === 'clear');
  if (s === 'play') el.hint.textContent = window.matchMedia('(pointer: coarse)').matches
    ? 'Tap a tile to turn it. Water every sprout before the spring runs dry.'
    : 'Click to turn (right-click turns back) · arrows + Space · Z turns back';
  const focusTarget = s === 'title' ? el.play : s === 'paused' ? el.resume : s === 'over' ? el.again : null;
  if (focusTarget) setTimeout(() => focusTarget.focus(), 30);
  else if (document.activeElement && document.activeElement !== document.body &&
    !el.title.contains(document.activeElement)) document.activeElement.blur();
}

function togglePause() {
  if (state === 'play') { setState('paused'); sfx.ui(); }
  else if (state === 'paused') { setState('play'); sfx.ui(); }
}

let hudScore = -1, hudLevel = -1;
function updateHud() {
  if (score !== hudScore) { el.score.textContent = score; hudScore = score; }
  if (level !== hudLevel) { el.level.textContent = level; hudLevel = level; }
}
let lastSecShown = -1, lastPct = -1, lastLow = null;
function updateTimer() {
  const sec = Math.max(0, Math.ceil(timeLeft));
  if (sec !== lastSecShown) { el.timeText.textContent = sec + 's'; lastSecShown = sec; }
  const pct = Math.round(Math.max(0, timeLeft / timeMax) * 1000) / 10;
  if (pct !== lastPct) { el.timeFill.style.transform = `scaleX(${pct / 100})`; lastPct = pct; }
  const low = timeLeft < 10;
  if (low !== lastLow) { el.timeFill.classList.toggle('low', low); lastLow = low; }
}

// ---------- input ----------
function tileAt(x, y) {
  const cx = Math.floor((x - ox) / cell), cy = Math.floor((y - oy) / cell);
  if (cx < 0 || cy < 0 || cx >= size || cy >= size) return -1;
  return cy * size + cx;
}
canvas.addEventListener('pointerdown', (e) => {
  unlock();
  if (state === 'clear') { clearT = Math.min(clearT, 0.25); return; }
  if (state !== 'play') return;
  const i = tileAt(e.clientX, e.clientY);
  if (i < 0) return;
  e.preventDefault();
  showCursor = false;
  cursor = i;
  rotateTile(i, e.button === 2 || e.shiftKey ? -1 : 1);
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('keydown', (e) => {
  const k = e.key;
  if (k === 'm' || k === 'M') { toggleMute(); return; }
  if (state === 'title' || state === 'over') {
    if ((k === 'Enter' || k === ' ') && document.activeElement?.tagName !== 'BUTTON') { e.preventDefault(); startRun(); }
    return;
  }
  if (k === 'p' || k === 'P' || k === 'Escape') { e.preventDefault(); togglePause(); return; }
  if (k === 'r' || k === 'R') { e.preventDefault(); startRun(); return; }
  if (state === 'clear' && (k === 'Enter' || k === ' ')) { e.preventDefault(); clearT = Math.min(clearT, 0.25); return; }
  if (state !== 'play') return;
  let dx = 0, dy = 0;
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') dx = -1;
  else if (k === 'ArrowRight' || k === 'd' || k === 'D') dx = 1;
  else if (k === 'ArrowUp' || k === 'w' || k === 'W') dy = -1;
  else if (k === 'ArrowDown' || k === 's' || k === 'S') dy = 1;
  if (dx || dy) {
    e.preventDefault();
    if (!showCursor) { showCursor = true; return; }
    const x = Math.min(size - 1, Math.max(0, cursor % size + dx));
    const y = Math.min(size - 1, Math.max(0, ((cursor / size) | 0) + dy));
    cursor = y * size + x;
    return;
  }
  if (k === ' ' || k === 'Enter' || k === 'x' || k === 'X' || k === 'e' || k === 'E') {
    e.preventDefault(); showCursor = true; rotateTile(cursor, 1);
  } else if (k === 'z' || k === 'Z' || k === 'q' || k === 'Q') {
    e.preventDefault(); showCursor = true; rotateTile(cursor, -1);
  }
});

function toggleMute() {
  setMuted(!isMuted());
  renderMute();
  unlock(); sfx.ui();
}
function renderMute() {
  const m = isMuted();
  el.muteBtn.setAttribute('aria-pressed', String(m));
  el.muteBtn.setAttribute('aria-label', m ? 'Unmute sound (M)' : 'Mute sound (M)');
  el.muteBtn.classList.toggle('muted', m);
}
el.muteBtn.addEventListener('click', toggleMute);
el.pauseBtn.addEventListener('click', togglePause);
el.play.addEventListener('click', startRun);
el.again.addEventListener('click', startRun);
el.resume.addEventListener('click', togglePause);
el.restart.addEventListener('click', startRun);
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state === 'play') setState('paused');
  lastT = performance.now();
});

// ---------- drawing ----------
const dash = [0, 0];
function roundRect(x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
function channelPath(m, r) {
  g.beginPath();
  for (let d = 0; d < 4; d++) {
    if (!(m & DIRS[d])) continue;
    g.moveTo(0, 0); g.lineTo(DX[d] * r, DY[d] * r);
  }
}

function drawTile(i, t) {
  const cx = i % size, cy = (i / size) | 0;
  const x = ox + (cx + 0.5) * cell, y = oy + (cy + 0.5) * cell;
  const m = tiles[i];
  const sq = squash[i];
  const sx = 1 - sq * 0.12, sy = 1 + sq * 0.06;
  g.save();
  g.translate(x, y);
  g.scale(sx, sy);
  // soil plate
  const half = cell * 0.5 - 1.5;
  g.fillStyle = shade[i] > 0.5 ? C.tileA : C.tileB;
  roundRect(-half, -half, half * 2, half * 2, cell * 0.16);
  g.fill();
  g.rotate(spin[i]);
  const r = cell * 0.5;
  const w = wet[i];
  // dry channel
  g.lineCap = 'butt';
  g.strokeStyle = C.dry; g.lineWidth = cell * 0.3;
  channelPath(m, r); g.stroke();
  g.strokeStyle = C.dryCore; g.lineWidth = cell * 0.14;
  g.stroke();
  if (w > 0.01) {
    g.globalAlpha = w;
    g.strokeStyle = C.water; g.lineWidth = cell * 0.24;
    channelPath(m, r * Math.min(1, w * 1.2)); g.stroke();
    // flowing shimmer
    dash[0] = cell * 0.08; dash[1] = cell * 0.22;
    g.setLineDash(dash);
    g.lineDashOffset = -t * cell * 0.9;
    g.strokeStyle = C.shine; g.lineWidth = cell * 0.05;
    g.globalAlpha = w * 0.75;
    g.stroke();
    g.setLineDash(EMPTY);
    g.globalAlpha = 1;
  }
  // leaking ends
  if (leaks[i] && w > 0.5) {
    g.fillStyle = C.leak;
    const pulse = 0.6 + 0.4 * Math.sin(t * 8 + i);
    for (let d = 0; d < 4; d++) {
      if (!(leaks[i] & DIRS[d])) continue;
      g.globalAlpha = pulse;
      g.beginPath(); g.arc(DX[d] * r * 0.82, DY[d] * r * 0.82, cell * 0.06, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;
  }
  g.rotate(-spin[i]);
  if (i === board.spring) drawSpring(t);
  else if (popcount(m) === 1) drawSprout(i, t);
  else if (popcount(m) >= 2) {
    g.fillStyle = w > 0.5 ? C.water : C.dry;
    g.beginPath(); g.arc(0, 0, cell * 0.15, 0, Math.PI * 2); g.fill();
  }
  g.restore();
}

function drawSpring(t) {
  g.fillStyle = C.stone;
  g.beginPath(); g.arc(0, 0, cell * 0.3, 0, Math.PI * 2); g.fill();
  g.fillStyle = C.water;
  g.beginPath(); g.arc(0, 0, cell * (0.19 + 0.02 * Math.sin(t * 3)), 0, Math.PI * 2); g.fill();
  g.strokeStyle = C.shine; g.lineWidth = cell * 0.03;
  const ring = (t * 0.8) % 1;
  g.globalAlpha = 1 - ring;
  g.beginPath(); g.arc(0, 0, cell * 0.06 + ring * cell * 0.14, 0, Math.PI * 2); g.stroke();
  g.globalAlpha = 1;
}

function drawSprout(i, t) {
  const b = bloom[i];
  if (b < 0.02) {
    g.fillStyle = C.seed;
    g.beginPath(); g.ellipse(0, 0, cell * 0.12, cell * 0.09, 0.5, 0, Math.PI * 2); g.fill();
    g.fillStyle = C.leaf;
    g.beginPath(); g.ellipse(cell * 0.04, -cell * 0.08, cell * 0.05, cell * 0.025, -0.6, 0, Math.PI * 2); g.fill();
    return;
  }
  const sway = Math.sin(t * 2 + i) * 0.08;
  g.rotate(sway);
  // leaves
  g.fillStyle = C.leaf;
  g.beginPath(); g.ellipse(-cell * 0.14 * b, cell * 0.06, cell * 0.12 * b, cell * 0.05 * b, 0.5, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.ellipse(cell * 0.14 * b, cell * 0.06, cell * 0.12 * b, cell * 0.05 * b, -0.5, 0, Math.PI * 2); g.fill();
  // petals
  const pr = cell * 0.13 * b, pd = cell * 0.13 * b;
  g.fillStyle = PETALS[petal[i]];
  for (let k = 0; k < 5; k++) {
    const a = k * 1.2566 + t * 0.3;
    g.beginPath(); g.arc(Math.cos(a) * pd, Math.sin(a) * pd - cell * 0.04, pr, 0, Math.PI * 2); g.fill();
  }
  g.fillStyle = '#fff3c4';
  g.beginPath(); g.arc(0, -cell * 0.04, cell * 0.07 * b, 0, Math.PI * 2); g.fill();
  g.rotate(-sway);
}
const EMPTY = [];

function draw(t) {
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = C.bg;
  g.fillRect(0, 0, W, H);
  if (!board) return;
  g.save();
  if (shake > 0.1) g.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
  const span = cell * size;
  g.fillStyle = C.edge;
  roundRect(ox - 6, oy - 6, span + 12, span + 12, cell * 0.22);
  g.fill();
  const n = size * size;
  for (let i = 0; i < n; i++) drawTile(i, t);
  if (showCursor && (state === 'play' || state === 'paused')) {
    const cx = cursor % size, cy = (cursor / size) | 0;
    g.strokeStyle = C.cursor; g.lineWidth = 3;
    g.globalAlpha = 0.6 + 0.4 * Math.sin(t * 6);
    roundRect(ox + cx * cell + 2, oy + cy * cell + 2, cell - 4, cell - 4, cell * 0.16);
    g.stroke(); g.globalAlpha = 1;
  }
  // particles
  for (let i = 0; i < PMAX; i++) {
    if (plife[i] <= 0) continue;
    const a = plife[i] / pmax[i];
    g.globalAlpha = a;
    g.fillStyle = pcol[i] === 0 ? C.water : pcol[i] === 6 ? C.leak : PETALS[pcol[i] - 1];
    g.beginPath(); g.arc(px[i], py[i], psize[i] * (0.5 + a * 0.5), 0, Math.PI * 2); g.fill();
  }
  g.globalAlpha = 1;
  // clear banner
  if (state === 'clear' || gainT > 0) {
    const a = Math.min(1, gainT);
    g.globalAlpha = a;
    g.fillStyle = C.text;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `700 ${Math.round(Math.min(44, W / 10))}px system-ui, sans-serif`;
    g.fillText(`+${lastGain}`, W / 2, oy + span / 2 - (1.8 - gainT) * 30);
    g.globalAlpha = 1;
  }
  g.restore();
  if (flash > 0) { g.fillStyle = C.leak; g.globalAlpha = flash * 0.35; g.fillRect(0, 0, W, H); g.globalAlpha = 1; }
}

// ---------- loop ----------
let lastT = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;
  const t = now / 1000;
  const n = board ? size * size : 0;
  const animating = state === 'play' || state === 'clear' || state === 'over' || state === 'title';
  if (animating) {
    for (let i = 0; i < n; i++) {
      spin[i] *= Math.pow(0.0005, dt); if (Math.abs(spin[i]) < 0.002) spin[i] = 0;
      squash[i] = Math.max(0, squash[i] - dt * 5);
      if (dist[i] >= 0) {
        if (wetDelay[i] > 0) wetDelay[i] -= dt;
        else if (wet[i] < 1) wet[i] = Math.min(1, wet[i] + dt * 5);
      } else wet[i] = Math.max(0, wet[i] - dt * 4);
      if (isSprout(tiles[i])) {
        const want = wet[i] > 0.9 ? 1 : 0;
        if (want && bloom[i] === 0) {
          sfx.bloom(sproutsWet);
          emit(ox + (i % size + 0.5) * cell, oy + (((i / size) | 0) + 0.5) * cell, 8, cell * 2.5, 1 + petal[i], 0.7, cell * 0.05);
        }
        bloom[i] = want ? Math.min(1, bloom[i] + dt * 4) : Math.max(0, bloom[i] - dt * 6);
      }
    }
    for (let i = 0; i < PMAX; i++) {
      if (plife[i] <= 0) continue;
      plife[i] -= dt;
      pvy[i] += 300 * dt;
      px[i] += pvx[i] * dt; py[i] += pvy[i] * dt;
    }
    shake *= Math.pow(0.002, dt);
    flash = Math.max(0, flash - dt * 1.5);
    gainT = Math.max(0, gainT - dt);
  }
  if (state === 'play') {
    timeLeft -= dt;
    const sec = Math.ceil(timeLeft);
    if (sec < lastTick) { lastTick = sec; if (sec <= 5 && sec > 0) { sfx.tick(); shake = Math.max(shake, 2); } }
    if (timeLeft <= 0) { timeLeft = 0; gameOver(); }
    updateTimer();
  } else if (state === 'clear') {
    clearT -= dt;
    if (clearT <= 0) nextLevel();
  }
  draw(t);
  requestAnimationFrame(frame);
}

// ---------- boot ----------
function boot() {
  resize();
  renderMute();
  el.best.textContent = best.score > 0 ? `Best: ${best.score} · level ${best.level}` : 'Water every sprout. Beat the drought.';
  // Decorative demo board behind the title screen.
  levelSeed = 12345; level = 2;
  startLevel(0);
  level = 1;
  for (let i = 0; i < size * size; i++) tiles[i] = board.solution[i];
  reflow(true);
  updateHud(); updateTimer();
  setState('title');
  requestAnimationFrame(frame);
}
boot();
// Test hook for automated browser checks only.
if (location.hash === '#debug') window.__rb = { tiles, rotateTile, get board() { return board; }, get size() { return size; }, get state() { return state; }, set time(v) { timeLeft = v; } };
