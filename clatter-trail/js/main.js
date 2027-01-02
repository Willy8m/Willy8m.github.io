import {
  CFG, createGame, place, update, pathAt, markerGap, markerS, judge, lastTile, buffer,
} from './logic.js';
import { createAudio } from './audio.js';

const $ = (id) => document.getElementById(id);
const canvas = $('stage');
const ctx = canvas.getContext('2d');
const audio = createAudio();
const BEST_KEY = 'clatter-trail:best';

let best = 0;
try { best = +localStorage.getItem(BEST_KEY) || 0; } catch { /* ignore */ }

let mode = 'title'; // title | play | paused | over
let game = createGame(newSeed());
let W = 0, H = 0, DPR = 1, unit = 60;

// camera
const cam = { x: 0, y: 0, a: 0, init: false };
let shake = 0, pop = 0, flash = 0, danger = 0, lastWarn = 0;
const P = { x: 0, y: 0, a: 0 }; // scratch point, reused
const Q = { x: 0, y: 0, a: 0 };

// palette read from CSS so light/dark both work
const COL = {};
const media = window.matchMedia('(prefers-color-scheme: light)');
function readPalette() {
  const light = media.matches;
  Object.assign(COL, light ? {
    felt: '#e9dcc0', felt2: '#dccaa5', trail: '#cbb68b', trailEdge: '#b9a175',
    tile: '#2a2118', tileEdge: '#000', pip: '#f6ead2', shadow: 'rgba(60,40,10,.14)',
    crack: '#3b2d1f', good: '#2f8f45', ok: '#8a6f3f', bad: '#c4452f', gold: '#d89a12', spark: '#5b4630',
  } : {
    felt: '#143b3a', felt2: '#0e2f2e', trail: '#1f5552', trailEdge: '#2a6864',
    tile: '#f6ead2', tileEdge: '#c9b48c', pip: '#2a2118', shadow: 'rgba(0,0,0,.22)',
    crack: '#061716', good: '#7fd98a', ok: '#e9d8b4', bad: '#e5674f', gold: '#f2c14e', spark: '#f6ead2',
  });
}
readPalette();
media.addEventListener?.('change', readPalette);

/* ---------- particles (fixed pool, no per-frame allocation) ---------- */
const NP = 320;
const px = new Float32Array(NP), py = new Float32Array(NP), pvx = new Float32Array(NP),
  pvy = new Float32Array(NP), pl = new Float32Array(NP), pml = new Float32Array(NP), psz = new Float32Array(NP);
const pc = new Uint8Array(NP);
let pNext = 0;
const PCOL = ['spark', 'gold', 'good', 'bad'];
function emit(x, y, n, speed, colorIdx, size = 0.05) {
  for (let k = 0; k < n; k++) {
    const i = pNext; pNext = (pNext + 1) % NP;
    const ang = Math.random() * Math.PI * 2, sp = speed * (0.3 + Math.random() * 0.7);
    px[i] = x; py[i] = y; pvx[i] = Math.cos(ang) * sp; pvy[i] = Math.sin(ang) * sp;
    pml[i] = pl[i] = 0.35 + Math.random() * 0.45; pc[i] = colorIdx; psz[i] = size * (0.6 + Math.random() * 0.8);
  }
}

/* ---------- floating labels (fixed pool) ---------- */
const labels = [];
for (let i = 0; i < 10; i++) labels.push({ x: 0, y: 0, t: 0, text: '', col: 'ok' });
let lNext = 0;
function say(x, y, text, col) {
  const l = labels[lNext]; lNext = (lNext + 1) % labels.length;
  l.x = x; l.y = y; l.t = 1; l.text = text; l.col = col;
}

/* ---------- sizing ---------- */
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  unit = Math.max(44, Math.min(W, H) / 5.6);
}
window.addEventListener('resize', resize);
resize();

