import * as L from './logic.js';

const $ = (id) => document.getElementById(id);
const cv = $('cv'), ctx = cv.getContext('2d');
const BEST_KEY = 'silk-snare.best', MUTE_KEY = 'silk-snare.muted';

// ---------- palette (light/dark aware) ----------
const darkMq = matchMedia('(prefers-color-scheme: dark)');
let P;
function setPalette() {
  P = darkMq.matches || !matchMedia('(prefers-color-scheme: light)').matches ? {
    sky0: '#1b1838', sky1: '#0c0b1c', moon: '#f6f0d8', glow: 'rgba(246,240,216,0.10)', leaf: '#1f3b36',
    branch: '#5b4030', branchHi: '#7d5a42', knot: '#9a7252', silk: '#ece8ff', silkDim: 'rgba(236,232,255,',
    ink: '#ece9ff', accent: '#ffb454', bad: '#ff6b5b', spider: '#2a2140', spiderHi: '#ffb454',
    kinds: ['#9be38a', '#d7b8ff', '#6fb3ff', '#ffe066', '#ffcc33'], cocoon: '#f4f0ff', star: 'rgba(255,255,255,0.7)',
  } : {
    sky0: '#fbe9cf', sky1: '#e9d3b5', moon: '#fff8e6', glow: 'rgba(255,200,120,0.25)', leaf: '#b9cf9f',
    branch: '#6d4b33', branchHi: '#8e6647', knot: '#5a3c28', silk: '#6f64a8', silkDim: 'rgba(111,100,168,',
    ink: '#2b2540', accent: '#d9771c', bad: '#d9483a', spider: '#3a2d52', spiderHi: '#d9771c',
    kinds: ['#4f9d3f', '#9a6fd6', '#2f78c9', '#e0a800', '#e0a800'], cocoon: '#ffffff', star: 'rgba(255,255,255,0)',
  };
}
setPalette();

// ---------- audio ----------
let actx = null, master = null, muted = localStorage.getItem(MUTE_KEY) === '1';
function audio() {
  if (!actx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    actx = new AC(); master = actx.createGain(); master.gain.value = muted ? 0 : 0.5; master.connect(actx.destination);
  }
  if (actx.state === 'suspended') actx.resume();
  return actx;
}
function tone(freq, dur, type = 'triangle', vol = 0.3, slide = 0, delay = 0) {
  const a = audio(); if (!a || muted) return;
  const t = a.currentTime + delay, o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
}
let noiseBuf = null;
function noise(dur, vol = 0.25, freq = 2000) {
  const a = audio(); if (!a || muted) return;
  if (!noiseBuf) { noiseBuf = a.createBuffer(1, a.sampleRate * 0.5, a.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(), t = a.currentTime;
  s.buffer = noiseBuf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 1.2;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(master); s.start(t); s.stop(t + dur);
}
const SFX = {
  spin: (len) => { const f = 180 + 60000 / (len + 80); tone(f, 0.5, 'triangle', 0.22, 0.98); tone(f * 2, 0.25, 'sine', 0.06); },
  pluck: (len) => { const f = 260 + 50000 / (len + 80); tone(f, 0.35, 'triangle', 0.2, 0.97); },
  catch: (combo) => { const f = 520 * Math.pow(1.122, Math.min(combo - 1, 8)); tone(f, 0.14, 'square', 0.08); tone(f * 1.5, 0.18, 'sine', 0.15, 1, 0.05); },
  snap: () => { noise(0.18, 0.35, 3200); tone(300, 0.2, 'sawtooth', 0.08, 0.4); },
  cut: () => { noise(0.25, 0.4, 1400); tone(900, 0.2, 'sawtooth', 0.07, 0.3); },
  eat: () => tone(140, 0.12, 'sine', 0.18, 0.7),
  level: () => { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.25, 'triangle', 0.14, 1, i * 0.08)); },
  over: () => { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.4, 'triangle', 0.18, 0.98, i * 0.16)); },
  nope: () => tone(160, 0.12, 'square', 0.06, 0.8),
};

// ---------- state ----------
let S = null, mode = 'title'; // title | play | paused | over
let best = +localStorage.getItem(BEST_KEY) || 0;
let dpr = 1, scale = 1, offX = 0, offY = 0, cw = 0, ch = 0;
let shake = 0, flash = 0, levelBanner = 0, bannerLevel = 1;
const bgCanvas = document.createElement('canvas');
const snapA = { kind: 0, x: 0, y: 0 }, snapB = { kind: 0, x: 0, y: 0 }, hover = { kind: 0, x: 0, y: 0 };
const drag = { on: false, x: 0, y: 0, cx: 0, cy: 0 };     // cx,cy = current pointer in world
const kb = { on: false, x: 300, y: 300, keys: new Set() };
const spider = { x: 300, y: 300, tx: 300, ty: 300, ang: 0, walk: 0 };
let lastHunger = -1, lastSilk = -1, lastScore = -1, lastLevel = -1;

