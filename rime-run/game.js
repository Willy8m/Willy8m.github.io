// Rime Run — rendering, input and game flow. Pure rules live in logic.js.
import { ICE, ROCK, SNOW, GOAL, WATER, DIRS, START_TIME, FALL_PENALTY, SKIP_PENALTY,
  slide, generate, mulberry32, solveReward, levelSeed } from './logic.js';
import { sfx, unlock, isMuted, setMuted } from './audio.js';

const $ = (id) => document.getElementById(id);
const cv = $('cv'), ctx = cv.getContext('2d');
const boardCv = document.createElement('canvas'), bctx = boardCv.getContext('2d');
const BEST_KEY = 'rime-run:best';
let best = 0;
try { best = +localStorage.getItem(BEST_KEY) || 0; } catch (e) { /* ignore */ }

// ---------- state ----------
let mode = 'title';
let score = 0, n = 0, time = START_TIME, runSeed = 1, lv = null;
let px = 0, py = 0, moves = 0;
const history = [];
let pendingDir = -1;
// slide animation
const anim = { active: false, fx: 0, fy: 0, tx: 0, ty: 0, t: 0, dur: 0, result: '', dir: 0 };
let after = 0, afterKind = ''; // delay after goal / fall
let sink = 0; // 0..1 fall animation
let squash = 0, squashV = 0, shake = 0, lastTick = -1, clock = 0;
let solvedCount = 0, perfectCount = 0;

// ---------- layout ----------
let W = 0, H = 0, dpr = 1, tile = 32, ox = 0, oy = 0;
function resize() {
  const r = cv.getBoundingClientRect();
  dpr = Math.min(2, window.devicePixelRatio || 1);
  W = r.width; H = r.height;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  layout();
}
function layout() {
  if (!lv) return;
  tile = Math.floor(Math.min(W / (lv.w + 1), H / (lv.h + 1)));
  if (tile < 8) tile = 8;
  ox = Math.round((W - tile * lv.w) / 2); oy = Math.round((H - tile * lv.h) / 2);
  drawBoard();
}

// ---------- particles (preallocated pool) ----------
const PMAX = 400;
const pX = new Float32Array(PMAX), pY = new Float32Array(PMAX), pVX = new Float32Array(PMAX), pVY = new Float32Array(PMAX);
const pLife = new Float32Array(PMAX), pMax = new Float32Array(PMAX), pSize = new Float32Array(PMAX), pCol = new Uint8Array(PMAX);
const PCOLS = ['#ffffff', '#bfeaff', '#ffe28a', '#5cc8f0', '#9fb4c2'];
let pNext = 0;
function emit(x, y, count, speed, life, size, col, spread = Math.PI * 2, angle = 0) {
  for (let i = 0; i < count; i++) {
    const k = pNext; pNext = (pNext + 1) % PMAX;
    const a = angle + (Math.random() - 0.5) * spread, s = speed * (0.3 + Math.random() * 0.7);
    pX[k] = x; pY[k] = y; pVX[k] = Math.cos(a) * s; pVY[k] = Math.sin(a) * s;
    pLife[k] = pMax[k] = life * (0.6 + Math.random() * 0.4); pSize[k] = size * (0.5 + Math.random() * 0.8); pCol[k] = col;
  }
}

