import {
  COLS, ROWS, N, mulberry32, targetForLevel, clearsForLevel, tideRate, tideRelief, scoreFor,
  colOf, rowOf, idx, pathSum, stepKind, judge, isValidClear, findPath, ensureSolvable, createGrid, collapse,
  dateKey, seedFrom, COMBO_WINDOW, shareText,
} from './logic.js';
import { unlockAudio, isMuted, setMuted, sfx } from './audio.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');
const stage = $('stage');
const BEST_KEY = 'tally-tide:best';
const DAILY_KEY = 'tally-tide:daily:';
const reduceMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
function readNum(k) { try { return parseInt(localStorage.getItem(k), 10) || 0; } catch (e) { return 0; } }
function writeNum(k, v) { try { localStorage.setItem(k, String(v)); } catch (e) { /* ignore */ } }

// ---------- theme ----------
const darkMQ = window.matchMedia('(prefers-color-scheme: dark)');
let T = null;
function buildTheme() {
  const dark = darkMQ.matches;
  const peb = [];
  for (let v = 1; v <= 9; v++) {
    const h = 175 + v * 37; // nine well-spread hues
    peb[v] = {
      fill: `hsl(${(h + 360) % 360} ${dark ? 55 : 60}% ${dark ? 58 : 62}%)`,
      rim: `hsl(${(h + 360) % 360} ${dark ? 45 : 50}% ${dark ? 38 : 44}%)`,
    };
  }
  T = {
    dark, peb,
    ink: dark ? '#0a1f26' : '#12313a',
    sand: dark ? '#13323a' : '#f3ead8',
    sandDot: dark ? 'rgba(255,255,255,0.04)' : 'rgba(120,90,40,0.07)',
    sea: dark ? 'rgba(40,160,170,0.34)' : 'rgba(40,150,160,0.30)',
    seaTop: dark ? 'rgba(170,240,235,0.75)' : 'rgba(255,255,255,0.9)',
    danger: 'rgba(229,72,77,',
    under: dark ? '#f4a261' : '#e07a3f',
    exact: dark ? '#5fe0c8' : '#1aa38a',
    over: '#e5484d',
    cursor: dark ? '#ffffff' : '#12313a',
  };
}
buildTheme();
darkMQ.addEventListener?.('change', buildTheme);

// ---------- state ----------
const S = {
  mode: 'title', grid: new Uint8Array(N), target: 10, level: 1, cleared: 0, score: 0,
  best: 0, combo: 0, lastClearT: -10, tide: 0, path: [], cursor: idx(2, 3), dragging: false,
  daily: false, date: '', bannerText: '', comboShown: -1,
  time: 0, idleT: 0, hint: null, shake: 0, flash: 0, levelBanner: 0, warnT: 0,
};
S.best = readNum(BEST_KEY);
const bestKey = () => (S.daily ? DAILY_KEY + S.date : BEST_KEY);
let rng = mulberry32(Date.now());

// per-cell animation
const yOff = new Float32Array(N);
const vel = new Float32Array(N);
const squash = new Float32Array(N);
const pop = new Float32Array(N);
const wobble = new Float32Array(N);

// particle pool (struct of arrays, no per-frame allocation)
const PMAX = 400;
const px = new Float32Array(PMAX), py = new Float32Array(PMAX), pvx = new Float32Array(PMAX), pvy = new Float32Array(PMAX);
const plife = new Float32Array(PMAX), pmax = new Float32Array(PMAX), psize = new Float32Array(PMAX), pcol = new Uint8Array(PMAX);
let pHead = 0;
function emit(x, y, v, count, speed) {
  for (let k = 0; k < count; k++) {
    const p = pHead; pHead = (pHead + 1) % PMAX;
    const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random());
    px[p] = x; py[p] = y; pvx[p] = Math.cos(a) * s; pvy[p] = Math.sin(a) * s - speed * 0.4;
    plife[p] = pmax[p] = 0.5 + Math.random() * 0.5; psize[p] = 2 + Math.random() * 4; pcol[p] = v;
  }
}
// floating texts
const FMAX = 8;
const fx = new Float32Array(FMAX), fy = new Float32Array(FMAX), flife = new Float32Array(FMAX), ftext = new Array(FMAX).fill('');
let fHead = 0;
function floatText(x, y, text) { const f = fHead; fHead = (fHead + 1) % FMAX; fx[f] = x; fy[f] = y; flife[f] = 1.1; ftext[f] = text; }