// particles (pooled)
const PARTS = []; for (let i = 0; i < 260; i++) PARTS.push({ on: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, c: '', r: 2, g: 0 });
function burst(x, y, n, c, spd = 120, g = 0, r = 2.2) {
  for (let i = 0, k = 0; i < PARTS.length && k < n; i++) {
    const p = PARTS[i]; if (p.on) continue;
    const a = Math.random() * Math.PI * 2, v = spd * (0.3 + Math.random() * 0.9);
    p.on = true; p.x = x; p.y = y; p.vx = Math.cos(a) * v; p.vy = Math.sin(a) * v; p.max = p.life = 0.4 + Math.random() * 0.5;
    p.c = c; p.r = r * (0.6 + Math.random() * 0.8); p.g = g; k++;
  }
}
// floating text (pooled)
const TEXTS = []; for (let i = 0; i < 14; i++) TEXTS.push({ on: false, x: 0, y: 0, life: 0, s: '', c: '', size: 18 });
function floatText(x, y, s, c, size = 18) {
  let t = TEXTS[0];
  for (let i = 0; i < TEXTS.length; i++) { if (!TEXTS[i].on) { t = TEXTS[i]; break; } if (TEXTS[i].life < t.life) t = TEXTS[i]; }
  t.on = true; t.x = x; t.y = y; t.life = 1; t.s = s; t.c = c; t.size = size;
}
// falling bits of torn silk / dropped bugs
const FALL = []; for (let i = 0; i < 30; i++) FALL.push({ on: false, x1: 0, y1: 0, x2: 0, y2: 0, vy: 0, life: 0, rot: 0 });
function dropThread(t) {
  for (let i = 0; i < FALL.length; i++) {
    const f = FALL[i]; if (f.on) continue;
    f.on = true; f.x1 = t.x1; f.y1 = t.y1; f.x2 = t.x2; f.y2 = t.y2; f.vy = 0; f.life = 0.8; return;
  }
}

// ---------- layout ----------
function worldDims() {
  const r = cv.clientWidth / Math.max(1, cv.clientHeight);
  const short = 600, k = Math.min(1.55, Math.max(1, r >= 1 ? r : 1 / r));
  return r >= 1 ? [Math.round(short * k), short] : [short, Math.round(short * k)];
}
function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  cw = cv.clientWidth; ch = cv.clientHeight;
  cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr);
  layout();
}
function layout() {
  if (!S) return;
  scale = Math.min(cw / S.w, ch / S.h);
  offX = (cw - S.w * scale) / 2; offY = (ch - S.h * scale) / 2;
  drawBackground();
}
function toWorld(px, py, out) { out.x = (px - offX) / scale; out.y = (py - offY) / scale; }