/* ---------- HUD ---------- */
const elScore = $('score'), elCombo = $('combo'), elLives = $('lives');
let shownScore = -1, shownCombo = -1, shownLives = -1;
function hud() {
  if (game.score !== shownScore) { elScore.textContent = shownScore = game.score; }
  if (game.combo !== shownCombo) { elCombo.textContent = shownCombo = game.combo; }
  if (game.lives !== shownLives) {
    shownLives = game.lives;
    elLives.textContent = '●'.repeat(Math.max(0, game.lives)) + '○'.repeat(Math.max(0, CFG.lives - game.lives));
    elLives.parentElement.setAttribute('aria-label', `${game.lives} lives`);
  }
}
$('bestTitle').textContent = best;

function show(id, on) { $(id).classList.toggle('show', on); }
function setMode(m) {
  mode = m;
  show('title', m === 'title');
  show('paused', m === 'paused');
  show('over', m === 'over');
  $('pauseBtn').textContent = m === 'paused' ? '▶' : '❚❚';
  $('pauseBtn').setAttribute('aria-label', m === 'paused' ? 'Resume' : 'Pause');
  if (m === 'paused') $('resumeBtn').focus();
  if (m === 'over') $('againBtn').focus();
}

function newSeed() { return (Math.random() * 2 ** 31) | 0; }

function start() {
  audio.ensure();
  game = createGame(newSeed());
  cam.init = false; shake = 0; danger = 0;
  shownScore = shownCombo = shownLives = -1;
  $('hint').classList.remove('hide');
  $('hint').textContent = 'Tap when the ghost tile glows green';
  setMode('play');
  canvas.focus?.();
}

function togglePause() {
  if (mode === 'play') setMode('paused');
  else if (mode === 'paused') { setMode('play'); last = performance.now(); }
}

function endGame() {
  const isBest = game.score > best;
  if (isBest) { best = game.score; try { localStorage.setItem(BEST_KEY, String(best)); } catch { /* ignore */ } }
  $('overReason').textContent = game.overReason;
  $('finalScore').textContent = game.score;
  $('finalBest').textContent = best;
  $('finalTiles').textContent = game.placed;
  $('finalCombo').textContent = game.bestCombo;
  $('newBest').hidden = !isBest || game.score === 0;
  $('bestTitle').textContent = best;
  audio.over();
  shake = Math.max(shake, 0.5);
  setTimeout(() => { if (game.over && mode === 'play') setMode('over'); }, 700);
}

/* ---------- input ---------- */
function act() {
  if (mode === 'title' || mode === 'over') { start(); return; }
  if (mode !== 'play' || game.over) return;
  audio.ensure();
  const gap = markerGap(game.phase);
  const s = lastTile(game).s + gap;
  pathAt(game.path, s, P);
  const v = place(game);
  if (v === 'perfect' || v === 'good') {
    pop = 1;
    audio.place(v === 'perfect', game.combo);
    emit(P.x, P.y, v === 'perfect' ? 14 : 6, 2.2, v === 'perfect' ? 2 : 0);
    if (v === 'perfect' && (game.combo === 1 || game.combo % 5 === 0)) say(P.x, P.y, game.combo >= 5 ? `Perfect ×${game.combo}` : 'Perfect', 'good');
    if (game.placed === 3) $('hint').classList.add('hide');
  } else {
    audio.miss();
    shake = 0.35; flash = 1;
    emit(P.x, P.y, 16, 2.6, 3);
    say(P.x, P.y, v === 'crack' ? 'Crack!' : v === 'close' ? 'Too close' : 'Too far', 'bad');
    if (game.over) endGame();
  }
}

canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); act(); });
$('playBtn').addEventListener('click', start);
$('againBtn').addEventListener('click', start);
$('resumeBtn').addEventListener('click', togglePause);
$('restartBtn2').addEventListener('click', start);
$('pauseBtn').addEventListener('click', () => { if (mode === 'play' || mode === 'paused') togglePause(); });
const muteBtn = $('muteBtn');
function syncMute() {
  muteBtn.textContent = audio.muted ? '🔇' : '🔊';
  muteBtn.setAttribute('aria-label', audio.muted ? 'Unmute sound' : 'Mute sound');
}
muteBtn.addEventListener('click', () => { audio.ensure(); audio.setMuted(!audio.muted); syncMute(); });
syncMute();

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const k = e.key;
  const onButton = e.target instanceof HTMLButtonElement;
  if (k === ' ' || k === 'Enter' || k === 'ArrowUp') {
    if (onButton && (k === 'Enter' || k === ' ') && mode !== 'play') return; // let the button click
    e.preventDefault();
    if (mode === 'paused') return;
    act();
  } else if (k === 'p' || k === 'P' || k === 'Escape') {
    togglePause();
  } else if (k === 'r' || k === 'R') {
    start();
  } else if (k === 'm' || k === 'M') {
    audio.ensure(); audio.setMuted(!audio.muted); syncMute();
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && mode === 'play' && !game.over) setMode('paused');
});

/* ---------- drawing helpers (world units) ---------- */
function strokeSpan(s0, s1, width, color) {
  if (s1 <= s0) return;
  const step = 0.2;
  ctx.beginPath();
  pathAt(game.path, s0, Q); ctx.moveTo(Q.x, Q.y);
  for (let s = s0 + step; s < s1; s += step) { pathAt(game.path, s, Q); ctx.lineTo(Q.x, Q.y); }
  pathAt(game.path, s1, Q); ctx.lineTo(Q.x, Q.y);
  ctx.lineWidth = width; ctx.strokeStyle = color; ctx.stroke();
}

const TH = 0.16, TW = 0.5;
function drawTile(i, t, nextGap) {
  pathAt(game.path, t.s, P);
  const ease = t.p * t.p;
  let len = TH + (1 - TH) * Math.sin(ease * Math.PI / 2);
  if (nextGap > 0 && len > nextGap + 0.06) len = nextGap + 0.06;
  let sc = 1;
  if (i === game.tiles.length - 1 && pop > 0) sc = 1 + pop * 0.35;
  ctx.save();
  ctx.translate(P.x, P.y);
  ctx.rotate(P.a);
  ctx.scale(sc, sc);
  // shadow
  ctx.fillStyle = COL.shadow;
  const lift = (1 - t.p) * 0.1;
  ctx.fillRect(-TH / 2 + lift + 0.03, -TW / 2 + 0.05, len, TW);
  // body
  ctx.fillStyle = COL.tileEdge;
  ctx.fillRect(-TH / 2, -TW / 2, len, TW);
  ctx.fillStyle = COL.tile;
  ctx.fillRect(-TH / 2 + 0.02, -TW / 2 + 0.02, len - 0.04, TW - 0.04);
  if (len > 0.45) {
    // face: divider + pips
    ctx.fillStyle = COL.pip;
    const mid = -TH / 2 + len / 2;
    ctx.fillRect(mid - 0.008, -TW / 2 + 0.06, 0.016, TW - 0.12);
    const a = (i * 7) % 6 + 1, b = (i * 3 + 2) % 6 + 1;
    pips(mid - len / 4, a, len);
    pips(mid + len / 4, b, len);
  }
  if (t.perfect && t.p < 1) {
    ctx.fillStyle = COL.good;
    ctx.fillRect(-TH / 2 + 0.02, -TW / 2 + 0.02, Math.min(0.04, len), TW - 0.04);
  }
  ctx.restore();
}
function dot(x, y) { ctx.beginPath(); ctx.arc(x, y, 0.035, 0, 6.2832); ctx.fill(); }
function pips(cx, n, len) {
  const d = Math.min(0.1, len / 9);
  if (n % 2) dot(cx, 0);
  if (n > 1) { dot(cx - d, -0.12); dot(cx + d, 0.12); }
  if (n > 3) { dot(cx + d, -0.12); dot(cx - d, 0.12); }
  if (n === 6) { dot(cx, -0.12); dot(cx, 0.12); }
}

