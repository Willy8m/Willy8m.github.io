import { createGame, step, drop, top, level, colorPeriod, WORLD_W } from './logic.js';

const THREADS = ['#c8553d', '#e3a63b', '#3f6fb5', '#2f9c8a', '#d8c4a0'];
const THREAD_LIGHT = ['#e8846f', '#f2c56e', '#6f97d6', '#5cc2b0', '#efe2c8'];
const NAMES = ['madder', 'saffron', 'indigo', 'verdigris'];
const RH = 7; // row height in world units
const LS = { best: 'loomrise.best', mute: 'loomrise.mute' };

const $ = (id) => document.getElementById(id);
const canvas = $('c'), ctx = canvas.getContext('2d');
const ui = {
  want: $('want'), score: $('score'), rows: $('rows'), best: $('best'),
  title: $('title'), paused: $('paused'), over: $('over'),
  finalScore: $('finalScore'), finalRows: $('finalRows'), newBest: $('newBest'),
  mute: $('muteBtn'), pause: $('pauseBtn'),
};
const dark = matchMedia('(prefers-color-scheme: dark)');

let best = +(localStorage.getItem(LS.best) || 0);
let muted = localStorage.getItem(LS.mute) === '1';
let g = createGame((Math.random() * 1e9) | 0);
let mode = 'title';
let W = 0, H = 0, dpr = 1, scale = 1, ox = 0;
let camY = 0;          // world y (rows) of screen anchor
let shake = 0, flash = 0, squash = 0, bandPulse = 0, t = 0;

// ---------- pools (no per-frame allocation) ----------
const pieces = Array.from({ length: 16 }, () => ({ on: false, x: 0, y: 0, w: 0, c: 0, vx: 0, vy: 0, r: 0, vr: 0 }));
const parts = Array.from({ length: 220 }, () => ({ on: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, c: '' }));
const texts = Array.from({ length: 8 }, () => ({ on: false, x: 0, y: 0, life: 0, s: '', c: '' }));
let pi = 0, ti = 0, ki = 0;

function spawnPiece(x, y, w, c, dir) {
  const p = pieces[ki++ % pieces.length];
  p.on = true; p.x = x; p.y = y; p.w = w; p.c = c; p.vx = dir * (8 + Math.random() * 10); p.vy = 0; p.r = 0; p.vr = dir * (0.6 + Math.random() * 1.6);
}
function burst(x, y, n, c, spread, up) {
  for (let i = 0; i < n; i++) {
    const p = parts[pi++ % parts.length];
    p.on = true; p.x = x + (Math.random() - 0.5) * spread; p.y = y;
    p.vx = (Math.random() - 0.5) * 60; p.vy = up * (10 + Math.random() * 40);
    p.max = p.life = 0.4 + Math.random() * 0.5; p.c = c;
  }
}
function say(x, y, s, c) {
  const q = texts[ti++ % texts.length];
  q.on = true; q.x = x; q.y = y; q.life = 1.1; q.s = s; q.c = c;
}

// ---------- audio ----------
let ac = null, noise = null;
function audio() {
  if (muted) return null;
  if (!ac) {
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      noise = ac.createBuffer(1, ac.sampleRate * 0.3, ac.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    } catch { return null; }
  }
  if (ac.state === 'suspended') ac.resume();
  return ac;
}
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
function pluck(semi, vol = 0.22, type = 'triangle', dur = 0.35, delay = 0) {
  const a = audio(); if (!a) return;
  const t0 = a.currentTime + delay;
  const o = a.createOscillator(), gn = a.createGain();
  o.type = type; o.frequency.value = 220 * Math.pow(2, semi / 12);
  gn.gain.setValueAtTime(0, t0); gn.gain.linearRampToValueAtTime(vol, t0 + 0.006);
  gn.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
  o.connect(gn).connect(a.destination); o.start(t0); o.stop(t0 + dur + 0.02);
}
function snip(vol = 0.18) {
  const a = audio(); if (!a) return;
  const s = a.createBufferSource(), f = a.createBiquadFilter(), gn = a.createGain();
  s.buffer = noise; f.type = 'highpass'; f.frequency.value = 2400; gn.gain.value = vol;
  s.connect(f).connect(gn).connect(a.destination); s.start(); s.stop(a.currentTime + 0.12);
}
function thud() {
  const a = audio(); if (!a) return;
  const o = a.createOscillator(), gn = a.createGain(), t0 = a.currentTime;
  o.type = 'sine'; o.frequency.setValueAtTime(180, t0); o.frequency.exponentialRampToValueAtTime(40, t0 + 0.5);
  gn.gain.setValueAtTime(0.4, t0); gn.gain.exponentialRampToValueAtTime(0.001, t0 + 0.6);
  o.connect(gn).connect(a.destination); o.start(); o.stop(t0 + 0.65);
}

