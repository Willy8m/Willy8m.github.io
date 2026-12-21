import {
  createState, step, switchRing, toXY, multiplierFor,
  RING_RADII, RING_COUNT, KIND_LAMP, KIND_SHADE, KIND_FLARE,
  EV_LAMP, EV_HIT, EV_FLARE, EV_SWITCH, EV_LEVEL, EV_OVER, EV_COMBO_LOST,
} from './logic.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');
const ui = {
  score: $('score'), best: $('best'), mult: $('mult'), lives: $('lives'),
  title: $('title'), paused: $('paused'), over: $('over'),
  titleBest: $('titleBest'), finalScore: $('finalScore'), newBest: $('newBest'), overStats: $('overStats'),
  muteBtn: $('muteBtn'), pauseBtn: $('pauseBtn'),
};

const BEST_KEY = 'ringlight-run.best';
const MUTE_KEY = 'ringlight-run.muted';
let best = Number(localStorage.getItem(BEST_KEY)) || 0;
let muted = localStorage.getItem(MUTE_KEY) === '1';

// ---------- Audio ----------
let actx = null;
function audio() {
  if (!actx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    actx = new AC();
  }
  if (actx.state === 'suspended') actx.resume();
  return actx;
}
function tone(freq, dur, type = 'sine', vol = 0.15, slideTo = 0, delay = 0) {
  if (muted) return;
  const a = audio(); if (!a) return;
  const t = a.currentTime + delay;
  const o = a.createOscillator(); const g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol = 0.2) {
  if (muted) return;
  const a = audio(); if (!a) return;
  const len = Math.floor(a.sampleRate * dur);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = a.createBufferSource(); src.buffer = buf;
  const f = a.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
  const g = a.createGain(); g.gain.value = vol;
  src.connect(f).connect(g).connect(a.destination); src.start();
}
const SCALE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.7, 1318.5];
const sfx = {
  lamp(combo) { const f = SCALE[Math.min(combo - 1, SCALE.length - 1)]; tone(f, 0.18, 'triangle', 0.16); tone(f * 1.5, 0.12, 'sine', 0.06, 0, 0.04); },
  hop(dir) { tone(dir > 0 ? 300 : 380, 0.07, 'sine', 0.07, dir > 0 ? 420 : 260); },
  hit() { noise(0.35, 0.35); tone(160, 0.3, 'sawtooth', 0.12, 60); },
  flare() { tone(400, 0.5, 'sine', 0.14, 1600); noise(0.4, 0.12); },
  level() { tone(660, 0.12, 'triangle', 0.1); tone(990, 0.2, 'triangle', 0.1, 0, 0.1); },
  over() { tone(440, 0.25, 'triangle', 0.13, 330); tone(330, 0.3, 'triangle', 0.13, 220, 0.22); tone(220, 0.6, 'triangle', 0.13, 110, 0.48); },
  lost() { tone(300, 0.15, 'sine', 0.05, 200); },
};

// ---------- Canvas sizing ----------
let W = 0, H = 0, DPR = 1, CX = 0, CY = 0, R = 100;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const top = 64, bottom = coarse ? 84 : 16;
  CX = W / 2; CY = top + (H - top - bottom) / 2;
  R = Math.max(80, Math.min(W - 24, H - top - bottom) / 2);
  buildBackdrop();
}
let backdrop = null;
function buildBackdrop() {
  backdrop = document.createElement('canvas');
  backdrop.width = canvas.width; backdrop.height = canvas.height;
  const b = backdrop.getContext('2d');
  b.scale(DPR, DPR);
  const g = b.createRadialGradient(CX, CY, R * 0.1, CX, CY, Math.max(W, H) * 0.75);
  g.addColorStop(0, '#2c2257'); g.addColorStop(0.55, '#171233'); g.addColorStop(1, '#0b0918');
  b.fillStyle = g; b.fillRect(0, 0, W, H);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 140; i++) {
    b.globalAlpha = 0.2 + rnd() * 0.6;
    b.fillStyle = rnd() < 0.2 ? '#ffd9a0' : '#cfc6ff';
    const s = rnd() * 1.6 + 0.3;
    b.fillRect(rnd() * W, rnd() * H, s, s);
  }
  b.globalAlpha = 1;
}
window.addEventListener('resize', resize);
resize();

