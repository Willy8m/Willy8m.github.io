// Tilt Bloom — rendering, input and game flow. Rules live in logic.js.
import {
  SIZE, CELLS, STONE, newGame, tilt, levelFor, colorsFor, emptyCount, dateKey, seedForDate,
} from './logic.js';
import { sfx, unlockAudio, isMuted, setMuted } from './audio.js';

const BEST_KEY = 'tilt-bloom:best';
const DAILY_PREFIX = 'tilt-bloom:daily:';
const DEFAULT_HINT = 'Seeds drop in on the high side. Stones crack when seeds bloom beside them.';
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const g = canvas.getContext('2d');
const stage = $('stage');
const ui = {
  score: $('score'), best: $('best'), level: $('level'), next: $('next'), fill: $('fill'),
  title: $('title-screen'), pause: $('pause-screen'), over: $('over-screen'),
  titleBest: $('title-best'), finalScore: $('final-score'), finalNote: $('final-note'),
  mute: $('mute-btn'), pauseBtn: $('pause-btn'), hint: $('hint'),
  dailyNote: $('daily-note'), overTag: $('over-tag'), share: $('share-btn'), modeTag: $('mode-tag'),
};

// ---------- palette ----------
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
let pal;
function setPalette() {
  const dark = darkQuery.matches;
  pal = {
    tray: dark ? '#1e2530' : '#e6dcc8',
    trayEdge: dark ? '#2b3441' : '#d4c7ad',
    slot: dark ? '#252d39' : '#ddd1ba',
    glyph: dark ? 'rgba(20,24,32,0.55)' : 'rgba(40,30,20,0.4)',
    shade: 'rgba(0,0,0,0.18)',
    text: dark ? '#eef1f5' : '#2a2620',
    danger: '#ff5a4e',
    seeds: [null, '#ff7a6b', '#f6c552', '#60cf93', '#5aa8ee', '#b08cf0'],
    stone: dark ? '#7f8590' : '#8f877a',
    stoneDark: dark ? '#5c626c' : '#6f685c',
  };
}
setPalette();
darkQuery.addEventListener?.('change', () => { setPalette(); renderNext(); });

// ---------- persistent best ----------
let best = 0;
try { best = parseInt(localStorage.getItem(BEST_KEY), 10) || 0; } catch (e) { /* ignore */ }
function saveBest() { try { localStorage.setItem(BEST_KEY, String(best)); } catch (e) { /* ignore */ } }
// Daily challenge: one seeded tray per local date, with its own best.
let daily = null; // date key of the daily game in progress, or null for a free game
function dailyBest(key) {
  try { return parseInt(localStorage.getItem(DAILY_PREFIX + key), 10) || 0; } catch (e) { return 0; }
}
function saveDailyBest(key, v) {
  try {
    localStorage.setItem(DAILY_PREFIX + key, String(v));
    // keep storage tidy: drop daily entries older than the last two weeks
    const cutoff = dateKey(new Date(Date.now() - 14 * 864e5));
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith(DAILY_PREFIX) && k.slice(DAILY_PREFIX.length) < cutoff) localStorage.removeItem(k);
    }
  } catch (e) { /* ignore */ }
}
const modeBest = () => (daily ? dailyBest(daily) : best);

// ---------- sprites (pooled) ----------
const POOL = CELLS + 16;
const sprites = [];
for (let i = 0; i < POOL; i++) {
  sprites.push({
    alive: false, color: 0, x: 0, y: 0, fx: 0, fy: 0, tx: 0, ty: 0,
    moving: false, popping: false, popT: 0, spawnT: 1, squash: 0, axis: 0, phase: Math.random() * 6.28,
  });
}
const at = new Int16Array(CELLS).fill(-1);
function allocSprite() {
  for (let i = 0; i < POOL; i++) if (!sprites[i].alive) return i;
  return -1;
}

