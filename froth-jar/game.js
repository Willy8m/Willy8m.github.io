// Froth Jar — rendering, input, juice. Rules live in logic.js.
import {
  arenaSize, createRun, createLevel, createEvents, resetEvents, startBubble, releaseBubble,
  step, advanceRun, levelParams,
} from './logic.js';
import { unlock, sfx, startGrow, updateGrow, stopGrow, isMuted, setMuted } from './audio.js';

const $ = (id) => document.getElementById(id);
const cv = $('cv'), cx = cv.getContext('2d');
const stage = $('stage');
const BEST_KEY = 'froth-jar:best';
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

let best = 0;
try { best = +localStorage.getItem(BEST_KEY) || 0; } catch { /* ignore */ }

// ---------- state ----------
let mode = 'title';           // title | play | paused | clear | over
let run = createRun();
let lvl = null;
const ev = createEvents();
let modeTimer = 0;
let pointerGrowing = false;
let keyGrowing = false;
const cursor = { x: 0, y: 0, show: false };
const keys = { left: false, right: false, up: false, down: false };
let shake = 0, flash = 0, lastBounceSfx = 0, now = 0;

// ---------- view / colours ----------
let dpr = 1, W = 0, H = 0;
const view = { s: 1, ox: 0, oy: 0 };
const C = {};
function readColors() {
  const cs = getComputedStyle(document.documentElement);
  for (const k of ['jar', 'jar-edge', 'ink', 'muted', 'accent', 'accent2', 'burr', 'burr-core', 'bg']) C[k] = cs.getPropertyValue('--' + k).trim();
  C.light = matchMedia('(prefers-color-scheme: light)').matches;
  buildSprites();
  jarDirty = true;
}

// ---------- sprites (pre-rendered once, drawn scaled every frame) ----------
const HUES = [190, 300, 160, 40, 260, 340];
const bubbleSprites = [];
let burrSpikes = null, burrFace = null, jarCanvas = null, jarDirty = true;
const SP = 256;
function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function buildSprites() {
  bubbleSprites.length = 0;
  for (const hue of HUES) {
    const c = makeCanvas(SP, SP), g = c.getContext('2d');
    const r = SP / 2 - 4;
    const sat = C.light ? 75 : 90, lit = C.light ? 55 : 72;
    const grad = g.createRadialGradient(SP / 2, SP / 2, r * 0.2, SP / 2, SP / 2, r);
    grad.addColorStop(0, `hsla(${hue},${sat}%,${lit}%,0.05)`);
    grad.addColorStop(0.7, `hsla(${hue},${sat}%,${lit}%,${C.light ? 0.22 : 0.16})`);
    grad.addColorStop(1, `hsla(${hue},${sat}%,${lit + 10}%,${C.light ? 0.55 : 0.45})`);
    g.fillStyle = grad;
    g.beginPath(); g.arc(SP / 2, SP / 2, r, 0, 7); g.fill();
    // iridescent rim
    g.lineWidth = 5;
    const rim = g.createLinearGradient(0, 0, SP, SP);
    rim.addColorStop(0, `hsla(${hue},95%,${lit + 8}%,0.95)`);
    rim.addColorStop(0.5, `hsla(${(hue + 80) % 360},95%,${lit + 8}%,0.8)`);
    rim.addColorStop(1, `hsla(${(hue + 160) % 360},95%,${lit + 8}%,0.95)`);
    g.strokeStyle = rim;
    g.beginPath(); g.arc(SP / 2, SP / 2, r, 0, 7); g.stroke();
    // highlights
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.beginPath(); g.ellipse(SP * 0.34, SP * 0.3, SP * 0.09, SP * 0.05, -0.7, 0, 7); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.5)';
    g.beginPath(); g.arc(SP * 0.24, SP * 0.42, SP * 0.025, 0, 7); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 4;
    g.beginPath(); g.arc(SP / 2, SP / 2, r * 0.82, 0.25 * Math.PI, 0.55 * Math.PI); g.stroke();
    bubbleSprites.push(c);
  }
  // burr: spiky shell (rotates) + face (stays upright)
  const B = 96;
  burrSpikes = makeCanvas(B, B);
  let g = burrSpikes.getContext('2d');
  g.translate(B / 2, B / 2);
  g.fillStyle = C.burr;
  g.beginPath();
  const n = 11;
  for (let i = 0; i < n * 2; i++) {
    const a = (i / (n * 2)) * Math.PI * 2;
    const rr = i % 2 === 0 ? B * 0.47 : B * 0.3;
    if (i === 0) g.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); else g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  g.closePath(); g.fill();
  g.fillStyle = C['burr-core'];
  g.beginPath(); g.arc(0, 0, B * 0.29, 0, 7); g.fill();
  burrFace = makeCanvas(B, B);
  g = burrFace.getContext('2d');
  g.translate(B / 2, B / 2);
  g.fillStyle = '#fff';
  g.beginPath(); g.ellipse(-B * 0.09, -B * 0.02, B * 0.07, B * 0.08, 0, 0, 7); g.ellipse(B * 0.09, -B * 0.02, B * 0.07, B * 0.08, 0, 0, 7); g.fill();
  g.fillStyle = '#1a0614';
  g.beginPath(); g.arc(-B * 0.075, 0, B * 0.035, 0, 7); g.arc(B * 0.105, 0, B * 0.035, 0, 7); g.fill();
  g.strokeStyle = '#fff'; g.lineWidth = B * 0.025; g.lineCap = 'round';
  g.beginPath(); g.moveTo(-B * 0.17, -B * 0.13); g.lineTo(-B * 0.04, -B * 0.09); g.moveTo(B * 0.17, -B * 0.13); g.lineTo(B * 0.04, -B * 0.09); g.stroke();
}