// ---------- layout ----------
let W = 0, H = 0, dpr = 1, cell = 40, bx = 0, by = 0, bw = 0, bh = 0;
const DIGITS = ['', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
let numFont = '700 20px sans-serif', smallFont = '700 14px sans-serif', bannerFont = '800 24px sans-serif';
function resize() {
  const r = stage.getBoundingClientRect();
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = r.width; H = r.height;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  cell = Math.floor(Math.min((W - 8) / COLS, (H - 8) / ROWS));
  bw = cell * COLS; bh = cell * ROWS; bx = Math.round((W - bw) / 2); by = Math.round((H - bh) / 2);
  numFont = `700 ${Math.round(cell * 0.42)}px "Avenir Next", "Segoe UI", system-ui, sans-serif`;
  bannerFont = `800 ${Math.round(Math.min(cell * 0.55, bw / 12))}px "Avenir Next", "Segoe UI", system-ui, sans-serif`;
  smallFont = `800 ${Math.max(12, Math.round(cell * 0.3))}px "Avenir Next", "Segoe UI", system-ui, sans-serif`;
}
window.addEventListener('resize', resize);
const cx = (i) => bx + (colOf(i) + 0.5) * cell;
const cy = (i) => by + (rowOf(i) + 0.5 + yOff[i]) * cell;

// ---------- HUD ----------
const hud = { score: $('score'), target: $('target'), sum: $('sum'), level: $('level'), best: $('best'), prog: $('prog'), hint: $('hint') };
function updateHud() {
  hud.score.textContent = S.score;
  hud.target.textContent = S.target;
  hud.level.textContent = S.level;
  hud.best.textContent = S.best;
  hud.prog.style.width = `${Math.min(100, (S.cleared / clearsForLevel(S.level)) * 100)}%`;
  updateSum();
}
function updateSum() {
  if (S.path.length === 0) { hud.sum.textContent = ' '; hud.sum.className = 'sum'; return; }
  const s = pathSum(S.grid, S.path);
  const j = judge(s, S.target);
  hud.sum.textContent = j === 0 ? `= ${s} ✓` : j > 0 ? `${s} — too much` : `${s} so far`;
  hud.sum.className = 'sum' + (j === 0 ? ' exact' : j > 0 ? ' over' : '');
}

// ---------- screens ----------
const screens = { title: $('title-screen'), paused: $('pause-screen'), over: $('over-screen') };
function show(name) {
  for (const k in screens) screens[k].classList.toggle('hidden', k !== name);
  const btn = name && screens[name] ? screens[name].querySelector('.btn.primary') : null;
  if (btn) btn.focus(); else canvas.focus();
}
function refreshTitleBest() {
  const best = readNum(BEST_KEY), today = readNum(DAILY_KEY + dateKey());
  $('title-best').textContent = best ? `Best score: ${best}` : 'Tip: chains of 4+ pebbles are worth far more.';
  $('daily-note').textContent = today ? `Today's daily best: ${today}` : 'Same board for everyone today.';
}
refreshTitleBest();

function newGame(daily = S.daily) {
  S.daily = daily; S.date = dateKey();
  rng = mulberry32(daily ? seedFrom('tally-tide:' + S.date) : (Date.now() ^ (Math.random() * 1e9)) >>> 0);
  S.best = readNum(bestKey());
  $('mode-tag').classList.toggle('hidden', !daily);
  $('pause-mode').textContent = daily ? `Daily tide · ${S.date}` : '';
  setBanner();
  S.level = 1; S.target = targetForLevel(1); S.cleared = 0; S.score = 0; S.combo = 0; S.tide = 0;
  S.path.length = 0; S.dragging = false; S.idleT = 0; S.hint = null; S.lastClearT = -10; S.levelBanner = 1.6;
  S.grid = createGrid(rng, S.target);
  for (let i = 0; i < N; i++) { yOff[i] = -ROWS - 1 + rowOf(i) * 0.3 - Math.random(); vel[i] = 0; squash[i] = 0; pop[i] = 0; }
  S.mode = 'play'; show(null); updateHud();
  hud.hint.textContent = daily ? `Daily tide for ${S.date}: same board for everyone.` : 'Drag through touching pebbles to make the target.';
}
function setBanner() { S.bannerText = `Level ${S.level} · make ${S.target}`; }
function toTitle() { cancelPath(); S.mode = 'title'; S.tide = 0; S.daily = false; $('mode-tag').classList.add('hidden'); refreshTitleBest(); show('title'); hud.hint.textContent = 'Chain pebbles that add up to the target.'; }
function pause() { if (S.mode !== 'play') return; cancelPath(); S.mode = 'paused'; show('paused'); }
function resume() { if (S.mode !== 'paused') return; S.mode = 'play'; show(null); }
function gameOver() {
  S.mode = 'over'; cancelPath(); sfx.over(); S.shake = 14;
  const isBest = S.score > S.best;
  if (isBest) { S.best = S.score; writeNum(bestKey(), S.best); }
  if (S.daily && S.score > readNum(BEST_KEY)) writeNum(BEST_KEY, S.score);
  $('final-score').textContent = S.score;
  $('final-note').textContent = isBest && S.score > 0 ? 'New best score!' : `${S.daily ? 'Today\'s best' : 'Best'}: ${S.best} · reached level ${S.level}`;
  $('share-btn').textContent = 'Copy result';
  refreshTitleBest(); updateHud();
  setTimeout(() => { if (S.mode === 'over') show('over'); }, 700);
}

// ---------- path handling ----------
function touchActivity() { S.idleT = 0; S.hint = null; }
function cancelPath() { S.path.length = 0; S.dragging = false; updateSum(); }
function stepTo(i) {
  const kind = stepKind(S.path, i);
  if (kind === 'start') { S.path.push(i); pop[i] = 1; sfx.step(0); }
  else if (kind === 'extend') {
    S.path.push(i); pop[i] = 1;
    const j = judge(pathSum(S.grid, S.path), S.target);
    if (j > 0) { sfx.fail(); wobble[i] = 1; } else sfx.step(S.path.length - 1);
    if (j === 0) emit(cx(i), cy(i), S.grid[i], 6, 60);
  } else if (kind === 'undo') { S.path.pop(); sfx.undo(); }
  else return false;
  touchActivity(); updateSum();
  return true;
}
function commit() {
  const path = S.path;
  if (path.length === 0) return;
  if (!isValidClear(S.grid, path, S.target)) {
    if (path.length >= 2) {
      sfx.fail(); S.shake = Math.max(S.shake, 5);
      for (const i of path) wobble[i] = 1;
      hud.hint.textContent = `That makes ${pathSum(S.grid, path)} — you need exactly ${S.target}.`;
    }
    cancelPath(); return;
  }
  const len = path.length;
  S.combo = S.time - S.lastClearT < COMBO_WINDOW ? S.combo + 1 : 0;
  S.lastClearT = S.time;
  const pts = scoreFor(len, S.combo, S.level);
  S.score += pts;
  S.tide = Math.max(0, S.tide - tideRelief(len));
  let sx = 0, sy = 0;
  for (const i of path) { emit(cx(i), cy(i), S.grid[i], 10 + len * 2, 120 + len * 20); sx += cx(i); sy += cy(i); }
  floatText(sx / len, sy / len, S.combo ? `+${pts} ×${S.combo + 1}` : `+${pts}`);
  sfx.clear(len, S.combo);
  S.shake = Math.max(S.shake, 3 + len * 1.5); S.flash = 0.25;
  hud.hint.textContent = len >= 4 ? `${len}-pebble chain! The tide pulls back.` : 'Longer chains push the tide back further.';

  const res = collapse(S.grid, path, rng);
  S.grid = res.grid;
  S.path.length = 0;
  S.cleared++;
  let levelUp = false;
  if (S.cleared >= clearsForLevel(S.level)) {
    S.level++; S.cleared = 0; S.target = targetForLevel(S.level); levelUp = true;
    S.tide = Math.max(0, S.tide - 0.15); S.levelBanner = 1.8; setBanner(); sfx.level();
    hud.hint.textContent = `Level ${S.level}: make ${S.target}.`;
  }
  ensureSolvable(S.grid, rng, S.target, levelUp ? null : res.fresh);
  for (let i = 0; i < N; i++) {
    const shift = res.from[i] - rowOf(i);
    if (shift < 0) { yOff[i] = shift; vel[i] = 0; pop[i] = 0; wobble[i] = 0; }
  }
  touchActivity(); updateHud();
}

// ---------- pointer input ----------
function cellAt(x, y, strict) {
  const c = Math.floor((x - bx) / cell), r = Math.floor((y - by) / cell);
  if (c < 0 || r < 0 || c >= COLS || r >= ROWS) return -1;
  if (strict) {
    const dx = x - (bx + (c + 0.5) * cell), dy = y - (by + (r + 0.5) * cell);
    if (dx * dx + dy * dy > (cell * 0.4) * (cell * 0.4)) return -1;
  }
  return idx(c, r);
}
function localXY(e) { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
canvas.addEventListener('pointerdown', (e) => {
  unlockAudio();
  if (S.mode !== 'play') return;
  const [x, y] = localXY(e);
  const i = cellAt(x, y, false);
  if (i < 0) return;
  canvas.setPointerCapture?.(e.pointerId);
  cancelPath(); S.dragging = true; S.cursor = i; stepTo(i);
  e.preventDefault();
});
canvas.addEventListener('pointermove', (e) => {
  if (!S.dragging || S.mode !== 'play') return;
  const [x, y] = localXY(e);
  const i = cellAt(x, y, true);
  if (i < 0 || i === S.path[S.path.length - 1]) return;
  if (stepTo(i)) S.cursor = i;
});
function endDrag() { if (!S.dragging) return; S.dragging = false; if (S.mode === 'play') commit(); }
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', () => { S.dragging = false; cancelPath(); });

// ---------- keyboard ----------
const DIRS = {
  ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1], ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0],
  KeyQ: [-1, -1], KeyE: [1, -1], KeyZ: [-1, 1], KeyC: [1, 1],
  Numpad8: [0, -1], Numpad2: [0, 1], Numpad4: [-1, 0], Numpad6: [1, 0], Numpad7: [-1, -1], Numpad9: [1, -1], Numpad1: [-1, 1], Numpad3: [1, 1],
};
window.addEventListener('keydown', (e) => {
  unlockAudio();
  if (e.code === 'KeyM') { toggleMute(); return; }
  if (S.mode === 'title') { if (e.code === 'Enter' || e.code === 'Space') { if (document.activeElement?.tagName !== 'BUTTON') { e.preventDefault(); newGame(false); } } return; }
  if (S.mode === 'paused') {
    if (e.code === 'KeyP' || e.code === 'Escape') { e.preventDefault(); resume(); }
    else if (e.code === 'KeyR') newGame();
    else if (e.code === 'KeyQ') toTitle();
    return;
  }
  if (S.mode === 'over') { if (e.code === 'KeyR') newGame(); return; }
  // play
  if (e.code === 'KeyP') { pause(); return; }
  if (e.code === 'Escape') { if (S.path.length) cancelPath(); else pause(); return; }
  const d = DIRS[e.code];
  if (d) {
    e.preventDefault();
    const c = colOf(S.cursor) + d[0], r = rowOf(S.cursor) + d[1];
    if (c < 0 || r < 0 || c >= COLS || r >= ROWS) { sfx.tick(); return; }
    const i = idx(c, r);
    if (S.path.length) { if (stepTo(i)) S.cursor = i; else sfx.tick(); }
    else { S.cursor = i; touchActivity(); }
    S.kb = true;
    return;
  }
  if (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter') {
    e.preventDefault(); S.kb = true;
    if (S.path.length === 0) stepTo(S.cursor); else commit();
    return;
  }
  if (e.code === 'Backspace') {
    e.preventDefault();
    if (S.path.length) { S.path.pop(); sfx.undo(); S.cursor = S.path.length ? S.path[S.path.length - 1] : S.cursor; updateSum(); }
  }
});