// ---------- particles & floating text (pooled) ----------
const MAXP = 360;
const parts = [];
for (let i = 0; i < MAXP; i++) parts.push({ life: 0, max: 1, x: 0, y: 0, vx: 0, vy: 0, rot: 0, vr: 0, size: 1, color: '#fff' });
let pHead = 0;
function emit(x, y, color, n, speed) {
  for (let k = 0; k < n; k++) {
    const p = parts[pHead];
    pHead = (pHead + 1) % MAXP;
    const a = Math.random() * Math.PI * 2;
    const s = speed * (0.4 + Math.random() * 0.8);
    p.x = x; p.y = y; p.vx = Math.cos(a) * s; p.vy = Math.sin(a) * s - 0.6;
    p.rot = a; p.vr = (Math.random() - 0.5) * 12;
    p.size = 0.07 + Math.random() * 0.07;
    p.life = p.max = 0.5 + Math.random() * 0.5;
    p.color = color;
  }
}
const texts = [];
for (let i = 0; i < 8; i++) texts.push({ life: 0, text: '', x: 0, y: 0, color: '#fff', big: false });
let tHead = 0;
function floatText(text, x, y, color, big) {
  const t = texts[tHead];
  tHead = (tHead + 1) % texts.length;
  t.text = text; t.x = x; t.y = y; t.color = color; t.big = big; t.life = big ? 1.4 : 0.9;
}

// ---------- game state ----------
let state = null;
let mode = 'title'; // title | play | pause | over
let shownScore = 0;
let queue = [];
let step = null;
let stepT = 0;
let stepDur = 0;
let pending = -1;
let lastResult = null;
let shake = 0;
let offX = 0, offY = 0;
let nudgeX = 0, nudgeY = 0, nudgeVX = 0, nudgeVY = 0;

function resetSprites() {
  for (const s of sprites) s.alive = false;
  at.fill(-1);
  for (let c = 0; c < CELLS; c++) {
    const v = state.board[c];
    if (!v) continue;
    const i = allocSprite();
    const s = sprites[i];
    s.alive = true; s.color = v; s.x = s.tx = c % SIZE; s.y = s.ty = (c / SIZE) | 0;
    s.moving = s.popping = false; s.spawnT = 0; s.squash = 0;
    at[c] = i;
  }
}

function start(isDaily = daily !== null) {
  unlockAudio();
  daily = isDaily ? dateKey() : null;
  state = daily ? newGame(seedForDate(daily)) : newGame();
  ui.hint.textContent = daily ? `Daily tray ${daily}: everyone gets the same seeds today.` : DEFAULT_HINT;
  ui.modeTag.classList.toggle('hidden', !daily);
  shownScore = 0;
  queue = []; step = null; pending = -1; lastResult = null;
  for (const p of parts) p.life = 0;
  for (const t of texts) t.life = 0;
  resetSprites();
  mode = 'play';
  syncPauseBtn();
  showOverlay(null);
  updateHud(false);
  sfx.click();
  canvas.focus?.();
}

function showTitle() {
  mode = 'title';
  daily = null;
  ui.modeTag.classList.add('hidden');
  ui.hint.textContent = DEFAULT_HINT;
  ui.titleBest.textContent = best ? `Your best: ${best}` : 'Tip: plan for the seeds that drop in on the high side.';
  const db = dailyBest(dateKey());
  ui.dailyNote.textContent = db ? `Today's daily tray best: ${db}` : 'Daily tray: the same seeds for everyone, new each day.';
  state = newGame(7);
  shownScore = 0;
  queue = []; step = null; pending = -1; lastResult = null;
  resetSprites();
  ui.score.textContent = '0';
  ui.best.textContent = best;
  ui.level.textContent = '1';
  ui.fill.style.width = '0';
  ui.next.textContent = '';
  ui.next.setAttribute('aria-label', 'Next seeds');
  syncPauseBtn();
  showOverlay(ui.title);
}

function syncPauseBtn() {
  const p = mode === 'pause';
  ui.pauseBtn.textContent = p ? '▶' : '❚❚';
  ui.pauseBtn.setAttribute('aria-label', p ? 'Resume' : 'Pause');
  ui.pauseBtn.title = p ? 'Resume (P)' : 'Pause (P)';
  ui.pauseBtn.disabled = mode === 'title' || mode === 'over';
}

