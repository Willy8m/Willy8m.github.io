import * as L from './logic.js';

const $ = id => document.getElementById(id);
const cv = $('game'), ctx = cv.getContext('2d');
const ui = {
  hud: $('hud'), score: $('score'), hudBest: $('hudBest'), chain: $('chain'), speedBar: $('speedBar'),
  title: $('title'), paused: $('paused'), over: $('over'), titleBest: $('titleBest'),
  rDist: $('rDist'), rLetters: $('rLetters'), rChain: $('rChain'), rScore: $('rScore'), rBest: $('rBest'), overWhy: $('overWhy'),
  muteBtn: $('muteBtn'),
};
const BEST_KEY = 'letterwing.best', MUTE_KEY = 'letterwing.mute';
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, String(v)); } catch { /* private mode */ } },
};
let best = +store.get(BEST_KEY, 0) || 0;

// ---------- palette (light / dark) ----------
const mq = matchMedia('(prefers-color-scheme: light)');
let P;
function pickPalette() {
  P = mq.matches ? {
    sky0: '#f6b48f', sky1: '#fbe3c8', sky2: '#ffd9a8', sun: '#fff4d6', far: '#e7a99a', mid: '#c98a8e',
    bld: ['#6f5a7e', '#7d6488', '#5d4f73', '#8a6a7f'], roof: '#3f3354', win: 'rgba(255,240,190,.55)', winOff: 'rgba(40,30,60,.18)',
    canal: '#5c8aa6', canalHi: '#9cc4d6', smoke: '232,226,236', plane: '#fffaf0', planeShade: '#d4cab8', trail: 'rgba(80,60,90,.35)',
    letter: '#fff7ea', seal: '#d9622b', crow: '#2b2433', text: '#2a2440', star: null,
  } : {
    sky0: '#121331', sky1: '#2b2457', sky2: '#6b3f6e', sun: '#ffd9a0', far: '#2a2550', mid: '#241f45',
    bld: ['#1c1a38', '#221f42', '#18172f', '#262247'], roof: '#0f0e22', win: 'rgba(255,196,110,.85)', winOff: 'rgba(255,255,255,.04)',
    canal: '#1d2c52', canalHi: '#3c5a8a', smoke: '200,196,220', plane: '#f4efe4', planeShade: '#b9b0a0', trail: 'rgba(244,239,228,.3)',
    letter: '#f4efe4', seal: '#ff7a59', crow: '#07060f', text: '#f4efe4', star: 'rgba(255,255,255,.7)',
  };
}
pickPalette();
function finishPalette() { P.smokeCol = `rgb(${P.smoke})`; }
finishPalette();

// ---------- canvas sizing ----------
let W = 0, H = 0, DPR = 1, S = 10, viewW = 60, skyGrad = null;
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = innerWidth; H = innerHeight;
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  S = Math.min(H / 104, W / 60);
  viewW = W / S;
  skyGrad = ctx.createLinearGradient(0, 0, 0, H);
  skyGrad.addColorStop(0, P.sky0); skyGrad.addColorStop(0.62, P.sky1); skyGrad.addColorStop(1, P.sky2);
}
addEventListener('resize', resize);
mq.addEventListener?.('change', () => { pickPalette(); finishPalette(); resize(); });
resize();

