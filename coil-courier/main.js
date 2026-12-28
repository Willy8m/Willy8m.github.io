import { createGame, step, turn, tickMs, WILD, MAX_STAMINA } from './logic.js';
import { sfx, unlock, isMuted, setMuted } from './audio.js';

const $ = (id) => document.getElementById(id);
const cv = $('cv');
const cx = cv.getContext('2d');
const stage = $('stage');
const ui = {
  score: $('score'), best: $('best'), level: $('level'), steam: $('steam'),
  overlay: $('overlay'), title: $('ovTitle'), text: $('ovText'), stats: $('ovStats'),
  play: $('btnPlay'), pause: $('btnPause'), mute: $('btnMute'),
};

const BEST_KEY = 'coil-courier:best';
let best = 0;
try { best = parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0; } catch {}

const COLORS = ['#ff6b6b', '#ffc94d', '#3dd6c3', '#a98bff'];
const DARKER = ['#c9454a', '#d19a1f', '#22a595', '#7c5fdb'];
const WILD_COL = '#ffffff';
const dark = matchMedia('(prefers-color-scheme: dark)');
let pal;
function setPalette() {
  pal = dark.matches
    ? { board: '#221c38', tileA: '#271f40', tileB: '#2b2446', edge: '#3a3160', rock: '#5d5878', rockHi: '#7a7598', ink: '#f1ecff', head: '#f1ecff', eye: '#1b1730', link: 'rgba(241,236,255,0.25)', shadow: 'rgba(0,0,0,0.35)', house: '#3a3160' }
    : { board: '#e9e1d2', tileA: '#e4dac8', tileB: '#ede6d8', edge: '#d3c7b0', rock: '#8f8799', rockHi: '#aaa3b3', ink: '#2a2440', head: '#2a2440', eye: '#fffaf2', link: 'rgba(42,36,64,0.25)', shadow: 'rgba(42,36,64,0.18)', house: '#fffaf2' };
}
setPalette();

// ---------- layout ----------
let W = 0, H = 0, dpr = 1, cell = 20, ox = 0, oy = 0;
let game = createGame({ seed: 1 });
const bg = document.createElement('canvas');
const bgx = bg.getContext('2d');

function resize() {
  const r = stage.getBoundingClientRect();
  dpr = Math.min(2, window.devicePixelRatio || 1);
  W = Math.max(1, Math.floor(r.width)); H = Math.max(1, Math.floor(r.height));
  cv.width = Math.floor(W * dpr); cv.height = Math.floor(H * dpr);
  cell = Math.max(8, Math.floor(Math.min(W / game.w, H / game.h)));
  ox = Math.floor((W - cell * game.w) / 2); oy = Math.floor((H - cell * game.h) / 2);
  drawBg();
}
function drawBg() {
  const bw = cell * game.w, bh = cell * game.h;
  bg.width = Math.ceil((bw + 16) * dpr); bg.height = Math.ceil((bh + 16) * dpr);
  bgx.setTransform(dpr, 0, 0, dpr, 0, 0);
  bgx.clearRect(0, 0, bw + 16, bh + 16);
  bgx.fillStyle = pal.edge;
  roundRect(bgx, 2, 4, bw + 12, bh + 12, cell * 0.5); bgx.fill();
  bgx.fillStyle = pal.board;
  roundRect(bgx, 0, 0, bw + 12, bh + 12, cell * 0.5); bgx.fill();
  for (let y = 0; y < game.h; y++) for (let x = 0; x < game.w; x++) {
    bgx.fillStyle = (x + y) & 1 ? pal.tileA : pal.tileB;
    roundRect(bgx, 6 + x * cell + 1, 6 + y * cell + 1, cell - 2, cell - 2, cell * 0.2); bgx.fill();
  }
}
function roundRect(c, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}

