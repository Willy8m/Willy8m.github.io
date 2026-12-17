// Spark Tether — rendering, input, audio and screens. Rules live in logic.js.
import { W, WALL, EV, createGame, release, step, dateKey, seedFrom } from './logic.js';

const KEY_BEST = 'spark-tether:best';
const KEY_MUTE = 'spark-tether:muted';
const KEY_BEST_I = 'spark-tether:bestAnchor';
const KEY_DAILY = 'spark-tether:daily';
const OVER_LOCK_MS = 650;   // ignore input briefly after a run ends so mashing doesn't skip the results
const STEP = 1 / 120;

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d', { alpha: false });
const scoreEl = $('score'), comboEl = $('combo');
const overlay = $('overlay'), ovTitle = $('ovTitle'), ovText = $('ovText'), ovStats = $('ovStats');
const ovPrimary = $('ovPrimary'), ovSecondary = $('ovSecondary'), ovBest = $('ovBest');
const pauseBtn = $('pauseBtn'), muteBtn = $('muteBtn');
const ovDaily = $('ovDaily'), ovShare = $('ovShare'), modeTag = $('modeTag');

function load(key, fallback) { try { const v = localStorage.getItem(key); return v === null ? fallback : v; } catch { return fallback; } }
function save(key, v) { try { localStorage.setItem(key, String(v)); } catch { /* storage unavailable */ } }

let best = Number(load(KEY_BEST, 0)) || 0;
let muted = load(KEY_MUTE, '0') === '1';
let bestI = Number(load(KEY_BEST_I, 0)) || 0;

// ---------- daily challenge: same course for everyone on a given date ----------
function loadDaily() {
  const today = dateKey();
  let d = null;
  try { d = JSON.parse(load(KEY_DAILY, 'null')); } catch { d = null; }
  if (!d || d.date !== today) d = { date: today, best: 0, bestI: 0, tries: 0 };
  return d;
}
let daily = loadDaily();
let runMode = 'endless';   // 'endless' | 'daily'
let overAt = 0;

// ---------- palette (follows the system theme) ----------
const PAL_DARK = { bg: '#0d0b1e', bg2: '#1b1640', star: '#c9c2ff', wall: '#4ee0c8', anchor: '#4ee0c8', anchorDim: 'rgba(78,224,200,0.18)', spark: '#ffcf5a', hot: '#ff5fa2', ink: '#efeaff', dead: '#5b5578' };
const PAL_LIGHT = { bg: '#f3eee4', bg2: '#e4dccb', star: '#b8ad95', wall: '#0f8f80', anchor: '#0f8f80', anchorDim: 'rgba(15,143,128,0.16)', spark: '#e8590c', hot: '#d6336c', ink: '#2a2440', dead: '#b7ae9d' };
const mq = matchMedia('(prefers-color-scheme: dark)');
let PAL = mq.matches ? PAL_DARK : PAL_LIGHT;
let bgGrad = null;
mq.addEventListener?.('change', () => { PAL = mq.matches ? PAL_DARK : PAL_LIGHT; bgGrad = null; });