function drawBackground() {
  bgCanvas.width = cv.width; bgCanvas.height = cv.height;
  const b = bgCanvas.getContext('2d');
  b.setTransform(dpr, 0, 0, dpr, 0, 0);
  const g = b.createLinearGradient(0, 0, 0, ch); g.addColorStop(0, P.sky0); g.addColorStop(1, P.sky1);
  b.fillStyle = g; b.fillRect(0, 0, cw, ch);
  const rng = L.mulberry32(S.seed + 7);
  b.fillStyle = P.star;
  for (let i = 0; i < 70; i++) { b.globalAlpha = 0.3 + rng() * 0.7; b.fillRect(rng() * cw, rng() * ch, 1.5, 1.5); }
  b.globalAlpha = 1;
  b.translate(offX, offY); b.scale(scale, scale);
  // moon
  const mx = S.w * 0.78, my = S.h * 0.16;
  const mg = b.createRadialGradient(mx, my, 10, mx, my, 160); mg.addColorStop(0, P.glow); mg.addColorStop(1, 'rgba(0,0,0,0)');
  b.fillStyle = mg; b.beginPath(); b.arc(mx, my, 160, 0, 7); b.fill();
  b.fillStyle = P.moon; b.beginPath(); b.arc(mx, my, 34, 0, 7); b.fill();
  // foliage silhouettes
  b.fillStyle = P.leaf;
  for (let i = 0; i < 16; i++) {
    const x = rng() * S.w, y = S.h - rng() * 60, r = 30 + rng() * 50;
    b.beginPath(); b.ellipse(x, y + 30, r, r * 0.8, 0, 0, 7); b.fill();
  }
  // the frame: four gnarled branches
  const m = S.margin;
  const seg = (x1, y1, x2, y2, w) => {
    b.lineCap = 'round';
    for (let pass = 0; pass < 2; pass++) {
      b.strokeStyle = pass ? P.branchHi : P.branch; b.lineWidth = pass ? w * 0.35 : w;
      b.beginPath(); b.moveTo(x1, y1);
      const n = 8;
      for (let i = 1; i <= n; i++) {
        const t = i / n, j = i < n ? (Math.sin(i * 2.3 + x1 * 0.01 + y1 * 0.02) * 4) : 0;
        const nx = x1 + (x2 - x1) * t + (y2 === y1 ? 0 : j), ny = y1 + (y2 - y1) * t + (y2 === y1 ? j : 0);
        b.lineTo(nx, ny - (pass ? w * 0.15 : 0));
      }
      b.stroke();
    }
  };
  seg(m - 20, m, S.w - m + 20, m, 14); seg(m - 14, S.h - m, S.w - m + 18, S.h - m, 16);
  seg(m, m - 18, m, S.h - m + 20, 13); seg(S.w - m, m - 20, S.w - m, S.h - m + 14, 15);
  // leaves on the branches
  b.fillStyle = P.leaf;
  for (let i = 0; i < 22; i++) {
    const side = i % 4, t = rng();
    const x = side < 2 ? m + t * (S.w - 2 * m) : (side === 2 ? m : S.w - m);
    const y = side < 2 ? (side === 0 ? m : S.h - m) : m + t * (S.h - 2 * m);
    b.save(); b.translate(x, y); b.rotate(rng() * 6.28); b.beginPath(); b.ellipse(12, 0, 12, 5, 0, 0, 7); b.fill(); b.restore();
  }
  // knots
  for (const a of S.anchors) {
    if (a.inner) {
      b.strokeStyle = P.branch; b.lineWidth = 5; b.lineCap = 'round';
      b.beginPath(); b.moveTo(a.x - 14, a.y - 6); b.lineTo(a.x + 14, a.y + 6); b.stroke();
    }
    b.fillStyle = P.knot; b.beginPath(); b.arc(a.x, a.y, 5.5, 0, 7); b.fill();
    b.fillStyle = P.branchHi; b.beginPath(); b.arc(a.x - 1.2, a.y - 1.2, 2.2, 0, 7); b.fill();
  }
}

// ---------- game flow ----------
function show(id, on) { $(id).classList.toggle('hidden', !on); }
function start() {
  audio();
  const [w, h] = worldDims();
  S = L.createState(w, h, (Math.random() * 1e9) | 0);
  spider.x = spider.tx = w / 2; spider.y = spider.ty = S.margin + 4;
  kb.x = w / 2; kb.y = h / 2; drag.on = false;
  for (const p of PARTS) p.on = false; for (const t of TEXTS) t.on = false; for (const f of FALL) f.on = false;
  layout();
  mode = 'play'; lastTime = 0;
  show('title', false); show('over', false); show('paused', false);
  lastHunger = lastSilk = lastScore = lastLevel = -1;
  cv.focus();
}
function pause(on) {
  if (mode !== 'play' && mode !== 'paused') return;
  mode = on ? 'paused' : 'play'; drag.on = false;
  show('paused', on); if (on) $('resumeBtn').focus(); else cv.focus();
  lastTime = 0;
}
function gameOver() {
  mode = 'over'; drag.on = false;
  const nb = S.score > best;
  if (nb) { best = S.score; localStorage.setItem(BEST_KEY, String(best)); }
  $('finalScore').textContent = S.score;
  $('overStats').textContent = `${S.caught} bugs snared · reached level ${S.level} · ${Math.round(S.time)}s`;
  $('bestOver').textContent = best; $('bestTitle').textContent = best;
  show('newBest', nb);
  setTimeout(() => { if (mode === 'over') { show('over', true); $('againBtn').focus(); } }, 700);
}