function showOverlay(el) {
  for (const o of [ui.title, ui.pause, ui.over]) o.classList.toggle('hidden', o !== el);
  const btn = el && el.querySelector('.btn.primary');
  if (btn) btn.focus({ preventScroll: true });
}

function pause() {
  if (mode !== 'play') return;
  mode = 'pause';
  syncPauseBtn();
  showOverlay(ui.pause);
}
function resume() {
  if (mode !== 'pause') return;
  mode = 'play';
  syncPauseBtn();
  showOverlay(null);
  last = performance.now();
}

function gameOver() {
  mode = 'over';
  syncPauseBtn();
  const prevDaily = daily ? dailyBest(daily) : 0;
  const isBest = state.score > best;
  if (isBest) { best = state.score; saveBest(); }
  if (daily && state.score > prevDaily) saveDailyBest(daily, state.score);
  const isModeBest = daily ? state.score > prevDaily : isBest;
  const shown = daily ? Math.max(prevDaily, state.score) : best;
  ui.overTag.textContent = daily ? `Daily tray · ${daily}` : '';
  ui.overTag.classList.toggle('hidden', !daily);
  ui.share.classList.toggle('hidden', !daily);
  ui.share.textContent = 'Copy result';
  ui.finalScore.textContent = state.score;
  ui.finalNote.textContent = (isModeBest && state.score > 0 ? (daily ? 'Best today! · ' : 'New best! · ') : `${daily ? 'Today\'s best' : 'Best'} ${shown} · `) +
    `level ${levelFor(state.turn)} · ${state.blooms} blooms · longest cascade ×${Math.max(1, state.bestChain)}`;
  updateHud(false);
  sfx.over();
  shake = 10;
  setTimeout(() => { if (mode === 'over') showOverlay(ui.over); }, 650);
}

// ---------- HUD ----------
function updateHud(bump) {
  ui.score.textContent = shownScore;
  if (bump) { ui.score.classList.remove('pop'); void ui.score.offsetWidth; ui.score.classList.add('pop'); }
  ui.best.textContent = Math.max(modeBest(), shownScore);
  const lvl = state ? levelFor(state.turn) : 1;
  ui.level.textContent = lvl;
  ui.fill.style.width = state ? `${((state.turn % 14) / 14) * 100}%` : '0';
  renderNext();
}
function renderNext() {
  if (!state || mode === 'title') { ui.next.textContent = ''; return; }
  let html = '';
  for (const v of state.next) {
    html += v === STONE
      ? `<i class="stone" style="background:${pal.stone}"></i>`
      : `<i style="background:${pal.seeds[v]}"></i>`;
  }
  ui.next.innerHTML = html;
  ui.next.setAttribute('aria-label', `Next: ${state.next.map((v) => (v === STONE ? 'stone' : ['', 'coral', 'gold', 'leaf', 'sky', 'violet'][v])).join(', ')}`);
}

// ---------- turns ----------
function tryTilt(dir) {
  if (mode !== 'play') return;
  if (step || queue.length) { pending = dir; return; }
  const res = tilt(state, dir);
  if (!res) {
    sfx.bump();
    nudgeVX += DX[dir] * cell * 1.2; nudgeVY += DY[dir] * cell * 1.2;
    shake = Math.max(shake, 2);
    return;
  }
  nudgeVX += DX[dir] * cell * 2.6; nudgeVY += DY[dir] * cell * 2.6;
  lastResult = res;
  lastResult.dir = dir;
  queue = res.steps.slice();
  nextStep();
}