// ---------- Particles (pooled) ----------
const MAX_P = 260;
const parts = new Array(MAX_P);
for (let i = 0; i < MAX_P; i++) parts[i] = { on: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 2, color: '#fff' };
let pIdx = 0;
function emit(x, y, n, color, speed, size, life) {
  for (let i = 0; i < n; i++) {
    const p = parts[pIdx]; pIdx = (pIdx + 1) % MAX_P;
    const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.7);
    p.on = true; p.x = x; p.y = y; p.vx = Math.cos(a) * s; p.vy = Math.sin(a) * s;
    p.life = p.max = life * (0.6 + Math.random() * 0.4); p.size = size * (0.5 + Math.random() * 0.8); p.color = color;
  }
}
// Floating score popups (pooled)
const MAX_POP = 12;
const pops = new Array(MAX_POP);
for (let i = 0; i < MAX_POP; i++) pops[i] = { on: false, x: 0, y: 0, life: 0, text: '', color: '#fff' };
let popIdx = 0;
function popText(x, y, text, color) {
  const p = pops[popIdx]; popIdx = (popIdx + 1) % MAX_POP;
  p.on = true; p.x = x; p.y = y; p.life = 0.9; p.text = text; p.color = color;
}

// ---------- Game state ----------
let state = createState(1);
let mode = 'title'; // title | play | paused | over
let shake = 0, flash = 0, flashColor = '#fff', squash = 0, ringPulse = 0;
const tmp = { x: 0, y: 0 };
const trail = new Float32Array(24); // 12 xy points
let trailHead = 0, trailTimer = 0;

function newGame() {
  state = createState((Math.random() * 2 ** 31) | 0);
  for (let i = 0; i < MAX_P; i++) parts[i].on = false;
  for (let i = 0; i < MAX_POP; i++) pops[i].on = false;
  shake = flash = squash = 0;
  const p = state.player; toXY(p.ringPos, p.angle, tmp);
  for (let i = 0; i < 12; i++) { trail[i * 2] = tmp.x; trail[i * 2 + 1] = tmp.y; }
  setMode('play');
  updateHud(true);
}

function setMode(m) {
  mode = m;
  ui.title.classList.toggle('show', m === 'title');
  ui.paused.classList.toggle('show', m === 'paused');
  ui.over.classList.toggle('show', m === 'over');
  ui.pauseBtn.textContent = m === 'paused' ? '▶' : '❚❚';
  const focusMap = { title: 'startBtn', paused: 'resumeBtn', over: 'againBtn' };
  if (focusMap[m]) setTimeout(() => $(focusMap[m]).focus(), 30);
  else if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
}

let lastScore = -1, lastMult = -1, lastLives = -1;
function updateHud(force) {
  if (force || state.score !== lastScore) { ui.score.textContent = state.score; lastScore = state.score; }
  const m = multiplierFor(state.combo);
  if (force || m !== lastMult) {
    ui.mult.textContent = 'x' + m;
    if (m > lastMult && !force) { ui.mult.classList.add('pop'); setTimeout(() => ui.mult.classList.remove('pop'), 140); }
    lastMult = m;
  }
  if (force || state.lives !== lastLives) {
    ui.lives.textContent = '●'.repeat(Math.max(0, state.lives)) + '○'.repeat(Math.max(0, 3 - state.lives));
    ui.lives.setAttribute('aria-label', state.lives + ' lives');
    lastLives = state.lives;
  }
  ui.best.textContent = Math.max(best, state.score);
}