// ---------- board rendering (static layer) ----------
function hash(i) { let x = Math.imul(i ^ 0x5bd1e995, 0x27d4eb2d); x ^= x >>> 15; return (x >>> 0) / 4294967296; }
function rr(c, x, y, w, h, r) { c.beginPath(); c.roundRect ? c.roundRect(x, y, w, h, r) : c.rect(x, y, w, h); }
function drawBoard() {
  boardCv.width = cv.width; boardCv.height = cv.height;
  const c = bctx; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
  const T = tile, pad = Math.max(1, T * 0.04);
  // floe shadow + rim
  c.fillStyle = '#0a304a55'; rr(c, ox - T * 0.12, oy - T * 0.02, T * lv.w + T * 0.24, T * lv.h + T * 0.3, T * 0.35); c.fill();
  c.fillStyle = '#dff4fb'; rr(c, ox - T * 0.1, oy - T * 0.1, T * lv.w + T * 0.2, T * lv.h + T * 0.2, T * 0.3); c.fill();
  for (let y = 0; y < lv.h; y++) for (let x = 0; x < lv.w; x++) {
    const i = y * lv.w + x, t = lv.cells[i], X = ox + x * T, Y = oy + y * T, h = hash(i + n * 131);
    if (t === WATER) {
      c.fillStyle = '#0e4a6e'; rr(c, X + pad, Y + pad, T - 2 * pad, T - 2 * pad, T * 0.3); c.fill();
      c.strokeStyle = '#5cc8f055'; c.lineWidth = Math.max(1, T * 0.04);
      c.beginPath(); c.arc(X + T / 2, Y + T / 2, T * 0.22, 0, Math.PI * 2); c.stroke();
      continue;
    }
    const g = c.createLinearGradient(X, Y, X + T, Y + T);
    g.addColorStop(0, `hsl(${195 + h * 8},70%,${88 + h * 5}%)`); g.addColorStop(1, `hsl(${200 + h * 6},60%,${78 + h * 4}%)`);
    c.fillStyle = g; rr(c, X + pad, Y + pad, T - 2 * pad, T - 2 * pad, T * 0.14); c.fill();
    // cracks / glints
    c.strokeStyle = '#ffffffaa'; c.lineWidth = Math.max(1, T * 0.03);
    c.beginPath(); c.moveTo(X + T * (0.2 + h * 0.3), Y + T * 0.2); c.lineTo(X + T * (0.35 + h * 0.3), Y + T * 0.32); c.stroke();
    if (t === SNOW) {
      c.fillStyle = '#ffffff';
      for (let k = 0; k < 4; k++) {
        const a = k * 1.7 + h * 6;
        c.beginPath(); c.arc(X + T * (0.5 + Math.cos(a) * 0.18), Y + T * (0.55 + Math.sin(a) * 0.14), T * (0.2 - k * 0.02), 0, Math.PI * 2); c.fill();
      }
      c.fillStyle = '#c9dfea'; c.beginPath(); c.ellipse(X + T * 0.5, Y + T * 0.78, T * 0.32, T * 0.07, 0, 0, Math.PI * 2); c.fill();
    } else if (t === ROCK) {
      const cx = X + T / 2, cy = Y + T / 2, R = T * 0.42;
      c.fillStyle = '#0a304a44'; c.beginPath(); c.ellipse(cx, cy + R * 0.55, R * 0.95, R * 0.35, 0, 0, Math.PI * 2); c.fill();
      c.beginPath();
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2 + h, r = R * (0.78 + hash(i * 7 + k) * 0.22);
        const vx = cx + Math.cos(a) * r, vy = cy + Math.sin(a) * r * 0.85;
        k ? c.lineTo(vx, vy) : c.moveTo(vx, vy);
      }
      c.closePath();
      const rg = c.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
      rg.addColorStop(0, '#8ea3b3'); rg.addColorStop(1, '#3d5466');
      c.fillStyle = rg; c.fill();
      c.fillStyle = '#ffffffcc'; c.beginPath(); c.ellipse(cx - R * 0.15, cy - R * 0.55, R * 0.45, R * 0.16, -0.2, 0, Math.PI * 2); c.fill();
    }
  }
}