function nextStep() {
  step = queue.shift() || null;
  stepT = 0;
  if (!step) { finishTurn(); return; }
  const speed = pending >= 0 ? 0.6 : 1;
  if (step.type === 'slide') {
    let maxD = 0;
    for (const m of step.moves) {
      const i = at[m.from];
      if (i < 0) continue;
      const s = sprites[i];
      s.fx = s.x; s.fy = s.y;
      s.tx = m.to % SIZE; s.ty = (m.to / SIZE) | 0;
      s.axis = s.tx !== s.fx ? 0 : 1;
      s.moving = true;
      at[m.to] = i; at[m.from] = -1;
      maxD = Math.max(maxD, Math.abs(s.tx - s.fx) + Math.abs(s.ty - s.fy));
    }
    stepDur = (0.06 + 0.028 * maxD) * speed;
    sfx.slide(step.moves.length);
  } else if (step.type === 'bloom') {
    let size = 0;
    for (const grp of step.groups) {
      size = Math.max(size, grp.cells.length);
      let cx = 0, cy = 0;
      for (const c of grp.cells) {
        popCell(c);
        cx += c % SIZE; cy += (c / SIZE) | 0;
        emit((c % SIZE) + 0.5, ((c / SIZE) | 0) + 0.5, pal.seeds[grp.color], 9, 3.2);
      }
      cx /= grp.cells.length; cy /= grp.cells.length;
      floatText(`+${Math.round(step.points / step.groups.length)}`, cx + 0.5, cy + 0.5, pal.seeds[grp.color], false);
    }
    for (const c of step.stones) {
      popCell(c);
      emit((c % SIZE) + 0.5, ((c / SIZE) | 0) + 0.5, pal.stoneDark, 12, 2.4);
    }
    if (step.chain > 1) floatText(`Cascade ×${step.chain}`, 3, 2.6, pal.text, true);
    shownScore += step.points;
    updateHud(true);
    shake = Math.min(14, 3 + step.chain * 3 + step.stones.length * 2);
    sfx.bloom(size, step.chain);
    if (step.stones.length) sfx.crack();
    if (navigator.vibrate && step.chain > 1) { try { navigator.vibrate(18 * step.chain); } catch (e) { /* ignore */ } }
    stepDur = 0.24 * speed;
  } else if (step.type === 'spawn') {
    const dir = lastResult.dir;
    for (let k = 0; k < step.cells.length; k++) {
      const c = step.cells[k];
      const i = allocSprite();
      if (i < 0) continue;
      const s = sprites[i];
      s.alive = true; s.color = step.pieces[k];
      s.tx = c % SIZE; s.ty = (c / SIZE) | 0;
      // Seeds tumble in from beyond the high edge.
      s.fx = s.tx - DX[dir] * 0.9; s.fy = s.ty - DY[dir] * 0.9;
      s.x = s.fx; s.y = s.fy;
      s.axis = DX[dir] ? 0 : 1;
      s.moving = true; s.popping = false; s.spawnT = 1; s.squash = 0;
      at[c] = i;
    }
    sfx.drop();
    stepDur = 0.16 * speed;
  }
}

function popCell(c) {
  const i = at[c];
  if (i < 0) return;
  const s = sprites[i];
  s.popping = true; s.popT = 0; s.moving = false;
  at[c] = -1;
}

function endStep() {
  for (const s of sprites) {
    if (!s.alive) continue;
    if (s.moving) {
      s.moving = false;
      s.x = s.tx; s.y = s.ty;
      s.squash = 1;
    }
    if (s.popping) s.alive = false;
    s.spawnT = 0;
  }
  nextStep();
}

function finishTurn() {
  const res = lastResult;
  updateHud(false);
  if (res && res.levelUp) {
    sfx.level();
    floatText(`Level ${res.level}`, 3, 4.2, pal.text, true);
    const cols = colorsFor(res.level);
    ui.hint.textContent = res.level === 5 ? 'Three seeds drop each turn now.' :
      res.level === 10 ? 'Four seeds drop each turn now. Hold on!' :
        res.level === 2 ? 'Stones appear: bloom seeds beside them to crack them.' :
          `${cols} colours in play.`;
  }
  if (res && res.over) { gameOver(); return; }
  if (pending >= 0) {
    const d = pending;
    pending = -1;
    tryTilt(d);
  }
}