// ---------- juice pools (preallocated, no per-frame allocation) ----------
const P_MAX = 260;
const parts = [];
for (let i = 0; i < P_MAX; i++) parts.push({ on: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 3, col: '#fff' });
let pNext = 0;
function burst(gx, gy, col, n, speed) {
  const px = ox + (gx + 0.5) * cell, py = oy + (gy + 0.5) * cell;
  for (let i = 0; i < n; i++) {
    const p = parts[pNext]; pNext = (pNext + 1) % P_MAX;
    const a = Math.random() * Math.PI * 2, s = speed * (0.4 + Math.random());
    p.on = true; p.x = px; p.y = py; p.vx = Math.cos(a) * s; p.vy = Math.sin(a) * s - speed * 0.3;
    p.life = p.max = 0.45 + Math.random() * 0.4; p.size = cell * (0.08 + Math.random() * 0.1); p.col = col;
  }
}
const T_MAX = 16;
const texts = [];
for (let i = 0; i < T_MAX; i++) texts.push({ on: false, x: 0, y: 0, life: 0, txt: '', col: '#fff', big: false });
let tNext = 0;
function floatText(gx, gy, txt, col, big) {
  const t = texts[tNext]; tNext = (tNext + 1) % T_MAX;
  t.on = true; t.x = ox + (gx + 0.5) * cell; t.y = oy + gy * cell; t.life = 1; t.txt = txt; t.col = col; t.big = !!big;
}
let shake = 0, headSquash = 0, flash = 0, levelBanner = 0, bannerText = '';
const depotPop = [0, 0, 0, 0];

// ---------- state machine ----------
let mode = 'title'; // title | play | paused | over
let acc = 0, last = 0, lowBeep = 0;

function newGame() {
  game = createGame({ seed: (Math.random() * 2 ** 32) >>> 0 });
  acc = 0; shake = 0; flash = 0; levelBanner = 0;
  for (const p of parts) p.on = false;
  for (const t of texts) t.on = false;
  resize();
  updateHud(true);
}
function start() {
  unlock();
  newGame();
  mode = 'play';
  hideOverlay();
  sfx.start();
  bannerText = 'Route 1'; levelBanner = 1.4;
}
function pause() {
  if (mode !== 'play') return;
  mode = 'paused';
  showOverlay('Paused', 'Take a breather — your crates will wait.', null, 'Resume');
}
function resume() {
  if (mode !== 'paused') return;
  unlock();
  mode = 'play';
  last = performance.now();
  hideOverlay();
}
function gameOver() {
  mode = 'over';
  const isBest = game.score > best;
  if (isBest) { best = game.score; try { localStorage.setItem(BEST_KEY, String(best)); } catch {} }
  updateHud(true);
  const why = { wall: 'You drove off the edge of town.', self: 'Tangled up in your own crates.', rock: 'Crashed into a boulder.', stamina: 'Ran out of steam between deliveries.' }[game.deathReason] || '';
  setTimeout(() => {
    if (mode !== 'over') return;
    showOverlay(isBest ? 'New best!' : 'Route over', why, [
      ['Score', game.score], ['Best', best], ['Parcels delivered', game.delivered], ['Longest chain', game.bestChain], ['Route reached', game.level],
    ], 'Play again');
  }, 650);
}
function showOverlay(title, text, stats, btn) {
  ui.title.textContent = title;
  ui.text.textContent = text;
  if (stats) {
    ui.stats.hidden = false;
    ui.stats.replaceChildren(...stats.flatMap(([k, v]) => { const a = document.createElement('span'); a.textContent = k; const b = document.createElement('span'); b.textContent = v; return [a, b]; }));
  } else ui.stats.hidden = true;
  ui.play.textContent = btn;
  ui.overlay.hidden = false;
  ui.pause.textContent = '▶'; ui.pause.setAttribute('aria-label', 'Resume');
  ui.play.focus({ preventScroll: true });
}
function hideOverlay() {
  ui.overlay.hidden = true;
  ui.pause.textContent = '⏸'; ui.pause.setAttribute('aria-label', 'Pause');
  cv.focus?.();
}
function primary() {
  if (mode === 'paused') resume(); else if (mode !== 'play') start();
}

let shownScore = -1, shownLevel = -1, shownSteam = -1, shownLow = false;
function updateHud(force) {
  if (force || shownScore !== game.score) { shownScore = game.score; ui.score.textContent = game.score; }
  if (force || shownLevel !== game.level) { shownLevel = game.level; ui.level.textContent = game.level; }
  if (force) ui.best.textContent = best;
  const s = Math.round(game.stamina);
  if (force || s !== shownSteam) {
    shownSteam = s;
    ui.steam.style.transform = 'scaleX(' + (s / MAX_STAMINA) + ')';
    const low = s < 25;
    if (low !== shownLow) { shownLow = low; ui.steam.classList.toggle('low', low); }
  }
}