// ---------- buttons ----------
function toggleMute() { setMuted(!isMuted()); syncMute(); }
function syncMute() { const b = $('mute-btn'); b.textContent = isMuted() ? '🔇' : '🔊'; b.setAttribute('aria-label', isMuted() ? 'Unmute sound (M)' : 'Mute sound (M)'); }
syncMute();
$('mute-btn').addEventListener('click', () => { unlockAudio(); toggleMute(); });
$('pause-btn').addEventListener('click', () => { unlockAudio(); if (S.mode === 'play') pause(); else if (S.mode === 'paused') resume(); });
$('play-btn').addEventListener('click', () => { unlockAudio(); newGame(false); });
$('daily-btn').addEventListener('click', () => { unlockAudio(); newGame(true); });
$('menu-btn').addEventListener('click', toTitle);
$('pmenu-btn').addEventListener('click', toTitle);
$('share-btn').addEventListener('click', async () => {
  const text = shareText({ daily: S.daily, date: S.date, score: S.score, level: S.level });
  const b = $('share-btn');
  try { await navigator.clipboard.writeText(text); b.textContent = 'Copied!'; }
  catch (e) { b.textContent = 'Copy failed'; window.prompt('Copy your result:', text); }
});
$('again-btn').addEventListener('click', () => { unlockAudio(); newGame(); });
$('resume-btn').addEventListener('click', resume);
$('restart-btn').addEventListener('click', () => newGame());
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
window.addEventListener('blur', () => { if (S.mode === 'play' && !S.dragging) pause(); });

