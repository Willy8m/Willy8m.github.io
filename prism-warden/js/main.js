import {
  createGame, resetGame, step, rotate, MAX_PULSES, MAX_LIVES, HIT_DIST, START_DIST, SPARK,
  EV_HIT, EV_MISS, EV_SPARK, EV_LEVEL, EV_OVER, comboMultiplier, dateKey, dailySeed,
} from './logic.js';
import { sfx, isMuted, setMuted } from './audio.js';

const PALETTE = ['#ff5d73', '#ffc145', '#3ddc97', '#4cc9f0', '#ffffff'];
const BEST_KEY = 'prism-warden:best';
const DAILY_KEY = 'prism-warden:daily';
const TAU = Math.PI * 2;

const canvas = document.getElementById('stage');
const ctx = canvas.getContext('2d');
const $ = (id) => document.getElementById(id);
const scoreEl = $('score'), levelEl = $('level'), bestEl = $('best'), livesEl = $('lives');
const overlay = $('overlay'), ovTitle = $('ovTitle'), ovText = $('ovText'), ovStats = $('ovStats');
const playBtn = $('playBtn'), pauseBtn = $('pauseBtn'), muteBtn = $('muteBtn');
const modeBtn = $('modeBtn'), copyBtn = $('copyBtn'), modeNote = $('modeNote'), ovMode = $('ovMode');
const bestLabel = $('bestLabel'), srEl = $('sr');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const touchHint = document.querySelector('.touch-hint');

let best = 0;
try { best = parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0; } catch (e) { /* ignore */ }

// Daily challenge: one shared seed per calendar day, its own best and try count.
let playMode = 'endless'; // endless | daily
let daily = { date: '', best: 0, tries: 0 };
function loadDaily() {
  const today = dateKey();
  try {
    const d = JSON.parse(localStorage.getItem(DAILY_KEY) || 'null');
    if (d && d.date === today) { daily = { date: today, best: d.best | 0, tries: d.tries | 0 }; return; }
  } catch (e) { /* ignore */ }
  daily = { date: today, best: 0, tries: 0 };
}
function saveDaily() {
  try { localStorage.setItem(DAILY_KEY, JSON.stringify(daily)); } catch (e) { /* ignore */ }
}
function prettyDate(key) {
  const [y, m, d] = key.split('-').map(Number);
  try { return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); } catch (e) { return key; }
}
function modeBest() { return playMode === 'daily' ? daily.best : best; }
function syncBest() {
  bestLabel.textContent = playMode === 'daily' ? 'Daily best' : 'Best';
  bestEl.textContent = modeBest();
}
function announce(text) { srEl.textContent = text; }
loadDaily();
syncBest();

const game = createGame(Date.now());
let mode = 'title'; // title | playing | paused | over
let W = 0, H = 0, DPR = 1, cx = 0, cy = 0, ringR = 60, extentX = 100, extentY = 100;
let dark = matchMedia('(prefers-color-scheme: dark)');

// ---- visual state -------------------------------------------------------
let visRot = 0, targetRot = 0;
let shake = 0, ringPulse = 0, flash = 0, flashColor = 0, hue = 0;
let levelBanner = 0, bannerLevel = 1;
let turns = 0;
let comboShown = -1, comboText = '';
const fontCache = { key: 0, pop: '', combo: '', banner: '' };

const MAX_PARTICLES = 320;
const particles = [];
for (let i = 0; i < MAX_PARTICLES; i++) particles.push({ life: 0, max: 1, x: 0, y: 0, vx: 0, vy: 0, size: 2, color: 0 });
const MAX_WAVES = 10;
const waves = [];
for (let i = 0; i < MAX_WAVES; i++) waves.push({ life: 0, x: 0, y: 0, color: 0, r0: 0 });
const MAX_POPS = 8;
const pops = [];
for (let i = 0; i < MAX_POPS; i++) pops.push({ life: 0, x: 0, y: 0, text: '', color: 0 });
const stars = [];
for (let i = 0; i < 70; i++) stars.push({ a: Math.random() * TAU, r: Math.random(), s: 0.5 + Math.random() * 1.5, tw: Math.random() * TAU });

