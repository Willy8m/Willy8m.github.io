// Fuse Lattice — rendering, input, audio and flow. Rules live in ./logic.js.
import * as G from './logic.js';

const $ = (id) => document.getElementById(id);
const canvas = $('board');
const ctx = canvas.getContext('2d');
const stage = $('stage');
const els = {
  level: $('level'), taps: $('taps'), score: $('score'), best: $('best'),
  tapsBox: document.querySelector('.stat.taps'), hint: $('hint'), banner: $('banner'),
  title: $('screen-title'), pause: $('screen-pause'), over: $('screen-over'),
  overStats: $('over-stats'), overBest: $('over-best'), titleBest: $('title-best'),
  mute: $('btn-mute'), pauseBtn: $('btn-pause'),
  overMode: $('over-mode'), dailyDate: $('daily-date'), dailyBest: $('daily-best'), levelLabel: $('level-label'), copy: $('btn-copy'),
};

const TICK = 85; // ms per spark step
const KEY_BEST = 'fuse-lattice:best';
const KEY_MUTE = 'fuse-lattice:muted';
const KEY_DAILY = 'fuse-lattice:daily';

// ---------- storage ----------
function load(key, fallback) {
  try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); } catch { return fallback; }
}
function save(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* ignore */ } }
let best = load(KEY_BEST, { score: 0, level: 0, chain: 0 });
let muted = !!load(KEY_MUTE, false);
let daily = load(KEY_DAILY, null); // {date, score, level, chain, runs}
function todayKey() { return G.dateKey(new Date()); }
function dailyToday() { return daily && daily.date === todayKey() ? daily : null; }

// ---------- audio ----------
let ac = null, master = null, noiseBuf = null;
function audio() {
  if (!ac) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ac = new AC();
    master = ac.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ac.destination);
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 0.3, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  }
  if (ac.state === 'suspended') ac.resume();
  return ac;
}
function tone(freq, dur, type = 'sine', vol = 0.3, delay = 0, slide = 0) {
  if (muted || !audio()) return;
  const t = ac.currentTime + delay;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol, cutoff) {
  if (muted || !audio()) return;
  const t = ac.currentTime;
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = noiseBuf; f.type = 'lowpass'; f.frequency.value = cutoff;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(master); s.start(t); s.stop(t + dur);
}
const SCALE = [0, 2, 4, 7, 9]; // pentatonic
function noteFreq(n) { return 220 * Math.pow(2, (SCALE[n % 5] + 12 * Math.floor(n / 5)) / 12); }
let lastBurstSound = 0;
const sfx = {
  charge(c) { tone(330 + c * 110, 0.09, 'triangle', 0.25); },
  hit(c) { tone(500 + c * 90, 0.05, 'sine', 0.08); },
  burst(chain) {
    const now = performance.now();
    if (now - lastBurstSound < 18) return; // avoid stacking dozens of voices in one tick
    lastBurstSound = now;
    tone(noteFreq(Math.min(chain + 4, 22)), 0.22, 'square', 0.09);
    noise(0.18, 0.25, 1800 + chain * 120);
  },
  refund() { tone(880, 0.1, 'sine', 0.2); tone(1320, 0.16, 'sine', 0.2, 0.08); },
  clear() { [0, 2, 4, 5, 7].forEach((n, i) => tone(noteFreq(n + 5), 0.25, 'triangle', 0.22, i * 0.07)); },
  over() { [7, 5, 3, 0].forEach((n, i) => tone(noteFreq(n), 0.3, 'sawtooth', 0.1, i * 0.12)); },
  denied() { tone(140, 0.08, 'square', 0.08); },
};
function setMuted(m) {
  muted = m; save(KEY_MUTE, m);
  els.mute.textContent = m ? '🔇' : '🔊';
  els.mute.setAttribute('aria-label', m ? 'Unmute sound' : 'Mute sound');
  if (master) master.gain.value = m ? 0 : 0.5;
}

// ---------- theme colours (read from CSS so light/dark stay in sync) ----------
const col = {};
function readColors() {
  const cs = getComputedStyle(document.documentElement);
  for (const k of ['bg', 'bg2', 'ink', 'muted', 'line', 'c1', 'c2', 'c3', 'spark', 'accent']) col[k] = cs.getPropertyValue('--' + k).trim();
  col.charge = [col.line, col.c1, col.c2, col.c3];
}
readColors();
matchMedia('(prefers-color-scheme: light)').addEventListener('change', readColors);

