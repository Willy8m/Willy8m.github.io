import {
  makeLevel, countCrossings, timeBonus, levelScore, START_TIME, clampUnit,
} from './logic.js';

// ---------- DOM ----------
const $ = (id) => document.getElementById(id);
const canvas = $('board');
const ctx = canvas.getContext('2d');
const ui = {
  level: $('hudLevel'), score: $('hudScore'), snags: $('hudSnags'), time: $('hudTime'), bar: $('timeBar'),
  title: $('title'), paused: $('paused'), over: $('over'), live: $('live'),
  bestTitle: $('bestTitle'), overScore: $('overScore'), overInfo: $('overInfo'), overBest: $('overBest'),
  mute: $('btnMute'), pause: $('btnPause'),
};

// ---------- storage ----------
const KEY_BEST = 'snarlvine.best', KEY_MUTE = 'snarlvine.muted';
function load(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } }
function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } }
let best = load(KEY_BEST, { score: 0, level: 0 });
let muted = !!load(KEY_MUTE, false);

// ---------- audio ----------
let actx = null, master = null;
function ensureAudio() {
  if (actx) { if (actx.state === 'suspended') actx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  actx = new AC();
  master = actx.createGain();
  master.gain.value = muted ? 0 : 0.5;
  master.connect(actx.destination);
}
function tone(freq, dur, type = 'sine', vol = 0.25, slideTo = 0, delay = 0) {
  if (!actx || muted) return;
  const t0 = actx.currentTime + delay;
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(master);
  o.start(t0); o.stop(t0 + dur + 0.02);
}
const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];
const sfx = {
  grab() { tone(520, 0.06, 'triangle', 0.12, 700); },
  drop() { tone(380, 0.07, 'triangle', 0.1, 300); },
  untangle(step) { const s = PENTA[Math.min(PENTA.length - 1, step)]; tone(440 * 2 ** (s / 12), 0.22, 'sine', 0.22); tone(880 * 2 ** (s / 12), 0.12, 'triangle', 0.05); },
  snag() { tone(150, 0.14, 'sawtooth', 0.08, 90); },
  solve() { [0, 4, 7, 12, 16].forEach((s, i) => tone(523 * 2 ** (s / 12), 0.35, 'sine', 0.2, 0, i * 0.07)); },
  tick() { tone(1200, 0.04, 'square', 0.04); },
  over() { [12, 7, 3, 0].forEach((s, i) => tone(330 * 2 ** (s / 12), 0.4, 'triangle', 0.18, 0, i * 0.16)); },
  click() { tone(660, 0.05, 'triangle', 0.1); },
};
function setMuted(m) {
  muted = m; save(KEY_MUTE, m);
  ui.mute.classList.toggle('off', m);
  ui.mute.setAttribute('aria-label', m ? 'Unmute sound' : 'Mute sound');
  ui.mute.setAttribute('aria-pressed', String(m));
  if (master) master.gain.value = m ? 0 : 0.5;
}

// ---------- colours ----------
const col = { bg: '#f3ecdc', vine: '#3f8f4c', snag: '#c8364d', accent: '#d88b1e', ink: '#2a2a22', dark: false };
const PETALS_LIGHT = ['#e0708f', '#e9a23b', '#9a77d6', '#e86a4a'];
const PETALS_DARK = ['#f2a7c3', '#f7d36b', '#c3a6ff', '#ff9b7a'];
let petals = PETALS_LIGHT;
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
function readColors() {
  const cs = getComputedStyle(document.documentElement);
  col.bg = cs.getPropertyValue('--bg').trim();
  col.vine = cs.getPropertyValue('--vine').trim();
  col.snag = cs.getPropertyValue('--snag').trim();
  col.accent = cs.getPropertyValue('--accent').trim();
  col.ink = cs.getPropertyValue('--ink').trim();
  col.dark = darkQuery.matches;
  petals = col.dark ? PETALS_DARK : PETALS_LIGHT;
}