function buildJar() {
  if (!lvl) return;
  const w = Math.max(1, Math.round(lvl.w * view.s * dpr)), h = Math.max(1, Math.round(lvl.h * view.s * dpr));
  if (!jarCanvas) jarCanvas = makeCanvas(w, h);
  jarCanvas.width = w; jarCanvas.height = h;
  const g = jarCanvas.getContext('2d');
  const rad = Math.min(w, h) * 0.04;
  const grad = g.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, C.jar);
  grad.addColorStop(1, C.light ? '#cfe3f2' : '#121a38');
  g.fillStyle = grad;
  roundRect(g, 0, 0, w, h, rad); g.fill();
  // faint glass streaks
  g.globalAlpha = C.light ? 0.35 : 0.08;
  g.fillStyle = '#fff';
  g.fillRect(w * 0.06, h * 0.05, w * 0.012, h * 0.9);
  g.fillRect(w * 0.09, h * 0.1, w * 0.005, h * 0.6);
  g.globalAlpha = 1;
  g.lineWidth = 3 * dpr;
  g.strokeStyle = C['jar-edge'];
  roundRect(g, 1.5 * dpr, 1.5 * dpr, w - 3 * dpr, h - 3 * dpr, rad); g.stroke();
  jarDirty = false;
}
function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = stage.clientWidth; H = stage.clientHeight;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  fitView();
}
function fitView() {
  if (!lvl) return;
  const pad = Math.min(16, W * 0.03);
  view.s = Math.min((W - pad * 2) / lvl.w, (H - pad * 2) / lvl.h);
  view.ox = (W - lvl.w * view.s) / 2; view.oy = (H - lvl.h * view.s) / 2;
  jarDirty = true;
}
function toArena(clientX, clientY) {
  const r = cv.getBoundingClientRect();
  return { x: (clientX - r.left - view.ox) / view.s, y: (clientY - r.top - view.oy) / view.s };
}