// ---------- sizing ----------
let cssW = 0, cssH = 0, dpr = 1, scale = 1, ox = 0, viewH = 600;
function resize() {
  cssW = innerWidth; cssH = innerHeight;
  dpr = Math.min(2, devicePixelRatio || 1);
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  scale = Math.min(cssW / W, cssH / 620);
  ox = (cssW - W * scale) / 2;
  viewH = cssH / scale;
  bgGrad = null;
}
addEventListener('resize', resize);
resize();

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
function tone(freq, dur, type = 'sine', vol = 0.2, slideTo = 0, delay = 0) {
  if (!actx || muted) return;
  const t = actx.currentTime + delay;
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
const sfx = {
  release() { tone(420, 0.09, 'triangle', 0.12, 900); },
  catch(n, perfect) {
    const f = 294 * Math.pow(2, SCALE[Math.min(SCALE.length - 1, n)] / 12);
    tone(f, 0.18, 'sine', 0.22);
    if (perfect) { tone(f * 1.5, 0.22, 'triangle', 0.12, 0, 0.05); tone(f * 2, 0.25, 'sine', 0.08, 0, 0.1); }
  },
  bounce() { tone(160, 0.06, 'square', 0.06, 110); },
  collapse() { tone(320, 0.3, 'sawtooth', 0.07, 110); },
  die() { tone(380, 0.55, 'sawtooth', 0.12, 50); tone(190, 0.6, 'square', 0.05, 40, 0.05); },
  tick() { tone(1200, 0.03, 'square', 0.03); },
  start() { tone(440, 0.1, 'triangle', 0.12, 660); tone(660, 0.14, 'triangle', 0.1, 990, 0.08); },
};
function setMuted(m) {
  muted = m;
  save(KEY_MUTE, m ? '1' : '0');
  muteBtn.setAttribute('aria-pressed', String(m));
  muteBtn.setAttribute('aria-label', m ? 'Unmute (M)' : 'Mute (M)');
  if (master) master.gain.value = m ? 0 : 0.5;
}
setMuted(muted);

// ---------- effect pools (no per-frame allocation) ----------
const MAX_P = 260;
const parts = [];
for (let i = 0; i < MAX_P; i++) parts.push({ on: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 2, c: 0 });
let pNext = 0;
function burst(x, y, n, speed, colorIdx, size = 2.5, life = 0.6) {
  for (let k = 0; k < n; k++) {
    const p = parts[pNext]; pNext = (pNext + 1) % MAX_P;
    const a = Math.random() * Math.PI * 2, v = speed * (0.35 + Math.random() * 0.65);
    p.on = true; p.x = x; p.y = y; p.vx = Math.cos(a) * v; p.vy = Math.sin(a) * v;
    p.max = p.life = life * (0.6 + Math.random() * 0.6); p.size = size * (0.6 + Math.random() * 0.8); p.c = colorIdx;
  }
}
const TRAIL = 22;
const trailX = new Float32Array(TRAIL), trailY = new Float32Array(TRAIL);
let trailHead = 0, trailCount = 0;
function pushTrail(x, y) { trailX[trailHead] = x; trailY[trailHead] = y; trailHead = (trailHead + 1) % TRAIL; if (trailCount < TRAIL) trailCount++; }

const texts = [];
for (let i = 0; i < 6; i++) texts.push({ on: false, x: 0, y: 0, life: 0, str: '', hot: false });
let tNext = 0;
function floatText(x, y, str, hot) { const t = texts[tNext]; tNext = (tNext + 1) % texts.length; t.on = true; t.x = x; t.y = y; t.life = 1; t.str = str; t.hot = hot; }

const STARS = 70;
const stars = [];
for (let i = 0; i < STARS; i++) stars.push({ x: Math.random(), y: Math.random(), d: 0.15 + Math.random() * 0.6, r: Math.random() < 0.15 ? 1.6 : 1 });

// ---------- game state ----------
let g = createGame(1);
let screen = 'title';     // 'title' | 'play' | 'paused' | 'over'
let camY = 0, shake = 0, squash = 0, deathTimer = 0, lastTickLife = 1;
let acc = 0, last = performance.now(), shownScore = -1, shownCombo = -1;
let isNewBest = false;

function newGame() {
  if (runMode === 'daily') { daily = loadDaily(); g = createGame(seedFrom('spark-tether:' + daily.date)); }
  else g = createGame((Math.random() * 2 ** 31) >>> 0);
  modeTag.hidden = runMode !== 'daily';
  camY = g.cur.y - viewH * 0.18;
  trailCount = 0; shake = 0; squash = 0; deathTimer = 0; acc = 0; isNewBest = false;
  for (const p of parts) p.on = false;
  for (const t of texts) t.on = false;
  updateHud(true);
}

function updateHud(force) {
  if (force || g.score !== shownScore) {
    shownScore = g.score;
    scoreEl.textContent = String(g.score);
    if (!force) { scoreEl.classList.remove('pop'); void scoreEl.offsetWidth; scoreEl.classList.add('pop'); setTimeout(() => scoreEl.classList.remove('pop'), 120); }
  }
  if (force || g.combo !== shownCombo) {
    shownCombo = g.combo;
    comboEl.textContent = g.combo >= 2 ? `Perfect ×${g.combo}` : '';
  }
}

// ---------- screens ----------
function showOverlay(kind) {
  overlay.hidden = false;
  ovStats.hidden = kind !== 'over';
  ovSecondary.hidden = kind !== 'paused';
  ovShare.hidden = !(kind === 'over' && runMode === 'daily');
  ovShare.textContent = 'Copy result';
  ovDaily.hidden = kind === 'paused';
  ovDaily.textContent = kind === 'over' && runMode === 'daily' ? 'Endless mode' : `Daily challenge · ${prettyDate(daily.date)}`;
  if (kind === 'title') {
    ovTitle.textContent = 'Spark Tether';
    ovText.innerHTML = 'Tap, click or press <kbd>Space</kbd> to let go — fling the spark to the next anchor before its light burns out.';
    ovPrimary.textContent = 'Play';
  } else if (kind === 'paused') {
    ovTitle.textContent = 'Paused';
    ovText.textContent = 'Take a breath. The anchors will wait.';
    ovPrimary.textContent = 'Resume';
  } else {
    ovTitle.textContent = isNewBest ? (runMode === 'daily' ? 'Daily best!' : 'New best!') : 'Fizzled out';
    ovText.textContent = runMode === 'daily'
      ? `Today's course is the same for everyone — attempt ${daily.tries}. Learn it and go again.`
      : isNewBest ? 'That spark went further than ever.' : 'Aim through the centre of a ring for perfect combos.';
    ovStats.innerHTML = `<div><b>${g.score}</b><span>score</span></div><div><b>${g.hops}</b><span>hops</span></div><div><b>${g.bestCombo}</b><span>best combo</span></div>`;
    ovPrimary.textContent = 'Play again';
  }
  ovBest.textContent = bestLine(kind);
  ovPrimary.disabled = false;
  ovPrimary.focus({ preventScroll: true });
}
function prettyDate(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
function bestLine(kind) {
  const parts = [];
  if (best) parts.push(`Best: ${best}`);
  if (daily.best) parts.push(`Today's daily: ${daily.best}`);
  return parts.join(' · ');
}
function hideOverlay() { overlay.hidden = true; canvas.focus?.(); }

function start(mode = runMode) {
  if (performance.now() - overAt < OVER_LOCK_MS) return;
  runMode = mode;
  ensureAudio();
  newGame();
  screen = 'play';
  hideOverlay();
  sfx.start();
}
function pause() {
  if (screen !== 'play') return;
  screen = 'paused';
  showOverlay('paused');
}
function resume() {
  if (screen !== 'paused') return;
  ensureAudio();
  screen = 'play';
  last = performance.now(); acc = 0;
  hideOverlay();
}
function gameOver() {
  screen = 'over';
  overAt = performance.now();
  const reached = g.cur.i;
  if (runMode === 'daily') {
    daily = loadDaily();
    daily.tries++;
    if (g.score > daily.best) { daily.best = g.score; isNewBest = true; }
    if (reached > daily.bestI) daily.bestI = reached;
    save(KEY_DAILY, JSON.stringify(daily));
  } else {
    if (g.score > best) { best = g.score; save(KEY_BEST, best); isNewBest = true; }
    if (reached > bestI) { bestI = reached; save(KEY_BEST_I, bestI); }
  }
  showOverlay('over');
  // brief lock: a held/mashed release key shouldn't skip straight past the results
  ovPrimary.disabled = true;
  setTimeout(() => { if (screen === 'over') { ovPrimary.disabled = false; ovPrimary.focus({ preventScroll: true }); } }, OVER_LOCK_MS);
}
async function shareResult() {
  const text = `Spark Tether daily ${daily.date}: ${g.score} pts, ${g.hops} hops, best combo ×${g.bestCombo} (try ${daily.tries})`;
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch { ok = false; }
  ovShare.textContent = ok ? 'Copied!' : text;
}

function action() {
  if (screen === 'play') {
    if (release(g)) onRelease(false);
  } else if (screen === 'title' || screen === 'over') start();
  else if (screen === 'paused') resume();
}

ovPrimary.addEventListener('click', (e) => { e.stopPropagation(); if (screen === 'paused') resume(); else start(); });
ovSecondary.addEventListener('click', (e) => { e.stopPropagation(); start(); });
ovDaily.addEventListener('click', (e) => { e.stopPropagation(); overAt = 0; start(screen === 'over' && runMode === 'daily' ? 'endless' : 'daily'); });
ovShare.addEventListener('click', (e) => { e.stopPropagation(); shareResult(); });
pauseBtn.addEventListener('click', () => { if (screen === 'play') pause(); else if (screen === 'paused') resume(); });
muteBtn.addEventListener('click', () => { ensureAudio(); setMuted(!muted); });
canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); ensureAudio(); action(); });
addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const k = e.key;
  if (k === ' ' || k === 'Spacebar' || k === 'ArrowUp' || k === 'w' || k === 'W' || (k === 'Enter' && screen === 'play')) {
    if (screen !== 'play' && document.activeElement && document.activeElement.tagName === 'BUTTON' && (k === 'Enter' || k === ' ')) return; // let buttons handle it
    e.preventDefault(); ensureAudio(); action();
  } else if (k === 'p' || k === 'P' || k === 'Escape') {
    if (screen === 'play') pause(); else if (screen === 'paused') resume();
  } else if (k === 'r' || k === 'R') {
    if (screen !== 'title') start();
  } else if (k === 'd' || k === 'D') {
    if (screen !== 'play') { overAt = 0; start('daily'); }
  } else if (k === 'm' || k === 'M') {
    ensureAudio(); setMuted(!muted);
  }
});
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
addEventListener('blur', () => pause());