// ---------- sizing ----------
let W = 0, H = 0, dpr = 1, MARGIN = 24, R = 12;
const bgCanvas = document.createElement('canvas');
function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  const r = canvas.getBoundingClientRect();
  W = Math.max(1, r.width); H = Math.max(1, r.height);
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  MARGIN = Math.max(18, Math.min(W, H) * 0.05);
  R = Math.max(10, Math.min(16, Math.min(W, H) * 0.024));
  readColors();
  paintBackground();
}
function paintBackground() {
  bgCanvas.width = canvas.width; bgCanvas.height = canvas.height;
  const b = bgCanvas.getContext('2d');
  b.setTransform(dpr, 0, 0, dpr, 0, 0);
  const g = b.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, Math.max(W, H) * 0.75);
  g.addColorStop(0, col.bg);
  g.addColorStop(1, col.dark ? '#08100b' : '#dccfae');
  b.fillStyle = g; b.fillRect(0, 0, W, H);
  // grass tufts and pebbles, seeded so they do not jump on resize
  let s = 1234567;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const count = Math.round((W * H) / 2600);
  b.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const x = rnd() * W, y = rnd() * H, k = rnd();
    if (k < 0.75) {
      b.strokeStyle = col.dark ? 'rgba(127,210,138,0.10)' : 'rgba(63,143,76,0.13)';
      b.lineWidth = 1.5;
      b.beginPath();
      for (let j = -1; j <= 1; j++) { b.moveTo(x, y); b.lineTo(x + j * 3 + (rnd() - 0.5) * 2, y - 5 - rnd() * 5); }
      b.stroke();
    } else {
      b.fillStyle = col.dark ? 'rgba(255,255,255,0.05)' : 'rgba(90,70,40,0.08)';
      b.beginPath(); b.ellipse(x, y, 2 + rnd() * 3, 1.5 + rnd() * 2, rnd() * 3, 0, Math.PI * 2); b.fill();
    }
  }
}
const toX = (u) => MARGIN + u * (W - 2 * MARGIN);
const toY = (v) => MARGIN + v * (H - 2 * MARGIN);
const fromX = (x) => (x - MARGIN) / (W - 2 * MARGIN);
const fromY = (y) => (y - MARGIN) / (H - 2 * MARGIN);

// ---------- game state ----------
const MAX_N = 40, MAX_E = 80, MAX_X = 400;
const flags = new Uint8Array(MAX_E);
const xpts = new Float32Array(MAX_X * 2);
const scale = new Float32Array(MAX_N);     // per-node visual scale
const scaleV = new Float32Array(MAX_N);    // spring velocity
const intro = new Float32Array(MAX_N);     // per-node appear delay
let mode = 'title';      // title | play | paused | solved | over
let lv = null, pos = null, edges = null, flagView = null;
let level = 1, score = 0, timeLeft = START_TIME, levelTime = 0, runSeed = 1;
let snags = 0, bestSnagsThisLevel = 0, grabbed = -1, selected = -1, dragDX = 0, dragDY = 0;
let solvedT = 0, bloom = 0, shake = 0, lastTickSec = -1, displayScore = 0, introT = 0, pausedFrom = 'play';

// particles (preallocated pool)
const P = 320;
const px = new Float32Array(P), py = new Float32Array(P), pvx = new Float32Array(P), pvy = new Float32Array(P);
const plife = new Float32Array(P), pmax = new Float32Array(P), psize = new Float32Array(P);
const pcol = new Uint8Array(P); let pnext = 0;
function burst(x, y, count, speed, colorIdx) {
  for (let i = 0; i < count; i++) {
    const k = pnext; pnext = (pnext + 1) % P;
    const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.9);
    px[k] = x; py[k] = y; pvx[k] = Math.cos(a) * s; pvy[k] = Math.sin(a) * s - speed * 0.2;
    pmax[k] = plife[k] = 0.5 + Math.random() * 0.6; psize[k] = 2 + Math.random() * 3.5;
    pcol[k] = colorIdx < 0 ? (Math.random() * 4) | 0 : colorIdx;
  }
}
// floating texts (preallocated)
const FT = 8;
const ftText = new Array(FT).fill(''), ftX = new Float32Array(FT), ftY = new Float32Array(FT), ftLife = new Float32Array(FT);
const ftCol = new Uint8Array(FT); let ftNext = 0;
function floatText(text, x, y, c) { const k = ftNext; ftNext = (ftNext + 1) % FT; ftText[k] = text; ftX[k] = x; ftY[k] = y; ftLife[k] = 1.3; ftCol[k] = c; }