// ---------- audio ----------
let actx = null, master = null, windGain = null, windFilt = null, noiseBuf = null;
let muted = store.get(MUTE_KEY, '0') === '1';
function syncMute() {
  ui.muteBtn.textContent = muted ? '🔇' : '🔊';
  ui.muteBtn.setAttribute('aria-pressed', String(muted));
  ui.muteBtn.setAttribute('aria-label', muted ? 'Unmute sound' : 'Mute sound');
  if (master) master.gain.setTargetAtTime(muted ? 0 : 0.8, actx.currentTime, 0.03);
}
function initAudio() {
  if (actx) { if (actx.state === 'suspended') actx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  actx = new AC();
  master = actx.createGain(); master.gain.value = muted ? 0 : 0.8; master.connect(actx.destination);
  noiseBuf = actx.createBuffer(1, actx.sampleRate * 2, actx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = actx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  windFilt = actx.createBiquadFilter(); windFilt.type = 'bandpass'; windFilt.frequency.value = 500; windFilt.Q.value = 0.8;
  windGain = actx.createGain(); windGain.gain.value = 0;
  src.connect(windFilt).connect(windGain).connect(master); src.start();
}
function tone(freq, dur, type = 'sine', vol = 0.25, slide = 0, delay = 0) {
  if (!actx || muted || state === 'title') return;
  const t = actx.currentTime + delay;
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, freq, vol = 0.3, q = 1) {
  if (!actx || muted || state === 'title') return;
  const t = actx.currentTime;
  const s = actx.createBufferSource(); s.buffer = noiseBuf;
  const f = actx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  const g = actx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(master); s.start(t, Math.random()); s.stop(t + dur + 0.02);
}
const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19];
const sfx = {
  letter(chain) { const n = PENTA[Math.min(chain - 1, PENTA.length - 1)]; const f = 660 * Math.pow(2, n / 12); tone(f, 0.22, 'triangle', 0.22); tone(f * 2, 0.12, 'sine', 0.08, 0, 0.04); },
  draft() { noise(0.6, 900, 0.12, 0.6); tone(220, 0.5, 'sine', 0.05, 220); },
  stall() { tone(180, 0.12, 'square', 0.08); tone(150, 0.14, 'square', 0.08, 0, 0.14); },
  crash() { noise(0.5, 1800, 0.35, 0.5); tone(160, 0.4, 'sawtooth', 0.15, -110); },
  flap() { noise(0.08, 2400, 0.06, 2); },
  start() { tone(523, 0.12, 'triangle', 0.18); tone(784, 0.18, 'triangle', 0.18, 0, 0.1); },
};
ui.muteBtn.addEventListener('click', () => { initAudio(); muted = !muted; store.set(MUTE_KEY, muted ? 1 : 0); syncMute(); cv.focus(); });
syncMute();

// ---------- pools ----------
const MAXP = 260;
const parts = Array.from({ length: MAXP }, () => ({ on: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 1, kind: 0, rot: 0, vr: 0, color: '' }));
let pHead = 0;
function emit(x, y, vx, vy, life, size, kind, color) {
  const p = parts[pHead]; pHead = (pHead + 1) % MAXP;
  p.on = true; p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.life = life; p.max = life; p.size = size; p.kind = kind;
  p.rot = Math.random() * 6.28; p.vr = (Math.random() - 0.5) * 8; p.color = color;
}
const POPS = 8;
const pops = Array.from({ length: POPS }, () => ({ on: false, x: 0, y: 0, life: 0, text: '' }));
let popHead = 0;
function popup(x, y, text) { const p = pops[popHead]; popHead = (popHead + 1) % POPS; p.on = true; p.x = x; p.y = y; p.life = 1; p.text = text; }
const TRAIL = 40;
const trailX = new Float32Array(TRAIL), trailY = new Float32Array(TRAIL);
let trailHead = 0, trailN = 0;

// ---------- game state ----------
let state = 'title'; // title | play | paused | over
let world, plane, score, simT = 0, holding = false, shake = 0, deadT = 0, pruneT = 0, smokeT = 0, crowHit = false, flash = 0;
const out = { letters: 0 };
let seed = (Date.now() & 0xffff) | 1;

function newGame() {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  world = L.createWorld(seed);
  plane = L.createPlane();
  score = L.createScore();
  simT = 0; shake = 0; deadT = 0; pruneT = 0; trailN = 0; crowHit = false; flash = 0;
  for (const p of parts) p.on = false;
  for (const p of pops) p.on = false;
  L.extend(world, plane.x + viewW + 40);
}
newGame();

function show(el, on) { el.hidden = !on; }
function setState(s) {
  state = s;
  show(ui.title, s === 'title'); show(ui.paused, s === 'paused'); show(ui.over, s === 'over');
  show(ui.hud, s === 'play' || s === 'paused');
  if (s !== 'play') holding = false;
  if (windGain) windGain.gain.setTargetAtTime(s === 'play' ? windGain.gain.value : 0, actx.currentTime, 0.1);
  if (s === 'title') ui.titleBest.textContent = best ? `Best flight: ${best}` : '';
  if (s === 'play') cv.focus();
  if (s === 'paused') $('resumeBtn').focus();
  if (s === 'over') $('againBtn').focus();
}
function start() { initAudio(); newGame(); setState('play'); sfx.start(); ui.hudBest.textContent = best; }
function pause() { if (state === 'play') setState('paused'); }
function resume() { if (state === 'paused') { setState('play'); last = performance.now(); } }
function gameOver() {
  const total = L.total(score);
  const isBest = total > best;
  if (isBest) { best = total; store.set(BEST_KEY, best); }
  ui.overWhy.textContent = crowHit ? 'A crow snatched your plane.' : plane.y < 5 ? 'Splash! Into the canal.' : 'Crumpled on a rooftop.';
  ui.rDist.textContent = score.dist + ' m';
  ui.rLetters.textContent = score.letters;
  ui.rChain.textContent = '×' + score.best;
  ui.rScore.textContent = total;
  ui.rBest.textContent = isBest ? '★ New best flight!' : `Best: ${best}`;
  setState('over');
}

// ---------- input ----------
const HOLD_KEYS = new Set(['Space', 'ArrowUp', 'KeyW', 'Enter']);
addEventListener('keydown', e => {
  if (e.target instanceof HTMLButtonElement && (e.code === 'Space' || e.code === 'Enter')) return;
  if (HOLD_KEYS.has(e.code)) {
    e.preventDefault();
    if (state === 'title' || (state === 'over' && deadT > 0.6)) { if (!e.repeat) start(); return; }
    if (state === 'play') { if (!holding) sfx.flap(); holding = true; }
  } else if (e.code === 'KeyP' || e.code === 'Escape') {
    if (state === 'play') pause(); else if (state === 'paused') resume();
  } else if (e.code === 'KeyR') {
    if (state !== 'title') start();
  } else if (e.code === 'KeyM') ui.muteBtn.click();
});
addEventListener('keyup', e => { if (HOLD_KEYS.has(e.code)) holding = false; });
cv.addEventListener('pointerdown', e => {
  e.preventDefault(); initAudio();
  if (state === 'play') { holding = true; sfx.flap(); cv.setPointerCapture?.(e.pointerId); }
});
const release = () => { holding = false; };
cv.addEventListener('pointerup', release);
cv.addEventListener('pointercancel', release);
addEventListener('blur', () => { holding = false; pause(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
$('playBtn').addEventListener('click', start);
$('againBtn').addEventListener('click', start);
$('restartBtn').addEventListener('click', start);
$('resumeBtn').addEventListener('click', resume);
$('pauseBtn').addEventListener('click', pause);
$('menuBtn').addEventListener('click', () => { newGame(); setState('title'); });
$('overMenuBtn').addEventListener('click', () => { newGame(); setState('title'); });

// ---------- simulation ----------
const STEP = 1 / 120;
let acc = 0;
function simulate(dt) {
  acc += dt;
  while (acc >= STEP) {
    acc -= STEP;
    simT += STEP;
    if (plane.alive) {
      const ev = L.stepPlane(plane, world, holding, STEP, simT, out);
      if (ev & L.EV_LETTER) {
        for (let i = 0; i < out.letters; i++) {
          const pts = L.addLetter(score);
          sfx.letter(score.chain);
          popup(plane.x, plane.y + 4, score.chain > 1 ? `+${pts} ×${Math.min(score.chain, 8)}` : `+${pts}`);
          for (let k = 0; k < 14; k++) {
            const a = Math.random() * 6.283, sp = 6 + Math.random() * 14;
            emit(plane.x, plane.y, Math.cos(a) * sp, Math.sin(a) * sp, 0.5 + Math.random() * 0.4, 0.6 + Math.random() * 0.6, 1, k % 3 ? P.seal : P.letter);
          }
        }
      }
      if (ev & L.EV_DRAFT) sfx.draft();
      if (ev & L.EV_STALL) { sfx.stall(); popup(plane.x, plane.y + 5, 'stall!'); }
      if (ev & L.EV_CRASH) {
        crowHit = !!(ev & L.EV_CROW);
        sfx.crash(); shake = 1; flash = 1; deadT = 0;
        for (let k = 0; k < 30; k++) {
          const a = Math.random() * 6.283, sp = 4 + Math.random() * 18;
          emit(plane.x, plane.y, Math.cos(a) * sp + 8, Math.sin(a) * sp + 6, 0.8 + Math.random() * 0.8, 0.8 + Math.random(), 2, k % 2 ? P.plane : P.planeShade);
        }
        if (crowHit) for (let k = 0; k < 10; k++) emit(plane.x, plane.y, (Math.random() - 0.5) * 14, Math.random() * 10, 1.2, 0.9, 3, P.crow);
      }
      L.tickScore(score, STEP, plane.x);
    } else {
      deadT += STEP;
    }
  }
  if (!plane.alive && deadT > 0.9 && state === 'play') gameOver();

  L.extend(world, plane.x + viewW + 40);
  pruneT += dt;
  if (pruneT > 2) { pruneT = 0; L.prune(world, plane.x - viewW); }
  // trail
  if (plane.alive) {
    trailX[trailHead] = plane.x; trailY[trailHead] = plane.y;
    trailHead = (trailHead + 1) % TRAIL; if (trailN < TRAIL) trailN++;
  }
  // smoke from visible chimneys
  smokeT += dt;
  if (smokeT > 0.05) {
    smokeT = 0;
    const camX = plane.x - viewW * 0.24;
    for (const b of world.buildings) {
      if (b.x0 > camX + viewW + 10) break;
      if (!b.cw || b.x1 < camX - 10) continue;
      emit(b.cx + (Math.random() - 0.5) * 1.5, b.h + 4, (Math.random() - 0.5) * 2, b.lift * 0.55 + Math.random() * 4, (b.top - b.h) / (b.lift * 0.55), 1.4 + Math.random(), 0, '');
    }
  }
  for (const p of parts) {
    if (!p.on) continue;
    p.life -= dt;
    if (p.life <= 0) { p.on = false; continue; }
    p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
    if (p.kind === 0) { p.size += dt * 2.2; p.vx += 3 * dt; }
    else { p.vy -= 22 * dt; p.vx *= 1 - dt; }
  }
  for (const p of pops) if (p.on) { p.life -= dt * 0.9; p.y += dt * 6; if (p.life <= 0) p.on = false; }
  shake = Math.max(0, shake - dt * 2.5);
  flash = Math.max(0, flash - dt * 3);

  // wind sound follows airspeed
  if (windGain && state === 'play') {
    const v = plane.alive ? plane.speed / L.PHYS.maxSpeed : 0;
    windGain.gain.setTargetAtTime(0.02 + v * 0.18 + (plane.inDraft ? 0.08 : 0), actx.currentTime, 0.1);
    windFilt.frequency.setTargetAtTime(300 + v * 1400, actx.currentTime, 0.1);
  }
}

// ---------- rendering ----------
let camX = 0, groundY = 0;
const sx = x => (x - camX) * S;
const sy = y => groundY - y * S;
function hash(n) { n = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b); n ^= n >>> 13; n = Math.imul(n, 0xc2b2ae35); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; }

function drawSkyline(par, color, base, amp, wUnit, seedOff) {
  ctx.fillStyle = color;
  const off = camX * par;
  const first = Math.floor(off / wUnit) - 1, n = Math.ceil(viewW / wUnit) + 3;
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let i = first; i < first + n; i++) {
    const h = base + hash(i * 7 + seedOff) * amp;
    const x0 = (i * wUnit - off) * S, x1 = x0 + wUnit * S;
    ctx.lineTo(x0, groundY - h * S); ctx.lineTo(x1, groundY - h * S);
  }
  ctx.lineTo(W, H);
  ctx.closePath(); ctx.fill();
}

function drawBuilding(b) {
  const x0 = sx(b.x0), x1 = sx(b.x1), top = sy(b.h), id = Math.round(b.x0 * 10);
  ctx.fillStyle = P.bld[id & 3];
  ctx.fillRect(x0, top, x1 - x0 + 0.5, H - top);
  ctx.fillStyle = P.roof;
  ctx.fillRect(x0 - S * 0.4, top - S * 0.9, x1 - x0 + S * 0.8, S * 0.9);
  // windows
  const cols = Math.max(1, Math.floor((b.x1 - b.x0 - 2) / 3)), rows = Math.floor((b.h - 4) / 4);
  const ww = S * 1.2, wh = S * 1.7, gap = ((b.x1 - b.x0) * S - cols * ww) / (cols + 1);
  for (let r = 0; r < rows; r++) {
    const y = top + S * 2.5 + r * 4 * S;
    if (y > H) break;
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = hash(id + r * 31 + c * 7) < 0.42 ? P.win : P.winOff;
      ctx.fillRect(x0 + gap + c * (ww + gap), y, ww, wh);
    }
  }
  if (b.cw) {
    ctx.fillStyle = P.roof;
    ctx.fillRect(sx(b.cx - b.cw / 2), sy(b.h + 4), b.cw * S, 4 * S);
    ctx.fillRect(sx(b.cx - b.cw / 2 - 0.3), sy(b.h + 4.4), (b.cw + 0.6) * S, 0.8 * S);
  }
}

function drawLetter(l) {
  const bob = Math.sin(simT * 3 + l.x) * 0.6;
  const x = sx(l.x), y = sy(l.y + bob), w = 3.4 * S, h = 2.3 * S;
  ctx.save(); ctx.translate(x, y); ctx.rotate(Math.sin(simT * 2 + l.x) * 0.15);
  ctx.fillStyle = P.letter; ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.strokeStyle = P.seal; ctx.lineWidth = Math.max(1, S * 0.22);
  ctx.beginPath(); ctx.moveTo(-w / 2, -h / 2); ctx.lineTo(0, h * 0.12); ctx.lineTo(w / 2, -h / 2); ctx.stroke();
  ctx.fillStyle = P.seal; ctx.beginPath(); ctx.arc(0, h * 0.12, S * 0.45, 0, 6.283); ctx.fill();
  ctx.restore();
}

function drawCrow(c) {
  const x = sx(c.x), y = sy(L.crowY(c, simT)), flap = Math.sin(simT * 14 + c.phase) * 1.2;
  ctx.fillStyle = P.crow; ctx.strokeStyle = P.crow; ctx.lineWidth = Math.max(1.5, S * 0.45); ctx.lineCap = 'round';
  ctx.beginPath(); ctx.ellipse(x, y, S * 1.5, S * 0.8, -0.1, 0, 6.283); ctx.fill();
  ctx.beginPath(); ctx.arc(x - S * 1.4, y - S * 0.4, S * 0.65, 0, 6.283); ctx.fill();
  ctx.beginPath(); ctx.moveTo(x - S * 2, y - S * 0.4); ctx.lineTo(x - S * 2.8, y - S * 0.2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x - S * 0.6, y); ctx.quadraticCurveTo(x, y - S * (1.5 + flap), x + S * 1.4, y - S * flap * 1.6); ctx.stroke();
  ctx.fillStyle = '#ffcf6b'; ctx.beginPath(); ctx.arc(x - S * 1.6, y - S * 0.55, S * 0.15, 0, 6.283); ctx.fill();
}

function drawPlane() {
  const x = sx(plane.x), y = sy(plane.y);
  ctx.save(); ctx.translate(x, y);
  ctx.rotate(-plane.pitch + (plane.stalled ? Math.sin(simT * 30) * 0.08 : 0));
  const squash = 1 + Math.min(0.25, Math.abs(plane.vy) * 0.006);
  ctx.scale(squash, 1 / squash);
  const s = S * 1.25;
  ctx.fillStyle = P.planeShade;
  ctx.beginPath(); ctx.moveTo(2.2 * s, 0); ctx.lineTo(-1.8 * s, 0.9 * s); ctx.lineTo(-1.1 * s, 0.1 * s); ctx.closePath(); ctx.fill();
  ctx.fillStyle = P.plane;
  ctx.beginPath(); ctx.moveTo(2.2 * s, 0); ctx.lineTo(-1.8 * s, -1.1 * s); ctx.lineTo(-1.1 * s, 0.1 * s); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = P.planeShade; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(2.2 * s, 0); ctx.lineTo(-1.4 * s, -0.25 * s); ctx.stroke();
  ctx.restore();
}

function render() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  camX = plane.x - viewW * 0.24;
  groundY = H;
  let shx = 0, shy = 0;
  if (shake > 0) { const m = shake * shake * S * 1.6; shx = (Math.random() - 0.5) * m; shy = (Math.random() - 0.5) * m; }
  ctx.fillStyle = skyGrad; ctx.fillRect(0, 0, W, H);
  // sun / moon
  ctx.fillStyle = P.sun; ctx.globalAlpha = 0.9;
  ctx.beginPath(); ctx.arc(W * 0.78, sy(70), S * 6, 0, 6.283); ctx.fill(); ctx.globalAlpha = 1;
  if (P.star) {
    ctx.fillStyle = P.star;
    for (let i = 0; i < 40; i++) {
      const px = ((hash(i) * W * 1.5 - camX * 0.05 * S) % W + W) % W, py = hash(i + 99) * H * 0.55;
      ctx.fillRect(px, py, 1.5, 1.5);
    }
  }
  ctx.save(); ctx.translate(shx, shy);
  drawSkyline(0.15, P.far, 18, 26, 7, 1);
  drawSkyline(0.4, P.mid, 10, 22, 5, 2);
  // canal
  ctx.fillStyle = P.canal; ctx.fillRect(0, sy(L.WORLD.canal), W, H);
  ctx.strokeStyle = P.canalHi; ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let i = 0; i < 12; i++) { const wx = ((i * 9 - camX * 0.9) % viewW + viewW) % viewW; ctx.moveTo(wx * S, sy(1.6) + (i % 3) * S * 0.6); ctx.lineTo((wx + 2.5) * S, sy(1.6) + (i % 3) * S * 0.6); }
  ctx.stroke();
  // smoke (behind buildings' fronts would hide it — draw first)
  ctx.fillStyle = P.smokeCol;
  for (const p of parts) {
    if (!p.on || p.kind !== 0) continue;
    ctx.globalAlpha = Math.min(1, p.life / p.max * 1.6) * 0.32;
    ctx.beginPath(); ctx.arc(sx(p.x), sy(p.y), p.size * S, 0, 6.283); ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const b of world.buildings) {
    if (b.x1 < camX - 2) continue;
    if (b.x0 > camX + viewW + 2) break;
    drawBuilding(b);
  }
  for (const l of world.letters) { if (l.taken || l.x < camX - 3) continue; if (l.x > camX + viewW + 3) break; drawLetter(l); }
  for (const c of world.crows) { if (c.x < camX - 4) continue; if (c.x > camX + viewW + 4) break; drawCrow(c); }
  // trail
  if (trailN > 2) {
    ctx.strokeStyle = P.trail; ctx.lineWidth = Math.max(1, S * 0.25); ctx.setLineDash([S * 0.8, S * 0.8]);
    ctx.beginPath();
    for (let i = 0; i < trailN; i++) {
      const k = (trailHead - trailN + i + TRAIL) % TRAIL;
      if (i === 0) ctx.moveTo(sx(trailX[k]), sy(trailY[k])); else ctx.lineTo(sx(trailX[k]), sy(trailY[k]));
    }
    ctx.stroke(); ctx.setLineDash([]);
  }
  if (plane.alive) drawPlane();
  for (const p of parts) {
    if (!p.on || p.kind === 0) continue;
    ctx.globalAlpha = Math.min(1, p.life / p.max * 2);
    ctx.fillStyle = p.color;
    ctx.save(); ctx.translate(sx(p.x), sy(p.y)); ctx.rotate(p.rot);
    const z = p.size * S;
    if (p.kind === 2) { ctx.beginPath(); ctx.moveTo(-z, -z * 0.6); ctx.lineTo(z, -z * 0.2); ctx.lineTo(-z * 0.2, z * 0.7); ctx.closePath(); ctx.fill(); }
    else ctx.fillRect(-z / 2, -z / 2, z, z * (p.kind === 3 ? 0.4 : 1));
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  ctx.font = `700 ${Math.max(14, S * 2.6)}px system-ui, sans-serif`; ctx.textAlign = 'center';
  for (const p of pops) {
    if (!p.on) continue;
    ctx.globalAlpha = Math.min(1, p.life * 2);
    ctx.fillStyle = p.text === 'stall!' ? '#ff5d6c' : P.seal;
    ctx.fillText(p.text, sx(p.x), sy(p.y));
  }
  ctx.globalAlpha = 1;
  ctx.restore();
  // ceiling chill
  if (plane.alive && plane.y > L.WORLD.ceiling - 14) {
    ctx.globalAlpha = Math.min(1, (plane.y - L.WORLD.ceiling + 14) / 10) * 0.25;
    ctx.fillStyle = '#a0c8ff'; ctx.fillRect(0, 0, W, H * 0.12); ctx.globalAlpha = 1;
  }
  if (flash > 0) { ctx.globalAlpha = flash * 0.35; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
}

let lastScore = -1, lastChain = -1, lastSpd = -1;
function updateHud() {
  const t = L.total(score);
  if (t !== lastScore) { lastScore = t; ui.score.textContent = t; if (t > best) ui.hudBest.textContent = t; }
  const ch = score.chainTimer > 0 && score.chain > 1 ? Math.min(score.chain, 8) : 0;
  if (ch !== lastChain) { lastChain = ch; ui.chain.textContent = ch ? `×${ch}` : ''; }
  const sp = Math.round(plane.speed / L.PHYS.maxSpeed * 100);
  if (sp !== lastSpd) {
    lastSpd = sp; ui.speedBar.style.width = sp + '%';
    ui.speedBar.classList.toggle('low', plane.speed < L.PHYS.stall + 3 || plane.stalled);
  }
}

// ---------- title-screen attract mode: an autopilot glides along ----------
function autopilot() {
  let ahead = 0;
  for (let k = 0; k < 30; k += 2) ahead = Math.max(ahead, L.roofAt(world, plane.x + k));
  return plane.speed > 14 && (plane.y < ahead + 10 || (plane.inDraft && plane.y < 64));
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (state === 'play') { simulate(dt); updateHud(); }
  else if (state === 'title') {
    holding = autopilot();
    simulate(dt);
    if (!plane.alive && deadT > 0.8) newGame();
  } else if (state === 'over') { simulate(dt); }
  render();
  requestAnimationFrame(frame);
}
setState('title');
requestAnimationFrame(frame);