// ---------- game flow ----------
function loadLevel() {
  lv = generate(n, mulberry32(levelSeed(runSeed, n)));
  px = lv.start.x; py = lv.start.y; moves = 0; history.length = 0; pendingDir = -1;
  anim.active = false; sink = 0; after = 0; afterKind = '';
  layout(); updateHud();
  emit(ox + (px + 0.5) * tile, oy + (py + 0.5) * tile, 18, tile * 3, 0.5, tile * 0.1, 1);
}
function startRun() {
  unlock();
  runSeed = (Math.random() * 2 ** 31) | 0;
  score = 0; n = 0; time = START_TIME; solvedCount = 0; perfectCount = 0; lastTick = -1;
  setMode('play');
  loadLevel();
}
function setMode(m) {
  mode = m;
  $('title').hidden = m !== 'title'; $('paused').hidden = m !== 'paused'; $('over').hidden = m !== 'over';
  $('pauseBtn').textContent = m === 'paused' ? '▶' : '⏸';
  $('pauseBtn').setAttribute('aria-label', m === 'paused' ? 'Resume' : 'Pause');
}
function togglePause() {
  if (mode === 'play') { setMode('paused'); $('resumeBtn').focus(); }
  else if (mode === 'paused') { setMode('play'); cv.focus(); }
}
function endRun() {
  setMode('over'); sfx.over();
  const isBest = score > best;
  if (isBest) { best = score; try { localStorage.setItem(BEST_KEY, String(best)); } catch (e) { /* ignore */ } }
  $('finalScore').textContent = score;
  $('finalInfo').textContent = `${solvedCount} floe${solvedCount === 1 ? '' : 's'} crossed · ${perfectCount} at par · best ${best}`;
  $('newBest').hidden = !isBest;
  $('bestTitle').textContent = best;
  $('againBtn').focus();
}

let toastTimer = 0;
function toast(msg) {
  const t = $('toast'); t.hidden = false; t.textContent = msg;
  t.style.animation = 'none'; void t.offsetWidth; t.style.animation = '';
  toastTimer = 1.2;
}

function tryMove(d) {
  if (mode !== 'play' || after > 0) return;
  if (anim.active) { pendingDir = d; return; }
  const r = slide(lv, px, py, d);
  if (r.result === 'none') {
    sfx.bump(); squashV -= 6; shake = Math.max(shake, 2);
    return;
  }
  history.push(py * lv.w + px);
  moves++;
  anim.active = true; anim.fx = px; anim.fy = py; anim.tx = r.x; anim.ty = r.y;
  anim.t = 0; anim.dur = Math.max(0.09, r.steps * 0.055); anim.result = r.result; anim.dir = d;
  px = r.x; py = r.y;
  sfx.slide(r.steps);
  updateHud();
}
function undo() {
  if (mode !== 'play' || anim.active || after > 0 || !history.length) return;
  const k = history.pop(); px = k % lv.w; py = (k / lv.w) | 0; moves--;
  sfx.click(); squashV += 5; updateHud();
}
function resetFloe() {
  if (mode !== 'play' || anim.active || after > 0 || !history.length) return;
  history.length = 0; px = lv.start.x; py = lv.start.y; moves = 0; sfx.click(); updateHud();
}
function skip() {
  if (mode !== 'play' || after > 0) return;
  anim.active = false;
  time -= SKIP_PENALTY; toast(`Skipped −${SKIP_PENALTY}s`); sfx.click();
  if (time <= 0) { time = 0; endRun(); return; }
  n++; loadLevel();
}

function landed() {
  anim.active = false;
  const sx = ox + (px + 0.5) * tile, sy = oy + (py + 0.5) * tile;
  const dx = DIRS[anim.dir][0], dy = DIRS[anim.dir][1];
  if (anim.result === 'stop') {
    const onSnow = lv.cells[py * lv.w + px] === SNOW;
    if (onSnow) { sfx.snow(); emit(sx, sy, 16, tile * 2.5, 0.5, tile * 0.09, 0); }
    else { sfx.thud(); emit(sx + dx * tile * 0.45, sy + dy * tile * 0.45, 14, tile * 3, 0.4, tile * 0.08, 4, 1.6, Math.atan2(-dy, -dx)); }
    squashV += onSnow ? 7 : 10; shake = Math.max(shake, onSnow ? 1.5 : 3.5);
    if (pendingDir >= 0) { const d = pendingDir; pendingDir = -1; tryMove(d); }
  } else if (anim.result === 'goal') {
    pendingDir = -1;
    const rw = solveReward(lv.par, moves, n);
    score += rw.points; time += rw.time; solvedCount++; if (rw.perfect) perfectCount++;
    sfx.goal(rw.perfect);
    emit(sx, sy, rw.perfect ? 70 : 40, tile * 6, 0.9, tile * 0.12, 2);
    emit(sx, sy, 30, tile * 4, 0.7, tile * 0.08, 3);
    shake = Math.max(shake, 4); squashV += 12;
    toast(rw.perfect ? `Perfect! +${rw.points}  +${rw.time}s` : `+${rw.points}  +${rw.time}s`);
    after = 0.75; afterKind = 'goal';
    updateHud();
  } else if (anim.result === 'fall') {
    pendingDir = -1;
    sfx.splash(); shake = 9; sink = 0.0001;
    emit(sx, sy, 50, tile * 5, 0.8, tile * 0.1, 3, Math.PI * 1.2, -Math.PI / 2);
    emit(sx, sy, 20, tile * 2, 0.6, tile * 0.14, 1);
    time -= FALL_PENALTY; toast(`Splash! −${FALL_PENALTY}s`);
    after = 0.7; afterKind = 'fall';
  }
}

