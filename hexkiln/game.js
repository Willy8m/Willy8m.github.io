// Hexkiln — rendering, input and screens. Rules live in logic.js.
import { makeGeometry, newGame, play, swipeToDir, tierName, DIRS } from './logic.js';
import { sfx, unlock, isMuted, setMuted } from './audio.js';

const geo = makeGeometry();
const SQ3 = Math.sqrt(3);
const SLIDE_MS = 115;
const BEST_KEY = 'hexkiln.best';
const TIER_KEY = 'hexkiln.bestTier';

const $ = id => document.getElementById(id);
const canvas = $('board');
const ctx = canvas.getContext('2d');
const wrap = $('stage');
const ui = {
  score: $('score'), best: $('best'), tier: $('tier'),
  title: $('title'), pause: $('paused'), over: $('over'),
  finalScore: $('final-score'), finalNote: $('final-note'), titleBest: $('title-best'),
  mute: $('btn-mute'), pauseBtn: $('btn-pause'), banner: $('banner'), live: $('live'),
};

function load(key) { try { return +localStorage.getItem(key) || 0; } catch { return 0; } }
function save(key, v) { try { localStorage.setItem(key, String(v)); } catch { /* ignore */ } }

let best = load(BEST_KEY);
let bestTierEver = load(TIER_KEY);
let state = null;
let mode = 'title'; // title | play | paused | over
let shownScore = 0;

// ---------- layout & cached sprites ----------
let W = 0, H = 0, dpr = 1, size = 30, cx = 0, cy = 0;
const px = new Float32Array(geo.size), py = new Float32Array(geo.size);
let bgCanvas = null;
const gemSprites = []; // index by tier
const slagSprites = []; // index by hp
let palette = {};
let glowSprite = null;

function cssVar(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }

function tierHue(t) { return [0, 18, 38, 85, 160, 195, 222, 265, 300, 340, 48, 0][t] ?? ((t * 47) % 360); }

function makeSprite(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * dpr); c.height = Math.ceil(h * dpr);
  const g = c.getContext('2d');
  g.scale(dpr, dpr);
  draw(g);
  return c;
}

function hexPath(g, x, y, r) {
  g.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 180 * (60 * i - 30);
    const X = x + r * Math.cos(a), Y = y + r * Math.sin(a);
    if (i) g.lineTo(X, Y); else g.moveTo(X, Y);
  }
  g.closePath();
}