// ---------- input ----------
function beginAt(x, y) {
  if (L.findSnap(S, x, y, 30, snapA) === 0) { SFX.nope(); return; }
  drag.on = true; drag.x = snapA.x; drag.y = snapA.y; drag.cx = x; drag.cy = y;
}
function endAt(x, y) {
  drag.on = false;
  if (L.findSnap(S, x, y, 30, snapB) === 0) { SFX.nope(); return; }
  const res = L.checkThread(S, drag.x, drag.y, snapB.x, snapB.y);
  if (res === 2) { SFX.nope(); floatText(snapB.x, snapB.y - 14, 'need silk', P.bad, 14); return; }
  if (res !== 0) return;
  L.clearEvents(S);
  L.addThread(S, drag.x, drag.y, snapB.x, snapB.y);
  handleEvents();
}
const ptr = { x: 0, y: 0 };
let activePointer = -1;
cv.addEventListener('pointerdown', (e) => {
  if (mode !== 'play' || activePointer !== -1) return;
  audio(); kb.on = false;
  const r = cv.getBoundingClientRect(); toWorld(e.clientX - r.left, e.clientY - r.top, ptr);
  activePointer = e.pointerId; cv.setPointerCapture(e.pointerId);
  beginAt(ptr.x, ptr.y);
});
cv.addEventListener('pointermove', (e) => {
  if (!S) return;
  const r = cv.getBoundingClientRect(); toWorld(e.clientX - r.left, e.clientY - r.top, ptr);
  drag.cx = ptr.x; drag.cy = ptr.y;
  if (e.pointerType === 'mouse') kb.on = false;
});
function pointerEnd(e) {
  if (e.pointerId !== activePointer) return;
  activePointer = -1;
  if (!drag.on || mode !== 'play') { drag.on = false; return; }
  const r = cv.getBoundingClientRect(); toWorld(e.clientX - r.left, e.clientY - r.top, ptr);
  endAt(ptr.x, ptr.y);
}
cv.addEventListener('pointerup', pointerEnd);
cv.addEventListener('pointercancel', (e) => { if (e.pointerId === activePointer) { activePointer = -1; drag.on = false; } });

window.addEventListener('keydown', (e) => {
  const k = e.key;
  if (k === 'm' || k === 'M') { toggleMute(); return; }
  if (mode === 'title' || mode === 'over') {
    if ((k === 'Enter' || k === ' ') && document.activeElement.tagName !== 'BUTTON') { e.preventDefault(); start(); }
    return;
  }
  if (k === 'p' || k === 'P' || k === 'Escape' && !drag.on) { pause(mode === 'play'); e.preventDefault(); return; }
  if (k === 'r' || k === 'R') { start(); return; }
  if (mode !== 'play') return;
  if (k === 'Escape') { drag.on = false; return; }
  if (k.startsWith('Arrow') || 'wasdWASD'.includes(k) && k.length === 1) {
    if (!kb.on) { kb.on = true; }
    kb.keys.add(k.toLowerCase()); e.preventDefault(); return;
  }
  if ((k === ' ' || k === 'Enter') && document.activeElement.tagName !== 'BUTTON') {
    e.preventDefault(); if (e.repeat) return; kb.on = true; audio();
    // snap the keyboard cursor target
    if (!drag.on) beginAt(kb.x, kb.y); else endAt(kb.x, kb.y);
  }
});
window.addEventListener('keyup', (e) => kb.keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => { kb.keys.clear(); if (mode === 'play') pause(true); });
document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'play') pause(true); });

function toggleMute() {
  muted = !muted; localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  if (master) master.gain.value = muted ? 0 : 0.5;
  $('muteBtn').textContent = muted ? '🔇' : '🔊';
  $('muteBtn').setAttribute('aria-label', muted ? 'Unmute sound (M)' : 'Mute sound (M)');
}
$('muteBtn').textContent = muted ? '🔇' : '🔊';
$('muteBtn').addEventListener('click', toggleMute);
$('pauseBtn').addEventListener('click', () => { if (mode === 'play') pause(true); else if (mode === 'paused') pause(false); });
$('playBtn').addEventListener('click', start);
$('againBtn').addEventListener('click', start);
$('resumeBtn').addEventListener('click', () => pause(false));
$('restartBtn').addEventListener('click', start);
$('bestTitle').textContent = best;