// ---------- event reactions ----------
function onRelease(auto) {
  if (auto) { sfx.collapse(); burst(g.cur.x, g.cur.y, 18, 120, 3, 2, 0.7); shake = Math.max(shake, 4); }
  else sfx.release();
  burst(g.x, g.y, 6, 90, 0, 2, 0.35);
  squash = -0.35;
}
function handleEvents() {
  const ev = g.ev;
  if (!ev) return;
  if (ev & EV.AUTO) onRelease(true);
  if (ev & EV.BOUNCE) { sfx.bounce(); burst(g.x, g.y, 8, 140, 0, 2, 0.3); shake = Math.max(shake, 3); }
  if (ev & EV.CATCH) {
    const perfect = !!(ev & EV.PERFECT);
    sfx.catch(perfect ? g.combo + 2 : Math.min(4, g.hops % 5), perfect);
    burst(g.cur.x, g.cur.y, perfect ? 30 : 14, perfect ? 220 : 130, perfect ? 2 : 1, perfect ? 3 : 2.4, 0.6);
    shake = Math.max(shake, perfect ? 7 : 3.5);
    squash = 0.5;
    floatText(g.cur.x, g.cur.y - g.cur.cap - 10, perfect ? `+${g.lastGain} perfect` : `+${g.lastGain}`, perfect);
    lastTickLife = 1;
    updateHud(false);
  }
  if (ev & EV.DIE) {
    sfx.die();
    burst(g.x, g.y, 50, 260, 2, 3, 0.9);
    burst(g.x, g.y, 25, 140, 0, 2, 1.1);
    shake = 12;
    deathTimer = 0.9;
  }
}