// ---------- particles & floating text (fixed pools, no per-frame allocation) ----------
const PN = 360;
const parts = [];
for (let i = 0; i < PN; i++) parts.push({ life: 0, max: 1, x: 0, y: 0, vx: 0, vy: 0, size: 2, col: '', ring: false });
let pi = 0;
function spawn(x, y, vx, vy, life, size, col, ring = false) {
  const p = parts[pi]; pi = (pi + 1) % PN;
  p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.life = life; p.max = life; p.size = size; p.col = col; p.ring = ring;
}
function burst(x, y, count, speed, col, size = 4, life = 0.6) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.7);
    spawn(x, y, Math.cos(a) * s, Math.sin(a) * s, life * (0.6 + Math.random() * 0.6), size * (0.5 + Math.random()), col);
  }
}
const texts = [];
for (let i = 0; i < 12; i++) texts.push({ t: 0, x: 0, y: 0, s: '', col: '', size: 28 });
let ti = 0;
function floatText(x, y, s, col, size = 30) {
  const o = texts[ti]; ti = (ti + 1) % texts.length;
  o.t = 1.1; o.x = x; o.y = y; o.s = s; o.col = col; o.size = size;
}

// ---------- HUD ----------
const hud = { level: $('hLevel'), score: $('hScore'), fill: $('hFill'), target: $('hTarget'), fillTxt: $('hFillTxt'), time: $('hTime'), lives: $('hLives') };
const last = { level: -1, score: -1, fill: -1, target: -1, time: -1, lives: -1 };
const BAR = 0.8; // bar spans 0..80% of the jar
function updateHud() {
  if (!lvl || mode === 'title') return;
  if (last.level !== run.level) { last.level = run.level; hud.level.textContent = run.level; }
  if (last.score !== run.score) { last.score = run.score; hud.score.textContent = run.score.toLocaleString(); }
  const f = Math.round(lvl.covered * 100);
  if (last.fill !== f || last.target !== lvl.target) {
    last.fill = f; last.target = lvl.target;
    hud.fill.style.width = Math.min(100, (lvl.covered / BAR) * 100) + '%';
    hud.target.style.left = (lvl.target / BAR) * 100 + '%';
    hud.fillTxt.textContent = `${f}% / ${Math.round(lvl.target * 100)}%`;
  }
  const t = Math.ceil(lvl.time);
  if (last.time !== t) {
    last.time = t; hud.time.textContent = t;
    hud.time.style.color = t <= 10 ? C.burr : '';
  }
  if (last.lives !== run.lives) { last.lives = run.lives; hud.lives.textContent = '●'.repeat(Math.max(0, run.lives)); hud.lives.parentElement.setAttribute('aria-label', run.lives + ' lives'); }
}

// ---------- flow ----------
let seedBase = (Date.now() & 0xffffff) >>> 0;
function newLevel() {
  const a = arenaSize(W / Math.max(1, H));
  lvl = createLevel(run, a.w, a.h, (seedBase + run.level * 7919) >>> 0);
  fitView();
  cursor.x = lvl.w / 2; cursor.y = lvl.h / 2;
  pointerGrowing = keyGrowing = false;
  updateHud();
}
function show(id, on) { $(id).classList.toggle('show', on); }
function startGame() {
  unlock(); sfx.click();
  run = createRun(); seedBase = (Date.now() & 0xffffff) >>> 0;
  newLevel();
  mode = 'play';
  document.body.classList.remove('at-title');
  show('sTitle', false); show('sOver', false); show('sPause', false);
  const p = levelParams(1);
  showBanner(`Level 1<small>Fill ${Math.round(p.target * 100)}% of the jar</small>`, 1400);
  cv.focus({ preventScroll: true });
}
function pause() {
  if (mode !== 'play') return;
  mode = 'paused'; releaseHeld(); stopGrow();
  show('sPause', true); $('bResume').focus();
}
function resume() {
  if (mode !== 'paused') return;
  mode = 'play'; show('sPause', false); cv.focus({ preventScroll: true });
}
function gameOver() {
  mode = 'over';
  const isBest = run.score > best;
  if (isBest) { best = run.score; try { localStorage.setItem(BEST_KEY, String(best)); } catch { /* ignore */ } }
  $('oScore').textContent = run.score.toLocaleString();
  $('oBest').textContent = isBest && best > 0 ? '★ New best!' : `Best: ${best.toLocaleString()}`;
  $('oWhy').textContent = lvl.timeUp ? `Time ran out on level ${run.level}.` : `Your last bubble popped on level ${run.level}.`;
  $('tBest').textContent = best.toLocaleString();
  show('sOver', true); $('bAgain').focus();
}
let bannerT = 0;
function showBanner(html, ms) { const b = $('banner'); b.innerHTML = html; b.classList.add('show'); bannerT = ms / 1000; }

