// Echo Totem — rendering, input and game flow.
import {
  SLOTS, WINDOWS, createRun, roundConfig, generatePattern, patternKey, roundTimes,
  slotDuration, gradeOffset, matchTap, applyHit, applyMiss, applyExtra, endRound,
  accuracy, multiplier, mulberry32,
} from './logic.js';
import { Sound } from './audio.js';

const $ = (id) => document.getElementById(id);
const canvas = $('c');
const g = canvas.getContext('2d');
const sound = new Sound();
const BEST_KEY = 'echo-totem:best';
const MAX_NOTES = 8;

// ---------- palette ----------
const col = {};
function readColors() {
  const cs = getComputedStyle(document.documentElement);
  for (const k of ['bg', 'bg2', 'ink', 'muted', 'line', 'low', 'high', 'accent']) col[k] = cs.getPropertyValue('--' + k).trim();
  col.dark = matchMedia('(prefers-color-scheme: dark)').matches;
  col.perfect = col.dark ? '#ffe46b' : '#c99300';
  col.good = col.high;
  col.ok = col.muted;
  col.bad = col.dark ? '#ff5470' : '#d62f4b';
  bgGrad = null;
}
let bgGrad = null;
readColors();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', readColors);

// ---------- layout ----------
let W = 0, H = 0, dpr = 1;
const L = { laneX: 0, laneW: 0, laneH: 0, callY: 0, echoY: 0, drumY: 0, drumR: 0 };
function resize() {
  const r = canvas.getBoundingClientRect();
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = Math.max(1, r.width); H = Math.max(1, r.height);
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  L.laneW = Math.min(W - 32, 720);
  L.laneX = (W - L.laneW) / 2;
  L.laneH = Math.max(52, Math.min(H * 0.13, 100));
  L.callY = Math.max(36, H * 0.08);
  L.echoY = L.callY + L.laneH + 44;
  const below = L.echoY + L.laneH;
  L.drumR = Math.max(34, Math.min(W * 0.17, (H - below) * 0.3, 120));
  L.drumY = below + (H - below) * 0.52;
  bgGrad = null;
}
new ResizeObserver(resize).observe(canvas);
resize();

// ---------- pools ----------
const NP = 220;
const pX = new Float32Array(NP), pY = new Float32Array(NP), pVX = new Float32Array(NP), pVY = new Float32Array(NP);
const pLife = new Float32Array(NP), pMax = new Float32Array(NP), pSize = new Float32Array(NP);
const pCol = new Array(NP).fill('#fff');
let pNext = 0;
function burst(x, y, n, color, speed) {
  for (let i = 0; i < n; i++) {
    const k = pNext; pNext = (pNext + 1) % NP;
    const a = Math.random() * Math.PI * 2, s = speed * (0.35 + Math.random() * 0.65);
    pX[k] = x; pY[k] = y; pVX[k] = Math.cos(a) * s; pVY[k] = Math.sin(a) * s - speed * 0.3;
    pMax[k] = pLife[k] = 0.45 + Math.random() * 0.4; pSize[k] = 2 + Math.random() * 3.5; pCol[k] = color;
  }
}
const NF = 14;
const floats = [];
for (let i = 0; i < NF; i++) floats.push({ text: '', x: 0, y: 0, life: 0, color: '#fff', size: 20 });
let fNext = 0;
function floatText(text, x, y, color, size = 20) {
  const f = floats[fNext]; fNext = (fNext + 1) % NF;
  f.text = text; f.x = x; f.y = y; f.life = 1; f.color = color; f.size = size;
}

// ---------- round objects (two reusable slots) ----------
function newRoundObj() {
  return {
    num: 0, cfg: null, bpm: 0, t0: 0, callStart: 0, echoStart: 0, echoEnd: 0, bar: 0, sd: 0,
    count: 0, slots: new Int8Array(MAX_NOTES), pads: new Int8Array(MAX_NOTES),
    times: new Float64Array(MAX_NOTES), state: new Uint8Array(MAX_NOTES), grade: new Uint8Array(MAX_NOTES),
    key: '', bus: null, nextMade: false, done: false,
  };
}
let cur = newRoundObj(), nxt = newRoundObj(), hasNext = false;