// ---------- update ----------
function update(dt) {
  // particles / texts always animate
  for (let i = 0; i < MAX_P; i++) {
    const p = parts[i];
    if (!p.on) continue;
    p.life -= dt;
    if (p.life <= 0) { p.on = false; continue; }
    p.vx *= 1 - 2.2 * dt; p.vy *= 1 - 2.2 * dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
  }
  for (let i = 0; i < texts.length; i++) { const t = texts[i]; if (t.on) { t.life -= dt * 0.9; t.y -= 30 * dt; if (t.life <= 0) t.on = false; } }
  shake *= Math.pow(0.0015, dt);
  if (shake < 0.05) shake = 0;
  squash *= Math.pow(0.001, dt);

  if (screen === 'play') {
    if (g.mode !== 'dead') {
      acc += dt;
      while (acc >= STEP) {
        acc -= STEP;
        step(g, STEP);
        handleEvents();
        if (g.mode === 'dead') { acc = 0; break; }
      }
      pushTrail(g.x, g.y);
      // warning ticks when the anchor is about to burn out
      if (g.mode === 'orbit' && g.cur.decay > 0 && g.cur.life < 0.3) {
        const bucket = Math.ceil(g.cur.life * 10) / 10;
        if (bucket < lastTickLife) { lastTickLife = bucket; sfx.tick(); }
      }
    } else if (deathTimer > 0) {
      deathTimer -= dt;
      if (deathTimer <= 0) gameOver();
    }
  } else if (screen === 'title') {
    // idle attract: spark circles the first anchor
    g.angle += 2.2 * dt; g.x = g.cur.x + Math.cos(g.angle) * g.rad; g.y = g.cur.y + Math.sin(g.angle) * g.rad;
    pushTrail(g.x, g.y);
  }
  const focus = g.mode === 'fly' ? Math.min(g.y, g.cur.y) : g.cur.y;
  const target = focus - viewH * 0.18;
  camY += (target - camY) * Math.min(1, dt * (g.mode === 'fly' ? 3 : 4));
}