// ---------- update ----------
function update(dt) {
  S.time += dt;
  if (S.mode === 'play') {
    S.tide += tideRate(S.level) * dt;
    S.idleT += dt;
    if (S.idleT > 9 && !S.hint && S.path.length === 0) {
      S.hint = findPath(S.grid, S.target);
      if (S.hint) hud.hint.textContent = 'Stuck? Follow the shimmering pebbles.';
    }
    if (S.tide > 0.8) { S.warnT -= dt; if (S.warnT <= 0) { sfx.warn(); S.warnT = 1.2 - (S.tide - 0.8) * 3; } }
    if (S.tide >= 1) { S.tide = 1; gameOver(); }
  }
  for (let i = 0; i < N; i++) {
    if (yOff[i] < 0) {
      vel[i] += 38 * dt; yOff[i] += vel[i] * dt;
      if (yOff[i] >= 0) { squash[i] = Math.min(0.35, vel[i] * 0.03); yOff[i] = 0; vel[i] = 0; }
    }
    if (squash[i] > 0) squash[i] = Math.max(0, squash[i] - dt * 2.2);
    if (pop[i] > 0) pop[i] = Math.max(0, pop[i] - dt * 5);
    if (wobble[i] > 0) wobble[i] = Math.max(0, wobble[i] - dt * 2.5);
  }
  for (let p = 0; p < PMAX; p++) {
    if (plife[p] <= 0) continue;
    plife[p] -= dt; pvy[p] += 260 * dt; pvx[p] *= 0.985;
    px[p] += pvx[p] * dt; py[p] += pvy[p] * dt;
  }
  for (let f = 0; f < FMAX; f++) if (flife[f] > 0) { flife[f] -= dt; fy[f] -= 40 * dt; }
  S.shake *= Math.pow(0.002, dt);
  if (S.flash > 0) S.flash -= dt;
  if (S.levelBanner > 0) S.levelBanner -= dt;
}