function handleEvents(evs) {
  for (let i = 0; i < evs.length; i++) {
    const e = evs[i];
    if (e.type === 'pickup') {
      const col = e.c === WILD ? WILD_COL : COLORS[e.c];
      burst(e.x, e.y, col, 10, cell * 4);
      floatText(e.x, e.y, '+1', col, false);
      headSquash = 1;
      sfx.pickup(e.c === WILD ? 4 : e.c);
    } else if (e.type === 'deliver') {
      const col = COLORS[e.depotC];
      burst(e.x, e.y, col, 18 + e.chain * 4, cell * 6);
      floatText(e.x, e.y, (e.chain > 1 ? 'x' + e.chain + ' ' : '') + '+' + e.points, col, e.chain > 1);
      depotPop[e.depotC] = 1;
      shake = Math.min(10, shake + 2 + e.chain);
      flash = Math.min(0.35, 0.1 + e.chain * 0.06);
      sfx.deliver(e.chain);
    } else if (e.type === 'bump') {
      shake = Math.max(shake, 3);
      floatText(e.x, e.y, 'not my parcel', COLORS[e.c], false);
      sfx.bump();
    } else if (e.type === 'level') {
      bannerText = 'Route ' + e.level; levelBanner = 1.6;
      sfx.level();
    } else if (e.type === 'dead') {
      shake = 16; flash = 0.6;
      for (const g of game.segs) burst(g.x, g.y, g.c < 0 ? pal.head : g.c === WILD ? WILD_COL : COLORS[g.c], 8, cell * 7);
      sfx.dead();
      gameOver();
    }
  }
}

// ---------- input ----------
const KEYMAP = { ArrowUp: 0, KeyW: 0, ArrowRight: 1, KeyD: 1, ArrowDown: 2, KeyS: 2, ArrowLeft: 3, KeyA: 3 };
function steer(d) {
  if (mode === 'title' || mode === 'over') return;
  if (mode === 'paused') return;
  if (turn(game, d)) sfx.turn();
}
addEventListener('keydown', (e) => {
  if (e.repeat && !(e.code in KEYMAP)) return;
  if (e.code in KEYMAP) {
    if (mode === 'play') { e.preventDefault(); steer(KEYMAP[e.code]); }
    return;
  }
  if (e.code === 'KeyP' || e.code === 'Escape') { e.preventDefault(); mode === 'play' ? pause() : resume(); }
  else if (e.code === 'KeyR') { if (mode !== 'title') start(); }
  else if (e.code === 'KeyM') toggleMute();
  else if ((e.code === 'Space' || e.code === 'Enter') && document.activeElement !== ui.play && !(document.activeElement instanceof HTMLButtonElement)) { e.preventDefault(); primary(); }
});
let sx = 0, sy = 0, swiping = false;
cv.addEventListener('pointerdown', (e) => {
  unlock();
  if (mode !== 'play') return;
  swiping = true; sx = e.clientX; sy = e.clientY;
});
cv.addEventListener('pointermove', (e) => {
  if (!swiping) return;
  const dx = e.clientX - sx, dy = e.clientY - sy;
  const th = Math.max(16, cell * 0.6);
  if (Math.abs(dx) < th && Math.abs(dy) < th) return;
  steer(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0));
  sx = e.clientX; sy = e.clientY;
});
addEventListener('pointerup', () => { swiping = false; });
addEventListener('pointercancel', () => { swiping = false; });
for (const b of document.querySelectorAll('.pad button')) {
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); unlock(); if (mode !== 'play') return; steer(+b.dataset.dir); });
}
ui.play.addEventListener('click', primary);
ui.pause.addEventListener('click', () => { mode === 'play' ? pause() : primary(); });
function toggleMute() { setMuted(!isMuted()); syncMute(); }
function syncMute() { ui.mute.textContent = isMuted() ? '🔇' : '🔊'; ui.mute.setAttribute('aria-label', isMuted() ? 'Unmute sound' : 'Mute sound'); }
ui.mute.addEventListener('click', toggleMute);
syncMute();
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
addEventListener('blur', pause);
addEventListener('resize', resize);
new ResizeObserver(resize).observe(stage);
dark.addEventListener('change', () => { setPalette(); drawBg(); });