function endGame() {
  const isBest = state.score > best;
  if (isBest) { best = state.score; localStorage.setItem(BEST_KEY, String(best)); }
  ui.finalScore.textContent = state.score;
  ui.newBest.hidden = !isBest;
  ui.overStats.textContent = `${state.lampsLit} lamps lit · best combo ${state.bestCombo} · reached night ${state.level + 1}`;
  ui.titleBest.textContent = best;
  setTimeout(() => { if (mode === 'play') setMode('over'); }, 700);
}

function handleEvents() {
  for (let i = 0; i < state.eventCount; i++) {
    const e = state.events[i];
    toXY(e.ring, e.angle, tmp);
    const x = CX + tmp.x * R, y = CY + tmp.y * R;
    switch (e.type) {
      case EV_LAMP:
        sfx.lamp(state.combo);
        emit(x, y, 18, '#ffc565', 160, 3, 0.6);
        emit(x, y, 6, '#fff3c4', 80, 2, 0.4);
        popText(x, y - 14, '+' + e.value, '#ffd98a');
        squash = 1; ringPulse = 1;
        break;
      case EV_HIT:
        sfx.hit(); shake = 14; flash = 0.5; flashColor = '#ff4d6d';
        emit(x, y, 30, '#7a4dff', 220, 4, 0.8);
        emit(x, y, 10, '#ff6b8a', 160, 3, 0.5);
        break;
      case EV_FLARE:
        if (e.value > 0) { sfx.flare(); flash = 0.7; flashColor = '#fff6e0'; shake = 6; popText(x, y - 14, 'FLARE +' + e.value, '#ffffff'); emit(x, y, 40, '#ffffff', 260, 3, 0.8); }
        else emit(x, y, 16, '#b69cff', 140, 3, 0.6);
        break;
      case EV_SWITCH: sfx.hop(e.value); squash = -0.8; break;
      case EV_LEVEL: sfx.level(); popText(CX, CY, 'NIGHT ' + (e.value + 1), '#8fd3ff'); ringPulse = 1; break;
      case EV_COMBO_LOST: if (e.value >= 3) sfx.lost(); break;
      case EV_OVER: sfx.over(); shake = 20; endGame(); break;
    }
  }
}