// ---------- render ----------
function rr(x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function inPath(i) { return S.path.indexOf(i) !== -1; }
function inHint(i) { return S.hint !== null && S.hint.indexOf(i) !== -1; }

function render() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const sh = S.shake > 0.3 && !reduceMQ.matches ? S.shake : 0;
  ctx.translate((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh);

  // sand bed
  ctx.fillStyle = T.sand; rr(bx - 4, by - 4, bw + 8, bh + 8, 16); ctx.fill();
  ctx.fillStyle = T.sandDot;
  for (let k = 0; k < 60; k++) {
    const x = bx + ((k * 97) % 100) / 100 * bw, y = by + ((k * 57 + 13) % 100) / 100 * bh;
    ctx.fillRect(x, y, 2, 2);
  }

  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.save(); rr(bx - 4, by - 4, bw + 8, bh + 8, 16); ctx.clip();
  // pebbles
  const head = S.path.length ? S.path[S.path.length - 1] : -1;
  const sum = S.path.length ? pathSum(S.grid, S.path) : 0;
  const j = judge(sum, S.target);
  const pathCol = j === 0 ? T.exact : j > 0 ? T.over : T.under;
  ctx.font = numFont;
  for (let i = 0; i < N; i++) {
    const v = S.grid[i];
    if (!v) continue;
    const x = cx(i) + Math.sin(S.time * 40) * wobble[i] * 4, y = cy(i);
    if (y < by - cell) continue;
    const sel = S.path.length && inPath(i);
    const hint = !sel && inHint(i);
    const base = cell * (0.4 + 0.012 * v);
    const sq = squash[i];
    const pw = base * (1 + sq + pop[i] * 0.12), ph = base * (1 - sq * 0.7 + pop[i] * 0.12);
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.13)';
    ctx.beginPath(); ctx.ellipse(x, y + ph * 0.25 + 3, pw * 0.95, ph * 0.85, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = T.peb[v].rim;
    ctx.beginPath(); ctx.ellipse(x, y + 2, pw, ph * 0.94, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = T.peb[v].fill;
    ctx.beginPath(); ctx.ellipse(x, y - 1, pw * 0.94, ph * 0.86, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.beginPath(); ctx.ellipse(x - pw * 0.3, y - ph * 0.4, pw * 0.32, ph * 0.18, -0.5, 0, Math.PI * 2); ctx.fill();
    if (sel || hint) {
      ctx.lineWidth = sel ? 4 : 3;
      ctx.strokeStyle = sel ? pathCol : T.seaTop;
      ctx.globalAlpha = sel ? 1 : 0.5 + 0.5 * Math.sin(S.time * 6);
      ctx.beginPath(); ctx.ellipse(x, y, pw + 4, ph + 4, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = T.ink;
    ctx.fillText(DIGITS[v], x, y + 1);
  }

  // path line
  if (S.path.length > 1) {
    ctx.strokeStyle = pathCol; ctx.lineWidth = Math.max(4, cell * 0.1); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.globalAlpha = 0.75;
    ctx.beginPath();
    for (let k = 0; k < S.path.length; k++) { const i = S.path[k]; if (k) ctx.lineTo(cx(i), cy(i)); else ctx.moveTo(cx(i), cy(i)); }
    ctx.stroke(); ctx.globalAlpha = 1;
  }

  // water
  const level = by + bh - S.tide * bh;
  if (S.tide > 0.001) {
    const danger = S.tide > 0.8 ? (S.tide - 0.8) * 5 * (0.5 + 0.5 * Math.sin(S.time * 8)) : 0;
    ctx.fillStyle = T.sea;
    ctx.beginPath(); ctx.moveTo(bx - 4, by + bh + 4);
    for (let x = 0; x <= bw + 8; x += 8) {
      const wy = level + Math.sin(x * 0.045 + S.time * 2.2) * 4 + Math.sin(x * 0.017 - S.time * 1.3) * 3;
      ctx.lineTo(bx - 4 + x, wy);
    }
    ctx.lineTo(bx + bw + 4, by + bh + 4); ctx.closePath(); ctx.fill();
    if (danger > 0) { ctx.fillStyle = T.danger + (danger * 0.22).toFixed(3) + ')'; ctx.fill(); }
    ctx.strokeStyle = T.seaTop; ctx.lineWidth = 2.5;
    ctx.beginPath();
    for (let x = 0; x <= bw + 8; x += 8) {
      const wy = level + Math.sin(x * 0.045 + S.time * 2.2) * 4 + Math.sin(x * 0.017 - S.time * 1.3) * 3;
      if (x) ctx.lineTo(bx - 4 + x, wy); else ctx.moveTo(bx - 4, wy);
    }
    ctx.stroke();
  }
  ctx.restore();

  // keyboard cursor
  if (S.kb && S.mode === 'play') {
    const c = colOf(S.cursor), r = rowOf(S.cursor);
    ctx.strokeStyle = T.cursor; ctx.lineWidth = 2; ctx.setLineDash([6, 5]);
    rr(bx + c * cell + 3, by + r * cell + 3, cell - 6, cell - 6, 10); ctx.stroke(); ctx.setLineDash([]);
  }

  // running sum bubble at path head
  if (head >= 0 && S.mode === 'play') {
    const x = cx(head), y = cy(head) - cell * 0.62;
    ctx.font = smallFont;
    ctx.fillStyle = pathCol; rr(x - cell * 0.3, y - cell * 0.18, cell * 0.6, cell * 0.36, cell * 0.18); ctx.fill();
    ctx.fillStyle = '#10222a'; ctx.fillText(sum < 100 ? NUMS[sum] : '99+', x, y + 1);
  }

  // particles
  for (let p = 0; p < PMAX; p++) {
    if (plife[p] <= 0) continue;
    ctx.globalAlpha = plife[p] / pmax[p];
    ctx.fillStyle = T.peb[pcol[p] || 1].fill;
    const s = psize[p];
    ctx.fillRect(px[p] - s / 2, py[p] - s / 2, s, s);
  }
  ctx.globalAlpha = 1;
  // floating texts
  ctx.font = smallFont;
  for (let f = 0; f < FMAX; f++) {
    if (flife[f] <= 0) continue;
    ctx.globalAlpha = Math.min(1, flife[f] * 1.5);
    ctx.lineWidth = 4; ctx.strokeStyle = T.dark ? '#0a1f26' : '#ffffff'; ctx.strokeText(ftext[f], fx[f], fy[f]);
    ctx.fillStyle = T.under; ctx.fillText(ftext[f], fx[f], fy[f]);
  }
  ctx.globalAlpha = 1;
  // level banner
  if (S.levelBanner > 0 && S.mode === 'play') {
    ctx.globalAlpha = Math.min(1, S.levelBanner * 2);
    ctx.font = bannerFont;
    ctx.lineWidth = 6; ctx.strokeStyle = T.dark ? '#0a1f26' : '#ffffff';
    ctx.strokeText(S.bannerText, W / 2, by + bh * 0.42);
    ctx.fillStyle = T.under; ctx.fillText(S.bannerText, W / 2, by + bh * 0.42);
    ctx.globalAlpha = 1;
  }
  if (S.flash > 0 && !reduceMQ.matches) { ctx.fillStyle = `rgba(255,255,255,${(S.flash * 0.4).toFixed(3)})`; ctx.fillRect(-20, -20, W + 40, H + 40); }
}
const NUMS = Array.from({ length: 100 }, (_, k) => String(k));

const comboEl = $('combo'), comboX = $('combo-x');
function updateCombo() {
  const left = COMBO_WINDOW - (S.time - S.lastClearT);
  const on = S.mode === 'play' && left > 0;
  if (!on) { if (S.comboShown !== -1) { comboEl.classList.add('hidden'); S.comboShown = -1; } return; }
  if (S.comboShown === -1) comboEl.classList.remove('hidden');
  const t = Math.round((left / COMBO_WINDOW) * 60) / 60;
  if (t !== S.comboShown) { comboEl.style.setProperty('--t', t); S.comboShown = t; }
  const x = `×${S.combo + 2}`;
  if (comboX.textContent !== x) comboX.textContent = x;
}
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (S.mode !== 'paused') update(dt);
  render();
  updateCombo();
  requestAnimationFrame(frame);
}
resize();
// idle demo grid behind the title
S.grid = createGrid(rng, S.target);
canvas.tabIndex = 0;
window.__tallyTide = S; // handy for debugging in the console
requestAnimationFrame((t) => { last = t; frame(t); });