// ---------- rendering ----------
let W = 0, H = 0, dpr = 1, cell = 0, ox = 0, oy = 0;
function resize() {
  const r = stage.getBoundingClientRect();
  dpr = Math.min(2, window.devicePixelRatio || 1);
  W = r.width; H = r.height;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  const size = Math.max(60, (Math.min(W, H) - 14) / (1 + 0.24 / SIZE));
  cell = size / SIZE;
  ox = (W - size) / 2;
  oy = (H - size) / 2;
}
new ResizeObserver(resize).observe(stage);
resize();

function roundRect(x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function drawGlyph(v, r) {
  g.fillStyle = pal.glyph;
  g.beginPath();
  const q = r * 0.34;
  switch (v) {
    case 1: g.arc(0, 0, q * 0.8, 0, Math.PI * 2); break;
    case 2: g.moveTo(0, -q); g.lineTo(q * 0.95, q * 0.75); g.lineTo(-q * 0.95, q * 0.75); g.closePath(); break;
    case 3: g.moveTo(0, -q * 1.1); g.lineTo(q * 0.8, 0); g.lineTo(0, q * 1.1); g.lineTo(-q * 0.8, 0); g.closePath(); break;
    case 4: g.rect(-q * 0.75, -q * 0.75, q * 1.5, q * 1.5); break;
    case 5:
      g.arc(0, 0, q, 0, Math.PI * 2);
      g.arc(0, 0, q * 0.5, 0, Math.PI * 2, true);
      break;
    default: break;
  }
  g.fill();
}

function drawSeed(s, time) {
  const v = s.color;
  let scale = 1 + Math.sin(time * 2 + s.phase) * 0.015;
  let sx = 1, sy = 1;
  if (s.popping) {
    const p = Math.min(1, s.popT / 0.22);
    scale = p < 0.35 ? 1 + p * 0.9 : (1.31) * (1 - (p - 0.35) / 0.65);
    if (scale <= 0.01) return;
  }
  if (s.squash > 0) {
    const q = Math.sin(s.squash * Math.PI) * 0.22 * s.squash;
    if (s.axis === 0) { sx = 1 - q; sy = 1 + q; } else { sx = 1 + q; sy = 1 - q; }
  }
  if (s.spawnT > 0) scale *= 1 - s.spawnT * 0.6;
  const r = cell * 0.4 * scale;
  const cx = ox + (s.x + 0.5) * cell;
  const cy = oy + (s.y + 0.5) * cell;
  g.setTransform(dpr * sx, 0, 0, dpr * sy, (cx + offX) * dpr, (cy + offY) * dpr);
  if (s.popping) g.globalAlpha = 0.9;
  if (v === STONE) {
    g.fillStyle = pal.stoneDark;
    roundRect(-r, -r + r * 0.12, r * 2, r * 2, r * 0.35); g.fill();
    g.fillStyle = pal.stone;
    roundRect(-r, -r, r * 2, r * 1.85, r * 0.35); g.fill();
    g.strokeStyle = pal.stoneDark;
    g.lineWidth = Math.max(1, r * 0.08);
    g.beginPath();
    g.moveTo(-r * 0.4, -r * 0.55); g.lineTo(-r * 0.05, -r * 0.1); g.lineTo(-r * 0.3, r * 0.35);
    g.moveTo(-r * 0.05, -r * 0.1); g.lineTo(r * 0.45, r * 0.05);
    g.stroke();
  } else {
    g.fillStyle = pal.shade;
    g.beginPath(); g.arc(0, r * 0.12, r, 0, Math.PI * 2); g.fill();
    g.fillStyle = pal.seeds[v];
    g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.28)';
    g.beginPath(); g.ellipse(-r * 0.32, -r * 0.4, r * 0.32, r * 0.18, -0.6, 0, Math.PI * 2); g.fill();
    drawGlyph(v, r);
  }
  g.globalAlpha = 1;
}