function releaseHeld() {
  if (lvl && lvl.growing.active) { resetEvents(ev); releaseBubble(lvl, ev); handleEvents(); }
  pointerGrowing = keyGrowing = false;
}
function tryStart(x, y) {
  if (mode !== 'play') return false;
  if (startBubble(lvl, x, y)) { startGrow(); return true; }
  sfx.deny();
  spawn(x, y, 0, 0, 0.35, 18, C.burr, true);
  return false;
}

// ---------- events -> juice ----------
function handleEvents() {
  if (ev.bounces && now - lastBounceSfx > 0.07) { lastBounceSfx = now; sfx.bounce(); }
  if (ev.bounces) spawn(ev.bx, ev.by, (Math.random() - 0.5) * 60, (Math.random() - 0.5) * 60, 0.3, 3, C.burr);
  if (ev.fizzled) { stopGrow(); sfx.fizzle(); burst(lvl.growing.x, lvl.growing.y, 6, 80, C.accent, 3, 0.3); }
  if (ev.frozen) {
    const b = ev.frozen;
    stopGrow(); sfx.set(ev.big);
    b.born = now;
    const col = `hsl(${HUES[b.hue]},90%,70%)`;
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      spawn(b.x + Math.cos(a) * b.r, b.y + Math.sin(a) * b.r, Math.cos(a) * 90, Math.sin(a) * 90, 0.5, 4, col);
    }
    floatText(b.x, b.y, (ev.big ? 'HUGE! +' : '+') + ev.points, ev.big ? C.accent2 : C.ink, ev.big ? 40 : 28);
    if (ev.big) shake = Math.max(shake, 6);
  }
  if (ev.popped) {
    stopGrow(); sfx.pop();
    shake = 16; flash = 0.35;
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2, s = 150 + Math.random() * 350;
      spawn(ev.px + Math.cos(a) * ev.pr * 0.9, ev.py + Math.sin(a) * ev.pr * 0.9, Math.cos(a) * s, Math.sin(a) * s, 0.7, 5, C.accent);
    }
    spawn(ev.px, ev.py, 0, 0, 0.4, ev.pr, C.accent, true);
    floatText(ev.px, ev.py, run.lives > 0 ? 'POP!  −1' : 'POP!', C.burr, 38);
    pointerGrowing = keyGrowing = false;
  }
  if (ev.cleared) {
    sfx.clear();
    mode = 'clear'; modeTimer = 1.8;
    pointerGrowing = keyGrowing = false;
    for (const b of lvl.bubbles) burst(b.x, b.y, 4, 160, `hsl(${HUES[b.hue]},90%,70%)`, 5, 1);
    showBanner(`Jar full!<small>Time bonus +${ev.bonus.toLocaleString()}</small>`, 1700);
  }
  if (ev.over) {
    lvl.timeUp = ev.timeUp;
    stopGrow(); sfx.over();
    if (ev.timeUp) showBanner('Time!', 900);
    mode = 'ending'; modeTimer = 1.1;
  }
}