// ---------- layout ----------
function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  W = canvas.clientWidth; H = canvas.clientHeight;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  const playW = Math.min(W * 0.9, H * 0.62, 560);
  scale = playW / WORLD_W; ox = (W - playW) / 2;
}
addEventListener('resize', resize);
resize();

// world row index -> screen y of the row's bottom edge
const rowY = (i) => H * 0.62 - (i - camY) * RH * scale;
const sx = (x) => ox + x * scale;

// ---------- game flow ----------
function updateHud() {
  ui.want.style.background = THREADS[g.target]; ui.want.title = NAMES[g.target]; ui.score.textContent = g.score; ui.rows.textContent = level(g); ui.best.textContent = best;
}
function show(el, on) { el.classList.toggle('show', on); }
function start() {
  g = createGame((Math.random() * 1e9) | 0);
  camY = 0; for (const p of pieces) p.on = false; for (const p of parts) p.on = false; for (const q of texts) q.on = false;
  mode = 'play'; show(ui.title, false); show(ui.over, false); show(ui.paused, false);
  updateHud(); pluck(0, 0.12); audio();
  last = performance.now();
}
function setPaused(p) {
  if (p && mode === 'play') { mode = 'paused'; show(ui.paused, true); $('resumeBtn').focus(); }
  else if (!p && mode === 'paused') { mode = 'play'; show(ui.paused, false); last = performance.now(); }
}
function gameOver() {
  mode = 'over';
  const isBest = g.score > best;
  if (isBest) { best = g.score; localStorage.setItem(LS.best, best); }
  ui.finalScore.textContent = g.score; ui.finalRows.textContent = level(g);
  ui.newBest.hidden = !isBest || g.score === 0;
  updateHud();
  setTimeout(() => { if (mode === 'over') { show(ui.over, true); $('againBtn').focus(); } }, 650);
}
function act() {
  if (mode === 'title' || mode === 'over') { start(); return; }
  if (mode !== 'play') return;
  const lv = level(g);
  const y = rowY(lv + 1) - RH * scale / 2;
  const prevColor = g.color, prevW = g.w, prevX = g.x;
  const r = drop(g);
  if (r.kind === 'miss') {
    spawnPiece(prevX, lv + 1, prevW, prevColor, g.dir);
    shake = 14; flash = 0.5; thud(); gameOver(); return;
  }
  squash = 1; bandPulse = 1;
  const cx = sx(r.x + r.w / 2);
  if (r.kind === 'cut') {
    spawnPiece(r.cutX, lv + 1, r.cutW, prevColor, r.cutX < r.x ? -1 : 1);
    shake = Math.min(10, 2 + r.cutW * 0.4); snip();
    burst(sx(r.cutX < r.x ? r.x : r.x + r.w), y, 10, THREAD_LIGHT[prevColor], 4, -1);
  } else {
    shake = 3; flash = 0.25;
    burst(cx, y, 22, THREAD_LIGHT[prevColor], r.w * scale, -1);
    say(cx, y - 26, r.grew ? 'PERFECT · WIDER!' : 'PERFECT', '#fff3d6');
    if (r.grew) { pluck(12, 0.12, 'sine', 0.3, 0.06); pluck(19, 0.1, 'sine', 0.3, 0.12); }
  }
  const note = SCALE[Math.min(SCALE.length - 1, g.streak)] + (r.perfect ? 12 : 0);
  pluck(note, 0.22, r.match ? 'triangle' : 'square', r.match ? 0.45 : 0.18);
  if (r.match) say(cx, y - (r.perfect ? 4 : 18), `+${r.gained} · ${NAMES[prevColor]} ×${Math.min(5, g.streak)}`, THREAD_LIGHT[prevColor]);
  else say(cx, y - (r.perfect ? 4 : 18), `+${r.gained}`, '#ffffff');
  if (navigator.vibrate && r.perfect) navigator.vibrate(12);
  updateHud();
}