function draw(time) {
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  const sx = shake > 0.05 ? (Math.random() - 0.5) * shake : 0;
  const sy = shake > 0.05 ? (Math.random() - 0.5) * shake : 0;
  offX = sx + nudgeX; offY = sy + nudgeY;
  g.setTransform(dpr, 0, 0, dpr, offX * dpr, offY * dpr);

  // tray
  const size = cell * SIZE;
  const pad = cell * 0.12;
  g.fillStyle = pal.trayEdge;
  roundRect(ox - pad, oy - pad + 4, size + pad * 2, size + pad * 2, cell * 0.3); g.fill();
  g.fillStyle = pal.tray;
  roundRect(ox - pad, oy - pad, size + pad * 2, size + pad * 2, cell * 0.3); g.fill();
  if (state && mode !== 'title') {
    const empty = emptyCount(state.board);
    if (empty <= 8) {
      g.strokeStyle = pal.danger;
      g.globalAlpha = (0.35 + 0.35 * Math.sin(time * 6)) * (1 - empty / 9);
      g.lineWidth = 4;
      roundRect(ox - pad, oy - pad, size + pad * 2, size + pad * 2, cell * 0.3); g.stroke();
      g.globalAlpha = 1;
    }
  }
  g.fillStyle = pal.slot;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      g.beginPath();
      g.arc(ox + (x + 0.5) * cell, oy + (y + 0.5) * cell, cell * 0.36, 0, Math.PI * 2);
      g.fill();
    }
  }

  // seeds
  if (state) {
    for (let i = 0; i < POOL; i++) {
      const s = sprites[i];
      if (s.alive) drawSeed(s, time);
    }
  }

  // particles (petals)
  for (let i = 0; i < MAXP; i++) {
    const p = parts[i];
    if (p.life <= 0) continue;
    const a = p.life / p.max;
    const cx = ox + p.x * cell + offX, cy = oy + p.y * cell + offY;
    const c = Math.cos(p.rot), s = Math.sin(p.rot);
    g.setTransform(c * dpr, s * dpr, -s * dpr, c * dpr, cx * dpr, cy * dpr);
    g.globalAlpha = a;
    g.fillStyle = p.color;
    g.beginPath();
    g.ellipse(0, 0, p.size * cell, p.size * cell * 0.45, 0, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;

  // floating text
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let i = 0; i < texts.length; i++) {
    const t = texts[i];
    if (t.life <= 0) continue;
    const max = t.big ? 1.4 : 0.9;
    const k = 1 - t.life / max;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.globalAlpha = Math.min(1, t.life * 2.5);
    g.font = `800 ${Math.round(cell * (t.big ? 0.5 : 0.36))}px system-ui, sans-serif`;
    g.lineWidth = Math.max(2, cell * 0.06);
    g.strokeStyle = pal.tray;
    const x = ox + t.x * cell, y = oy + (t.y - k * 0.8) * cell;
    g.strokeText(t.text, x, y);
    g.fillStyle = t.color;
    g.fillText(t.text, x, y);
  }
  g.globalAlpha = 1;
}

// ---------- update ----------
function ease(p) { return p * p * (3 - 2 * p) * 0.3 + p * p * 0.7; }

function update(dt) {
  // camera springs
  // damped spring that throws the tray toward the tilt and back
  nudgeVX += (-300 * nudgeX - 18 * nudgeVX) * dt;
  nudgeVY += (-300 * nudgeY - 18 * nudgeVY) * dt;
  nudgeX += nudgeVX * dt;
  nudgeY += nudgeVY * dt;
  shake = Math.max(0, shake - dt * 40);

  if (step) {
    stepT += dt;
    const p = Math.min(1, stepT / stepDur);
    const e = ease(p);
    for (let i = 0; i < POOL; i++) {
      const s = sprites[i];
      if (!s.alive) continue;
      if (s.moving) {
        s.x = s.fx + (s.tx - s.fx) * e;
        s.y = s.fy + (s.ty - s.fy) * e;
      }
      if (s.popping) s.popT += dt;
      if (s.spawnT > 0 && step.type === 'spawn') s.spawnT = 1 - p;
    }
    if (p >= 1) endStep();
  }
  for (let i = 0; i < POOL; i++) {
    const s = sprites[i];
    if (s.alive && s.squash > 0) s.squash = Math.max(0, s.squash - dt * 5);
  }
  for (let i = 0; i < MAXP; i++) {
    const p = parts[i];
    if (p.life <= 0) continue;
    p.life -= dt;
    p.vy += 6 * dt;
    p.vx *= 1 - 2 * dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.rot += p.vr * dt;
  }
  for (let i = 0; i < texts.length; i++) if (texts[i].life > 0) texts[i].life -= dt;
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (mode !== 'pause') update(dt);
  draw(now / 1000);
  requestAnimationFrame(frame);
}