// ---------- state ----------
let run = null, board = null;
let mode = 'title'; // title | play | paused | clear | over
let tickAcc = 0, clearTimer = 0;
let cursor = -1, cursorVisible = false;
let shake = 0, flashAll = 0;
let scale = new Float32Array(64), glow = new Float32Array(64);
const MAXP = 700;
const P = { x: new Float32Array(MAXP), y: new Float32Array(MAXP), vx: new Float32Array(MAXP), vy: new Float32Array(MAXP), life: new Float32Array(MAXP), max: new Float32Array(MAXP), c: new Uint8Array(MAXP), n: 0 };
const POPS = Array.from({ length: 8 }, () => ({ text: '', x: 0, y: 0, t: 0, color: '' }));
let popIdx = 0;

// layout
let W = 0, H = 0, dpr = 1, cell = 40, ox = 0, oy = 0;
function resize() {
  const r = stage.getBoundingClientRect();
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = r.width; H = r.height;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  layout();
}
function layout() {
  if (!board) return;
  const pad = 22;
  cell = Math.floor(Math.min((W - pad) / board.w, (H - pad - 22) / board.h));
  cell = Math.max(24, Math.min(cell, 92));
  ox = (W - cell * board.w) / 2; oy = (H - 22 - cell * board.h) / 2;
}
new ResizeObserver(resize).observe(stage);

// ---------- flow ----------
function newRun(isDaily = run ? run.daily : false) {
  const day = todayKey();
  run = G.createRun(isDaily ? G.dailySeed(day) : (Math.random() * 2 ** 32) >>> 0);
  run.daily = isDaily; run.day = day;
  els.levelLabel.textContent = isDaily ? 'Daily' : 'Level';
  setPauseIcon(false);
  hudCache = '';
  startLevel();
  mode = 'play';
  showOverlay(null);
  updateHud();
}
function startLevel() {
  const { w, h, cells } = G.generateCells(run.level, G.createRng(G.levelSeed(run)));
  board = G.createBoard(w, h, cells);
  if (scale.length < cells.length) { scale = new Float32Array(cells.length); glow = new Float32Array(cells.length); }
  for (let i = 0; i < cells.length; i++) { scale[i] = cells[i] ? 0 : 1; glow[i] = 0; }
  // stagger pop-in
  intro = 0;
  if (cursor < 0 || cursor >= cells.length) cursor = (h >> 1) * w + (w >> 1);
  tickAcc = 0;
  layout();
  updateHud();
}
let intro = 1;

function showOverlay(which) {
  for (const k of ['title', 'pause', 'over']) els[k].classList.toggle('hidden', k !== which);
  const btn = which && els[which].querySelector('button.primary');
  if (btn) btn.focus();
  else canvas.focus?.();
}
function pause() {
  if (mode !== 'play' && mode !== 'clear') return;
  pausedFrom = mode; mode = 'paused'; showOverlay('pause'); setPauseIcon(true);
}
let pausedFrom = 'play';
function setPauseIcon(p) {
  els.pauseBtn.textContent = p ? '▶' : '❚❚';
  els.pauseBtn.setAttribute('aria-label', p ? 'Resume' : 'Pause');
}
function toMenu() {
  mode = 'title'; board = null; run = null; hudCache = ''; P.n = 0;
  for (const p of POPS) p.t = 0;
  setPauseIcon(false);
  els.levelLabel.textContent = 'Level';
  refreshTitle();
  showOverlay('title');
  updateHud();
}
function refreshTitle() {
  els.titleBest.textContent = best.score ? `Best: ${best.score} · level ${best.level} · chain ${best.chain}` : '';
  els.dailyDate.textContent = new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const d = dailyToday();
  els.dailyBest.textContent = d
    ? `Today: ${d.score} pts · level ${d.level} · ${d.runs} ${d.runs === 1 ? 'try' : 'tries'}`
    : 'Daily lattice: the same boards for everyone today, new ones at midnight.';
}
function resume() {
  if (mode !== 'paused') return;
  mode = pausedFrom; showOverlay(null); setPauseIcon(false); last = performance.now();
}
function gameOver() {
  mode = 'over';
  sfx.over();
  shake = Math.max(shake, 10);
  let rec = false;
  if (run.score > best.score) { best = { score: run.score, level: run.level, chain: Math.max(best.chain, run.bestChain) }; rec = true; }
  else if (run.bestChain > best.chain) best.chain = run.bestChain;
  save(KEY_BEST, best);
  let dailyNote = '';
  if (run.daily) {
    const prev = daily && daily.date === run.day ? daily : null;
    const runs = (prev ? prev.runs : 0) + 1;
    if (!prev || run.score > prev.score) {
      daily = { date: run.day, score: run.score, level: run.level, chain: run.bestChain, runs };
      dailyNote = prev ? 'New daily best!' : 'First daily run logged.';
    } else {
      daily = { ...prev, runs };
      dailyNote = `Today's best: ${prev.score} (level ${prev.level})`;
    }
    save(KEY_DAILY, daily);
  }
  els.overMode.textContent = run.daily ? 'Daily lattice · ' + run.day : '';
  els.copy.textContent = 'Copy result';
  els.overStats.textContent = `Score ${run.score} · reached level ${run.level} · longest chain ${run.bestChain}`;
  els.overBest.textContent = (dailyNote ? dailyNote + ' · ' : '') + (rec ? 'New best score!' : `Best: ${best.score} (level ${best.level})`);
  setTimeout(() => { if (mode === 'over') showOverlay('over'); }, 650);
  updateHud();
}