/* ---------- main loop ---------- */
let last = performance.now();
function frame(now) {
  let dt = (now - last) / 1000; last = now;
  if (dt > 0.05) dt = 0.05;

  if (mode === 'play' || mode === 'title') {
    const wasOver = game.over;
    update(game, mode === 'title' ? dt * 0.6 : dt);
    const ev = game.events;
    for (let i = 0; i < ev.length; i++) {
      const e = ev[i];
      if (e === 'topple') {
        const t = game.tiles[Math.max(0, game.wave - (game.over ? 0 : 1))];
        pathAt(game.path, t.s + 0.5, P);
        emit(P.x, P.y, 3, 0.8, 0, 0.035);
        audio.topple(game.toppled);
      } else if (e === 'gem') {
        pathAt(game.path, lastTile(game).s, P);
        emit(P.x, P.y, 20, 3, 1, 0.06);
        say(P.x, P.y - 0.4, '+5', 'gold');
        audio.gem();
      } else if (e === 'life') {
        audio.life();
        pathAt(game.path, lastTile(game).s, P);
        say(P.x, P.y - 0.7, '+1 life', 'good');
      }
    }
    ev.length = 0;
    if (!wasOver && game.over && mode === 'play' && game.lives > 0) endGame();
    if (mode === 'play' && game.started && !game.over) {
      const b = buffer(game);
      danger += ((b <= 1 ? 1 : 0) - danger) * Math.min(1, dt * 6);
      if (b <= 1 && now - lastWarn > 450) { lastWarn = now; audio.warn(); }
    } else danger *= 0.9;
    hud();
  }

  // decay juice
  shake = Math.max(0, shake - dt * 1.4);
  pop = Math.max(0, pop - dt * 6);
  flash = Math.max(0, flash - dt * 3);
  for (let i = 0; i < NP; i++) {
    if (pl[i] <= 0) continue;
    pl[i] -= dt; px[i] += pvx[i] * dt; py[i] += pvy[i] * dt;
    pvx[i] *= 0.92; pvy[i] *= 0.92;
  }
  for (let i = 0; i < labels.length; i++) if (labels[i].t > 0) labels[i].t -= dt * 0.9;

  render(now, dt);
  requestAnimationFrame(frame);
}