const NT = 24; // tap markers for the echo lane
const tapFrac = new Float32Array(NT), tapPad = new Int8Array(NT), tapKind = new Uint8Array(NT);
let tapCount = 0;

let rng = mulberry32(Date.now());
let lastKey = '';

function setupRound(R, num, t0, pattern) {
  const cfg = roundConfig(num);
  if (!pattern) pattern = generatePattern(num, rng, lastKey);
  lastKey = patternKey(pattern);
  const tm = roundTimes(t0, cfg.bpm);
  R.num = num; R.cfg = cfg; R.bpm = cfg.bpm; R.t0 = t0;
  R.callStart = tm.callStart; R.echoStart = tm.echoStart; R.echoEnd = tm.echoEnd; R.bar = tm.bar;
  R.sd = slotDuration(cfg.bpm);
  R.count = pattern.length; R.key = lastKey; R.nextMade = false; R.done = false;
  for (let i = 0; i < R.count; i++) {
    R.slots[i] = pattern[i].slot; R.pads[i] = pattern[i].pad;
    R.times[i] = R.echoStart + pattern[i].slot * R.sd;
    R.state[i] = 0; R.grade[i] = 0;
  }
  // schedule audio for the whole round on its own bus
  sound.killBus(R.bus);
  R.bus = sound.bus();
  if (R.bus) {
    const beat = 60 / R.bpm;
    for (let b = 0; b < 8; b++) sound.click(R.callStart + b * beat, b % 4 === 0, R.bus);
    for (let i = 0; i < R.count; i++) sound.drum(R.pads[i], R.callStart + R.slots[i] * R.sd, R.bus, 0.95);
  }
}
function patternOf(R) {
  const out = [];
  for (let i = 0; i < R.count; i++) out.push({ slot: R.slots[i], pad: R.pads[i] });
  return out;
}

// ---------- game state ----------
let mode = 'title';
let run = createRun();
let snap = null;
let countBus = null;
let countStart = 0, countBeat = 0.5;
let shake = 0;
let best = { score: 0, round: 0 };
try { const b = JSON.parse(localStorage.getItem(BEST_KEY) || 'null'); if (b && typeof b.score === 'number') best = b; } catch (e) { /* ignore */ }
const squash = [0, 0];
let resultFlash = 0, resultColor = '#fff';

function takeSnap() {
  snap = { score: run.score, streak: run.streak, bestStreak: run.bestStreak, hits: run.hits, notes: run.notes, perfects: run.perfects };
}

function beginWithCountIn(num, pattern) {
  const cfg = roundConfig(num);
  countBeat = 60 / cfg.bpm;
  countStart = sound.now() + 0.3;
  sound.killBus(countBus);
  countBus = sound.bus();
  if (countBus) for (let b = 0; b < 4; b++) sound.click(countStart + b * countBeat, b === 0, countBus);
  hasNext = false;
  sound.killBus(nxt.bus); nxt.bus = null;
  setupRound(cur, num, countStart + 4 * countBeat, pattern);
  tapCount = 0;
  takeSnap();
}

function startGame() {
  sound.unlock();
  run = createRun();
  rng = mulberry32((Date.now() ^ (Math.random() * 1e9)) >>> 0);
  lastKey = '';
  mode = 'play';
  showOverlay(null);
  sound.chime('start');
  beginWithCountIn(1, null);
  updateHud(true);
  canvas.focus({ preventScroll: true });
}