// ---------- drawing ----------
function symbol(c, x, y, r, col) {
  cx.fillStyle = col;
  cx.beginPath();
  if (c === 0) cx.arc(x, y, r, 0, Math.PI * 2);
  else if (c === 1) { cx.moveTo(x, y - r * 1.1); cx.lineTo(x + r, y + r * 0.8); cx.lineTo(x - r, y + r * 0.8); }
  else if (c === 2) cx.rect(x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7);
  else if (c === 3) { cx.moveTo(x, y - r * 1.2); cx.lineTo(x + r, y); cx.lineTo(x, y + r * 1.2); cx.lineTo(x - r, y); }
  else { // star for wild
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5, rr = i & 1 ? r * 0.45 : r * 1.15;
      if (i === 0) cx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); else cx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
  }
  cx.closePath(); cx.fill();
}
function crate(c, x, y, s, now, mark) {
  const col = c === WILD ? WILD_COL : COLORS[c];
  const dk = c === WILD ? '#c8b8ff' : DARKER[c];
  cx.fillStyle = dk;
  roundRect(cx, x - s / 2, y - s / 2 + s * 0.08, s, s, s * 0.22); cx.fill();
  cx.fillStyle = col;
  roundRect(cx, x - s / 2, y - s / 2, s, s * 0.92, s * 0.22); cx.fill();
  if (c === WILD) {
    cx.fillStyle = COLORS[(now / 150 | 0) % 4];
    symbol(9, x, y - s * 0.03, s * 0.28, cx.fillStyle);
  } else symbol(c, x, y - s * 0.04, s * 0.17, 'rgba(0,0,0,0.32)');
  if (mark) {
    cx.strokeStyle = pal.ink; cx.lineWidth = Math.max(1.5, s * 0.07);
    cx.setLineDash(LD); cx.lineDashOffset = -now / 60;
    roundRect(cx, x - s / 2 - s * 0.14, y - s / 2 - s * 0.14, s * 1.28, s * 1.2, s * 0.3); cx.stroke();
    cx.setLineDash(NO_DASH);
  }
}
const LD = [4, 3], NO_DASH = [];