// ---------- update ----------
function update(dt) {
  if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) $('banner').classList.remove('show'); }
  if (mode === 'title' && lvl) {
    // attract mode: burrs bounce around behind the title card
    lvl.time = 60;
    step(lvl, dt, resetEvents(ev));
  } else if (mode === 'play') {
    if (keys.left || keys.right || keys.up || keys.down) {
      const sp = 560 * dt;
      cursor.x = Math.max(0, Math.min(lvl.w, cursor.x + ((keys.right ? 1 : 0) - (keys.left ? 1 : 0)) * sp));
      cursor.y = Math.max(0, Math.min(lvl.h, cursor.y + ((keys.down ? 1 : 0) - (keys.up ? 1 : 0)) * sp));
    }
    step(lvl, dt, resetEvents(ev));
    handleEvents();
    if (lvl.growing.active) updateGrow(Math.min(1, lvl.growing.r / 400));
  } else if (mode === 'clear') {
    modeTimer -= dt;
    if (modeTimer <= 0) {
      advanceRun(run);
      newLevel();
      mode = 'play';
      showBanner(`Level ${run.level}<small>${lvl.burrs.length} burrs · fill ${Math.round(lvl.target * 100)}%</small>`, 1400);
    }
  } else if (mode === 'ending') {
    modeTimer -= dt;
    if (modeTimer <= 0) gameOver();
  }
  // decay juice
  shake = reduceMotion ? 0 : Math.max(0, shake - dt * 40);
  flash = Math.max(0, flash - dt);
  for (let i = 0; i < PN; i++) {
    const p = parts[i];
    if (p.life <= 0) continue;
    p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.94; p.vy = p.vy * 0.94 + 120 * dt;
  }
  for (let i = 0; i < texts.length; i++) if (texts[i].t > 0) { texts[i].t -= dt; texts[i].y -= 50 * dt; }
  updateHud();
}