// ---------- events from logic ----------
function handleEvents() {
  for (let i = 0; i < S.evCount; i++) {
    const e = S.events[i];
    switch (e.type) {
      case L.EV_SPIN: {
        SFX.spin(e.a);
        const t = S.threads[e.b];
        burst(t.x1, t.y1, 5, P.silk, 60); burst(t.x2, t.y2, 5, P.silk, 60);
        break;
      }
      case L.EV_CATCH: {
        SFX.catch(S.combo);
        burst(e.x, e.y, 10 + S.combo * 2, P.kinds[e.b], 150);
        floatText(e.x, e.y - 16, S.combo > 1 ? `+${e.a} ×${S.combo}` : `+${e.a}`, S.combo > 1 ? P.accent : P.ink, 16 + Math.min(S.combo, 6) * 2);
        if (e.b === L.FIREFLY) floatText(e.x, e.y + 14, '+silk', P.silk, 14);
        shake = Math.max(shake, 2 + S.combo);
        break;
      }
      case L.EV_SNAP: case L.EV_CUT: {
        const t = S.threads[e.a];
        dropThread(t);
        burst(e.x, e.y, 16, e.type === L.EV_CUT ? P.bad : P.silk, 180, 200);
        if (e.type === L.EV_CUT) { SFX.cut(); floatText(e.x, e.y, 'snip!', P.bad, 18); shake = Math.max(shake, 9); flash = 0.25; }
        else { SFX.snap(); shake = Math.max(shake, 6); }
        break;
      }
      case L.EV_FADE: { const t = S.threads[e.a]; burst(e.x, e.y, 6, P.silk, 40, -20, 1.6); t.vib = 0; break; }
      case L.EV_EAT: SFX.eat(); burst(e.x, e.y, 6, P.cocoon, 50, 0, 1.5); break;
      case L.EV_LEVEL: SFX.level(); levelBanner = 1.8; bannerLevel = e.a; break;
      case L.EV_OVER: SFX.over(); shake = 12; gameOver(); break;
    }
  }
  S.evCount = 0;
}

// ---------- loop ----------
let lastTime = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (!S) { drawIdle(now); return; }
  let dt = lastTime ? (now - lastTime) / 1000 : 0;
  lastTime = now; if (dt > 0.05) dt = 0.05;
  if (mode === 'play') {
    updateKeyboard(dt);
    L.clearEvents(S);
    L.step(S, dt);
    handleEvents();
  }
  if (mode !== 'paused') updateFx(dt);
  render(now / 1000);
  updateHud();
}
function updateKeyboard(dt) {
  if (!kb.keys.size) return;
  const sp = 360 * dt;
  let dx = 0, dy = 0;
  for (const k of kb.keys) {
    if (k === 'arrowleft' || k === 'a') dx -= 1; else if (k === 'arrowright' || k === 'd') dx += 1;
    else if (k === 'arrowup' || k === 'w') dy -= 1; else if (k === 'arrowdown' || k === 's') dy += 1;
  }
  kb.x = Math.max(S.margin, Math.min(S.w - S.margin, kb.x + dx * sp));
  kb.y = Math.max(S.margin, Math.min(S.h - S.margin, kb.y + dy * sp));
}
function updateFx(dt) {
  shake *= Math.exp(-10 * dt); if (shake < 0.1) shake = 0;
  flash = Math.max(0, flash - dt); levelBanner = Math.max(0, levelBanner - dt);
  for (const p of PARTS) { if (!p.on) continue; p.life -= dt; if (p.life <= 0) { p.on = false; continue; } p.vx *= 0.96; p.vy = p.vy * 0.96 + p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; }
  for (const t of TEXTS) { if (!t.on) continue; t.life -= dt * 0.9; t.y -= 30 * dt; if (t.life <= 0) t.on = false; }
  for (const f of FALL) { if (!f.on) continue; f.life -= dt; f.vy += 600 * dt; f.y1 += f.vy * dt; f.y2 += f.vy * dt * 1.2; if (f.life <= 0) f.on = false; }
  // spider chases the oldest stuck bug, else returns home
  let tx = S.w / 2, ty = S.margin + 4, oldest = -1;
  for (const b of S.bugs) if (b.active && b.stuck && b.stuckT > oldest) { oldest = b.stuckT; tx = b.x; ty = b.y; }
  const dx = tx - spider.x, dy = ty - spider.y, d = Math.hypot(dx, dy);
  const v = Math.min(d, 520 * dt);
  if (d > 1) { spider.x += dx / d * v; spider.y += dy / d * v; spider.ang = Math.atan2(dy, dx); spider.walk += v * 0.15; }
}

function threadOffset(t, u, time) {
  // perpendicular vibration amount at param u
  return Math.sin(time * 38 + t.id) * t.vib * 9 * Math.sin(Math.PI * u);
}