function draw(now, alpha) {
  cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  cx.clearRect(0, 0, W, H);
  let sxo = 0, syo = 0;
  if (shake > 0.2) { sxo = (Math.random() - 0.5) * shake; syo = (Math.random() - 0.5) * shake; }
  cx.translate(sxo, syo);
  cx.drawImage(bg, 0, 0, bg.width, bg.height, ox - 6, oy - 6, bg.width / dpr, bg.height / dpr);

  const tailC = game.segs.length > 1 ? game.segs[game.segs.length - 1].c : -1;

  // rocks
  for (let i = 0; i < game.rocks.length; i++) {
    const r = game.rocks[i];
    const grow = Math.min(1, (game.tick - (r.born || 0)) / 4 + 0.25);
    const x = ox + (r.x + 0.5) * cell, y = oy + (r.y + 0.5) * cell, s = cell * 0.42 * grow;
    cx.fillStyle = pal.shadow; cx.beginPath(); cx.ellipse(x, y + s * 0.6, s * 1.05, s * 0.45, 0, 0, Math.PI * 2); cx.fill();
    cx.fillStyle = pal.rock; cx.beginPath(); cx.ellipse(x, y, s * 1.05, s * 0.9, 0, 0, Math.PI * 2); cx.fill();
    cx.fillStyle = pal.rockHi; cx.beginPath(); cx.ellipse(x - s * 0.3, y - s * 0.3, s * 0.4, s * 0.28, -0.5, 0, Math.PI * 2); cx.fill();
  }

  // depots (little houses)
  for (let i = 0; i < game.depots.length; i++) {
    const d = game.depots[i];
    const x = ox + (d.x + 0.5) * cell, y = oy + (d.y + 0.5) * cell;
    const col = COLORS[d.c];
    const want = tailC === d.c || tailC === WILD;
    const pop = depotPop[d.c];
    const s = cell * (0.86 + pop * 0.25);
    if (want) {
      const g = 0.5 + 0.5 * Math.sin(now / 160);
      cx.globalAlpha = 0.25 + g * 0.3;
      cx.fillStyle = col;
      cx.beginPath(); cx.arc(x, y, cell * (0.75 + g * 0.2), 0, Math.PI * 2); cx.fill();
      cx.globalAlpha = 1;
    }
    cx.fillStyle = pal.shadow; cx.beginPath(); cx.ellipse(x, y + s * 0.42, s * 0.45, s * 0.12, 0, 0, Math.PI * 2); cx.fill();
    cx.fillStyle = pal.house;
    roundRect(cx, x - s * 0.36, y - s * 0.08, s * 0.72, s * 0.5, s * 0.08); cx.fill();
    cx.fillStyle = col;
    cx.beginPath(); cx.moveTo(x - s * 0.48, y - s * 0.02); cx.lineTo(x, y - s * 0.48); cx.lineTo(x + s * 0.48, y - s * 0.02); cx.closePath(); cx.fill();
    symbol(d.c, x, y + s * 0.17, s * 0.12, DARKER[d.c]);
  }

  // parcels
  for (let i = 0; i < game.parcels.length; i++) {
    const p = game.parcels[i];
    const age = game.tick - (p.born || 0);
    const sc = Math.min(1, age / 3 + 0.3);
    const bob = Math.sin(now / 260 + p.x * 1.7 + p.y) * cell * 0.06;
    const x = ox + (p.x + 0.5) * cell, y = oy + (p.y + 0.5) * cell;
    cx.fillStyle = pal.shadow; cx.beginPath(); cx.ellipse(x, y + cell * 0.3, cell * 0.25, cell * 0.08, 0, 0, Math.PI * 2); cx.fill();
    crate(p.c, x, y + bob - cell * 0.04, cell * 0.56 * sc, now, false);
  }

  // courier chain: links first
  const n = game.segs.length;
  cx.strokeStyle = pal.link; cx.lineWidth = Math.max(2, cell * 0.12); cx.lineCap = 'round';
  cx.beginPath();
  for (let i = 0; i < n; i++) {
    const g = game.segs[i];
    const x = ox + (g.px + (g.x - g.px) * alpha + 0.5) * cell, y = oy + (g.py + (g.y - g.py) * alpha + 0.5) * cell;
    if (i === 0) cx.moveTo(x, y); else cx.lineTo(x, y);
  }
  cx.stroke();
  for (let i = n - 1; i >= 1; i--) {
    const g = game.segs[i];
    const x = ox + (g.px + (g.x - g.px) * alpha + 0.5) * cell, y = oy + (g.py + (g.y - g.py) * alpha + 0.5) * cell;
    crate(g.c, x, y, cell * 0.7, now, i === n - 1 && mode === 'play');
  }
  // head
  if (!(mode === 'over' && game.dead)) {
    const h = game.segs[0];
    const x = ox + (h.px + (h.x - h.px) * alpha + 0.5) * cell, y = oy + (h.py + (h.y - h.py) * alpha + 0.5) * cell;
    const sq = headSquash * 0.18;
    const vertical = game.dir === 0 || game.dir === 2;
    const sw = cell * 0.82 * (vertical ? 1 + sq : 1 - sq), sh = cell * 0.82 * (vertical ? 1 - sq : 1 + sq);
    cx.fillStyle = pal.shadow; cx.beginPath(); cx.ellipse(x, y + cell * 0.36, cell * 0.36, cell * 0.1, 0, 0, Math.PI * 2); cx.fill();
    cx.fillStyle = pal.head;
    roundRect(cx, x - sw / 2, y - sh / 2, sw, sh, cell * 0.3); cx.fill();
    // chimney puff
    const lowSteam = game.stamina < 25;
    cx.fillStyle = lowSteam ? '#ff6b6b' : COLORS[2];
    cx.beginPath(); cx.arc(x, y, cell * 0.12, 0, Math.PI * 2); cx.fill();
    // eyes look along travel direction
    const d = game.dir;
    const fx = d === 1 ? 1 : d === 3 ? -1 : 0, fy = d === 2 ? 1 : d === 0 ? -1 : 0;
    const ex = fx * cell * 0.2, ey = fy * cell * 0.2;
    const px = -fy * cell * 0.17, py = fx * cell * 0.17;
    cx.fillStyle = pal.eye;
    cx.beginPath(); cx.arc(x + ex + px, y + ey + py, cell * 0.11, 0, Math.PI * 2); cx.fill();
    cx.beginPath(); cx.arc(x + ex - px, y + ey - py, cell * 0.11, 0, Math.PI * 2); cx.fill();
    cx.fillStyle = pal.head;
    cx.beginPath(); cx.arc(x + ex * 1.25 + px, y + ey * 1.25 + py, cell * 0.05, 0, Math.PI * 2); cx.fill();
    cx.beginPath(); cx.arc(x + ex * 1.25 - px, y + ey * 1.25 - py, cell * 0.05, 0, Math.PI * 2); cx.fill();
  }

  // particles
  for (let i = 0; i < P_MAX; i++) {
    const p = parts[i];
    if (!p.on) continue;
    cx.globalAlpha = p.life / p.max;
    cx.fillStyle = p.col;
    cx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
  }
  cx.globalAlpha = 1;
  // floating texts
  cx.textAlign = 'center'; cx.textBaseline = 'middle';
  for (let i = 0; i < T_MAX; i++) {
    const t = texts[i];
    if (!t.on) continue;
    cx.globalAlpha = Math.min(1, t.life * 2);
    cx.font = '800 ' + Math.round(cell * (t.big ? 0.75 : 0.5)) + 'px ui-rounded, system-ui, sans-serif';
    cx.lineWidth = 3; cx.strokeStyle = pal.board; cx.strokeText(t.txt, t.x, t.y);
    cx.fillStyle = t.col; cx.fillText(t.txt, t.x, t.y);
  }
  cx.globalAlpha = 1;
  if (levelBanner > 0 && mode === 'play') {
    cx.globalAlpha = Math.min(1, levelBanner);
    cx.font = '900 ' + Math.round(cell * 1.3) + 'px ui-rounded, system-ui, sans-serif';
    cx.lineWidth = 6; cx.strokeStyle = pal.board;
    const by = oy + cell * game.h * 0.32 - (1.6 - levelBanner) * cell * 0.5;
    cx.strokeText(bannerText, W / 2, by); cx.fillStyle = pal.ink; cx.fillText(bannerText, W / 2, by);
    cx.globalAlpha = 1;
  }
  cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (flash > 0.01) { cx.globalAlpha = flash; cx.fillStyle = '#ffffff'; cx.fillRect(0, 0, W, H); cx.globalAlpha = 1; }
}