function bump(el) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
let hudCache = '';
function updateHud() {
  if (!run) {
    els.level.textContent = 1; els.taps.textContent = G.START_TAPS; els.score.textContent = 0;
    els.tapsBox.classList.remove('low'); els.best.textContent = best.score; return;
  }
  const key = run.level + '|' + run.taps + '|' + run.score;
  els.tapsBox.classList.toggle('low', run.taps <= 2 && mode !== 'over');
  if (key === hudCache) return;
  const [l, t, s] = hudCache.split('|');
  hudCache = key;
  els.level.textContent = run.level; if (l !== String(run.level)) bump(els.level);
  els.taps.textContent = run.taps; if (t !== String(run.taps)) bump(els.taps);
  els.score.textContent = run.score; if (s !== String(run.score)) bump(els.score);
  els.best.textContent = Math.max(best.score, run.score);
}

let bannerTimer = 0;
function banner(text, color) {
  els.banner.textContent = text;
  els.banner.style.color = color || '';
  els.banner.classList.add('show');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => els.banner.classList.remove('show'), 1000);
}
function pop(text, cx, cy, color) {
  const p = POPS[popIdx++ % POPS.length];
  p.text = text; p.x = cx; p.y = cy; p.t = 1; p.color = color;
}

// ---------- particles ----------
function emit(x, y, n, speed, c) {
  for (let i = 0; i < n; i++) {
    const k = P.n < MAXP ? P.n++ : (Math.random() * MAXP) | 0;
    const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random());
    P.x[k] = x; P.y[k] = y; P.vx[k] = Math.cos(a) * s; P.vy[k] = Math.sin(a) * s;
    P.max[k] = P.life[k] = 0.35 + Math.random() * 0.45; P.c[k] = c;
  }
}
function cellCenterX(i) { return ox + (i % board.w + 0.5) * cell; }
function cellCenterY(i) { return oy + (((i / board.w) | 0) + 0.5) * cell; }

// ---------- actions ----------
function tapCell(i) {
  if (mode !== 'play' || !board) return;
  if (G.isResolving(board)) return;
  if (i < 0 || board.cells[i] <= 0) { sfx.denied(); return; }
  if (run.taps <= 0) return;
  els.hint.classList.add('gone');
  run.taps--;
  const before = board.cells[i];
  G.tap(board, i);
  scale[i] = 0.62; glow[i] = 1;
  sfx.charge(before + 1);
  emit(cellCenterX(i), cellCenterY(i), 6, 90, Math.min(before + 1, 3));
  handleEvents();
  tickAcc = 0;
  if (!G.isResolving(board)) finishChain();
  updateHud();
}

function handleEvents() {
  for (let e = 0; e < board.evCount; e++) {
    const t = board.evType[e], c = board.evCell[e];
    const x = cellCenterX(c), y = cellCenterY(c);
    if (t === G.EV_BURST) {
      scale[c] = 1.7; glow[c] = 1;
      emit(x, y, 18, 260 + board.chain * 6, 3);
      emit(x, y, 6, 120, 0);
      shake = Math.min(16, shake + 2.2 + board.chain * 0.15);
      sfx.burst(board.chain);
    } else if (t === G.EV_HIT) {
      scale[c] = 1.28; glow[c] = 0.8;
      emit(x, y, 5, 110, board.cells[c]);
      sfx.hit(board.cells[c]);
    } else if (t === G.EV_FIZZLE) {
      emit(x, y, 3, 60, 0);
    }
  }
}