function announce(msg) { ui.live.textContent = msg; }

function startRun() {
  ensureAudio();
  runSeed = (Math.random() * 1e9) | 0;
  level = 1; score = 0; displayScore = 0; timeLeft = START_TIME; lastTickSec = -1;
  loadLevel();
  show(null);
  mode = 'play';
  canvas.focus({ preventScroll: true });
  announce('Thicket 1. Drag buds so no vines cross.');
}
function loadLevel() {
  lv = makeLevel(level, runSeed + level * 7919);
  pos = lv.pos; edges = lv.edges;
  flagView = flags.subarray(0, edges.length >> 1);
  for (let i = 0; i < lv.n; i++) { scale[i] = 0; scaleV[i] = 0; intro[i] = i * 0.025; }
  introT = 0; levelTime = 0; grabbed = -1; selected = -1; bloom = 0;
  recount(true);
  bestSnagsThisLevel = snags;
  updateHud();
}
function recount(silent) {
  const before = snags;
  snags = countCrossings(pos, edges, flagView, xpts);
  if (silent) return;
  if (snags < bestSnagsThisLevel) {
    const step = Math.round((1 - snags / Math.max(1, lv.startCrossings)) * 9);
    sfx.untangle(step);
    bestSnagsThisLevel = snags;
    const n = grabbed >= 0 ? grabbed : selected;
    if (n >= 0) burst(toX(pos[2 * n]), toY(pos[2 * n + 1]), 6, 90, n % 4);
  } else if (snags > before) {
    sfx.snag();
  }
  if (snags === 0 && mode === 'play') solve();
}
function solve() {
  mode = 'solved'; solvedT = 0; shake = 7;
  const pts = levelScore(lv.n, levelTime), bonus = timeBonus(lv.n);
  score += pts; timeLeft += bonus;
  sfx.solve();
  for (let i = 0; i < lv.n; i++) burst(toX(pos[2 * i]), toY(pos[2 * i + 1]), 7, 160, i % 4);
  floatText('+' + pts, W / 2, H / 2 - 20, 0);
  floatText('+' + bonus + 's', W / 2, H / 2 + 22, 1);
  if (grabbed >= 0) grabbed = -1;
  announce(`Thicket ${level} untangled! +${pts} points, +${bonus} seconds.`);
  updateHud();
}
function gameOver() {
  mode = 'over'; grabbed = -1; shake = 10;
  sfx.over();
  const isBest = score > best.score;
  if (isBest) { best = { score, level: level - 1 }; save(KEY_BEST, best); }
  ui.overScore.textContent = score;
  ui.overInfo.textContent = `You untangled ${level - 1} thicket${level - 1 === 1 ? '' : 's'}.`;
  ui.overBest.textContent = isBest && score > 0 ? '★ New best!' : `Best: ${best.score}`;
  ui.bestTitle.textContent = best.score;
  show(ui.over);
  announce(`Time is up. ${score} points.`);
}
function pause() {
  if (mode !== 'play' && mode !== 'solved') return;
  pausedFrom = mode; mode = 'paused'; grabbed = -1;
  show(ui.paused);
}
function resume() {
  if (mode !== 'paused') return;
  mode = pausedFrom; show(null); lastFrame = performance.now();
  canvas.focus({ preventScroll: true });
}
function show(el) {
  for (const o of [ui.title, ui.paused, ui.over]) o.classList.toggle('hidden', o !== el);
  const b = el && el.querySelector('button.primary');
  if (b) b.focus({ preventScroll: true });
}
let hudCache = '';
function updateHud() {
  const t = Math.max(0, Math.ceil(timeLeft));
  const key = level + '|' + Math.round(displayScore) + '|' + snags + '|' + t;
  ui.bar.style.transform = `scaleX(${Math.max(0, Math.min(1, timeLeft / START_TIME))})`;
  if (key === hudCache) return;
  hudCache = key;
  ui.level.textContent = level;
  ui.score.textContent = Math.round(displayScore);
  ui.snags.textContent = snags;
  ui.snags.classList.toggle('zero', snags === 0);
  ui.time.textContent = t;
  ui.bar.classList.toggle('low', timeLeft < 10);
}