// ---------- draw ----------
const DASH = [6, 8], NODASH = [];
function draw() {
  cx.setTransform(1, 0, 0, 1, 0, 0);
  cx.clearRect(0, 0, cv.width, cv.height);
  if (!lvl) return;
  if (jarDirty) buildJar();
  const sx = shake ? (Math.random() - 0.5) * shake : 0, sy = shake ? (Math.random() - 0.5) * shake : 0;
  cx.setTransform(dpr, 0, 0, dpr, (view.ox + sx) * dpr, (view.oy + sy) * dpr);
  cx.drawImage(jarCanvas, 0, 0, lvl.w * view.s, lvl.h * view.s);
  cx.scale(view.s, view.s);

  // settled bubbles with squash-and-stretch wobble
  const bs = lvl.bubbles;
  for (let i = 0; i < bs.length; i++) {
    const b = bs[i];
    let wx = 1, wy = 1;
    const age = now - b.born;
    if (age < 1 && !reduceMotion) { const w = 0.14 * Math.exp(-5 * age) * Math.sin(age * 26); wx = 1 + w; wy = 1 - w; }
    if (b.hit > 0) { const w = 0.03 * b.hit * Math.sin(now * 40); wx += w; wy -= w; b.hit = Math.max(0, b.hit - 1 / 20); }
    const breathe = 1 + 0.012 * Math.sin(now * 2 + i);
    const rx = b.r * wx * breathe, ry = b.r * wy * breathe;
    cx.drawImage(bubbleSprites[b.hue], b.x - rx, b.y - ry, rx * 2, ry * 2);
  }

  // growing bubble + its reach ring
  const g = lvl.growing;
  if (g.active) {
    let danger = 0;
    for (let i = 0; i < lvl.burrs.length; i++) {
      const u = lvl.burrs[i];
      const d = Math.hypot(u.x - g.x, u.y - g.y) - g.r - u.r;
      if (d < 80) danger = Math.max(danger, 1 - d / 80);
    }
    cx.setLineDash(DASH);
    cx.lineWidth = 2;
    cx.strokeStyle = C.muted;
    cx.globalAlpha = 0.5;
    cx.beginPath(); cx.arc(g.x, g.y, g.maxR, 0, Math.PI * 2); cx.stroke();
    cx.setLineDash(NODASH);
    cx.globalAlpha = 1;
    const wob = 1 + 0.03 * Math.sin(now * 30);
    const hue = lvl.hue % bubbleSprites.length;
    cx.drawImage(bubbleSprites[hue], g.x - g.r * wob, g.y - g.r / wob, g.r * 2 * wob, g.r * 2 / wob);
    if (danger > 0) {
      cx.globalAlpha = danger * (0.6 + 0.4 * Math.sin(now * 40));
      cx.strokeStyle = C.burr; cx.lineWidth = 4;
      cx.beginPath(); cx.arc(g.x, g.y, g.r + 3, 0, Math.PI * 2); cx.stroke();
      cx.globalAlpha = 1;
    }
  }

  // burrs
  const BS = 96, k = (15 / (BS * 0.3)) * 1.05;
  for (let i = 0; i < lvl.burrs.length; i++) {
    const b = lvl.burrs[i];
    const sz = BS * k;
    cx.save();
    cx.translate(b.x, b.y);
    cx.rotate(b.spin);
    cx.drawImage(burrSpikes, -sz / 2, -sz / 2, sz, sz);
    cx.restore();
    // eyes look where the burr is going
    const sp = Math.hypot(b.vx, b.vy) || 1;
    cx.drawImage(burrFace, b.x - sz / 2 + (b.vx / sp) * 2, b.y - sz / 2 + (b.vy / sp) * 2, sz, sz);
  }

  // particles
  for (let i = 0; i < PN; i++) {
    const p = parts[i];
    if (p.life <= 0) continue;
    const t = p.life / p.max;
    cx.globalAlpha = t;
    if (p.ring) {
      cx.strokeStyle = p.col; cx.lineWidth = 3;
      cx.beginPath(); cx.arc(p.x, p.y, p.size * (1.5 - t * 0.5), 0, Math.PI * 2); cx.stroke();
    } else {
      cx.fillStyle = p.col;
      cx.beginPath(); cx.arc(p.x, p.y, p.size * (0.4 + t * 0.6), 0, Math.PI * 2); cx.fill();
    }
  }
  cx.globalAlpha = 1;

  // floating score text
  cx.textAlign = 'center'; cx.textBaseline = 'middle';
  for (let i = 0; i < texts.length; i++) {
    const o = texts[i];
    if (o.t <= 0) continue;
    cx.globalAlpha = Math.min(1, o.t * 2);
    cx.font = `900 ${o.size}px Nunito, "Trebuchet MS", system-ui, sans-serif`;
    cx.lineWidth = 5; cx.strokeStyle = C.bg; cx.strokeText(o.s, o.x, o.y);
    cx.fillStyle = o.col; cx.fillText(o.s, o.x, o.y);
  }
  cx.globalAlpha = 1;

  // keyboard crosshair
  if (cursor.show && mode === 'play') {
    cx.strokeStyle = C.ink; cx.lineWidth = 2; cx.globalAlpha = 0.85;
    cx.beginPath();
    cx.arc(cursor.x, cursor.y, 14, 0, Math.PI * 2);
    cx.moveTo(cursor.x - 22, cursor.y); cx.lineTo(cursor.x - 8, cursor.y);
    cx.moveTo(cursor.x + 8, cursor.y); cx.lineTo(cursor.x + 22, cursor.y);
    cx.moveTo(cursor.x, cursor.y - 22); cx.lineTo(cursor.x, cursor.y - 8);
    cx.moveTo(cursor.x, cursor.y + 8); cx.lineTo(cursor.x, cursor.y + 22);
    cx.stroke(); cx.globalAlpha = 1;
  }

  if (flash > 0) {
    cx.setTransform(1, 0, 0, 1, 0, 0);
    cx.globalAlpha = flash * 0.5; cx.fillStyle = C.burr;
    cx.fillRect(0, 0, cv.width, cv.height); cx.globalAlpha = 1;
  }
}

// ---------- loop ----------
let prev = 0;
function frame(t) {
  const dt = prev ? Math.min(0.05, (t - prev) / 1000) : 0;
  prev = t; now = t / 1000;
  update(dt);
  draw();
  requestAnimationFrame(frame);
}