function finishChain() {
  const n = board.chain;
  if (n > 0) {
    const { points, refund } = G.settleChain(run, n);
    const cx = ox + cell * board.w / 2, cy = oy + cell * board.h / 2;
    if (n >= 3) pop(`Chain ×${n}  +${points}`, cx, cy, col.c2);
    else pop(`+${points}`, cx, cy, col.ink);
    if (refund) { pop(`+${refund} tap`, cx, cy + 34, col.c1); sfx.refund(); }
    if (n >= 10) flashAll = 0.5;
  }
  board.chain = 0;
  if (G.isClear(board)) {
    const lv = run.level;
    const bonus = G.completeLevel(run);
    sfx.clear();
    banner(`Lattice ${lv} clear · +${bonus} taps`);
    flashAll = 0.8;
    mode = 'clear'; clearTimer = 1.2;
  } else if (G.checkOver(run, board)) {
    gameOver();
  }
  updateHud();
}

// ---------- input ----------
function cellAt(px, py) {
  if (!board) return -1;
  const x = Math.floor((px - ox) / cell), y = Math.floor((py - oy) / cell);
  if (x < 0 || y < 0 || x >= board.w || y >= board.h) return -1;
  return y * board.w + x;
}
canvas.addEventListener('pointerdown', (e) => {
  audio();
  if (mode !== 'play') return;
  const r = canvas.getBoundingClientRect();
  const i = cellAt(e.clientX - r.left, e.clientY - r.top);
  cursorVisible = false;
  if (i >= 0) cursor = i;
  tapCell(i);
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch' || !board) return;
  const r = canvas.getBoundingClientRect();
  hover = cellAt(e.clientX - r.left, e.clientY - r.top);
});
canvas.addEventListener('pointerleave', () => { hover = -1; });
let hover = -1;

window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (k === 'm') { setMuted(!muted); return; }
  if (mode === 'title' || mode === 'over') {
    if ((k === 'Enter' || k === ' ') && document.activeElement?.tagName !== 'BUTTON') { e.preventDefault(); audio(); newRun(mode === 'over' && run ? run.daily : false); }
    else if (k === 'd') { audio(); newRun(true); }
    return;
  }
  if (k === 'p' || k === 'Escape') { e.preventDefault(); mode === 'paused' ? resume() : pause(); return; }
  if (k === 'r') { newRun(); return; }
  if (mode !== 'play' || !board) return;
  const w = board.w, h = board.h;
  let x = cursor % w, y = (cursor / w) | 0, moved = true;
  if (k === 'ArrowLeft' || k === 'a') x = (x + w - 1) % w;
  else if (k === 'ArrowRight' || k === 'd') x = (x + 1) % w;
  else if (k === 'ArrowUp' || k === 'w') y = (y + h - 1) % h;
  else if (k === 'ArrowDown' || k === 's') y = (y + 1) % h;
  else moved = false;
  if (moved) { e.preventDefault(); cursor = y * w + x; cursorVisible = true; return; }
  if (k === ' ' || k === 'Enter') {
    if (document.activeElement?.tagName === 'BUTTON' && document.activeElement !== document.body) document.activeElement.blur();
    e.preventDefault(); audio(); cursorVisible = true; tapCell(cursor);
  }
});

$('btn-start').addEventListener('click', () => { audio(); newRun(false); });
$('btn-daily').addEventListener('click', () => { audio(); newRun(true); });
$('btn-menu').addEventListener('click', toMenu);
$('btn-menu2').addEventListener('click', toMenu);
els.copy.addEventListener('click', copyResult);
$('btn-again').addEventListener('click', () => { audio(); newRun(); });
$('btn-resume').addEventListener('click', resume);
$('btn-restart').addEventListener('click', () => { audio(); newRun(); });
$('btn-restart2').addEventListener('click', () => { audio(); newRun(); });
els.pauseBtn.addEventListener('click', () => (mode === 'paused' ? resume() : pause()));
els.mute.addEventListener('click', () => { audio(); setMuted(!muted); });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
window.addEventListener('blur', () => pause());