function pause() {
  if (mode !== 'play') return;
  mode = 'paused';
  sound.killBus(cur.bus); cur.bus = null;
  sound.killBus(nxt.bus); nxt.bus = null;
  sound.killBus(countBus); countBus = null;
  hasNext = false;
  if (snap) Object.assign(run, snap);
  run.errors = 0;
  showOverlay('paused');
  updateHud(true);
}
function resume() {
  if (mode !== 'paused') return;
  sound.unlock();
  mode = 'play';
  showOverlay(null);
  beginWithCountIn(cur.num, patternOf(cur));
  canvas.focus({ preventScroll: true });
}

function gameOver() {
  mode = 'over';
  sound.killBus(nxt.bus); nxt.bus = null; hasNext = false;
  sound.chime('lose');
  const reached = run.round - 1;
  const isBest = run.score > best.score;
  if (isBest) {
    best = { score: run.score, round: reached };
    try { localStorage.setItem(BEST_KEY, JSON.stringify(best)); } catch (e) { /* ignore */ }
  }
  $('overTitle').textContent = isBest && run.score > 0 ? 'New best echo!' : 'The totem sleeps';
  $('rScore').textContent = run.score.toLocaleString();
  $('rRounds').textContent = String(reached);
  $('rAcc').textContent = Math.round(accuracy(run) * 100) + '%';
  $('rStreak').textContent = String(run.bestStreak);
  $('rBest').textContent = 'Best: ' + best.score.toLocaleString() + ' · round ' + best.round;
  showOverlay('over');
  updateHud(true);
  announce('Game over. Score ' + run.score);
}

function finishRound() {
  const t = sound.now();
  for (let i = 0; i < cur.count; i++) if (cur.state[i] === 0) { cur.state[i] = 2; applyMiss(run); }
  const res = endRound(run);
  const cx = W / 2, cy = L.echoY + L.laneH + 22;
  if (res.clean) {
    floatText('CLEAN +' + res.bonus, cx, cy, col.perfect, 22);
    sound.chime(res.healed ? 'heal' : 'clean');
    resultColor = col.perfect; resultFlash = 1;
    if (res.healed) floatText('+♥', cx, cy - 26, col.accent, 26);
    burst(cx, L.echoY + L.laneH / 2, 24, col.perfect, 260);
  } else {
    floatText('−♥', cx, cy, col.bad, 28);
    resultColor = col.bad; resultFlash = 1;
    shake = Math.max(shake, 10);
    if (navigator.vibrate) try { navigator.vibrate(60); } catch (e) { /* ignore */ }
  }
  if (run.over) { gameOver(); return; }
  // promote next round
  const tmp = cur; cur = nxt; nxt = tmp; hasNext = false;
  sound.killBus(nxt.bus); nxt.bus = null;
  tapCount = 0;
  takeSnap();
  updateHud(true);
  announce('Round ' + run.round + (cur.cfg.pads === 2 && cur.num === 4 ? ': the high drum joins!' : ''));
  if (cur.num === 4) floatText('HIGH DRUM JOINS!', W / 2, L.callY + L.laneH + 22, col.high, 20);
  else if (cur.num === 6) floatText('HINTS START FADING', W / 2, L.callY + L.laneH + 22, col.muted, 18);
  void t;
}