// ---------- input ----------
cv.tabIndex = 0;
cv.addEventListener('pointerdown', (e) => {
  unlock();
  if (mode !== 'play' || lvl.growing.active) return;
  e.preventDefault();
  cursor.show = false;
  const p = toArena(e.clientX, e.clientY);
  if (tryStart(p.x, p.y)) { pointerGrowing = true; try { cv.setPointerCapture(e.pointerId); } catch { /* ignore */ } }
});
function pointerEnd() { if (pointerGrowing) { pointerGrowing = false; if (mode === 'play') releaseHeld(); } }
cv.addEventListener('pointerup', pointerEnd);
cv.addEventListener('pointercancel', pointerEnd);
cv.addEventListener('contextmenu', (e) => e.preventDefault());

const KEYMAP = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down' };
addEventListener('keydown', (e) => {
  const dir = KEYMAP[e.code];
  if (dir) {
    keys[dir] = true;
    if (mode === 'play') { cursor.show = true; e.preventDefault(); }
    return;
  }
  if (e.code === 'Space' || (e.code === 'Enter' && mode === 'play')) {
    if (mode === 'title') { e.preventDefault(); startGame(); return; }
    if (mode === 'play') {
      e.preventDefault();
      if (!e.repeat && !lvl.growing.active) { unlock(); cursor.show = true; if (tryStart(cursor.x, cursor.y)) keyGrowing = true; }
    }
    return;
  }
  if (e.code === 'KeyP' || e.code === 'Escape') { if (mode === 'play') pause(); else if (mode === 'paused') resume(); }
  else if (e.code === 'KeyR') { if (mode === 'play' || mode === 'paused' || mode === 'over') startGame(); }
  else if (e.code === 'KeyM') toggleMute();
});
addEventListener('keyup', (e) => {
  const dir = KEYMAP[e.code];
  if (dir) keys[dir] = false;
  if ((e.code === 'Space' || e.code === 'Enter') && keyGrowing) { keyGrowing = false; if (mode === 'play') releaseHeld(); }
});
addEventListener('blur', () => { keys.left = keys.right = keys.up = keys.down = false; pause(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

function toggleMute() {
  setMuted(!isMuted());
  syncMute();
  if (!isMuted()) { unlock(); sfx.click(); }
}
function syncMute() {
  const m = isMuted();
  $('bMute').textContent = m ? '🔇' : '🔊';
  $('bMute').setAttribute('aria-label', m ? 'Unmute sound' : 'Mute sound');
  $('bMute').setAttribute('aria-pressed', String(m));
}
$('bMute').addEventListener('click', toggleMute);
$('bPause').addEventListener('click', () => { if (mode === 'play') pause(); else if (mode === 'paused') resume(); });
$('bPlay').addEventListener('click', startGame);
$('bResume').addEventListener('click', resume);
$('bRestart').addEventListener('click', startGame);
$('bAgain').addEventListener('click', startGame);
matchMedia('(prefers-color-scheme: light)').addEventListener('change', readColors);
new ResizeObserver(resize).observe(stage);

// ---------- boot ----------
readColors();
syncMute();
$('tBest').textContent = best.toLocaleString();
resize();
{
  // attract-mode level behind the title card
  const demoRun = createRun(); demoRun.level = 4;
  const a = arenaSize(W / Math.max(1, H));
  lvl = createLevel(demoRun, a.w, a.h, 12345);
  const seeds = [[0.25, 0.3, 0.16], [0.7, 0.65, 0.2], [0.78, 0.22, 0.1], [0.3, 0.75, 0.12]];
  for (const [fx, fy, fr] of seeds) {
    const r = Math.min(a.w, a.h) * fr;
    lvl.bubbles.push({ x: a.w * fx, y: a.h * fy, r, pct: 0, hue: lvl.hue++ % 6, hit: 0, born: -9 });
  }
  lvl.burrs.forEach((b) => { for (const c of lvl.bubbles) if (Math.hypot(b.x - c.x, b.y - c.y) < c.r + b.r) { b.x = 20 + b.r; b.y = 20 + b.r; } });
  fitView();
}
$('bPlay').focus();
requestAnimationFrame(frame);