function resultText() {
  const head = run.daily ? `Fuse Lattice daily ${run.day}` : 'Fuse Lattice';
  return `${head}: ${run.score} pts · level ${run.level} · longest chain ${run.bestChain}\n${location.href.split('#')[0]}`;
}
async function copyResult() {
  if (!run) return;
  const text = resultText();
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch {
    try {
      const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', '');
      ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select();
      ok = document.execCommand('copy'); ta.remove();
    } catch { ok = false; }
  }
  els.copy.textContent = ok ? 'Copied ✓' : 'Copy failed';
}

// ---------- render ----------
const TAU = Math.PI * 2;
function drawNode(i, cx, cy, t) {
  const c = board.cells[i];
  const r = cell * 0.3 * scale[i];
  if (r <= 0.5) return;
  const color = col.charge[c];
  // pulse for nodes one charge from bursting
  const hot = c === 3 ? 0.5 + 0.5 * Math.sin(t * 9 + i) : 0;
  ctx.globalAlpha = 0.18 + 0.25 * glow[i] + 0.15 * hot;
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(cx, cy, r * 1.65, 0, TAU); ctx.fill();
  ctx.globalAlpha = 1;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fill();
  // charge pips: arcs around the core
  ctx.strokeStyle = color; ctx.lineWidth = Math.max(2, cell * 0.055); ctx.lineCap = 'round';
  const rr = r * 1.32;
  for (let p = 0; p < 3; p++) {
    const a0 = -Math.PI / 2 + p * TAU / 3 + 0.22 + t * 0.6 * (c === 3 ? 2 : 0.4);
    ctx.globalAlpha = p < c ? 1 : 0.18;
    ctx.beginPath(); ctx.arc(cx, cy, rr, a0, a0 + TAU / 3 - 0.44); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = col.bg;
  ctx.beginPath(); ctx.arc(cx, cy, r * 0.38, 0, TAU); ctx.fill();
  if (glow[i] > 0.05) {
    ctx.globalAlpha = glow[i];
    ctx.fillStyle = col.spark;
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.38, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;
  }
}

function render(t, frac) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (!board) { drawAttract(t); return; }
  let sx = 0, sy = 0;
  if (shake > 0.1) { sx = (Math.random() - 0.5) * shake; sy = (Math.random() - 0.5) * shake; }
  ctx.translate(sx, sy);
  const w = board.w, h = board.h;

  // lattice
  ctx.strokeStyle = col.line; ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let x = 0; x < w; x++) { const px = ox + (x + 0.5) * cell; ctx.moveTo(px, oy + cell * 0.5); ctx.lineTo(px, oy + cell * (h - 0.5)); }
  for (let y = 0; y < h; y++) { const py = oy + (y + 0.5) * cell; ctx.moveTo(ox + cell * 0.5, py); ctx.lineTo(ox + cell * (w - 0.5), py); }
  ctx.stroke();
  ctx.fillStyle = col.line;
  for (let i = 0; i < w * h; i++) if (!board.cells[i]) { ctx.beginPath(); ctx.arc(cellCenterX(i), cellCenterY(i), 2.5, 0, TAU); ctx.fill(); }

  if (flashAll > 0) {
    ctx.globalAlpha = flashAll * 0.25; ctx.fillStyle = col.c2;
    ctx.fillRect(ox - 6, oy - 6, cell * w + 12, cell * h + 12); ctx.globalAlpha = 1;
  }

  // hover / cursor
  const sel = cursorVisible ? cursor : hover;
  if (sel >= 0 && mode === 'play') {
    ctx.strokeStyle = col.accent; ctx.lineWidth = 2.5;
    const x = ox + (sel % w) * cell + 3, y = oy + ((sel / w) | 0) * cell + 3;
    ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, cell - 6, cell - 6, 10) : ctx.rect(x, y, cell - 6, cell - 6); ctx.stroke();
  }

  for (let i = 0; i < w * h; i++) if (board.cells[i]) drawNode(i, cellCenterX(i), cellCenterY(i), t);

  // sparks: drawn moving from their cell toward the next one
  const DXs = [0, 1, 0, -1], DYs = [-1, 0, 1, 0];
  ctx.fillStyle = col.spark; ctx.strokeStyle = col.spark; ctx.lineCap = 'round';
  for (let k = 0; k < board.sparkCount; k++) {
    const d = board.sd[k];
    const px = ox + (board.sx[k] + 0.5 + DXs[d] * frac) * cell;
    const py = oy + (board.sy[k] + 0.5 + DYs[d] * frac) * cell;
    ctx.globalAlpha = 0.45; ctx.lineWidth = cell * 0.1;
    ctx.beginPath(); ctx.moveTo(px - DXs[d] * cell * 0.45, py - DYs[d] * cell * 0.45); ctx.lineTo(px, py); ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.beginPath(); ctx.arc(px, py, cell * 0.09, 0, TAU); ctx.fill();
  }

  // particles
  for (let k = 0; k < P.n; k++) {
    const a = P.life[k] / P.max[k];
    ctx.globalAlpha = a; ctx.fillStyle = P.c[k] === 0 ? col.spark : col.charge[P.c[k]];
    const s = 1.5 + a * 3;
    ctx.fillRect(P.x[k] - s / 2, P.y[k] - s / 2, s, s);
  }
  ctx.globalAlpha = 1;

  // popups
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const p of POPS) {
    if (p.t <= 0) continue;
    ctx.globalAlpha = Math.min(1, p.t * 2);
    ctx.font = `800 ${Math.round(Math.max(18, cell * 0.42))}px system-ui, sans-serif`;
    ctx.lineWidth = 4; ctx.strokeStyle = col.bg; ctx.strokeText(p.text, p.x, p.y - (1 - p.t) * 40);
    ctx.fillStyle = p.color; ctx.fillText(p.text, p.x, p.y - (1 - p.t) * 40);
  }
  ctx.globalAlpha = 1;
}