function spawnParticles(x, y, color, n, speed) {
  let made = 0;
  for (let i = 0; i < MAX_PARTICLES && made < n; i++) {
    const p = particles[i];
    if (p.life > 0) continue;
    const a = Math.random() * TAU;
    const v = speed * (0.3 + Math.random() * 0.9);
    p.x = x; p.y = y; p.vx = Math.cos(a) * v; p.vy = Math.sin(a) * v;
    p.max = p.life = 0.35 + Math.random() * 0.45;
    p.size = 1.5 + Math.random() * 3;
    p.color = color;
    made++;
  }
}
function spawnWave(x, y, color, r0) {
  for (let i = 0; i < MAX_WAVES; i++) {
    const w = waves[i];
    if (w.life > 0) continue;
    w.life = 1; w.x = x; w.y = y; w.color = color; w.r0 = r0;
    return;
  }
}
function spawnPop(x, y, text, color) {
  let slot = pops[0];
  for (let i = 0; i < MAX_POPS; i++) { if (pops[i].life <= 0) { slot = pops[i]; break; } }
  slot.life = 1; slot.x = x; slot.y = y; slot.text = text; slot.color = color;
}

// ---- geometry -----------------------------------------------------------
function dirAngle(d) { return -Math.PI / 2 + d * Math.PI / 2; }
const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
function extentFor(d) { return d % 2 === 0 ? extentY : extentX; }
/** Screen distance from centre of a pulse at normalised distance `dist` on spoke `d`. */
function screenDist(d, dist) {
  const t = (dist - HIT_DIST) / (START_DIST - HIT_DIST);
  return ringR + t * (extentFor(d) - ringR);
}

function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  cx = W / 2; cy = H / 2 + 8;
  const m = Math.min(W, H);
  ringR = Math.max(42, Math.min(92, m * 0.13));
  extentX = W / 2 - 22;
  extentY = Math.min(H / 2 - 70, H / 2 - 22);
  if (extentY < ringR * 2) extentY = ringR * 2;
  if (extentX < ringR * 2) extentX = ringR * 2;
  fontCache.pop = `800 ${Math.round(14 + ringR * 0.18)}px ui-rounded, system-ui, sans-serif`;
  fontCache.combo = `800 ${Math.round(12 + ringR * 0.12)}px ui-rounded, system-ui, sans-serif`;
  fontCache.banner = `900 ${Math.round(24 + ringR * 0.3)}px ui-rounded, system-ui, sans-serif`;
}
window.addEventListener('resize', resize);
resize();

// ---- drawing ------------------------------------------------------------
function shapePath(shape, x, y, r) {
  ctx.beginPath();
  switch (shape) {
    case 0: ctx.arc(x, y, r, 0, TAU); break;
    case 1: // triangle
      ctx.moveTo(x, y - r * 1.15); ctx.lineTo(x + r * 1.05, y + r * 0.75); ctx.lineTo(x - r * 1.05, y + r * 0.75); ctx.closePath(); break;
    case 2: ctx.rect(x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7); break;
    case 3: // diamond
      ctx.moveTo(x, y - r * 1.2); ctx.lineTo(x + r * 1.0, y); ctx.lineTo(x, y + r * 1.2); ctx.lineTo(x - r * 1.0, y); ctx.closePath(); break;
    default: { // star (spark)
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + i * Math.PI / 5;
        const rr = i % 2 === 0 ? r * 1.3 : r * 0.55;
        if (i === 0) ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
        else ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
      }
      ctx.closePath();
    }
  }
}