// ---------- render ----------
function render(time) {
  const P = PAL;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (!bgGrad) {
    bgGrad = ctx.createLinearGradient(0, 0, 0, cssH);
    bgGrad.addColorStop(0, P.bg2); bgGrad.addColorStop(1, P.bg);
  }
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, cssW, cssH);

  // parallax stars (screen space)
  ctx.fillStyle = P.star;
  for (let i = 0; i < STARS; i++) {
    const s = stars[i];
    let y = (s.y * cssH - camY * scale * s.d * 0.35) % cssH;
    if (y < 0) y += cssH;
    ctx.globalAlpha = 0.25 + s.d * 0.6;
    ctx.fillRect(s.x * cssW, y, s.r, s.r);
  }
  ctx.globalAlpha = 1;

  const sx = shake ? (Math.random() - 0.5) * shake : 0, sy = shake ? (Math.random() - 0.5) * shake : 0;
  const k = dpr * scale;
  ctx.setTransform(k, 0, 0, k, dpr * (ox + sx), dpr * (cssH / 2 + sy) - camY * k);

  const top = camY - viewH / 2 - 60, bottom = camY + viewH / 2 + 60;

  // walls
  ctx.strokeStyle = P.wall;
  ctx.lineWidth = 2;
  ctx.globalAlpha = 0.35;
  ctx.beginPath();
  ctx.moveTo(WALL - 2, top); ctx.lineTo(WALL - 2, bottom);
  ctx.moveTo(W - WALL + 2, top); ctx.lineTo(W - WALL + 2, bottom);
  ctx.stroke();
  ctx.globalAlpha = 1;

  // marker at the furthest anchor reached in your best run (per mode)
  const markI = runMode === 'daily' ? daily.bestI : bestI;
  const list = g.anchors;
  if (markI > 0 && screen !== 'title') {
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (a.i !== markI || a.i <= g.cur.i) continue;
      ctx.strokeStyle = P.hot; ctx.globalAlpha = 0.45; ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 6]);
      ctx.beginPath(); ctx.moveTo(WALL, a.y); ctx.lineTo(W - WALL, a.y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 0.85; ctx.fillStyle = P.hot;
      ctx.font = '800 11px ui-rounded, system-ui, sans-serif';
      ctx.textAlign = a.x > W / 2 ? 'left' : 'right';
      ctx.fillText('YOUR BEST', a.x > W / 2 ? WALL + 6 : W - WALL - 6, a.y - 6);
      ctx.globalAlpha = 1;
    }
  }

  // anchors
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (a.y < top - 60 || a.y > bottom + 60) continue;
    const isCur = a === g.cur && g.mode !== 'dead';
    const passed = a.i < g.cur.i || a.dead;
    const col = passed ? P.dead : a.decay > 0 && isCur && a.life < 0.3 && ((time / 90) | 0) % 2 ? P.hot : P.anchor;
    if (a.amp) {
      ctx.strokeStyle = P.anchorDim; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(a.bx - a.amp, a.y); ctx.lineTo(a.bx + a.amp, a.y); ctx.stroke();
    }
    // capture zone
    ctx.fillStyle = P.anchorDim;
    ctx.globalAlpha = passed ? 0.3 : 1;
    ctx.beginPath(); ctx.arc(a.x, a.y, a.cap, 0, Math.PI * 2); ctx.fill();
    // perfect zone
    if (!passed) {
      ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.globalAlpha = 0.35;
      ctx.beginPath(); ctx.arc(a.x, a.y, a.cap * 0.38, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // life ring
    ctx.strokeStyle = col;
    ctx.lineWidth = isCur ? 4 : 2.5;
    ctx.beginPath();
    const life = a.decay > 0 ? a.life : 1;
    if (life > 0) { ctx.arc(a.x, a.y, a.cap, -Math.PI / 2, -Math.PI / 2 + life * Math.PI * 2); ctx.stroke(); }
    // core
    const pulse = isCur ? 1 + 0.25 * Math.max(0, squash) : 1;
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.arc(a.x, a.y, 5 * pulse, 0, Math.PI * 2); ctx.fill();
  }

  // tether line from anchor to spark
  if (g.mode === 'orbit') {
    ctx.strokeStyle = P.spark; ctx.globalAlpha = 0.5; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(g.cur.x, g.cur.y); ctx.lineTo(g.x, g.y); ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // trail
  if (trailCount > 1 && g.mode !== 'dead') {
    ctx.fillStyle = P.spark;
    for (let n = 0; n < trailCount; n++) {
      const idx = (trailHead - 1 - n + TRAIL * 2) % TRAIL;
      const f = 1 - n / trailCount;
      ctx.globalAlpha = f * 0.55;
      ctx.beginPath(); ctx.arc(trailX[idx], trailY[idx], 1 + 5 * f, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // particles
  for (let i = 0; i < MAX_P; i++) {
    const p = parts[i];
    if (!p.on) continue;
    ctx.fillStyle = p.c === 0 ? P.spark : p.c === 1 ? P.anchor : p.c === 2 ? P.hot : P.dead;
    ctx.globalAlpha = p.life / p.max;
    ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
  }
  ctx.globalAlpha = 1;

  // spark (squash & stretch along velocity)
  if (g.mode !== 'dead') {
    let ang = 0, st = 1 + squash * 0.6;
    if (g.mode === 'fly') { ang = Math.atan2(g.vy, g.vx); st = 1.45; }
    else ang = g.angle + Math.PI / 2;
    const glow = 13 + Math.sin(time / 120) * 2;
    ctx.fillStyle = P.spark;
    ctx.globalAlpha = 0.18;
    ctx.beginPath(); ctx.arc(g.x, g.y, glow, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.save();
    ctx.translate(g.x, g.y); ctx.rotate(ang); ctx.scale(st, 1 / st);
    ctx.beginPath(); ctx.arc(0, 0, 6.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = P.bg; ctx.globalAlpha = 0.55;
    ctx.beginPath(); ctx.arc(0, 0, 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // floating texts
  ctx.textAlign = 'center';
  ctx.font = '800 15px ui-rounded, system-ui, sans-serif';
  for (let i = 0; i < texts.length; i++) {
    const t = texts[i];
    if (!t.on) continue;
    ctx.globalAlpha = Math.min(1, t.life * 1.5);
    ctx.fillStyle = t.hot ? P.hot : P.ink;
    ctx.fillText(t.str, t.x, t.y);
  }
  ctx.globalAlpha = 1;
}

function frame(now) {
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.1) dt = 0.1;
  if (dt < 0) dt = 0;
  if (screen !== 'paused') update(dt);
  render(now);
  requestAnimationFrame(frame);
}

newGame();
showOverlay('title');
requestAnimationFrame(frame);