// ---------- input ----------
function canvasPoint(e) {
  const r = canvas.getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
}
function nearest(x, y, radius) {
  let bi = -1, bd = radius * radius;
  for (let i = 0; i < lv.n; i++) {
    const dx = toX(pos[2 * i]) - x, dy = toY(pos[2 * i + 1]) - y, d = dx * dx + dy * dy;
    if (d <= bd) { bd = d; bi = i; }
  }
  return bi;
}
canvas.addEventListener('pointerdown', (e) => {
  ensureAudio();
  if (mode !== 'play') return;
  const [x, y] = canvasPoint(e);
  const i = nearest(x, y, e.pointerType === 'touch' ? R * 3.2 : R * 2);
  if (i < 0) return;
  grabbed = i; selected = i;
  dragDX = toX(pos[2 * i]) - x; dragDY = toY(pos[2 * i + 1]) - y;
  scaleV[i] += 6;
  canvas.setPointerCapture(e.pointerId);
  canvas.style.cursor = 'grabbing';
  sfx.grab();
  e.preventDefault();
});
canvas.addEventListener('pointermove', (e) => {
  if (grabbed < 0 || mode !== 'play') {
    if (mode === 'play' && e.pointerType === 'mouse') {
      const [x, y] = canvasPoint(e);
      canvas.style.cursor = nearest(x, y, R * 2) >= 0 ? 'grab' : 'default';
    }
    return;
  }
  const [x, y] = canvasPoint(e);
  pos[2 * grabbed] = clampUnit(fromX(x + dragDX));
  pos[2 * grabbed + 1] = clampUnit(fromY(y + dragDY));
  recount(false);
});
function release() {
  if (grabbed >= 0) { scaleV[grabbed] -= 4; sfx.drop(); }
  grabbed = -1;
  canvas.style.cursor = 'grab';
}
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);

canvas.addEventListener('keydown', (e) => {
  if (mode !== 'play' || !lv) return;
  if (e.key === 'Tab' || e.key === 'n' || e.key === 'N') {
    e.preventDefault();
    const dir = e.shiftKey && e.key === 'Tab' ? -1 : 1;
    selected = selected < 0 ? 0 : (selected + dir + lv.n) % lv.n;
    scaleV[selected] += 5; sfx.click();
    return;
  }
  let dx = 0, dy = 0;
  if (e.key === 'ArrowLeft') dx = -1; else if (e.key === 'ArrowRight') dx = 1;
  else if (e.key === 'ArrowUp') dy = -1; else if (e.key === 'ArrowDown') dy = 1;
  else return;
  e.preventDefault();
  if (selected < 0) selected = 0;
  const step = e.shiftKey ? 0.04 : 0.012;
  pos[2 * selected] = clampUnit(pos[2 * selected] + dx * step);
  pos[2 * selected + 1] = clampUnit(pos[2 * selected + 1] + dy * step);
  recount(false);
});
window.addEventListener('keydown', (e) => {
  const k = e.key;
  if (k === 'm' || k === 'M') { ensureAudio(); setMuted(!muted); return; }
  if (k === 'p' || k === 'P' || k === 'Escape') {
    if (mode === 'paused') resume(); else pause();
    return;
  }
  if ((k === 'r' || k === 'R') && (mode === 'paused' || mode === 'over')) { startRun(); return; }
  if ((k === ' ' || k === 'Enter') && (mode === 'title' || mode === 'over') && document.activeElement === canvas) { e.preventDefault(); startRun(); }
});
$('btnPlay').addEventListener('click', startRun);
$('btnAgain').addEventListener('click', startRun);
$('btnResume').addEventListener('click', resume);
$('btnRestart').addEventListener('click', startRun);
ui.pause.addEventListener('click', () => { ensureAudio(); if (mode === 'paused') resume(); else pause(); });
ui.mute.addEventListener('click', () => { ensureAudio(); setMuted(!muted); });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
window.addEventListener('blur', () => { if (grabbed >= 0) release(); });
window.addEventListener('resize', resize);
darkQuery.addEventListener('change', () => { readColors(); paintBackground(); });