// ---------- input ----------
canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); act(); });
$('startBtn').addEventListener('click', start);
$('againBtn').addEventListener('click', start);
$('resumeBtn').addEventListener('click', () => setPaused(false));
$('restartBtn2').addEventListener('click', start);
ui.pause.addEventListener('click', () => setPaused(mode === 'play'));
function setMute(m) {
  muted = m; localStorage.setItem(LS.mute, m ? '1' : '0');
  ui.mute.textContent = m ? '🔇' : '🔊'; ui.mute.setAttribute('aria-label', m ? 'Unmute sound' : 'Mute sound');
  if (m && ac) ac.suspend(); else if (!m && ac) ac.resume();
}
ui.mute.addEventListener('click', () => setMute(!muted));
setMute(muted);
addEventListener('keydown', (e) => {
  const k = e.key;
  if (k === ' ' || k === 'Enter' || k === 'ArrowDown') {
    if (e.target.tagName === 'BUTTON' && mode !== 'play') return; // let buttons click
    e.preventDefault(); if (mode !== 'paused') act();
  } else if (k === 'p' || k === 'P' || k === 'Escape') { setPaused(mode === 'play'); }
  else if (k === 'r' || k === 'R') { if (mode !== 'title') start(); }
  else if (k === 'm' || k === 'M') setMute(!muted);
});
document.addEventListener('visibilitychange', () => { if (document.hidden) setPaused(true); });