function render(time) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(bgCanvas, 0, 0);
  const sx = shake ? (Math.random() - 0.5) * shake * 2 : 0, sy = shake ? (Math.random() - 0.5) * shake * 2 : 0;
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * (offX + sx), dpr * (offY + sy));

  // threads
  ctx.lineCap = 'round';
  for (let i = 0; i < L.MAX_THREADS; i++) {
    const t = S.threads[i]; if (!t.active) continue;
    const lifeLeft = 1 - t.age / L.THREAD_LIFE;
    const alpha = Math.min(1, lifeLeft * 3) * (0.55 + 0.45 * (t.hp / L.THREAD_HP));
    const dx = t.x2 - t.x1, dy = t.y2 - t.y1, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
    const off = threadOffset(t, 0.5, time) * 2;
    const mx = (t.x1 + t.x2) / 2 + nx * off, my = (t.y1 + t.y2) / 2 + ny * off + len * 0.015;
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = P.silk; ctx.lineWidth = 1.2 + t.hp * 0.45;
    ctx.beginPath(); ctx.moveTo(t.x1, t.y1); ctx.quadraticCurveTo(mx, my, t.x2, t.y2); ctx.stroke();
    // dew drops
    ctx.fillStyle = P.silk;
    for (let k = 1; k <= 3; k++) {
      const u = ((k * 0.27 + t.id * 0.13) % 0.8) + 0.1, w = 2 * u * (1 - u);
      const x = (1 - u) * (1 - u) * t.x1 + w * mx + u * u * t.x2, y = (1 - u) * (1 - u) * t.y1 + w * my + u * u * t.y2;
      ctx.beginPath(); ctx.arc(x, y, 1.8, 0, 7); ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  // falling torn silk
  ctx.strokeStyle = P.silk; ctx.lineWidth = 1.2;
  for (const f of FALL) { if (!f.on) continue; ctx.globalAlpha = f.life; ctx.beginPath(); ctx.moveTo(f.x1, f.y1); ctx.quadraticCurveTo((f.x1 + f.x2) / 2, Math.max(f.y1, f.y2) + 30, f.x2, f.y2); ctx.stroke(); }
  ctx.globalAlpha = 1;

  // drag preview
  if (drag.on) {
    const cx = kb.on ? kb.x : drag.cx, cy = kb.on ? kb.y : drag.cy;
    const sn = L.findSnap(S, cx, cy, 30, hover);
    const ex = sn ? hover.x : cx, ey = sn ? hover.y : cy;
    const res = L.checkThread(S, drag.x, drag.y, ex, ey);
    const ok = sn && res === 0;
    ctx.setLineDash([6, 6]); ctx.lineDashOffset = -time * 30;
    ctx.strokeStyle = ok ? P.accent : (res === 2 ? P.bad : P.silk); ctx.globalAlpha = ok ? 0.95 : 0.5; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(drag.x, drag.y); ctx.lineTo(ex, ey); ctx.stroke();
    ctx.setLineDash([]); ctx.globalAlpha = 1;
    ctx.fillStyle = P.accent; ctx.beginPath(); ctx.arc(drag.x, drag.y, 6, 0, 7); ctx.fill();
    if (sn) { ctx.strokeStyle = ok ? P.accent : P.bad; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(ex, ey, 9, 0, 7); ctx.stroke(); }
    if (res !== 1) {
      const cost = Math.ceil(L.threadCost(drag.x, drag.y, ex, ey));
      ctx.font = '700 13px ui-rounded, system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillStyle = res === 2 ? P.bad : P.ink; ctx.fillText(`${cost} silk`, (drag.x + ex) / 2, (drag.y + ey) / 2 - 10);
    }
  }

  // bugs
  for (let i = 0; i < L.MAX_BUGS; i++) {
    const b = S.bugs[i]; if (!b.active) continue;
    drawBug(b, time);
  }

  drawSpider(time);

  // particles
  for (const p of PARTS) {
    if (!p.on) continue;
    ctx.globalAlpha = p.life / p.max; ctx.fillStyle = p.c;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // texts
  ctx.textAlign = 'center';
  for (const t of TEXTS) {
    if (!t.on) continue;
    ctx.globalAlpha = Math.min(1, t.life * 2); ctx.fillStyle = t.c;
    ctx.font = `800 ${t.size}px ui-rounded, system-ui, sans-serif`; ctx.fillText(t.s, t.x, t.y);
  }
  ctx.globalAlpha = 1;

  // keyboard cursor
  if (kb.on && mode === 'play') {
    const sn = L.findSnap(S, kb.x, kb.y, 30, hover);
    ctx.strokeStyle = P.accent; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(kb.x, kb.y, 12, 0, 7); ctx.moveTo(kb.x - 18, kb.y); ctx.lineTo(kb.x - 6, kb.y); ctx.moveTo(kb.x + 6, kb.y); ctx.lineTo(kb.x + 18, kb.y);
    ctx.moveTo(kb.x, kb.y - 18); ctx.lineTo(kb.x, kb.y - 6); ctx.moveTo(kb.x, kb.y + 6); ctx.lineTo(kb.x, kb.y + 18); ctx.stroke();
    if (sn) { ctx.fillStyle = P.accent; ctx.globalAlpha = 0.6; ctx.beginPath(); ctx.arc(hover.x, hover.y, 7, 0, 7); ctx.fill(); ctx.globalAlpha = 1; }
  } else if (!drag.on && mode === 'play' && S.time < 6 && S.caught === 0) {
    // first-seconds hint: pulse the knots
    const a = 0.35 + 0.35 * Math.sin(time * 5);
    ctx.strokeStyle = P.accent; ctx.globalAlpha = a; ctx.lineWidth = 2;
    for (const k of S.anchors) { ctx.beginPath(); ctx.arc(k.x, k.y, 11, 0, 7); ctx.stroke(); }
    ctx.globalAlpha = 1; ctx.fillStyle = P.ink; ctx.font = '700 17px ui-rounded, system-ui, sans-serif';
    ctx.fillText('Drag from knot to knot to spin silk', S.w / 2, S.h / 2);
  }

  // level banner
  if (levelBanner > 0) {
    ctx.globalAlpha = Math.min(1, levelBanner); ctx.fillStyle = P.accent;
    ctx.font = `900 ${40 + (1.8 - levelBanner) * 8}px ui-rounded, system-ui, sans-serif`;
    ctx.fillText(`Level ${bannerLevel}`, S.w / 2, S.h * 0.42);
    ctx.font = '700 15px ui-rounded, system-ui, sans-serif'; ctx.fillStyle = P.ink;
    ctx.fillText(bannerLevel === 2 ? 'Watch out — wasps cut silk!' : 'Faster bugs, hungrier spider', S.w / 2, S.h * 0.42 + 28);
    ctx.globalAlpha = 1;
  }
  if (flash > 0) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = flash; ctx.fillStyle = P.bad; ctx.fillRect(0, 0, cv.width, cv.height); ctx.globalAlpha = 1; }
}

function drawBug(b, time) {
  const k = b.kind, r = L.KINDS[k].r, c = P.kinds[k];
  let x = b.x, y = b.y, ang;
  if (b.stuck) {
    const t = S.threads[b.thread];
    if (t.active && t.id === b.threadId) {
      const dx = t.x2 - t.x1, dy = t.y2 - t.y1, len = Math.hypot(dx, dy) || 1;
      const o = threadOffset(t, b.u, time);
      x += -dy / len * o; y += dx / len * o;
    }
    const wrap = Math.min(1, b.stuckT / L.EAT_TIME);
    // wriggle then wrap into a cocoon
    x += Math.sin(time * 50 + b.phase) * 1.5 * (1 - wrap);
    ctx.fillStyle = c; ctx.globalAlpha = 1 - wrap * 0.7;
    ctx.beginPath(); ctx.arc(x, y, r * (1 - wrap * 0.3), 0, 7); ctx.fill();
    ctx.globalAlpha = wrap; ctx.fillStyle = P.cocoon;
    ctx.beginPath(); ctx.ellipse(x, y, r * 0.6, r * 0.9, 0.3, 0, 7); ctx.fill();
    ctx.globalAlpha = 1;
    return;
  }
  ang = Math.atan2(b.y - b.py, b.x - b.px);
  const flap = Math.sin(time * (k === MOTH_K ? 18 : 40) + b.phase);
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
  if (k === L.FIREFLY) {
    ctx.globalAlpha = 0.25 + 0.15 * flap; ctx.fillStyle = c; ctx.beginPath(); ctx.arc(0, 0, r * 2.6, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
  }
  // wings
  ctx.fillStyle = k === L.WASP ? 'rgba(255,255,255,0.55)' : c; ctx.globalAlpha = k === L.WASP ? 1 : 0.55;
  const wl = k === L.MOTH ? r * 1.2 : r * 0.9, ws = 0.4 + 0.6 * Math.abs(flap);
  ctx.beginPath(); ctx.ellipse(-r * 0.2, -r * 0.6 * ws, wl, r * 0.5, -0.5, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(-r * 0.2, r * 0.6 * ws, wl, r * 0.5, 0.5, 0, 7); ctx.fill();
  ctx.globalAlpha = 1;
  // body
  if (k === L.WASP) {
    ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(0, 0, r, r * 0.55, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#1a1420'; ctx.fillRect(-r * 0.5, -r * 0.55, r * 0.25, r * 1.1); ctx.fillRect(r * 0.05, -r * 0.55, r * 0.25, r * 1.1);
    ctx.beginPath(); ctx.moveTo(-r, 0); ctx.lineTo(-r * 1.5, 0); ctx.strokeStyle = '#1a1420'; ctx.lineWidth = 2; ctx.stroke();
  } else if (k === L.BEETLE) {
    ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(0, 0, r, r * 0.8, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(-r, 0); ctx.lineTo(r * 0.6, 0); ctx.stroke();
  } else {
    ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(0, 0, r * 0.75, r * 0.4, 0, 0, 7); ctx.fill();
  }
  ctx.fillStyle = '#1a1420'; ctx.beginPath(); ctx.arc(r * 0.7, 0, Math.max(1.5, r * 0.22), 0, 7); ctx.fill();
  ctx.restore();
}
const MOTH_K = L.MOTH;

function drawSpider(time) {
  const x = spider.x, y = spider.y;
  // drag line back to the branch
  ctx.strokeStyle = P.silk; ctx.globalAlpha = 0.5; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(S.w / 2, S.margin); ctx.lineTo(x, y); ctx.stroke(); ctx.globalAlpha = 1;
  ctx.save(); ctx.translate(x, y); ctx.rotate(spider.ang + Math.PI / 2);
  const hunger = S.hunger / L.HUNGER_MAX, pulse = 1 + 0.04 * Math.sin(time * 4);
  ctx.strokeStyle = P.spider; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
  for (let i = 0; i < 4; i++) {
    for (let s = -1; s <= 1; s += 2) {
      const w = Math.sin(spider.walk + i * 1.3 + (s > 0 ? Math.PI : 0)) * 3;
      const a = (-0.9 + i * 0.6);
      ctx.beginPath(); ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(s * 11, a * 9 - 4 + w, s * 17, a * 12 + 4 + w); ctx.stroke();
    }
  }
  ctx.fillStyle = P.spider;
  ctx.beginPath(); ctx.ellipse(0, 6, 9 * pulse * (0.8 + 0.3 * hunger), 11 * pulse * (0.8 + 0.3 * hunger), 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.arc(0, -6, 6, 0, 7); ctx.fill();
  ctx.fillStyle = P.spiderHi; ctx.beginPath(); ctx.arc(0, 7, 3.2, 0, 7); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(-2.3, -8, 1.6, 0, 7); ctx.arc(2.3, -8, 1.6, 0, 7); ctx.fill();
  ctx.restore();
}

function drawIdle(now) {
  // gentle title backdrop before the first game
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = P.sky1; ctx.fillRect(0, 0, cw, ch);
  ctx.strokeStyle = P.silk; ctx.globalAlpha = 0.18; ctx.lineWidth = 1;
  const cx = cw / 2, cy = ch / 2, R = Math.max(cw, ch) * 0.6, t = now / 4000;
  ctx.beginPath();
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2 + t * 0.2; ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); }
  for (let ring = 1; ring < 9; ring++) {
    const rr = ring * R / 9;
    for (let i = 0; i <= 12; i++) { const a = i / 12 * Math.PI * 2 + t * 0.2; const px = cx + Math.cos(a) * rr, py = cy + Math.sin(a) * rr; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
  }
  ctx.stroke(); ctx.globalAlpha = 1;
}

function updateHud() {
  if (!S) return;
  const h = Math.round(S.hunger), sk = Math.round(S.silk);
  if (h !== lastHunger) { lastHunger = h; $('hungerBar').style.transform = `scaleX(${h / 100})`; $('hungerBar').parentElement.classList.toggle('low', h < 25); }
  if (sk !== lastSilk) { lastSilk = sk; $('silkBar').style.transform = `scaleX(${sk / 100})`; }
  if (S.score !== lastScore) { lastScore = S.score; $('score').textContent = S.score; }
  if (S.level !== lastLevel) { lastLevel = S.level; $('level').textContent = S.level; }
}

darkMq.addEventListener('change', () => { setPalette(); if (S) drawBackground(); });
new ResizeObserver(resize).observe(cv);
resize();
requestAnimationFrame(frame);
$('playBtn').focus();
// read-only handle for automated smoke tests
Object.defineProperty(window, 'silkSnare', { value: Object.freeze({ state: () => S, view: () => ({ scale, offX, offY }) }) });