// ---------- HUD ----------
const hudScore = $('score'), hudLevel = $('level'), hudTime = $('time'), hudMoves = $('moves'), timeBox = hudTime.parentElement;
let shownTime = -1;
function updateHud() {
  hudScore.textContent = score; hudLevel.textContent = n + 1;
  hudMoves.textContent = lv ? `${moves} / ${lv.par}` : '0 / 0';
}
function updateTimeHud() {
  const s = Math.max(0, Math.ceil(time));
  if (s !== shownTime) { shownTime = s; hudTime.textContent = s; timeBox.classList.toggle('low', s <= 10); }
}

// ---------- main loop ----------
let lastT = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - lastT) / 1000 || 0); lastT = now;
  if (mode === 'play') update(dt);
  else if (mode === 'title') clock += dt;
  updateParticles(mode === 'paused' ? 0 : dt);
  render();
  requestAnimationFrame(frame);
}
function update(dt) {
  clock += dt;
  time -= dt;
  const sec = Math.ceil(time);
  if (sec <= 5 && sec >= 1 && sec !== lastTick) { lastTick = sec; sfx.tick(); }
  updateTimeHud();
  if (time <= 0) { time = 0; updateTimeHud(); endRun(); return; }
  if (toastTimer > 0) { toastTimer -= dt; if (toastTimer <= 0) $('toast').hidden = true; }
  if (anim.active) {
    anim.t += dt;
    // icy trail
    const k = Math.min(1, anim.t / anim.dur);
    const x = ox + (anim.fx + (anim.tx - anim.fx) * k + 0.5) * tile, y = oy + (anim.fy + (anim.ty - anim.fy) * k + 0.5) * tile;
    emit(x, y + tile * 0.2, 2, tile * 0.6, 0.35, tile * 0.07, 1);
    if (anim.t >= anim.dur) landed();
  }
  if (sink > 0 && sink < 1) sink = Math.min(1, sink + dt * 1.8);
  // squash spring
  squashV += (-squash * 180 - squashV * 14) * dt; squash += squashV * dt;
  shake *= Math.pow(0.0015, dt);
  if (after > 0) {
    after -= dt;
    if (after <= 0) {
      if (afterKind === 'goal') { n++; loadLevel(); }
      else if (afterKind === 'fall') {
        if (time <= 0) { endRun(); return; }
        px = lv.start.x; py = lv.start.y; history.length = 0; moves = 0; sink = 0; updateHud();
        emit(ox + (px + 0.5) * tile, oy + (py + 0.5) * tile, 16, tile * 2.5, 0.5, tile * 0.08, 1);
      }
    }
  }
}
function updateParticles(dt) {
  if (!dt) return;
  const drag = Math.pow(0.08, dt);
  for (let i = 0; i < PMAX; i++) {
    if (pLife[i] <= 0) continue;
    pLife[i] -= dt; pX[i] += pVX[i] * dt; pY[i] += pVY[i] * dt; pVX[i] *= drag; pVY[i] = pVY[i] * drag + 300 * dt * (pCol[i] === 3 ? 1 : 0.2);
  }
}