// ---------- input ----------
const KEYS = {
  ArrowUp: 0, KeyW: 0, ArrowRight: 1, KeyD: 1, ArrowDown: 2, KeyS: 2, ArrowLeft: 3, KeyA: 3,
};
window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const d = KEYS[e.code];
  if (d !== undefined) {
    e.preventDefault();
    if (mode === 'play') tryTilt(d);
    return;
  }
  if (e.code === 'KeyP' || e.code === 'Escape') {
    if (mode === 'play') pause(); else if (mode === 'pause') resume();
  } else if (e.code === 'KeyR') {
    if (mode !== 'title') start();
  } else if (e.code === 'KeyT') {
    if (mode === 'title' || mode === 'over') start(true);
  } else if (e.code === 'KeyM') {
    toggleMute();
  } else if ((e.code === 'Enter' || e.code === 'Space') && (mode === 'title' || mode === 'over')) {
    if (document.activeElement && document.activeElement.tagName === 'BUTTON') return;
    e.preventDefault();
    start();
  }
});

let downX = 0, downY = 0, swiping = false;
stage.addEventListener('pointerdown', (e) => {
  if (mode !== 'play') return;
  downX = e.clientX; downY = e.clientY; swiping = true;
  unlockAudio();
});
stage.addEventListener('pointermove', (e) => {
  if (!swiping) return;
  const dx = e.clientX - downX, dy = e.clientY - downY;
  const th = Math.max(22, cell * 0.35);
  if (Math.abs(dx) < th && Math.abs(dy) < th) return;
  swiping = false;
  tryTilt(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0));
});
const endSwipe = () => { swiping = false; };
stage.addEventListener('pointerup', endSwipe);
stage.addEventListener('pointercancel', endSwipe);

for (const b of document.querySelectorAll('.dir')) {
  b.addEventListener('click', () => {
    unlockAudio();
    if (mode === 'play') tryTilt(+b.dataset.dir);
  });
}

function toggleMute() {
  setMuted(!isMuted());
  unlockAudio();
  syncMute();
}
function syncMute() {
  ui.mute.classList.toggle('off', isMuted());
  ui.mute.setAttribute('aria-label', isMuted() ? 'Unmute sound' : 'Mute sound');
  ui.mute.setAttribute('aria-pressed', String(isMuted()));
}

$('play-btn').addEventListener('click', () => start(false));
$('daily-btn').addEventListener('click', () => start(true));
$('again-btn').addEventListener('click', () => start());
$('resume-btn').addEventListener('click', resume);
$('restart-btn').addEventListener('click', () => start());
$('quit-btn').addEventListener('click', showTitle);
$('menu-btn').addEventListener('click', showTitle);
ui.share.addEventListener('click', async () => {
  const text = `Tilt Bloom daily tray ${daily}: ${state.score} points, level ${levelFor(state.turn)}, ` +
    `${state.blooms} blooms, best cascade ×${Math.max(1, state.bestChain)}\n${location.href.split('#')[0]}`;
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch (e) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); ok = document.execCommand('copy'); ta.remove();
    } catch (e2) { ok = false; }
  }
  ui.share.textContent = ok ? 'Copied!' : 'Copy failed';
});
ui.mute.addEventListener('click', toggleMute);
ui.pauseBtn.addEventListener('click', () => { if (mode === 'play') pause(); else if (mode === 'pause') resume(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
window.addEventListener('blur', pause);

// ---------- boot ----------
syncMute();
// A decorative demo tray sits behind the title screen.
showTitle();
requestAnimationFrame((t) => { last = t; frame(t); });