// ---------- loop ----------
let lastFrame = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  update(dt);
  draw(now / 1000);
  requestAnimationFrame(frame);
}
function update(dt) {
  if (mode === 'paused' || document.hidden) return;
  if (lv) {
    introT += dt;
    for (let i = 0; i < lv.n; i++) {
      const target = introT < intro[i] ? 0 : (i === grabbed ? 1.45 : i === selected ? 1.2 : 1);
      scaleV[i] += (target - scale[i]) * 260 * dt;
      scaleV[i] *= Math.exp(-14 * dt);
      scale[i] += scaleV[i] * dt;
    }
  }
  if (mode === 'play') {
    timeLeft -= dt; levelTime += dt;
    const sec = Math.ceil(timeLeft);
    if (sec <= 10 && sec !== lastTickSec && sec > 0) { lastTickSec = sec; sfx.tick(); }
    if (timeLeft <= 0) { timeLeft = 0; gameOver(); }
  } else if (mode === 'solved') {
    solvedT += dt; bloom = Math.min(1, bloom + dt * 2.5);
    if (solvedT > 1.25) { level++; loadLevel(); mode = 'play'; announce(`Thicket ${level}: ${lv.n} buds.`); }
  }
  displayScore += (score - displayScore) * Math.min(1, dt * 8);
  if (Math.abs(score - displayScore) < 0.5) displayScore = score;
  shake *= Math.exp(-9 * dt);
  for (let k = 0; k < P; k++) {
    if (plife[k] <= 0) continue;
    plife[k] -= dt; pvy[k] += 260 * dt; pvx[k] *= 0.985;
    px[k] += pvx[k] * dt; py[k] += pvy[k] * dt;
  }
  for (let k = 0; k < FT; k++) if (ftLife[k] > 0) { ftLife[k] -= dt; ftY[k] -= 30 * dt; }
  if (lv) updateHud();
}