function render() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // sea
  ctx.fillStyle = '#0b2a42'; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#2a6a8f55'; ctx.lineWidth = 2;
  for (let i = 0; i < 14; i++) {
    const y = ((i * 71 + clock * 9) % (H + 40)) - 20, x = (i * 137) % (W + 80) - 40 + Math.sin(clock * 0.7 + i) * 14;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 18, y - 6, x + 36, y); ctx.stroke();
  }
  if (!lv) return;
  const sx = shake ? (Math.random() - 0.5) * shake : 0, sy = shake ? (Math.random() - 0.5) * shake : 0;
  ctx.setTransform(1, 0, 0, 1, sx * dpr, sy * dpr);
  ctx.drawImage(boardCv, 0, 0);
  ctx.setTransform(dpr, 0, 0, dpr, sx * dpr, sy * dpr);
  // goal
  const gx = ox + (lv.goal.x + 0.5) * tile, gy = oy + (lv.goal.y + 0.5) * tile, pulse = 0.5 + 0.5 * Math.sin(clock * 4);
  ctx.fillStyle = '#062033'; ctx.beginPath(); ctx.arc(gx, gy, tile * 0.32, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = `rgba(255,226,138,${0.55 + pulse * 0.45})`; ctx.lineWidth = tile * 0.08;
  ctx.beginPath(); ctx.arc(gx, gy, tile * (0.3 + pulse * 0.05), 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = `rgba(255,226,138,${0.25 + pulse * 0.25})`; ctx.beginPath(); ctx.arc(gx, gy, tile * 0.14, 0, Math.PI * 2); ctx.fill();
  // start marker
  ctx.strokeStyle = '#1f8fbf66'; ctx.lineWidth = Math.max(1, tile * 0.04); ctx.setLineDash([tile * 0.1, tile * 0.08]);
  ctx.beginPath(); ctx.arc(ox + (lv.start.x + 0.5) * tile, oy + (lv.start.y + 0.5) * tile, tile * 0.36, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  // particles
  for (let i = 0; i < PMAX; i++) {
    if (pLife[i] <= 0) continue;
    ctx.globalAlpha = Math.max(0, pLife[i] / pMax[i]);
    ctx.fillStyle = PCOLS[pCol[i]];
    const s = pSize[i];
    ctx.fillRect(pX[i] - s / 2, pY[i] - s / 2, s, s);
  }
  ctx.globalAlpha = 1;
  drawSprite();
}

function drawSprite() {
  let fx = px, fy = py;
  let stretch = 0;
  if (anim.active) {
    const k = Math.min(1, anim.t / anim.dur), e = k;
    fx = anim.fx + (anim.tx - anim.fx) * e; fy = anim.fy + (anim.ty - anim.fy) * e;
    stretch = 0.22;
  }
  const x = ox + (fx + 0.5) * tile, y = oy + (fy + 0.5) * tile;
  let R = tile * 0.33;
  let alpha = 1;
  if (sink > 0) { R *= 1 - sink * 0.8; alpha = 1 - sink; }
  if (alpha <= 0.01) return;
  const horiz = anim.active && DIRS[anim.dir][1] === 0;
  const sq = Math.max(-0.35, Math.min(0.35, squash * 0.04));
  let sxv = 1 + sq, syv = 1 - sq;
  if (stretch) { if (horiz) { sxv += stretch; syv -= stretch * 0.5; } else { syv += stretch; sxv -= stretch * 0.5; } }
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y + (sink > 0 ? sink * tile * 0.2 : 0));
  // shadow
  ctx.fillStyle = '#0a304a44'; ctx.beginPath(); ctx.ellipse(0, R * 0.95, R * sxv, R * 0.3, 0, 0, Math.PI * 2); ctx.fill();
  ctx.scale(sxv, syv);
  // body
  const g = ctx.createRadialGradient(-R * 0.3, -R * 0.4, R * 0.1, 0, 0, R * 1.1);
  g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#a9e3f7');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
  // frost spikes
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(1, R * 0.12); ctx.lineCap = 'round';
  ctx.beginPath();
  for (let k = 0; k < 3; k++) { const a = -Math.PI / 2 + (k - 1) * 0.5; ctx.moveTo(Math.cos(a) * R * 0.85, Math.sin(a) * R * 0.85); ctx.lineTo(Math.cos(a) * R * 1.3, Math.sin(a) * R * 1.3); }
  ctx.stroke();
  // face looks in travel direction
  const lx = anim.active ? DIRS[anim.dir][0] * R * 0.2 : 0, ly = anim.active ? DIRS[anim.dir][1] * R * 0.2 : 0;
  ctx.fillStyle = '#0b2236';
  const blink = (clock % 3.2) < 0.1 ? 0.2 : 1;
  ctx.beginPath(); ctx.ellipse(-R * 0.3 + lx, -R * 0.05 + ly, R * 0.11, R * 0.15 * blink, 0, 0, Math.PI * 2);
  ctx.ellipse(R * 0.3 + lx, -R * 0.05 + ly, R * 0.11, R * 0.15 * blink, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ff9fb688'; ctx.beginPath(); ctx.arc(-R * 0.5, R * 0.25, R * 0.12, 0, Math.PI * 2); ctx.arc(R * 0.5, R * 0.25, R * 0.12, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

// ---------- input ----------
const KEYDIR = { ArrowUp: 0, KeyW: 0, ArrowRight: 1, KeyD: 1, ArrowDown: 2, KeyS: 2, ArrowLeft: 3, KeyA: 3 };
window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const d = KEYDIR[e.code];
  if (d !== undefined) { e.preventDefault(); if (mode === 'play') tryMove(d); return; }
  switch (e.code) {
    case 'KeyP': case 'Escape': if (mode === 'play' || mode === 'paused') { e.preventDefault(); togglePause(); } break;
    case 'KeyZ': case 'Backspace': undo(); break;
    case 'KeyR': resetFloe(); break;
    case 'KeyN': skip(); break;
    case 'KeyM': toggleMute(); break;
    case 'Enter': case 'Space':
      if (mode === 'title' || mode === 'over') { e.preventDefault(); startRun(); }
      break;
  }
});
let tx0 = 0, ty0 = 0, tId = -1;
cv.addEventListener('pointerdown', (e) => { unlock(); tId = e.pointerId; tx0 = e.clientX; ty0 = e.clientY; });
cv.addEventListener('pointerup', (e) => {
  if (e.pointerId !== tId) return; tId = -1;
  const dx = e.clientX - tx0, dy = e.clientY - ty0, m = Math.max(Math.abs(dx), Math.abs(dy));
  if (m < 18) return;
  tryMove(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0));
});
cv.addEventListener('pointercancel', () => { tId = -1; });
document.querySelectorAll('.dpad button').forEach((b) => {
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); unlock(); tryMove(+b.dataset.dir); });
  b.addEventListener('click', (e) => { if (e.detail === 0) tryMove(+b.dataset.dir); }); // keyboard activation
});
document.querySelector('[data-act="undo"]').addEventListener('click', undo);
document.querySelector('[data-act="skip"]').addEventListener('click', skip);
$('playBtn').addEventListener('click', startRun);
$('againBtn').addEventListener('click', startRun);
$('resumeBtn').addEventListener('click', togglePause);
$('restartBtn').addEventListener('click', startRun);
$('pauseBtn').addEventListener('click', () => { if (mode === 'play' || mode === 'paused') togglePause(); });
function toggleMute() {
  setMuted(!isMuted()); syncMute(); if (!isMuted()) { unlock(); sfx.click(); }
}
function syncMute() {
  const m = isMuted(); $('muteBtn').textContent = m ? '🔇' : '🔊'; $('muteBtn').setAttribute('aria-label', m ? 'Unmute sound' : 'Mute sound');
}
$('muteBtn').addEventListener('click', toggleMute);
document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'play') setMode('paused'); });
window.addEventListener('resize', resize);

// ---------- boot ----------
$('bestTitle').textContent = best;
syncMute();
// a demo floe behind the title screen
runSeed = 7; lv = generate(2, mulberry32(levelSeed(runSeed, 2))); px = lv.start.x; py = lv.start.y;
resize(); updateHud(); updateTimeHud();
setMode('title');
$('playBtn').focus();
requestAnimationFrame(frame);