function render(now, dt) {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  // background felt
  ctx.fillStyle = COL.felt;
  ctx.fillRect(0, 0, W, H);

  // camera follows the marker, with the trail heading up the screen
  const ms = markerS(game);
  pathAt(game.path, ms - 1.2, P);
  const targetA = -Math.PI / 2 - P.a;
  if (!cam.init) { cam.x = P.x; cam.y = P.y; cam.a = targetA; cam.init = true; }
  const k = Math.min(1, dt * 4);
  cam.x += (P.x - cam.x) * k; cam.y += (P.y - cam.y) * k;
  let da = targetA - cam.a;
  while (da > Math.PI) da -= Math.PI * 2;
  while (da < -Math.PI) da += Math.PI * 2;
  cam.a += da * Math.min(1, dt * 2.2);

  const sx = shake > 0 ? (Math.random() - 0.5) * shake * 30 : 0;
  const sy = shake > 0 ? (Math.random() - 0.5) * shake * 30 : 0;
  ctx.translate(W / 2 + sx, H * 0.62 + sy);
  ctx.scale(unit, unit);
  ctx.rotate(cam.a);
  ctx.translate(-cam.x, -cam.y);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';

  const view = Math.hypot(W, H) / unit * 0.7 + 1.5;
  const sMin = Math.max(0, ms - view), sMax = ms + view;

  // trail ribbon
  strokeSpan(sMin, sMax, 1.02, COL.trailEdge);
  strokeSpan(sMin, sMax, 0.9, COL.trail);

  // cracks
  for (let i = 0; i < game.cracks.length; i++) {
    const c = game.cracks[i];
    if (c.s1 < sMin || c.s0 > sMax) continue;
    ctx.lineCap = 'butt';
    strokeSpan(c.s0, c.s1, 1.08, COL.crack);
    ctx.lineCap = 'round';
  }

  const lt = lastTile(game);
  // placement zones (only while playing or on title)
  if (!game.over) {
    ctx.lineCap = 'butt';
    ctx.globalAlpha = 0.28;
    strokeSpan(lt.s + CFG.minGap, lt.s + CFG.maxGap, 0.62, COL.ok);
    ctx.globalAlpha = 0.5;
    strokeSpan(lt.s + CFG.perfectLo, lt.s + CFG.perfectHi, 0.62, COL.good);
    ctx.globalAlpha = 1;
    ctx.lineCap = 'round';
  }

  // gems
  const bob = Math.sin(now / 300) * 0.05;
  for (let i = 0; i < game.gems.length; i++) {
    const g = game.gems[i];
    if (g.taken || g.s < sMin || g.s > sMax) continue;
    pathAt(game.path, g.s, P);
    ctx.save();
    ctx.translate(P.x, P.y + bob);
    ctx.rotate(now / 700);
    ctx.fillStyle = COL.gold;
    ctx.globalAlpha = 0.25;
    ctx.beginPath(); ctx.arc(0, 0, 0.28, 0, 6.2832); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.beginPath(); ctx.moveTo(0, -0.17); ctx.lineTo(0.13, 0); ctx.lineTo(0, 0.17); ctx.lineTo(-0.13, 0); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  // tiles: draw from far ahead back to the wave so fallen tiles rest on top
  const from = Math.max(0, game.wave - 40);
  for (let i = game.tiles.length - 1; i >= from; i--) {
    const t = game.tiles[i];
    if (t.s > sMax || t.s < sMin - 1) continue;
    const nx = game.tiles[i + 1];
    drawTile(i, t, nx ? nx.s - t.s : -1);
  }

  // ghost marker
  if (!game.over && mode !== 'paused') {
    const gap = markerGap(game.phase);
    const v = judge(game, gap);
    pathAt(game.path, lt.s + gap, P);
    ctx.save();
    ctx.translate(P.x, P.y); ctx.rotate(P.a);
    const col = v === 'perfect' ? COL.good : v === 'good' ? COL.ok : COL.bad;
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = col; ctx.lineWidth = 0.04;
    ctx.strokeRect(-TH / 2, -TW / 2, TH, TW);
    ctx.globalAlpha = 0.35; ctx.fillStyle = col;
    ctx.fillRect(-TH / 2, -TW / 2, TH, TW);
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  // particles
  for (let i = 0; i < NP; i++) {
    if (pl[i] <= 0) continue;
    ctx.globalAlpha = pl[i] / pml[i];
    ctx.fillStyle = COL[PCOL[pc[i]]];
    const s = psz[i];
    ctx.fillRect(px[i] - s / 2, py[i] - s / 2, s, s);
  }
  ctx.globalAlpha = 1;

  // labels (drawn upright in screen space)
  for (let i = 0; i < labels.length; i++) {
    const l = labels[i];
    if (l.t <= 0) continue;
    const m = ctx.getTransform();
    const X = m.a * l.x + m.c * l.y + m.e, Y = m.b * l.x + m.d * l.y + m.f;
    ctx.save();
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.globalAlpha = Math.min(1, l.t * 2);
    ctx.fillStyle = COL[l.col];
    ctx.font = '800 20px "Avenir Next", "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(l.text, X / DPR, Y / DPR - (1 - l.t) * 46 - 24);
    ctx.restore();
  }

  // screen-space overlays
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (danger > 0.02) {
    const pulse = 0.5 + 0.5 * Math.sin(now / 120);
    const gr = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
    gr.addColorStop(0, 'rgba(229,103,79,0)');
    gr.addColorStop(1, `rgba(229,103,79,${(0.25 + pulse * 0.25) * danger})`);
    ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
  }
  if (flash > 0) { ctx.fillStyle = `rgba(229,103,79,${flash * 0.18})`; ctx.fillRect(0, 0, W, H); }
}

hud();
requestAnimationFrame((t) => { last = t; frame(t); });

// test hook for automated checks (only with #debug in the URL)
if (location.hash === '#debug') window.__clatter = { get game() { return game; }, act };