// ---------- input ----------
function hitPad(pad) {
  if (mode !== 'play') return;
  sound.unlock();
  const t = sound.now();
  const eff = cur.cfg.pads === 1 ? 0 : pad;
  sound.drum(eff, t, null, 1);
  squash[eff] = 1;
  const dx = drumX(eff);
  burst(dx, L.drumY - L.drumR * 0.4, 6, eff === 0 ? col.low : col.high, 160);
  const tj = t - sound.latency();
  if (cur.done || tj < cur.echoStart - WINDOWS.ok || tj > cur.echoEnd + WINDOWS.ok) return; // listening phase: free play
  const idx = matchTap(cur.times, cur.pads, cur.state, cur.count, eff, tj);
  const frac = (tj - cur.echoStart) / cur.bar;
  if (tapCount < NT) { tapFrac[tapCount] = frac; tapPad[tapCount] = eff; }
  if (idx >= 0) {
    const grade = gradeOffset(tj - cur.times[idx]);
    cur.state[idx] = 1;
    cur.grade[idx] = grade === 'perfect' ? 0 : grade === 'good' ? 1 : 2;
    const pts = applyHit(run, grade);
    if (tapCount < NT) tapKind[tapCount] = cur.grade[idx];
    const nx = noteX(cur.slots[idx]), ny = noteY(L.echoY, cur.pads[idx], cur.cfg.pads);
    const c = grade === 'perfect' ? col.perfect : grade === 'good' ? col.good : col.ok;
    burst(nx, ny, grade === 'perfect' ? 18 : 10, c, grade === 'perfect' ? 240 : 170);
    floatText(grade.toUpperCase() + ' +' + pts, nx, ny - 26, c, grade === 'perfect' ? 18 : 15);
    if (grade === 'perfect') shake = Math.max(shake, 2.5);
  } else {
    applyExtra(run);
    if (tapCount < NT) tapKind[tapCount] = 3;
    const nx = L.laneX + Math.max(0, Math.min(1, frac)) * L.laneW;
    floatText('OFF-BEAT', nx, L.echoY - 10, col.bad, 15);
    shake = Math.max(shake, 7);
    sound.miss();
  }
  if (tapCount < NT) tapCount++;
  updateHud(false);
}