// title-screen background: a slow decorative lattice
function drawAttract(t) {
  const n = 7, s = Math.min(W, H) / (n + 1);
  const x0 = (W - s * (n - 1)) / 2, y0 = (H - s * (n - 1)) / 2;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const c = 1 + ((x * 7 + y * 3 + Math.floor(t * 0.8)) % 3);
    ctx.globalAlpha = 0.35; ctx.fillStyle = col.charge[c];
    ctx.beginPath(); ctx.arc(x0 + x * s, y0 + y * s, s * (0.12 + 0.04 * Math.sin(t * 2 + x + y)), 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// ---------- loop ----------
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - last) / 1000; last = now;
  if (dt > 0.1) dt = 0.1;
  const t = now / 1000;
  const live = mode === 'play' || mode === 'clear' || mode === 'over';

  if (live && board) {
    if (mode === 'play' && G.isResolving(board)) {
      tickAcc += dt * 1000;
      // long chains speed up slightly so big cascades don't drag
      const tick = Math.max(50, TICK - board.chain * 1.2);
      while (tickAcc >= tick && G.isResolving(board)) {
        tickAcc -= tick;
        G.step(board);
        handleEvents();
        if (!G.isResolving(board)) { tickAcc = 0; finishChain(); break; }
      }
    }
    if (mode === 'clear') {
      clearTimer -= dt;
      if (clearTimer <= 0) { mode = 'play'; startLevel(); }
    }
    // node springs
    intro = Math.min(1, intro + dt * 2.5);
    const n = board.w * board.h;
    for (let i = 0; i < n; i++) {
      if (!board.cells[i]) continue;
      const target = intro >= 1 ? 1 : Math.max(0, Math.min(1, intro * 2.2 - ((i % board.w) + ((i / board.w) | 0)) * 0.08));
      scale[i] += (target - scale[i]) * Math.min(1, dt * 14);
      glow[i] = Math.max(0, glow[i] - dt * 3);
    }
    // particles
    for (let k = 0; k < P.n; k++) {
      P.life[k] -= dt;
      if (P.life[k] <= 0) {
        const l = --P.n;
        P.x[k] = P.x[l]; P.y[k] = P.y[l]; P.vx[k] = P.vx[l]; P.vy[k] = P.vy[l]; P.life[k] = P.life[l]; P.max[k] = P.max[l]; P.c[k] = P.c[l];
        k--; continue;
      }
      P.x[k] += P.vx[k] * dt; P.y[k] += P.vy[k] * dt;
      P.vx[k] *= 1 - dt * 3; P.vy[k] *= 1 - dt * 3;
    }
    for (const p of POPS) if (p.t > 0) p.t -= dt * 0.9;
    shake = Math.max(0, shake - dt * 40);
    flashAll = Math.max(0, flashAll - dt * 1.5);
  }
  const tick = board ? Math.max(50, TICK - board.chain * 1.2) : TICK;
  render(t, board && G.isResolving(board) ? Math.min(1, tickAcc / tick) : 0);
}

// ---------- boot ----------
setMuted(muted);
refreshTitle();
updateHud();
resize();
requestAnimationFrame(frame);