function draw(t) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(bgCanvas, 0, 0);
  const sx = shake > 0.2 ? (Math.random() - 0.5) * shake : 0, sy = shake > 0.2 ? (Math.random() - 0.5) * shake : 0;
  ctx.setTransform(dpr, 0, 0, dpr, sx * dpr, sy * dpr);
  if (lv && mode !== 'title') drawBoard(t);
  else drawAttract(t);
  // particles
  for (let k = 0; k < P; k++) {
    if (plife[k] <= 0) continue;
    ctx.globalAlpha = plife[k] / pmax[k];
    ctx.fillStyle = petals[pcol[k]];
    ctx.beginPath(); ctx.arc(px[k], py[k], psize[k], 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (let k = 0; k < FT; k++) {
    if (ftLife[k] <= 0) continue;
    ctx.globalAlpha = Math.min(1, ftLife[k] * 1.5);
    ctx.font = `800 ${Math.round(R * 2.6)}px "Trebuchet MS", system-ui, sans-serif`;
    ctx.lineWidth = 5; ctx.strokeStyle = col.dark ? '#0c1510' : '#fffaf0';
    ctx.strokeText(ftText[k], ftX[k], ftY[k]);
    ctx.fillStyle = ftCol[k] === 0 ? col.accent : col.vine;
    ctx.fillText(ftText[k], ftX[k], ftY[k]);
  }
  ctx.globalAlpha = 1;
}

function drawBoard(t) {
  const m = edges.length >> 1;
  const solvedGlow = mode === 'solved' ? bloom : 0;
  ctx.lineCap = 'round';
  // vines: calm ones first, snagged on top
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < m; i++) {
      if (flagView[i] !== pass) continue;
      const a = edges[2 * i], b = edges[2 * i + 1];
      const sa = Math.min(scale[a], scale[b]);
      if (sa <= 0.02) continue;
      const ax = toX(pos[2 * a]), ay = toY(pos[2 * a + 1]), bx = toX(pos[2 * b]), by = toY(pos[2 * b + 1]);
      ctx.globalAlpha = Math.min(1, sa);
      ctx.strokeStyle = pass ? col.snag : col.vine;
      ctx.lineWidth = (pass ? 3.5 : 4) + solvedGlow * 2;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
      // a leaf at the midpoint
      const mx = (ax + bx) / 2, my = (ay + by) / 2, ang = Math.atan2(by - ay, bx - ax);
      const len = Math.hypot(bx - ax, by - ay);
      if (len > R * 3) {
        ctx.fillStyle = pass ? col.snag : col.vine;
        ctx.save(); ctx.translate(mx, my); ctx.rotate(ang + (i & 1 ? 0.6 : -0.6));
        ctx.beginPath(); ctx.ellipse(R * 0.55, 0, R * 0.55, R * 0.24, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    }
  }
  ctx.globalAlpha = 1;
  // thorns at crossing points
  const shown = Math.min(snags, MAX_X);
  const pulse = 0.8 + 0.2 * Math.sin(t * 8);
  ctx.strokeStyle = col.snag; ctx.lineWidth = 2;
  for (let k = 0; k < shown; k++) {
    const x = toX(xpts[2 * k]), y = toY(xpts[2 * k + 1]), s = R * 0.45 * pulse;
    ctx.beginPath();
    ctx.moveTo(x - s, y - s); ctx.lineTo(x + s, y + s);
    ctx.moveTo(x + s, y - s); ctx.lineTo(x - s, y + s);
    ctx.stroke();
  }
  // buds
  for (let i = 0; i < lv.n; i++) {
    const s = scale[i];
    if (s <= 0.02) continue;
    const x = toX(pos[2 * i]), y = toY(pos[2 * i + 1]);
    const r = R * s;
    const pc = petals[i % 4];
    const open = solvedGlow;
    // petals: always peeking out, fully open when the thicket is solved
    const pr = r * (0.55 + open * 0.55);
    const pd = r * (0.55 + open * 0.55);
    ctx.fillStyle = pc;
    const rot = i * 1.3 + open * 1.2;
    for (let k = 0; k < 5; k++) {
      const a = rot + (k * Math.PI * 2) / 5;
      ctx.beginPath(); ctx.arc(x + Math.cos(a) * pd, y + Math.sin(a) * pd, pr, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = col.dark ? '#fff1b8' : '#fbe7a1';
    ctx.beginPath(); ctx.arc(x, y, r * 0.62, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = col.dark ? 'rgba(0,0,0,.35)' : 'rgba(60,40,20,.35)';
    ctx.stroke();
    if (i === selected && grabbed < 0) {
      ctx.strokeStyle = col.accent; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(x, y, r * 1.6 + Math.sin(t * 6) * 1.5, 0, Math.PI * 2); ctx.stroke();
    }
  }
  if (introT < 2.5 && level === 1 && mode === 'play') {
    ctx.globalAlpha = Math.min(1, 2.5 - introT);
    ctx.fillStyle = col.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.font = `700 ${Math.round(R * 1.2)}px "Trebuchet MS", system-ui, sans-serif`;
    ctx.fillText('Drag the buds so no vines cross', W / 2, H - 10);
    ctx.globalAlpha = 1;
  }
}

// a slowly swaying demo vine behind the title card
const demo = new Float64Array([0.2, 0.3, 0.8, 0.3, 0.5, 0.8, 0.5, 0.1]);
function drawAttract(t) {
  ctx.lineCap = 'round'; ctx.lineWidth = 4; ctx.strokeStyle = col.vine; ctx.globalAlpha = 0.5;
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const x = toX(demo[2 * i] + Math.sin(t * 0.7 + i) * 0.04), y = toY(demo[2 * i + 1] + Math.cos(t * 0.6 + i * 2) * 0.04);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath(); ctx.stroke();
  ctx.globalAlpha = 1;
}

// ---------- boot ----------
setMuted(muted);
ui.bestTitle.textContent = best.score;
resize();
requestAnimationFrame((n) => { lastFrame = n; requestAnimationFrame(frame); });