const LOW_KEYS = new Set(['KeyF', 'KeyD', 'KeyS', 'KeyA', 'ArrowLeft', 'Space']);
const HIGH_KEYS = new Set(['KeyJ', 'KeyK', 'KeyL', 'ArrowRight', 'Semicolon']);
window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const inPlay = mode === 'play';
  if (LOW_KEYS.has(e.code) || HIGH_KEYS.has(e.code)) {
    if (inPlay) {
      e.preventDefault();
      if (!e.repeat) hitPad(LOW_KEYS.has(e.code) ? 0 : 1);
    }
    return;
  }
  if (e.repeat) return;
  if (e.code === 'KeyP' || e.code === 'Escape') {
    if (mode === 'play') pause(); else if (mode === 'paused') resume();
    e.preventDefault();
  } else if (e.code === 'KeyR' && mode !== 'title') {
    startGame();
  } else if (e.code === 'KeyN') {
    toggleMute();
  }
});
canvas.addEventListener('pointerdown', (e) => {
  if (mode !== 'play') return;
  e.preventDefault();
  const r = canvas.getBoundingClientRect();
  hitPad(e.clientX - r.left < W / 2 ? 0 : 1);
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

$('playBtn').addEventListener('click', startGame);
$('againBtn').addEventListener('click', startGame);
$('restartBtn').addEventListener('click', startGame);
$('resumeBtn').addEventListener('click', resume);
$('pauseBtn').addEventListener('click', () => { if (mode === 'play') pause(); else if (mode === 'paused') resume(); });
$('muteBtn').addEventListener('click', toggleMute);
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
window.addEventListener('blur', () => pause());

function toggleMute() {
  sound.setMuted(!sound.muted);
  syncMute();
}
function syncMute() {
  $('muteBtn').setAttribute('aria-pressed', String(sound.muted));
  $('muteBtn').setAttribute('aria-label', sound.muted ? 'Unmute sound' : 'Mute sound');
  $('waves').toggleAttribute('hidden', sound.muted);
  $('cross').toggleAttribute('hidden', !sound.muted);
}
syncMute();

function showOverlay(id) {
  for (const o of ['title', 'paused', 'over']) $(o).hidden = o !== id;
  const btn = id === 'title' ? $('playBtn') : id === 'paused' ? $('resumeBtn') : id === 'over' ? $('againBtn') : null;
  if (btn) setTimeout(() => btn.focus({ preventScroll: true }), 30);
}

const hud = { round: -1, lives: -1, score: -1, best: -1 };
function updateHud(force) {
  if (force || hud.round !== run.round) { hud.round = run.round; $('hRound').textContent = String(run.round); }
  if (force || hud.lives !== run.lives) {
    hud.lives = run.lives;
    $('hLives').textContent = '♥'.repeat(Math.max(0, run.lives)) + '♡'.repeat(Math.max(0, 3 - run.lives));
    $('hLives').setAttribute('aria-label', run.lives + ' lives');
  }
  if (force || hud.score !== run.score) { hud.score = run.score; $('hScore').textContent = run.score.toLocaleString(); }
  const b = Math.max(best.score, run.score);
  if (force || hud.best !== b) { hud.best = b; $('hBest').textContent = b.toLocaleString(); }
}
function announce(msg) { $('live').textContent = msg; }
$('bestLine').textContent = best.score > 0 ? 'Best: ' + best.score.toLocaleString() + ' · round ' + best.round : '';
updateHud(true);

// ---------- geometry helpers ----------
function noteX(slot) { return L.laneX + (slot + 0.5) * (L.laneW / SLOTS); }
function noteY(laneY, pad, pads) {
  if (pads === 1) return laneY + L.laneH / 2;
  return laneY + (pad === 1 ? L.laneH * 0.3 : L.laneH * 0.7);
}
function drumX(pad) {
  if (mode === 'play' && cur.cfg && cur.cfg.pads === 1) return W / 2;
  return W / 2 + (pad === 0 ? -1 : 1) * Math.min(W * 0.24, L.drumR * 1.6);
}

// ---------- drawing ----------
function roundRect(x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

function drawLane(y, R, active, isCall, t, phaseFrac) {
  g.globalAlpha = active ? 1 : 0.55;
  roundRect(L.laneX, y, L.laneW, L.laneH, 14);
  g.fillStyle = col.bg; g.fill();
  g.lineWidth = active ? 2.5 : 1;
  g.strokeStyle = active ? (isCall ? col.low : col.high) : col.line; g.stroke();
  // ticks
  const sw = L.laneW / SLOTS;
  for (let s = 0; s < SLOTS; s++) {
    const x = L.laneX + (s + 0.5) * sw;
    const beat = s % 4 === 0;
    g.fillStyle = col.line;
    g.fillRect(x - (beat ? 1.5 : 0.75), y + L.laneH - (beat ? 14 : 7), beat ? 3 : 1.5, beat ? 10 : 4);
  }
  // playhead
  if (active && phaseFrac >= 0 && phaseFrac <= 1) {
    const x = L.laneX + phaseFrac * L.laneW;
    g.fillStyle = isCall ? col.low : col.high;
    g.globalAlpha = 0.18;
    g.fillRect(L.laneX + 2, y + 2, Math.max(0, x - L.laneX - 2), L.laneH - 4);
    g.globalAlpha = 1;
    g.fillRect(x - 1.5, y + 4, 3, L.laneH - 8);
  }
  g.globalAlpha = 1;
  if (!R || !R.cfg) return;
  const pads = R.cfg.pads;
  const rad = Math.max(7, Math.min(sw * 0.38, L.laneH * 0.2));
  if (isCall) {
    const fade = t >= R.echoStart ? R.cfg.ghost : 1;
    if (fade <= 0.01) return;
    g.globalAlpha = fade;
    for (let i = 0; i < R.count; i++) {
      const nt = R.callStart + R.slots[i] * R.sd;
      const age = t - nt;
      if (age < 0) continue;
      const pop = age < 0.15 ? 1 + 0.6 * (1 - age / 0.15) : 1;
      g.fillStyle = R.pads[i] === 0 ? col.low : col.high;
      g.beginPath(); g.arc(noteX(R.slots[i]), noteY(y, R.pads[i], pads), rad * pop, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;
  } else {
    const ghost = R.cfg.ghost;
    for (let i = 0; i < R.count; i++) {
      const x = noteX(R.slots[i]), ny = noteY(y, R.pads[i], pads);
      const st = R.state[i];
      if (st === 0) {
        if (ghost <= 0.01) continue;
        g.globalAlpha = 0.25 + 0.55 * ghost;
        g.strokeStyle = R.pads[i] === 0 ? col.low : col.high;
        g.lineWidth = 2;
        g.setLineDash(ghost < 1 ? [4, 4] : []);
        g.beginPath(); g.arc(x, ny, rad, 0, Math.PI * 2); g.stroke();
        g.setLineDash([]);
        g.globalAlpha = 1;
      } else if (st === 1) {
        const gr = R.grade[i];
        g.fillStyle = R.pads[i] === 0 ? col.low : col.high;
        g.beginPath(); g.arc(x, ny, rad, 0, Math.PI * 2); g.fill();
        g.strokeStyle = gr === 0 ? col.perfect : gr === 1 ? col.ink : col.muted;
        g.lineWidth = gr === 0 ? 3 : 1.5;
        g.beginPath(); g.arc(x, ny, rad + 4, 0, Math.PI * 2); g.stroke();
      } else {
        g.strokeStyle = col.bad; g.lineWidth = 3;
        const k = rad * 0.7;
        g.beginPath(); g.moveTo(x - k, ny - k); g.lineTo(x + k, ny + k); g.moveTo(x + k, ny - k); g.lineTo(x - k, ny + k); g.stroke();
      }
    }
    // tap markers
    for (let i = 0; i < tapCount; i++) {
      const f = tapFrac[i];
      if (f < -0.05 || f > 1.05) continue;
      const x = L.laneX + Math.max(0, Math.min(1, f)) * L.laneW;
      const ty = y + L.laneH - 4;
      g.fillStyle = tapKind[i] === 3 ? col.bad : tapKind[i] === 0 ? col.perfect : tapPad[i] === 0 ? col.low : col.high;
      g.beginPath(); g.moveTo(x, ty - 9); g.lineTo(x + 4, ty - 4.5); g.lineTo(x, ty); g.lineTo(x - 4, ty - 4.5); g.closePath(); g.fill();
    }
  }
}

function drawDrum(pad, x, y, r, t, dim) {
  const s = squash[pad];
  const sx = 1 + s * 0.14, sy = 1 - s * 0.18;
  const c = pad === 0 ? col.low : col.high;
  g.save();
  g.translate(x, y + r * 0.9);
  g.scale(sx, sy);
  g.translate(0, -r * 0.9);
  g.globalAlpha = dim ? 0.35 : 1;
  // body
  const bw = r * 0.95, bh = r * 1.05;
  g.fillStyle = col.dark ? '#3a2a5c' : '#5b3f7a';
  roundRect(-bw, -r * 0.1, bw * 2, bh, r * 0.25); g.fill();
  // carved stripes / face
  g.fillStyle = c;
  g.globalAlpha *= 0.9;
  for (let i = 0; i < 3; i++) {
    const yy = r * 0.15 + i * bh * 0.27;
    g.beginPath();
    for (let k = 0; k <= 6; k++) {
      const xx = -bw + (k / 6) * bw * 2;
      const zz = yy + (k % 2 ? 6 : -2) * (r / 60);
      if (k === 0) g.moveTo(xx, zz); else g.lineTo(xx, zz);
    }
    g.lineWidth = Math.max(2, r * 0.06); g.strokeStyle = c; g.stroke();
  }
  g.globalAlpha = dim ? 0.35 : 1;
  // eyes on the body
  g.fillStyle = col.dark ? '#120c22' : '#2a1d3a';
  const blink = (Math.sin(t * 0.9 + pad * 2) > 0.985) ? 0.2 : 1;
  g.beginPath(); g.ellipse(-r * 0.33, r * 0.42, r * 0.1, r * 0.12 * blink, 0, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.ellipse(r * 0.33, r * 0.42, r * 0.1, r * 0.12 * blink, 0, 0, Math.PI * 2); g.fill();
  // drum head
  g.fillStyle = c;
  g.beginPath(); g.ellipse(0, -r * 0.1, bw * 1.05, r * 0.36, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = col.dark ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.4)';
  g.beginPath(); g.ellipse(0, -r * 0.14, bw * 0.75, r * 0.22, 0, 0, Math.PI * 2); g.fill();
  g.restore();
  g.globalAlpha = 1;
}

function frame(t, dt) {
  // background
  if (!bgGrad) {
    bgGrad = g.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, col.bg2); bgGrad.addColorStop(1, col.bg);
  }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = bgGrad; g.fillRect(0, 0, W, H);

  let sx = 0, sy = 0;
  if (shake > 0.1) { sx = (Math.random() - 0.5) * shake; sy = (Math.random() - 0.5) * shake; }
  g.setTransform(dpr, 0, 0, dpr, sx * dpr, sy * dpr);

  const playing = mode === 'play' || mode === 'paused';
  let phase = 'idle', callR = cur, callFrac = -1, echoFrac = -1;
  if (playing && cur.cfg) {
    if (hasNext && t >= nxt.callStart) { callR = nxt; callFrac = (t - nxt.callStart) / nxt.bar; phase = 'call'; }
    else if (t < cur.callStart) phase = 'count';
    else if (t < cur.echoStart) { phase = 'call'; callFrac = (t - cur.callStart) / cur.bar; }
    else { phase = 'echo'; echoFrac = (t - cur.echoStart) / cur.bar; }
    if (mode === 'paused') { phase = 'idle'; callFrac = echoFrac = -1; }
  }

  // beat pulse behind drums
  const R0 = cur.cfg ? cur : null;
  if (playing && R0 && mode === 'play') {
    const beat = 60 / R0.bpm;
    const ref = phase === 'count' ? countStart : R0.callStart;
    const bp = ((t - ref) / beat) % 1;
    if (t >= ref && bp >= 0) {
      g.strokeStyle = phase === 'echo' ? col.high : col.low;
      g.globalAlpha = 0.25 * (1 - bp);
      g.lineWidth = 3;
      g.beginPath(); g.arc(W / 2, L.drumY, L.drumR * (1.2 + bp * 1.4), 0, Math.PI * 2); g.stroke();
      g.globalAlpha = 1;
    }
  }

  // result flash
  if (resultFlash > 0) {
    g.globalAlpha = resultFlash * 0.12; g.fillStyle = resultColor; g.fillRect(0, 0, W, H); g.globalAlpha = 1;
  }

  // labels
  g.textBaseline = 'alphabetic';
  g.font = '700 13px ui-rounded, system-ui, sans-serif';
  g.textAlign = 'left';
  g.fillStyle = phase === 'call' ? col.low : col.muted;
  g.fillText(phase === 'call' ? 'LISTEN…' : 'CALL', L.laneX + 4, L.callY - 8);
  g.fillStyle = phase === 'echo' ? col.high : col.muted;
  g.fillText(phase === 'echo' ? 'YOUR TURN — DRUM IT BACK' : 'ECHO', L.laneX + 4, L.echoY - 8);
  if (playing && cur.cfg) {
    g.textAlign = 'right'; g.fillStyle = col.muted;
    const m = multiplier(run.streak);
    g.fillText(cur.bpm + ' BPM' + (run.streak > 0 ? '  ·  ×' + m.toFixed(1) : ''), L.laneX + L.laneW - 4, L.callY - 8);
  }

  drawLane(L.callY, playing ? callR : null, phase === 'call', true, t, callFrac);
  drawLane(L.echoY, playing ? cur : null, phase === 'echo', false, t, echoFrac);

  // count-in numbers
  if (phase === 'count') {
    const k = Math.floor((t - countStart) / countBeat);
    if (k >= 0 && k < 4) {
      const f = ((t - countStart) / countBeat) % 1;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '800 ' + Math.round(L.laneH * (0.9 - f * 0.3)) + 'px ui-rounded, system-ui, sans-serif';
      g.globalAlpha = 1 - f * 0.7;
      g.fillStyle = col.accent;
      g.fillText(String(4 - k), W / 2, L.echoY + L.laneH / 2);
      g.globalAlpha = 1;
      g.textBaseline = 'alphabetic';
    }
  }

  // drums
  const pads = playing && cur.cfg ? cur.cfg.pads : 2;
  if (pads === 1) {
    drawDrum(0, W / 2, L.drumY - L.drumR * 0.5, L.drumR, t, false);
  } else {
    drawDrum(0, drumX(0), L.drumY - L.drumR * 0.5, L.drumR * 0.9, t, false);
    drawDrum(1, drumX(1), L.drumY - L.drumR * 0.5, L.drumR * 0.9, t, false);
  }
  if (mode === 'play') {
    g.textAlign = 'center'; g.font = '600 12px ui-rounded, system-ui, sans-serif'; g.fillStyle = col.muted;
    const ly = Math.min(H - 10, L.drumY + L.drumR * 0.95);
    if (pads === 1) g.fillText('tap anywhere · any drum key', W / 2, ly);
    else { g.fillText('F / ← / left', drumX(0), ly); g.fillText('J / → / right', drumX(1), ly); }
  }

  // particles
  for (let i = 0; i < NP; i++) {
    if (pLife[i] <= 0) continue;
    pLife[i] -= dt;
    pVY[i] += 520 * dt;
    pX[i] += pVX[i] * dt; pY[i] += pVY[i] * dt;
    const a = pLife[i] / pMax[i];
    if (a <= 0) continue;
    g.globalAlpha = a;
    g.fillStyle = pCol[i];
    const s = pSize[i] * (0.5 + a * 0.5);
    g.fillRect(pX[i] - s / 2, pY[i] - s / 2, s, s);
  }
  g.globalAlpha = 1;

  // floating text
  g.textAlign = 'center';
  for (let i = 0; i < NF; i++) {
    const f = floats[i];
    if (f.life <= 0) continue;
    f.life -= dt * 1.1;
    f.y -= 34 * dt;
    g.globalAlpha = Math.max(0, Math.min(1, f.life * 1.6));
    g.font = '800 ' + f.size + 'px ui-rounded, system-ui, sans-serif';
    g.fillStyle = f.color;
    g.fillText(f.text, f.x, f.y);
  }
  g.globalAlpha = 1;
}

// ---------- loop ----------
let lastT = performance.now();
function tick(now) {
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;
  const t = sound.now();
  if (mode === 'play' && cur.cfg) {
    // prepare the next call bar while the player echoes
    if (!cur.nextMade && t >= cur.echoStart - 0.05) {
      cur.nextMade = true;
      setupRound(nxt, cur.num + 1, cur.echoEnd, null);
      hasNext = true;
    }
    const lat = sound.latency();
    for (let i = 0; i < cur.count; i++) {
      if (cur.state[i] === 0 && t - lat > cur.times[i] + WINDOWS.ok) {
        cur.state[i] = 2;
        applyMiss(run);
        shake = Math.max(shake, 6);
        floatText('MISS', noteX(cur.slots[i]), noteY(L.echoY, cur.pads[i], cur.cfg.pads) - 22, col.bad, 16);
        sound.miss();
        updateHud(false);
      }
    }
    if (t - lat > cur.echoEnd + WINDOWS.ok + 0.01) finishRound();
  }
  squash[0] = Math.max(0, squash[0] - dt * 6);
  squash[1] = Math.max(0, squash[1] - dt * 6);
  shake = Math.max(0, shake - dt * 40);
  resultFlash = Math.max(0, resultFlash - dt * 2.5);
  frame(t, dt);
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