function draw(now, dt) {
  const isDark = dark.matches;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.clearRect(0, 0, W, H);

  let sx = 0, sy = 0;
  if (shake > 0) { sx = (Math.random() - 0.5) * shake; sy = (Math.random() - 0.5) * shake; }
  ctx.translate(sx, sy);

  // backdrop: slow-turning star dust
  const t = now / 1000;
  ctx.fillStyle = isDark ? '#ffffff' : '#3b2f7a';
  const maxR = Math.max(W, H) * 0.75;
  for (let i = 0; i < stars.length; i++) {
    const s = stars[i];
    const a = s.a + t * 0.02 * (1 + game.level * 0.1);
    const r = s.r * maxR;
    ctx.globalAlpha = (isDark ? 0.25 : 0.12) + 0.15 * Math.sin(t * 2 + s.tw);
    ctx.fillRect(cx + Math.cos(a) * r, cy + Math.sin(a) * r, s.s, s.s);
  }
  ctx.globalAlpha = 1;

  // flash tint on miss / level
  if (flash > 0) {
    ctx.globalAlpha = flash * 0.22;
    ctx.fillStyle = PALETTE[flashColor];
    ctx.fillRect(-20, -20, W + 40, H + 40);
    ctx.globalAlpha = 1;
  }

  // spokes
  const ink = isDark ? '241,237,255' : '29,24,56';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  for (let d = 0; d < 4; d++) {
    const e = extentFor(d);
    ctx.strokeStyle = isDark ? 'rgba(241,237,255,0.10)' : 'rgba(29,24,56,0.10)';
    ctx.setLineDash([2, 10]);
    ctx.beginPath();
    ctx.moveTo(cx + DX[d] * (ringR + 14), cy + DY[d] * (ringR + 14));
    ctx.lineTo(cx + DX[d] * e, cy + DY[d] * e);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // ring
  const k = ringPulse;
  const rr = ringR * (1 + k * 0.08);
  const lw = Math.max(10, ringR * 0.26) * (1 + k * 0.25);
  const gap = 0.12;
  for (let c = 0; c < 4; c++) {
    const center = dirAngle(c) + visRot * Math.PI / 2;
    ctx.strokeStyle = PALETTE[c];
    ctx.lineWidth = lw;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.arc(cx, cy, rr, center - Math.PI / 4 + gap, center + Math.PI / 4 - gap);
    ctx.stroke();
    // shape marker on the segment (colour-blind helper)
    const mx = cx + Math.cos(center) * rr, my = cy + Math.sin(center) * rr;
    ctx.fillStyle = isDark ? 'rgba(13,11,26,0.75)' : 'rgba(255,255,255,0.85)';
    shapePath(c, mx, my, lw * 0.2);
    ctx.fill();
  }
  // core
  ctx.fillStyle = isDark ? '#f1edff' : '#1d1838';
  ctx.beginPath();
  ctx.arc(cx, cy, ringR * (0.28 + k * 0.06), 0, TAU);
  ctx.fill();
  if (game.combo >= 5) {
    ctx.strokeStyle = `rgba(${ink},${0.25 + 0.15 * Math.sin(t * 8)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, ringR * 0.42, 0, TAU);
    ctx.stroke();
  }

  // pulses
  const pr = Math.max(7, ringR * 0.17);
  for (let i = 0; i < MAX_PULSES; i++) {
    const p = game.pulses[i];
    if (!p.active) continue;
    const d = p.dir;
    const sd = screenDist(d, p.dist);
    const x = cx + DX[d] * sd, y = cy + DY[d] * sd;
    const col = PALETTE[p.color];
    // trail
    ctx.fillStyle = col;
    for (let j = 1; j <= 4; j++) {
      const td = sd + j * pr * 0.9;
      ctx.globalAlpha = 0.28 - j * 0.06;
      ctx.beginPath();
      ctx.arc(cx + DX[d] * td, cy + DY[d] * td, pr * (1 - j * 0.15), 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // glow
    ctx.globalAlpha = 0.25;
    ctx.beginPath();
    ctx.arc(x, y, pr * 1.9, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
    const wob = p.color === SPARK ? 1 + 0.15 * Math.sin(t * 14) : 1;
    shapePath(p.color, x, y, pr * wob);
    ctx.fill();
    if (p.color === SPARK || isDark === false) {
      ctx.strokeStyle = p.color === SPARK ? '#ffc145' : 'rgba(29,24,56,0.35)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  // waves
  for (let i = 0; i < MAX_WAVES; i++) {
    const w = waves[i];
    if (w.life <= 0) continue;
    w.life -= dt * 2.2;
    if (w.life <= 0) continue;
    ctx.globalAlpha = w.life;
    ctx.strokeStyle = PALETTE[w.color];
    ctx.lineWidth = 3 * w.life + 1;
    ctx.beginPath();
    ctx.arc(w.x, w.y, w.r0 + (1 - w.life) * ringR * 1.4, 0, TAU);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // particles
  for (let i = 0; i < MAX_PARTICLES; i++) {
    const p = particles[i];
    if (p.life <= 0) continue;
    p.life -= dt;
    if (p.life <= 0) continue;
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.vx *= 0.94; p.vy *= 0.94;
    const a = p.life / p.max;
    ctx.globalAlpha = a;
    ctx.fillStyle = PALETTE[p.color];
    ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size * a + 0.5, p.size * a + 0.5);
  }
  ctx.globalAlpha = 1;

  // score pops
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < MAX_POPS; i++) {
    const p = pops[i];
    if (p.life <= 0) continue;
    p.life -= dt * 1.4;
    if (p.life <= 0) continue;
    ctx.globalAlpha = Math.min(1, p.life * 2);
    ctx.font = fontCache.pop;
    ctx.fillStyle = p.color === SPARK ? (isDark ? '#ffffff' : '#1d1838') : PALETTE[p.color];
    ctx.fillText(p.text, p.x, p.y - (1 - p.life) * 30);
  }
  ctx.globalAlpha = 1;

  // combo readout
  if (game.combo >= 3 && mode !== 'title') {
    ctx.font = fontCache.combo;
    ctx.fillStyle = `rgba(${ink},0.7)`;
    if (comboShown !== game.combo) { comboShown = game.combo; comboText = `combo ${game.combo} · ×${comboMultiplier(game.combo)}`; }
    const half = ctx.measureText(comboText).width / 2;
    const tx = Math.min(cx + ringR + lw + 60, W - half - 10);
    ctx.fillText(comboText, tx, cy + ringR + lw + 22);
  }

  // level banner
  if (levelBanner > 0) {
    ctx.globalAlpha = Math.min(1, levelBanner * 2);
    ctx.font = fontCache.banner;
    ctx.fillStyle = isDark ? '#f1edff' : '#1d1838';
    ctx.fillText(`LEVEL ${bannerLevel}`, cx, cy - ringR - lw - 30 - (1 - levelBanner) * 20);
    ctx.globalAlpha = 1;
  }
}

// ---- events from logic ----------------------------------------------------
function handleEvents() {
  for (let i = 0; i < game.eventCount; i++) {
    const e = game.events[i];
    const d = e.dir;
    const x = cx + DX[d] * ringR, y = cy + DY[d] * ringR;
    switch (e.type) {
      case EV_HIT:
        spawnParticles(x, y, e.color, 18 + Math.min(game.combo, 20), 260);
        spawnWave(x, y, e.color, 4);
        spawnPop(x + DX[d] * 30, y + DY[d] * 30, '+' + e.value, e.color);
        ringPulse = 1;
        if (!reduceMotion.matches) shake = Math.max(shake, 2);
        sfx.hit(e.color, game.combo);
        break;
      case EV_SPARK:
        spawnParticles(x, y, SPARK, 30, 320);
        spawnParticles(cx, cy, 0, 6, 200); spawnParticles(cx, cy, 1, 6, 200);
        spawnParticles(cx, cy, 2, 6, 200); spawnParticles(cx, cy, 3, 6, 200);
        spawnWave(cx, cy, SPARK, ringR);
        spawnPop(x + DX[d] * 30, y + DY[d] * 30, '+' + e.value, SPARK);
        ringPulse = 1;
        sfx.spark();
        updateLives();
        break;
      case EV_MISS:
        spawnParticles(x, y, e.color, 26, 380);
        shake = reduceMotion.matches ? 0 : 16; flash = reduceMotion.matches ? 0.5 : 1; flashColor = 0;
        ringPulse = -0.6;
        sfx.miss();
        if (navigator.vibrate) { try { navigator.vibrate(60); } catch (err) { /* ignore */ } }
        updateLives();
        announce(e.value > 0 ? `Mismatch. ${e.value} ${e.value === 1 ? 'life' : 'lives'} left.` : 'Mismatch.');
        break;
      case EV_LEVEL:
        bannerLevel = e.value; levelBanner = 1.6; flash = 0.6; flashColor = 3;
        spawnWave(cx, cy, 3, ringR); spawnWave(cx, cy, 1, ringR * 0.5);
        sfx.level();
        levelEl.textContent = e.value;
        announce('Level ' + e.value);
        break;
      case EV_OVER:
        gameOver();
        break;
    }
  }
}

function updateLives() {
  const kids = livesEl.children;
  for (let i = 0; i < kids.length; i++) kids[i].classList.toggle('lost', i >= game.lives);
  livesEl.setAttribute('aria-label', `${game.lives} of ${MAX_LIVES} lives`);
}
for (let i = 0; i < MAX_LIVES; i++) livesEl.appendChild(document.createElement('i'));

// ---- flow -----------------------------------------------------------------
let shownScore = -1;
function syncHud() {
  if (shownScore !== game.score) { scoreEl.textContent = game.score; shownScore = game.score; }
}

function start(m = playMode) {
  playMode = m;
  if (m === 'daily') {
    loadDaily();
    daily.tries++;
    saveDaily();
    resetGame(game, dailySeed(daily.date));
  } else {
    resetGame(game, (Date.now() ^ (Math.random() * 1e9)) | 0);
  }
  syncBest();
  shownScore = -1; syncHud();
  comboShown = -1;
  visRot = targetRot = 0;
  levelEl.textContent = '1';
  updateLives();
  mode = 'playing';
  overlay.hidden = true;
  sfx.unlock(); sfx.click();
  announce(m === 'daily' ? 'Daily challenge started' : 'Game started');
  canvas.focus?.();
  last = performance.now();
}

function pause() {
  if (mode !== 'playing') return;
  mode = 'paused';
  showOverlay('Paused', 'Take a breath. The pulses will wait.', 'Resume', false);
}
function resume() {
  if (mode !== 'paused') return;
  mode = 'playing';
  overlay.hidden = true;
  last = performance.now();
}

function gameOver() {
  mode = 'over';
  sfx.over();
  let isBest = false;
  if (playMode === 'daily') {
    isBest = game.score > daily.best;
    if (isBest) { daily.best = game.score; saveDaily(); }
  } else {
    isBest = game.score > best;
    if (isBest) {
      best = game.score;
      try { localStorage.setItem(BEST_KEY, String(best)); } catch (e) { /* ignore */ }
    }
  }
  syncBest();
  announce(`Game over. Score ${game.score}, level ${game.level}.`);
  setTimeout(() => {
    if (mode !== 'over') return;
    const nb = isBest && modeBest() > 0;
    const daily_ = playMode === 'daily';
    showOverlay(
      nb ? (daily_ ? 'Daily best!' : 'New best!') : 'Ring broken',
      nb ? (daily_ ? 'Your top score on today\'s pattern.' : 'You out-spun your record.') : 'Three mismatches and the prism shatters.',
      daily_ ? 'Try again' : 'Play again', true);
  }, 650);
}

function showOverlay(title, text, btn, stats) {
  ovTitle.textContent = title;
  const inMenu = mode === 'over' || mode === 'title';
  ovMode.hidden = playMode !== 'daily' || mode === 'title';
  ovMode.textContent = 'Daily · ' + prettyDate(daily.date);
  modeBtn.hidden = !inMenu;
  modeBtn.textContent = playMode === 'daily' && mode !== 'title' ? 'Endless mode' : 'Daily challenge · ' + prettyDate(dateKey());
  copyBtn.hidden = !(mode === 'over' && playMode === 'daily');
  copyBtn.textContent = 'Copy result';
  if (mode === 'over' && playMode === 'daily') modeNote.textContent = `Today's best ${daily.best} · ${daily.tries} ${daily.tries === 1 ? 'try' : 'tries'} · same pattern for everyone today`;
  else if (mode === 'over') modeNote.textContent = `Best ${best}`;
  else modeNote.textContent = '';
  ovText.textContent = text;
  playBtn.textContent = btn;
  if (stats) {
    ovStats.hidden = false;
    ovStats.innerHTML = `<div><b>${game.score}</b><span>Score</span></div><div><b>${game.level}</b><span>Level</span></div><div><b>${game.bestCombo}</b><span>Best combo</span></div>`;
  } else ovStats.hidden = true;
  overlay.hidden = false;
  playBtn.focus();
}

function turn(delta) {
  if (mode !== 'playing') return;
  rotate(game, delta);
  targetRot += delta;
  ringPulse = Math.max(ringPulse, 0.35);
  sfx.turn();
  if (++turns === 6) touchHint.classList.add('fade');
}

playBtn.addEventListener('click', () => {
  if (mode === 'paused') resume(); else start(mode === 'title' ? 'endless' : playMode);
});
modeBtn.addEventListener('click', () => {
  if (mode === 'title') start('daily');
  else if (mode === 'over') start(playMode === 'daily' ? 'endless' : 'daily');
});
copyBtn.addEventListener('click', async () => {
  const text = `Prism Warden daily ${daily.date}: ${game.score} pts, level ${game.level}, best combo ${game.bestCombo}`;
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch (e) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); ok = document.execCommand('copy'); ta.remove();
    } catch (err) { ok = false; }
  }
  copyBtn.textContent = ok ? 'Copied ✓' : 'Copy failed';
  copyBtn.focus();
});
pauseBtn.addEventListener('click', () => { if (mode === 'playing') pause(); else if (mode === 'paused') resume(); });
function syncMute() {
  const m = isMuted();
  muteBtn.setAttribute('aria-pressed', String(m));
  muteBtn.setAttribute('aria-label', m ? 'Unmute sound (M)' : 'Mute sound (M)');
}
muteBtn.addEventListener('click', () => { setMuted(!isMuted()); syncMute(); });
syncMute();