function update(dt) {
  for (let i = 0; i < P_MAX; i++) {
    const p = parts[i];
    if (!p.on) continue;
    p.life -= dt;
    if (p.life <= 0) { p.on = false; continue; }
    p.vy += cell * 9 * dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.vx *= 0.98;
  }
  for (let i = 0; i < T_MAX; i++) {
    const t = texts[i];
    if (!t.on) continue;
    t.life -= dt * 1.1; t.y -= cell * 1.2 * dt;
    if (t.life <= 0) t.on = false;
  }
  shake *= Math.pow(0.0025, dt);
  headSquash *= Math.pow(0.002, dt);
  flash *= Math.pow(0.005, dt);
  for (let i = 0; i < 4; i++) depotPop[i] *= Math.pow(0.003, dt);
  if (levelBanner > 0) levelBanner -= dt * 0.8;
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - (last || now)) / 1000);
  last = now;
  let alpha = 1;
  if (mode === 'play') {
    acc += dt * 1000;
    let ms = tickMs(game.level);
    let guard = 0;
    while (acc >= ms && mode === 'play' && guard++ < 4) {
      acc -= ms;
      const evs = step(game);
      handleEvents(evs);
      ms = tickMs(game.level);
    }
    alpha = mode === 'play' ? Math.min(1, acc / ms) : 1;
    if (game.stamina < 25 && mode === 'play') {
      lowBeep -= dt;
      if (lowBeep <= 0) { sfx.low(); lowBeep = 0.25 + game.stamina / 40; }
    }
    updateHud(false);
  }
  update(dt);
  draw(now, alpha);
}

ui.best.textContent = best;
resize();
updateHud(true);
ui.play.focus({ preventScroll: true });
requestAnimationFrame(frame);