// ---------- Rendering ----------
function drawRings(t) {
  for (let i = 0; i < RING_COUNT; i++) {
    const r = RING_RADII[i] * R;
    const active = mode === 'play' && state.player.ring === i;
    ctx.beginPath(); ctx.arc(CX, CY, r, 0, Math.PI * 2);
    ctx.lineWidth = active ? 3 + ringPulse * 3 : 2;
    ctx.strokeStyle = active ? `rgba(255,190,100,${0.55 + ringPulse * 0.4})` : 'rgba(180,160,255,0.22)';
    ctx.stroke();
    // dashed inner glow
    ctx.setLineDash([2, 10]); ctx.lineDashOffset = -t * 20 * (i % 2 ? 1 : -1);
    ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(255,220,160,0.18)';
    ctx.beginPath(); ctx.arc(CX, CY, r + 6, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
  }
  // central beacon grows with combo
  const m = multiplierFor(state.combo);
  const br = R * (0.07 + m * 0.012) * (1 + Math.sin(t * 3) * 0.06);
  const g = ctx.createRadialGradient(CX, CY, 0, CX, CY, br * 2.4);
  g.addColorStop(0, 'rgba(255,214,140,0.9)'); g.addColorStop(0.35, 'rgba(255,160,70,0.35)'); g.addColorStop(1, 'rgba(255,140,60,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(CX, CY, br * 2.4, 0, Math.PI * 2); ctx.fill();
}

function drawLamp(x, y, t, age, life) {
  const fade = Math.min(1, age * 4) * (life - age < 1.5 ? 0.4 + 0.6 * Math.abs(Math.sin(age * 10)) : 1);
  const s = R * 0.032 * (1 + Math.sin(t * 5 + x) * 0.1);
  ctx.globalAlpha = fade;
  ctx.fillStyle = 'rgba(255,180,80,0.22)';
  ctx.beginPath(); ctx.arc(x, y, s * 2.6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffb347';
  ctx.beginPath(); ctx.moveTo(x, y - s * 1.5); ctx.lineTo(x + s, y); ctx.lineTo(x, y + s * 1.5); ctx.lineTo(x - s, y); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff3c4';
  ctx.beginPath(); ctx.arc(x, y, s * 0.45, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
}

function drawShade(e, x, y, t) {
  const appear = Math.min(1, e.age / 0.5);
  const leave = Math.min(1, (e.life - e.age) / 0.6);
  const a = appear * leave;
  const s = R * 0.045 * (0.6 + 0.4 * appear);
  const dir = e.speed < 0 ? -1 : 1;
  // tangent direction for the wispy tail
  const tx = -Math.sin(e.angle) * dir, ty = Math.cos(e.angle) * dir;
  ctx.globalAlpha = a * (e.age < 0.5 ? 0.5 : 1);
  ctx.fillStyle = 'rgba(122,77,255,0.25)';
  ctx.beginPath(); ctx.arc(x, y, s * 1.7, 0, Math.PI * 2); ctx.fill();
  for (let k = 3; k >= 1; k--) {
    ctx.fillStyle = k === 1 ? '#1a1033' : 'rgba(40,20,80,0.55)';
    const w = Math.sin(t * 8 + k) * s * 0.15;
    ctx.beginPath(); ctx.arc(x - tx * s * k * 0.55 + w, y - ty * s * k * 0.55 - w, s * (1.1 - k * 0.18), 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = '#1a1033';
  ctx.beginPath(); ctx.arc(x, y, s, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#7a4dff'; ctx.lineWidth = 2; ctx.stroke();
  // eyes look along travel direction
  ctx.fillStyle = '#ff6b8a';
  const ex = tx * s * 0.35, ey = ty * s * 0.35, nx = -ty * s * 0.32, ny = tx * s * 0.32;
  const blink = Math.sin(t * 2 + e.angle * 9) > 0.96 ? 0.3 : 1;
  ctx.beginPath(); ctx.ellipse(x + ex + nx, y + ey + ny, s * 0.16, s * 0.16 * blink, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(x + ex - nx, y + ey - ny, s * 0.16, s * 0.16 * blink, 0, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
}

function drawFlare(x, y, t, age, life) {
  const s = R * 0.04;
  ctx.globalAlpha = Math.min(1, age * 3) * (life - age < 1.5 ? 0.4 + 0.6 * Math.abs(Math.sin(age * 10)) : 1);
  ctx.fillStyle = 'rgba(255,255,255,0.2)';
  ctx.beginPath(); ctx.arc(x, y, s * 2.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  for (let k = 0; k < 10; k++) {
    const a = t * 2 + k * Math.PI / 5, r = k % 2 ? s * 0.45 : s * 1.2;
    const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
    if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  }
  ctx.closePath(); ctx.fill();
  ctx.globalAlpha = 1;
}

function drawPlayer(t) {
  const p = state.player;
  toXY(p.ringPos, p.angle, tmp);
  const x = CX + tmp.x * R, y = CY + tmp.y * R;
  // trail
  ctx.lineCap = 'round';
  for (let i = 0; i < 11; i++) {
    const a = (trailHead + i) % 12, b = (trailHead + i + 1) % 12;
    ctx.strokeStyle = `rgba(255,200,120,${(i / 11) * 0.5})`;
    ctx.lineWidth = R * 0.03 * (i / 11);
    ctx.beginPath();
    ctx.moveTo(CX + trail[a * 2] * R, CY + trail[a * 2 + 1] * R);
    ctx.lineTo(CX + trail[b * 2] * R, CY + trail[b * 2 + 1] * R);
    ctx.stroke();
  }
  const blink = state.invuln > 0 && Math.sin(t * 40) > 0;
  if (blink) return;
  const s = R * 0.038;
  // squash: stretch along tangent on positive, along radius on negative
  const sq = squash;
  const along = 1 + sq * 0.35, across = 1 - sq * 0.25;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(p.angle + Math.PI / 2);
  ctx.fillStyle = 'rgba(255,220,150,0.25)';
  ctx.beginPath(); ctx.arc(0, 0, s * 2.3, 0, Math.PI * 2); ctx.fill();
  ctx.scale(along, across);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, s);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.5, '#ffe2a0'); g.addColorStop(1, '#ff9a3c');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, s, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function render(t, dt) {
  let sx = 0, sy = 0;
  if (shake > 0) { sx = (Math.random() - 0.5) * shake; sy = (Math.random() - 0.5) * shake; shake = Math.max(0, shake - dt * 60); }
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.drawImage(backdrop, 0, 0, W, H);
  ctx.translate(sx, sy);
  drawRings(t);

  const list = state.entities;
  for (let i = 0; i < list.length; i++) {
    const e = list[i]; if (!e.active) continue;
    toXY(e.ring, e.angle, tmp);
    const x = CX + tmp.x * R, y = CY + tmp.y * R;
    if (e.kind === KIND_LAMP) drawLamp(x, y, t, e.age, e.life);
    else if (e.kind === KIND_SHADE) drawShade(e, x, y, t);
    else if (e.kind === KIND_FLARE) drawFlare(x, y, t, e.age, e.life);
  }
  if (mode !== 'title') drawPlayer(t);

  // particles
  for (let i = 0; i < MAX_P; i++) {
    const p = parts[i]; if (!p.on) continue;
    ctx.globalAlpha = p.life / p.max;
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `800 ${Math.round(Math.max(14, R * 0.06))}px ui-rounded, system-ui, sans-serif`;
  for (let i = 0; i < MAX_POP; i++) {
    const p = pops[i]; if (!p.on) continue;
    ctx.globalAlpha = Math.min(1, p.life * 2);
    ctx.fillStyle = p.color;
    ctx.fillText(p.text, p.x, p.y);
  }
  ctx.globalAlpha = 1;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (flash > 0) {
    ctx.globalAlpha = flash * 0.5; ctx.fillStyle = flashColor; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1;
  }
}

function updateFx(dt) {
  for (let i = 0; i < MAX_P; i++) {
    const p = parts[i]; if (!p.on) continue;
    p.life -= dt; if (p.life <= 0) { p.on = false; continue; }
    p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.94; p.vy *= 0.94;
  }
  for (let i = 0; i < MAX_POP; i++) {
    const p = pops[i]; if (!p.on) continue;
    p.life -= dt; p.y -= 40 * dt; if (p.life <= 0) p.on = false;
  }
  flash = Math.max(0, flash - dt * 2);
  squash += (0 - squash) * Math.min(1, dt * 12);
  ringPulse = Math.max(0, ringPulse - dt * 3);
}

// ---------- Loop ----------
const STEP = 1 / 120;
let acc = 0, last = performance.now(), clock = 0;
function frame(now) {
  let dt = (now - last) / 1000; last = now;
  if (dt > 0.1) dt = 0.1;
  clock += dt;
  if (mode === 'play') {
    acc += dt;
    while (acc >= STEP) {
      step(state, STEP);
      handleEvents();
      acc -= STEP;
      if (state.over) { acc = 0; break; }
    }
    trailTimer += dt;
    if (trailTimer > 0.02) {
      trailTimer = 0;
      const p = state.player; toXY(p.ringPos, p.angle, tmp);
      trail[trailHead * 2] = tmp.x; trail[trailHead * 2 + 1] = tmp.y;
      trailHead = (trailHead + 1) % 12;
    }
    updateHud(false);
  } else if (mode === 'title') {
    // idle demo drift: rotate the attract-mode entities
    const list = state.entities;
    for (let i = 0; i < list.length; i++) { const e = list[i]; if (e.active && e.speed) e.angle += e.speed * dt / RING_RADII[e.ring]; }
  }
  if (mode !== 'paused') updateFx(dt);
  render(clock, dt);
  requestAnimationFrame(frame);
}

// ---------- Input ----------
function hop(dir) {
  audio();
  if (mode === 'play') switchRing(state, dir);
}
function togglePause() {
  if (mode === 'play') setMode('paused');
  else if (mode === 'paused') { last = performance.now(); setMode('play'); }
}
function setMuted(m) {
  muted = m; localStorage.setItem(MUTE_KEY, m ? '1' : '0');
  ui.muteBtn.classList.toggle('muted', m);
  ui.muteBtn.setAttribute('aria-pressed', String(m));
}

window.addEventListener('keydown', (e) => {
  if (e.repeat && (mode !== 'play')) return;
  const k = e.key;
  if (k === 'ArrowUp' || k === 'ArrowRight' || k === 'w' || k === 'W' || k === 'd' || k === 'D') { if (mode === 'play') { hop(1); e.preventDefault(); } }
  else if (k === 'ArrowDown' || k === 'ArrowLeft' || k === 's' || k === 'S' || k === 'a' || k === 'A') { if (mode === 'play') { hop(-1); e.preventDefault(); } }
  else if (k === 'p' || k === 'P' || k === 'Escape') togglePause();
  else if (k === 'r' || k === 'R') { if (mode !== 'title') newGame(); }
  else if (k === 'm' || k === 'M') setMuted(!muted);
  else if ((k === 'Enter' || k === ' ') && (mode === 'title' || mode === 'over') && document.activeElement.tagName !== 'BUTTON') { e.preventDefault(); newGame(); }
});

canvas.addEventListener('pointerdown', (e) => {
  if (mode !== 'play') return;
  e.preventDefault();
  const dx = e.clientX - CX, dy = e.clientY - CY;
  const d = Math.hypot(dx, dy) / R;
  const p = state.player;
  const cur = RING_RADII[p.target];
  if (Math.abs(d - cur) < 0.05) return; // tapped on own ring
  hop(d > cur ? 1 : -1);
});
for (const [id, dir] of [['inBtn', -1], ['outBtn', 1]]) {
  $(id).addEventListener('pointerdown', (e) => { e.preventDefault(); hop(dir); });
}

$('startBtn').addEventListener('click', () => { audio(); newGame(); });
$('againBtn').addEventListener('click', () => newGame());
$('resumeBtn').addEventListener('click', togglePause);
$('restartBtn').addEventListener('click', () => newGame());
ui.pauseBtn.addEventListener('click', () => { if (mode === 'play' || mode === 'paused') togglePause(); });
ui.muteBtn.addEventListener('click', () => setMuted(!muted));
document.addEventListener('visibilitychange', () => {
  if (document.hidden && mode === 'play') setMode('paused');
  last = performance.now();
});

// ---------- Boot ----------
setMuted(muted);
ui.titleBest.textContent = best;
ui.best.textContent = best;
// attract mode: a few lamps and shades on the title screen
for (let i = 0; i < 6; i++) state.entities[i].active = true;
[[0, 0.4, 0], [1, 2.1, 0], [2, 4.0, 0], [0, 3.3, 1], [1, 5.2, 1], [2, 1.2, 2]].forEach(([ring, angle, kind], i) => {
  const e = state.entities[i]; e.ring = ring; e.angle = angle; e.kind = kind; e.age = 2; e.life = 1e9; e.speed = kind === 1 ? -0.3 : 0;
});
requestAnimationFrame(frame);