function buildSprites() {
  palette = { bg1: cssVar('--bg1'), bg2: cssVar('--bg2'), cell: cssVar('--cell'), cellEdge: cssVar('--cell-edge'), text: cssVar('--ink') };
  const s = size * 2.2;
  gemSprites.length = 0;
  for (let t = 1; t <= 14; t++) {
    const hue = tierHue(t);
    const white = t >= 11;
    gemSprites[t] = makeSprite(s, s, g => {
      const r = size * 0.78, c = s / 2;
      // glow
      const glow = g.createRadialGradient(c, c, r * 0.5, c, c, s / 2);
      glow.addColorStop(0, `hsla(${hue},95%,60%,${0.25 + Math.min(t, 10) * 0.04})`);
      glow.addColorStop(1, `hsla(${hue},95%,60%,0)`);
      g.fillStyle = glow; g.fillRect(0, 0, s, s);
      // body
      hexPath(g, c, c, r);
      const body = g.createLinearGradient(c - r, c - r, c + r, c + r);
      body.addColorStop(0, white ? '#fff' : `hsl(${hue},95%,72%)`);
      body.addColorStop(0.55, white ? '#ffe9b8' : `hsl(${hue},88%,52%)`);
      body.addColorStop(1, white ? '#f7b733' : `hsl(${hue},80%,32%)`);
      g.fillStyle = body; g.fill();
      g.lineWidth = Math.max(1.5, size * 0.06);
      g.strokeStyle = `hsla(${hue},100%,88%,0.9)`; g.stroke();
      // facet highlight
      g.beginPath();
      g.moveTo(c - r * 0.55, c - r * 0.2); g.lineTo(c - r * 0.1, c - r * 0.62); g.lineTo(c + r * 0.25, c - r * 0.5); g.lineTo(c - r * 0.35, c - r * 0.05);
      g.closePath(); g.fillStyle = 'rgba(255,255,255,0.35)'; g.fill();
      // label
      g.fillStyle = 'rgba(20,8,0,0.82)';
      g.font = `800 ${Math.round(size * (t >= 10 ? 0.62 : 0.72))}px system-ui, sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(String(t), c, c + size * 0.06);
    });
  }
  slagSprites.length = 0;
  for (let hp = 1; hp <= 3; hp++) {
    slagSprites[hp] = makeSprite(s, s, g => {
      const r = size * 0.8, c = s / 2;
      hexPath(g, c, c, r);
      const body = g.createLinearGradient(c, c - r, c, c + r);
      body.addColorStop(0, hp === 3 ? '#433b3d' : '#5b5354'); body.addColorStop(1, hp === 3 ? '#171213' : '#2a2324');
      g.fillStyle = body; g.fill();
      g.lineWidth = 2; g.strokeStyle = '#1a1415'; g.stroke();
      // pocks
      g.fillStyle = 'rgba(0,0,0,0.35)';
      for (const [dx, dy, rr] of [[-0.3, -0.25, 0.12], [0.28, 0.1, 0.09], [-0.05, 0.35, 0.1], [0.2, -0.4, 0.06]]) {
        g.beginPath(); g.arc(c + dx * r, c + dy * r, rr * r, 0, 7); g.fill();
      }
      // embers inside
      g.fillStyle = 'rgba(255,110,40,0.55)';
      g.beginPath(); g.arc(c + r * 0.05, c - r * 0.05, r * 0.08, 0, 7); g.fill();
      if (hp === 1) {
        g.strokeStyle = '#ff8a3d'; g.lineWidth = Math.max(1.5, size * 0.05); g.lineCap = 'round';
        g.beginPath();
        g.moveTo(c - r * 0.6, c - r * 0.3); g.lineTo(c - r * 0.1, c - r * 0.05); g.lineTo(c - r * 0.2, c + r * 0.3); g.lineTo(c + r * 0.25, c + r * 0.65);
        g.moveTo(c - r * 0.1, c - r * 0.05); g.lineTo(c + r * 0.45, c - r * 0.35);
        g.stroke();
      }
    });
  }
  const gr = size * 4.6;
  glowSprite = makeSprite(gr * 2, gr * 2, g => {
    const rg = g.createRadialGradient(gr, gr, 0, gr, gr, gr);
    rg.addColorStop(0, 'rgba(255,122,47,0.55)'); rg.addColorStop(1, 'rgba(255,122,47,0)');
    g.fillStyle = rg; g.fillRect(0, 0, gr * 2, gr * 2);
  });
  bgCanvas = makeSprite(W, H, g => {
    for (let i = 0; i < geo.size; i++) {
      hexPath(g, px[i], py[i], size * 0.93);
      g.fillStyle = palette.cell; g.fill();
      g.lineWidth = 1.5; g.strokeStyle = palette.cellEdge; g.stroke();
    }
  });
}

function resize() {
  const rect = wrap.getBoundingClientRect();
  W = Math.max(200, rect.width); H = Math.max(200, rect.height);
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  const R = geo.radius;
  size = Math.min(W / (SQ3 * (2 * R + 1) + 0.5), H / (3 * R + 2 + 0.5));
  cx = W / 2; cy = H / 2;
  for (let i = 0; i < geo.size; i++) {
    const { q, r } = geo.cells[i];
    px[i] = cx + size * SQ3 * (q + r / 2);
    py[i] = cy + size * 1.5 * r;
  }
  buildSprites();
}

// ---------- effects (pooled, no per-frame allocation) ----------
const PMAX = 320;
const pX = new Float32Array(PMAX), pY = new Float32Array(PMAX), pVX = new Float32Array(PMAX), pVY = new Float32Array(PMAX);
const pLife = new Float32Array(PMAX), pMax = new Float32Array(PMAX), pHue = new Float32Array(PMAX), pSize = new Float32Array(PMAX);
let pNext = 0;
const HUES = Array.from({ length: 36 }, (_, i) => `hsl(${i * 10},100%,68%)`);
function burst(x, y, hue, n, speed, grey = false) {
  for (let k = 0; k < n; k++) {
    const i = pNext; pNext = (pNext + 1) % PMAX;
    const a = Math.random() * Math.PI * 2, v = speed * (0.35 + Math.random() * 0.8);
    pX[i] = x; pY[i] = y; pVX[i] = Math.cos(a) * v; pVY[i] = Math.sin(a) * v - speed * 0.25;
    pLife[i] = pMax[i] = 0.45 + Math.random() * 0.5;
    pHue[i] = grey ? -1 : hue + (Math.random() * 30 - 15);
    pSize[i] = size * (0.05 + Math.random() * 0.09);
  }
}

const TMAX = 12;
const tX = new Float32Array(TMAX), tY = new Float32Array(TMAX), tLife = new Float32Array(TMAX);
const tText = new Array(TMAX).fill('');
let tNext = 0;
function floatText(x, y, text) { const i = tNext; tNext = (tNext + 1) % TMAX; tX[i] = x; tY[i] = y; tLife[i] = 1; tText[i] = text; }

const pop = new Float32Array(geo.size); // 0..1 pop timer per cell (merge squash)
const grow = new Float32Array(geo.size); // 0..1 spawn grow-in per cell
const wob = new Float32Array(geo.size); // slag wobble
let shake = 0, nudgeX = 0, nudgeY = 0, glowPulse = 0;

// ---------- move animation ----------
let anim = null; // { t0, slides, ev }
let queued = -1;

function tryMove(d) {
  if (mode !== 'play') return;
  if (anim) { queued = d; return; }
  const ev = play(geo, state, d);
  const dir = DIRS[d];
  if (!ev) {
    // bump the whole board toward the blocked direction
    nudgeX = Math.cos(dir.angle * Math.PI / 180) * size * 0.12;
    nudgeY = -Math.sin(dir.angle * Math.PI / 180) * size * 0.12;
    sfx.bump();
    return;
  }
  sfx.slide();
  anim = { t0: performance.now(), ev };
  for (const s of ev.slides) grow[s.to] = 1;
}

function finishMove() {
  const ev = anim.ev;
  anim = null;
  let top = 0;
  for (const m of ev.merges) {
    pop[m.at] = 1;
    const h = tierHue(m.tier);
    burst(px[m.at], py[m.at], h, 8 + m.tier * 2, size * (3 + m.tier * 0.5));
    if (m.tier > top) top = m.tier;
  }
  if (ev.merges.length) {
    sfx.merge(top, ev.merges.length);
    shake = Math.max(shake, Math.min(1, (top - 3) * 0.15 + (ev.merges.length - 1) * 0.15));
    const m = ev.merges[ev.merges.length - 1];
    floatText(px[m.at], py[m.at] - size * 0.6, '+' + (ev.points) + (ev.merges.length > 1 ? `  ×${ev.merges.length}` : ''));
    glowPulse = 1;
  }
  let broke = false;
  for (const c of ev.cracks) {
    wob[c.at] = 1;
    burst(px[c.at], py[c.at], 0, c.broken ? 26 : 8, size * (c.broken ? 6 : 3), true);
    if (c.broken) { broke = true; burst(px[c.at], py[c.at], 25, 14, size * 5); }
  }
  if (broke) { sfx.shatter(); shake = Math.max(shake, 0.6); }
  else if (ev.cracks.length) sfx.crack();
  if (ev.spawned >= 0) { grow[ev.spawned] = 0; }
  if (ev.slagAt >= 0) { grow[ev.slagAt] = 0; wob[ev.slagAt] = 1; setTimeout(() => sfx.slag(), 90); }
  else if (ev.spawned >= 0) sfx.spawn();

  if (state.bestTier > bestTierEver && state.bestTier >= 4) {
    bestTierEver = state.bestTier; save(TIER_KEY, bestTierEver);
    showBanner(`New gem forged: ${tierName(state.bestTier)} (${state.bestTier})`);
    sfx.record();
  } else if (top >= 6 && top === state.bestTier && ev.merges.some(m => m.tier === top)) {
    showBanner(`${tierName(top)} forged!`);
  }
  updateHud();
  if (ev.over) { setTimeout(gameOver, 450); return; }
  if (queued >= 0) { const q = queued; queued = -1; tryMove(q); }
}

let bannerTimer = 0;
function showBanner(text) {
  ui.banner.textContent = text;
  ui.banner.classList.add('show');
  ui.live.textContent = text;
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => ui.banner.classList.remove('show'), 1600);
}

function updateHud() {
  ui.best.textContent = Math.max(best, state ? state.score : 0);
  ui.tier.textContent = state ? `${state.bestTier} · ${tierName(state.bestTier)}` : '–';
}

// ---------- drawing ----------
function drawSprite(sprite, x, y, sx, sy) {
  const w = sprite.width / dpr, h = sprite.height / dpr;
  ctx.drawImage(sprite, x - (w * sx) / 2, y - (h * sy) / 2, w * sx, h * sy);
}

let last = performance.now();
function frame(now) {
  rafId = 0;
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;

  // decay timers
  for (let i = 0; i < geo.size; i++) {
    if (pop[i] > 0) pop[i] = Math.max(0, pop[i] - dt * 4);
    if (grow[i] < 1) grow[i] = Math.min(1, grow[i] + dt * 6);
    if (wob[i] > 0) wob[i] = Math.max(0, wob[i] - dt * 3);
  }
  shake = Math.max(0, shake - dt * 2.5);
  glowPulse = Math.max(0, glowPulse - dt * 2);
  nudgeX *= 0.8; nudgeY *= 0.8;
  if (state && mode === 'play') {
    shownScore += (state.score - shownScore) * Math.min(1, dt * 12);
    if (Math.abs(state.score - shownScore) < 0.5) shownScore = state.score;
    ui.score.textContent = Math.round(shownScore);
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const sx = (Math.random() * 2 - 1) * shake * size * 0.25 + nudgeX;
  const sy = (Math.random() * 2 - 1) * shake * size * 0.25 + nudgeY;
  ctx.translate(sx, sy);

  // kiln glow under the board
  if (glowPulse > 0) {
    ctx.globalAlpha = glowPulse * 0.5;
    drawSprite(glowSprite, cx, cy, 1, 1);
    ctx.globalAlpha = 1;
  }
  ctx.drawImage(bgCanvas, 0, 0, W, H);

  if (state) {
    const b = state.board;
    let t = 1;
    if (anim) {
      t = (now - anim.t0) / SLIDE_MS;
      if (t >= 1) { t = 1; }
    }
    // slag (static) first
    for (let i = 0; i < geo.size; i++) {
      if (b[i] < 0) {
        const g = grow[i], w = wob[i];
        const k = (0.4 + 0.6 * easeOut(g)) * (1 + Math.sin(w * 20) * w * 0.08);
        drawSprite(slagSprites[-b[i]], px[i], py[i], k, k);
      }
    }
    if (anim) {
      const e = easeInOut(t);
      const sl = anim.ev.slides;
      for (let k = 0; k < sl.length; k++) {
        const s = sl[k];
        const x = px[s.from] + (px[s.to] - px[s.from]) * e;
        const y = py[s.from] + (py[s.to] - py[s.from]) * e;
        const stretch = s.from === s.to ? 1 : 1 + Math.sin(e * Math.PI) * 0.12;
        drawSprite(gemSprites[Math.min(14, s.tier)], x, y, stretch, 2 - stretch);
      }
      // broken slag fades during the slide
      const cr = anim.ev.cracks;
      for (let k = 0; k < cr.length; k++) {
        const c = cr[k];
        if (c.broken) { ctx.globalAlpha = 1 - e; drawSprite(slagSprites[1], px[c.at], py[c.at], 1, 1); ctx.globalAlpha = 1; }
      }
    } else {
      for (let i = 0; i < geo.size; i++) {
        const v = b[i];
        if (v <= 0) continue;
        const p = pop[i];
        const g = easeOut(grow[i]);
        const squash = 1 + Math.sin(p * Math.PI) * 0.28;
        const k = g;
        drawSprite(gemSprites[Math.min(14, v)], px[i], py[i], k * squash, k * (2 - squash) + (squash - 1) * 0.5);
      }
    }
    if (anim && t >= 1) finishMove();
  }

  // particles
  for (let i = 0; i < PMAX; i++) {
    if (pLife[i] <= 0) continue;
    pLife[i] -= dt;
    pVY[i] += size * 9 * dt;
    pVX[i] *= 0.985;
    pX[i] += pVX[i] * dt; pY[i] += pVY[i] * dt;
    const a = Math.max(0, pLife[i] / pMax[i]);
    ctx.globalAlpha = a;
    ctx.fillStyle = pHue[i] < 0 ? '#8a7f7c' : HUES[(((pHue[i] % 360) + 360) % 360 / 10) | 0];
    const r = pSize[i] * (0.5 + a * 0.5);
    ctx.fillRect(pX[i] - r, pY[i] - r, r * 2, r * 2);
  }
  ctx.globalAlpha = 1;

  // floating texts
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `800 ${Math.round(size * 0.5)}px system-ui, sans-serif`;
  for (let i = 0; i < TMAX; i++) {
    if (tLife[i] <= 0) continue;
    tLife[i] -= dt * 1.1;
    const a = Math.max(0, tLife[i]);
    ctx.globalAlpha = a;
    ctx.fillStyle = palette.text;
    ctx.fillText(tText[i], tX[i], tY[i] - (1 - a) * size * 1.2);
  }
  ctx.globalAlpha = 1;

  schedule();
}

function easeOut(t) { return 1 - (1 - t) * (1 - t) * (1 - t); }
function easeInOut(t) { return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2; }

let rafId = 0;
function schedule() {
  if (rafId || document.hidden) return;
  rafId = requestAnimationFrame(frame);
}

// ---------- screens ----------
function show(el, on) { el.hidden = !on; }

function start() {
  unlock();
  sfx.click();
  state = newGame(geo, (Math.random() * 2 ** 31) | 0);
  anim = null; queued = -1; shownScore = 0;
  pop.fill(0); grow.fill(0); wob.fill(0);
  mode = 'play';
  show(ui.title, false); show(ui.pause, false); show(ui.over, false);
  ui.score.textContent = '0';
  updateHud();
  canvas.focus({ preventScroll: true });
}

function pause() {
  if (mode !== 'play') return;
  mode = 'paused'; show(ui.pause, true);
  $('btn-resume').focus();
}
function resume() {
  if (mode !== 'paused') return;
  mode = 'play'; show(ui.pause, false);
  last = performance.now();
  canvas.focus({ preventScroll: true });
}

function gameOver() {
  mode = 'over';
  sfx.over();
  const isBest = state.score > best;
  if (isBest) { best = state.score; save(BEST_KEY, best); }
  ui.finalScore.textContent = state.score;
  ui.finalNote.textContent = (isBest ? 'New best score! ' : `Best: ${best}. `) +
    `Top gem: ${tierName(state.bestTier)} (${state.bestTier}) in ${state.moves} moves.`;
  updateHud();
  show(ui.over, true);
  $('btn-again').focus();
}

function toMenu() {
  mode = 'title'; show(ui.pause, false); show(ui.over, false); show(ui.title, true);
  ui.titleBest.textContent = best ? `Best score ${best} · top gem ${bestTierEver ? tierName(bestTierEver) : '–'}` : '';
  $('btn-play').focus();
}

function updateMute() {
  const m = isMuted();
  ui.mute.textContent = m ? '🔇' : '🔊';
  ui.mute.setAttribute('aria-pressed', String(m));
  ui.mute.setAttribute('aria-label', m ? 'Unmute sound' : 'Mute sound');
}

// ---------- input ----------
const KEYMAP = {
  KeyD: 0, ArrowRight: 0, Numpad6: 0,
  KeyE: 1, Numpad9: 1,
  KeyQ: 2, Numpad7: 2,
  KeyA: 3, ArrowLeft: 3, Numpad4: 3,
  KeyZ: 4, Numpad1: 4,
  KeyC: 5, Numpad3: 5,
};
// Arrow up/down pick the diagonal that leans toward the last horizontal arrow (default right).
let lean = 0;

window.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const code = e.code;
  if (code === 'KeyM') { setMuted(!isMuted()); updateMute(); return; }
  if (mode === 'title' || mode === 'over') {
    if ((code === 'Enter' || code === 'Space') && document.activeElement?.tagName !== 'BUTTON') { e.preventDefault(); start(); }
    return;
  }
  if (code === 'KeyP' || code === 'Escape') { e.preventDefault(); mode === 'play' ? pause() : resume(); return; }
  if (code === 'KeyR') { start(); return; }
  if (mode !== 'play') return;
  let d = KEYMAP[code];
  if (code === 'ArrowLeft') lean = 1; else if (code === 'ArrowRight') lean = 0;
  if (code === 'ArrowUp') d = lean ? 2 : 1;
  if (code === 'ArrowDown') d = lean ? 4 : 5;
  if (d !== undefined) { e.preventDefault(); unlock(); tryMove(d); }
});

let sx0 = 0, sy0 = 0, swiping = false, pid = -1;
canvas.addEventListener('pointerdown', e => {
  unlock();
  if (mode !== 'play') return;
  swiping = true; pid = e.pointerId; sx0 = e.clientX; sy0 = e.clientY;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', e => {
  if (!swiping || e.pointerId !== pid) return;
  const d = swipeToDir(e.clientX - sx0, e.clientY - sy0, Math.max(24, size * 0.7));
  if (d >= 0) { swiping = false; tryMove(d); }
});
const endSwipe = () => { swiping = false; };
canvas.addEventListener('pointerup', endSwipe);
canvas.addEventListener('pointercancel', endSwipe);

document.querySelectorAll('[data-dir]').forEach(btn => {
  btn.addEventListener('click', () => { unlock(); tryMove(+btn.dataset.dir); });
});
$('btn-play').addEventListener('click', start);
$('btn-again').addEventListener('click', start);
$('btn-restart').addEventListener('click', start);
$('btn-resume').addEventListener('click', resume);
$('btn-menu').addEventListener('click', toMenu);
$('btn-over-menu').addEventListener('click', toMenu);
ui.pauseBtn.addEventListener('click', () => { if (mode === 'play') pause(); else if (mode === 'paused') resume(); });
ui.mute.addEventListener('click', () => { unlock(); setMuted(!isMuted()); updateMute(); sfx.click(); });

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { pause(); if (rafId) { cancelAnimationFrame(rafId); rafId = 0; } }
  else { last = performance.now(); schedule(); }
});

new ResizeObserver(() => resize()).observe(wrap);
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => resize());

// ---------- boot ----------
resize();
updateMute();
ui.best.textContent = best;
// A demo board on the title screen, so the kiln isn't empty.
state = newGame(geo, 7);
state.board = state.board.map((_, i) => [0, 1, 0, 2, 0, 3, 0, 0, -2, 0, 4, 0, 1, 0, 5, 0, 2, 0, 0][i]);
toMenu();
schedule();