// ---------- render ----------
function colors() {
  const d = dark.matches;
  return d ? { bg0: '#1d1613', bg1: '#2c211b', warp: 'rgba(244,233,216,0.07)', frame: '#5a4232', frameHi: '#7a5a44', ghost: 'rgba(244,233,216,0.5)' }
           : { bg0: '#f3ead9', bg1: '#e3d2b3', warp: 'rgba(42,31,26,0.08)', frame: '#7a5236', frameHi: '#9b6c48', ghost: 'rgba(42,31,26,0.45)' };
}
function band(x, y, w, h, c) {
  // y is the top edge in screen px
  ctx.fillStyle = THREADS[c]; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = THREAD_LIGHT[c];
  const n = 3, step = h / (n + 1);
  for (let i = 1; i <= n; i++) ctx.fillRect(x, y + i * step - 0.5, w, 1);
  ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(x, y + h - 2, w, 2);
}
function draw(dt) {
  const C = colors();
  const sh = shake > 0.2 ? shake : 0;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const grd = ctx.createLinearGradient(0, 0, 0, H); // one gradient per frame is fine
  grd.addColorStop(0, C.bg0); grd.addColorStop(1, C.bg1);
  ctx.fillStyle = grd; ctx.fillRect(0, 0, W, H);
  ctx.translate((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh);

  const rh = RH * scale;
  // warp threads
  ctx.fillStyle = C.warp;
  for (let x = 0; x <= WORLD_W; x += 4) ctx.fillRect(sx(x) - 0.5, 0, 1, H);
  // loom frame posts
  ctx.fillStyle = C.frame;
  ctx.fillRect(ox - 14, 0, 8, H); ctx.fillRect(ox + WORLD_W * scale + 6, 0, 8, H);

  // rows
  const lv = level(g);
  const first = Math.max(0, Math.floor(camY - (H * 0.38) / rh) - 1);
  for (let i = first; i <= lv; i++) {
    const y = rowY(i + 1);
    if (y > H) continue;
    const row = g.rows[i];
    if (row.color < 0) {
      ctx.fillStyle = C.frame; ctx.fillRect(sx(-6), y + rh, (WORLD_W + 12) * scale, rh * 1.4);
      ctx.fillStyle = C.frameHi; ctx.fillRect(sx(-6), y + rh, (WORLD_W + 12) * scale, 3);
      band(sx(row.x), y, row.w * scale, rh, 4);
      continue;
    }
    let hh = rh, yy = y;
    if (i === lv && squash > 0) { const s = 1 - 0.35 * squash; hh = rh * s; yy = y + (rh - hh); }
    band(sx(row.x), yy, row.w * scale, hh, row.color);
  }

  if (mode === 'play' || mode === 'paused') {
    const tp = top(g);
    const y = rowY(lv + 1) - rh;
    // ghost slot outlined in wanted colour
    ctx.strokeStyle = THREADS[g.target]; ctx.lineWidth = 2; ctx.setLineDash([6, 5]);
    ctx.strokeRect(sx(tp.x) + 1, y + 1, tp.w * scale - 2, rh - 2); ctx.setLineDash([]);
    // wanted swatch to the right
    const swx = sx(WORLD_W) + 22, swy = y + rh / 2;
    if (swx + 26 < W) {
      ctx.fillStyle = THREADS[g.target];
      ctx.beginPath(); ctx.arc(swx + 8, swy, 8 + Math.sin(t * 6) * 1.2, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = THREADS[g.target]; ctx.fillRect(sx(tp.x), y - 5, tp.w * scale, 3);
    }
    // sliding band
    const bx = sx(g.x), bw = g.w * scale;
    const lift = 6 + Math.sin(t * 5) * 1.5;
    ctx.globalAlpha = 0.9;
    band(bx, y - lift, bw, rh, g.color);
    ctx.globalAlpha = 1;
    if (g.color === g.target) {
      ctx.strokeStyle = '#fff6df'; ctx.lineWidth = 2;
      ctx.strokeRect(bx - 1, y - lift - 1, bw + 2, rh + 2);
    }
    // shuttle at the leading edge
    const shx = g.dir > 0 ? bx + bw : bx;
    ctx.fillStyle = C.frameHi;
    ctx.beginPath(); ctx.ellipse(shx, y - lift + rh / 2, 13, 5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = THREADS[g.color];
    ctx.beginPath(); ctx.arc(shx, y - lift + rh / 2, 3, 0, Math.PI * 2); ctx.fill();
    // colour timer under band: shows next colour
    const p = g.colorT / colorPeriod(lv);
    const next = (g.color + 1) % g.colors;
    ctx.fillStyle = THREADS[next]; ctx.fillRect(bx, y - lift - 6, bw * p, 3);
  }

  // falling cut pieces (world y stored as row index; convert)
  for (const p of pieces) {
    if (!p.on) continue;
    const y = rowY(p.y) - rh;
    ctx.save(); ctx.translate(sx(p.x + p.w / 2), y + rh / 2); ctx.rotate(p.r);
    ctx.globalAlpha = 0.85; band(-p.w * scale / 2, -rh / 2, p.w * scale, rh, p.c); ctx.restore();
    if (y > H + 80) p.on = false;
  }
  ctx.globalAlpha = 1;
  for (const p of parts) {
    if (!p.on) continue;
    ctx.globalAlpha = p.life / p.max; ctx.fillStyle = p.c;
    ctx.fillRect(p.x, p.y, 3, 3);
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center'; ctx.font = '800 15px ui-rounded, Nunito, system-ui, sans-serif';
  for (const q of texts) {
    if (!q.on) continue;
    ctx.globalAlpha = Math.min(1, q.life * 1.6);
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(30,20,15,0.65)'; ctx.strokeText(q.s, q.x, q.y);
    ctx.fillStyle = q.c; ctx.fillText(q.s, q.x, q.y);
  }
  ctx.globalAlpha = 1;
  if (flash > 0) { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = `rgba(255,246,223,${flash * 0.35})`; ctx.fillRect(0, 0, W, H); }
}

function update(dt) {
  t += dt;
  if (mode === 'play') step(g, dt);
  const targetCam = Math.max(0, level(g) - 1);
  camY += (targetCam - camY) * Math.min(1, dt * 6);
  shake *= Math.pow(0.002, dt); flash = Math.max(0, flash - dt * 2);
  squash = Math.max(0, squash - dt * 5); bandPulse = Math.max(0, bandPulse - dt * 3);
  const rhs = RH * scale;
  for (const p of pieces) {
    if (!p.on) continue;
    p.vy += 160 * dt; p.x += p.vx * dt * 0.4; p.y -= (p.vy * dt) / rhs; p.r += p.vr * dt;
  }
  for (const p of parts) {
    if (!p.on) continue;
    p.life -= dt; if (p.life <= 0) { p.on = false; continue; }
    p.vy += 120 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
  }
  for (const q of texts) {
    if (!q.on) continue;
    q.life -= dt; q.y -= 22 * dt; if (q.life <= 0) q.on = false;
  }
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (mode !== 'paused') update(dt);
  draw(dt);
  requestAnimationFrame(frame);
}
updateHud();
// demo motion behind title screen
requestAnimationFrame(frame);