window.addEventListener('keydown', (e) => {
  if (e.repeat && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return;
  switch (e.key) {
    case 'ArrowLeft': case 'a': case 'A': case 'z': case 'Z':
      turn(-1); e.preventDefault(); break;
    case 'ArrowRight': case 'd': case 'D': case 'x': case 'X':
      turn(1); e.preventDefault(); break;
    case 'p': case 'P': case 'Escape':
      if (mode === 'playing') pause(); else if (mode === 'paused') resume();
      break;
    case ' ':
      if (mode === 'playing') { pause(); e.preventDefault(); }
      break;
    case 'r': case 'R':
      if (mode !== 'title') start(playMode);
      break;
    case 'm': case 'M':
      setMuted(!isMuted()); syncMute(); break;
    case 'Enter':
      if (!overlay.hidden && !(document.activeElement instanceof HTMLButtonElement)) playBtn.click();
      break;
  }
});

canvas.addEventListener('pointerdown', (e) => {
  if (mode !== 'playing') return;
  e.preventDefault();
  turn(e.clientX < W / 2 ? -1 : 1);
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
});
window.addEventListener('blur', () => pause());

// ---- loop -----------------------------------------------------------------
let last = performance.now();
function frame(now) {
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.05) dt = 0.05;
  if (dt < 0) dt = 0;

  if (mode === 'playing') {
    step(game, dt);
    handleEvents();
    syncHud();
  } else if (mode === 'title') {
    // idle demo: ring slowly turns
    hue += dt;
    if (hue > 1.4) { hue = 0; targetRot += 1; }
  }

  // ease visuals
  visRot += (targetRot - visRot) * Math.min(1, dt * 22);
  if (shake > 0) shake = Math.max(0, shake - dt * 60);
  ringPulse += (0 - ringPulse) * Math.min(1, dt * 10);
  if (flash > 0) flash = Math.max(0, flash - dt * 3);
  if (levelBanner > 0) levelBanner = Math.max(0, levelBanner - dt);

  draw(now, mode === 'paused' ? 0 : mode === 'over' ? dt * 0.6 : dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Ready for keyboard players straight away (Enter / Space starts).
showOverlay('Prism Warden', 'Spin the ring so every pulse hits the segment of its own colour.', 'Play', false);
