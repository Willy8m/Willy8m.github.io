import { FLOOR, WALL, POND, DIRS, step, generate, mulberry32, levelSeed, hashString, oilReward, solveScore, START_OIL } from './logic.js';
import { sfx, unlock, isMuted, setMuted } from './audio.js';

const $ = (id) => document.getElementById(id);
const cv = $('cv'), cx = cv.getContext('2d');
const stage = $('stage');
const ui = {
  score: $('score'), level: $('level'), oil: $('oil'), oilBar: $('oilBar'), moves: $('moves'),
  title: $('title'), pause: $('pause'), over: $('over'), toast: $('toast'),
  best: $('bestT'), dailyBest: $('dailyBestT'), final: $('finalScore'), overInfo: $('overInfo'),
};
const STORE = 'lockstep-lanterns:';
const store = {
  get(k) { try { return +localStorage.getItem(STORE + k) || 0; } catch (e) { return 0; } },
  set(k, v) { try { localStorage.setItem(STORE + k, String(v)); } catch (e) { /* ignore */ } },
};
const today = () => new Date().toISOString().slice(0, 10);

// ---------- palette ----------
const mq = matchMedia('(prefers-color-scheme: light)');
let P;
function pickPalette() {
  P = mq.matches ? {
    bg: '#f3eddc', floor: '#e2d6b8', floor2: '#d8caa6', hedge: '#5f9a5c', hedgeTop: '#7cba73', hedgeDark: '#3f7040',
    pond: '#6fb3d9', pond2: '#9fd0ea', amber: '#e08a1e', teal: '#16a493', glowA: 'rgba(255,170,60,', glowB: 'rgba(40,200,180,', eye: '#2a1d10', board: '#c9b994',
  } : {
    bg: '#121a30', floor: '#2b3558', floor2: '#26304f', hedge: '#1f5a45', hedgeTop: '#2f7a5c', hedgeDark: '#143a2e',
    pond: '#0b2a4f', pond2: '#1b4c7a', amber: '#ffb347', teal: '#4fe0c8', glowA: 'rgba(255,179,71,', glowB: 'rgba(79,224,200,', eye: '#1a1208', board: '#0d1326',
  };
}
pickPalette();
mq.addEventListener('change', () => { pickPalette(); buildStatic(); });

// ---------- state ----------
const G = {
  mode: 'title', daily: false, base: 1, level: 0, score: 0, oil: START_OIL, moves: 0, perfects: 0,
  lv: null, a: 0, b: 0, busy: 0, queued: -1, solving: 0, falling: 0, fellA: false, fellB: false, overT: 0,
  onA: false, onB: false, pending: false,
};
// visual twins: x, y in tiles; from/to; squash; bump
const V = [mkVis(), mkVis()];
function mkVis() { return { x: 0, y: 0, fx: 0, fy: 0, tx: 0, ty: 0, t: 1, bump: 0, bdx: 0, bdy: 0, sq: 0, fall: 0, blink: 0 }; }
const res = { a: 0, b: 0, bumpA: false, bumpB: false, fellA: false, fellB: false };

// ---------- particles (preallocated pool) ----------
const PN = 260;
const px = new Float32Array(PN), py = new Float32Array(PN), pvx = new Float32Array(PN), pvy = new Float32Array(PN),
  pl = new Float32Array(PN), pml = new Float32Array(PN), ps = new Float32Array(PN), pc = new Uint8Array(PN);
let pHead = 0;
function burst(x, y, n, color, speed, life) {
  for (let i = 0; i < n; i++) {
    const k = pHead; pHead = (pHead + 1) % PN;
    const ang = Math.random() * Math.PI * 2, sp = speed * (0.3 + Math.random() * 0.7);
    px[k] = x; py[k] = y; pvx[k] = Math.cos(ang) * sp; pvy[k] = Math.sin(ang) * sp;
    pml[k] = pl[k] = life * (0.6 + Math.random() * 0.4); ps[k] = 0.04 + Math.random() * 0.06; pc[k] = color;
  }
}
let shake = 0;

// ---------- layout ----------
let W = 0, H = 0, DPR = 1, TS = 32, OX = 0, OY = 0;
const staticCv = document.createElement('canvas'), sx = staticCv.getContext('2d');
function resize() {
  const r = stage.getBoundingClientRect();
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = Math.max(1, r.width); H = Math.max(1, r.height);
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  buildStatic();
}
function layout() {
  if (!G.lv) return;
  const { w, h } = G.lv;
  TS = Math.floor(Math.min(W / (w + 0.8), H / (h + 0.8)));
  OX = Math.round((W - TS * w) / 2); OY = Math.round((H - TS * h) / 2);
}
function rr(c, x, y, w, h, r) {
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
function buildStatic() {
  staticCv.width = cv.width; staticCv.height = cv.height;
  const c = sx;
  c.setTransform(DPR, 0, 0, DPR, 0, 0);
  c.fillStyle = P.bg; c.fillRect(0, 0, W, H);
  if (!G.lv) return;
  layout();
  const { w, h, cells } = G.lv;
  const rng = mulberry32(G.level * 97 + 13);
  rr(c, OX - TS * 0.18, OY - TS * 0.18, TS * (w + 0.36), TS * (h + 0.36), TS * 0.3);
  c.fillStyle = P.board; c.fill();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const t = cells[y * w + x], X = OX + x * TS, Y = OY + y * TS;
    if (t === POND) {
      c.fillStyle = P.pond; rr(c, X + 2, Y + 2, TS - 4, TS - 4, TS * 0.35); c.fill();
      c.strokeStyle = P.pond2; c.lineWidth = Math.max(1, TS * 0.04);
      c.beginPath(); c.ellipse(X + TS * 0.5, Y + TS * 0.55, TS * 0.22, TS * 0.08, 0, 0, Math.PI * 2); c.stroke();
      // lily pad
      c.fillStyle = P.hedgeTop; c.beginPath();
      c.arc(X + TS * (0.25 + rng() * 0.2), Y + TS * (0.28 + rng() * 0.15), TS * 0.09, 0.4, Math.PI * 2 - 0.2); c.fill();
      continue;
    }
    c.fillStyle = (x + y) % 2 ? P.floor : P.floor2;
    rr(c, X + 1.5, Y + 1.5, TS - 3, TS - 3, TS * 0.18); c.fill();
    if (t === WALL) {
      c.fillStyle = P.hedgeDark; rr(c, X + TS * 0.06, Y + TS * 0.14, TS * 0.88, TS * 0.84, TS * 0.25); c.fill();
      c.fillStyle = P.hedge; rr(c, X + TS * 0.06, Y + TS * 0.04, TS * 0.88, TS * 0.8, TS * 0.25); c.fill();
      c.fillStyle = P.hedgeTop;
      for (let i = 0; i < 4; i++) {
        c.beginPath(); c.arc(X + TS * (0.25 + rng() * 0.5), Y + TS * (0.22 + rng() * 0.4), TS * (0.08 + rng() * 0.07), 0, Math.PI * 2); c.fill();
      }
    } else if (rng() < 0.18) {
      c.fillStyle = P.board; c.globalAlpha = 0.35;
      c.beginPath(); c.arc(X + TS * (0.2 + rng() * 0.6), Y + TS * (0.2 + rng() * 0.6), TS * 0.05, 0, Math.PI * 2); c.fill();
      c.globalAlpha = 1;
    }
  }
}

// ---------- game flow ----------
function startRun(daily) {
  unlock();
  G.daily = daily;
  G.base = daily ? hashString('lockstep-' + today()) : (Math.random() * 4294967296) >>> 0;
  G.level = 0; G.score = 0; G.oil = START_OIL; G.perfects = 0;
  loadLevel();
  G.mode = 'play';
  show(null);
  toast(daily ? 'Daily garden ' + today() : 'Garden 1');
}
function loadLevel() {
  G.lv = generate(G.level, mulberry32(levelSeed(G.base, G.level)));
  G.moves = 0; G.pending = false; G.solving = 0; G.falling = 0; G.queued = -1; G.overT = 0;
  placeTwins();
  buildStatic();
  hud();
}
function placeTwins() {
  G.a = G.lv.a; G.b = G.lv.b; G.onA = G.onB = false;
  setVis(V[0], G.a); setVis(V[1], G.b);
  V[0].fall = V[1].fall = 0; V[0].sq = V[1].sq = 0.4;
}
function setVis(v, cell) {
  const w = G.lv.w; v.x = v.fx = v.tx = cell % w; v.y = v.fy = v.ty = (cell / w) | 0; v.t = 1; v.bump = 0;
}
function busy() { return G.pending || V[0].t < 1 || V[1].t < 1 || G.solving > 0 || G.falling > 0 || G.overT > 0; }

function tryMove(dir) {
  if (G.mode !== 'play') return;
  if (busy()) { G.queued = dir; return; }
  if (G.oil <= 0) return;
  const lv = G.lv;
  step(lv, G.a, G.b, dir, res);
  if (res.a === G.a && res.b === G.b) { // nothing moved: free bump, no oil
    bumpVis(V[0], dir); bumpVis(V[1], dir); sfx.bump(); shake = Math.max(shake, 0.12);
    return;
  }
  G.oil--; G.moves++;
  moveVis(V[0], G.a, res.a, res.bumpA, dir);
  moveVis(V[1], G.b, res.b, res.bumpB, dir);
  G.a = res.a; G.b = res.b; G.fellA = res.fellA; G.fellB = res.fellB;
  if (res.bumpA || res.bumpB) { sfx.bump(); shake = Math.max(shake, 0.08); }
  sfx.step();
  G.pending = true;
  hud();
}
function moveVis(v, from, to, bumped, dir) {
  const w = G.lv.w;
  if (from === to) { if (bumped) bumpVis(v, dir); return; }
  v.fx = v.x; v.fy = v.y; v.tx = to % w; v.ty = (to / w) | 0; v.t = 0; v.sq = -0.25;
}
function bumpVis(v, dir) { v.bump = 1; v.bdx = DIRS[dir][0]; v.bdy = DIRS[dir][1]; v.sq = 0.3; }

function afterMove() {
  // called once both move tweens are complete
  const lv = G.lv;
  if (G.fellA || G.fellB) {
    G.falling = 0.7; sfx.splash(); shake = 0.35;
    if (G.fellA) burst(V[0].x + 0.5, V[0].y + 0.5, 22, 2, 2.6, 0.7);
    if (G.fellB) burst(V[1].x + 0.5, V[1].y + 0.5, 22, 2, 2.6, 0.7);
    return;
  }
  const onA = G.a === lv.ga, onB = G.b === lv.gb;
  if (onA && !G.onA) { sfx.goal(0); burst(V[0].x + 0.5, V[0].y + 0.5, 10, 0, 1.6, 0.5); }
  if (onB && !G.onB) { sfx.goal(1); burst(V[1].x + 0.5, V[1].y + 0.5, 10, 1, 1.6, 0.5); }
  G.onA = onA; G.onB = onB;
  if (onA && onB) {
    const perfect = G.moves <= lv.par;
    const gain = oilReward(lv.par, G.moves);
    G.score += solveScore(G.level, G.moves, lv.par);
    if (perfect) G.perfects++;
    G.oil += gain;
    G.solving = 1.0;
    sfx.solve(perfect);
    burst(V[0].x + 0.5, V[0].y + 0.5, 40, 0, 3.4, 1.0);
    burst(V[1].x + 0.5, V[1].y + 0.5, 40, 1, 3.4, 1.0);
    toast((perfect ? '✦ Perfect! ' : 'Lit! ') + '+' + gain + ' oil');
    hud();
    return;
  }
  if (G.oil <= 0) { G.overT = 0.9; sfx.lose(); }
}
function resetLevel() {
  if (G.mode !== 'play' || G.solving > 0 || G.overT > 0) return;
  placeTwins(); G.queued = -1; G.falling = 0;
  sfx.click();
}
function gameOver() {
  G.mode = 'over';
  const key = G.daily ? 'daily:' + today() : 'best';
  const prev = store.get(key), isBest = G.score > prev;
  if (isBest) store.set(key, G.score);
  ui.final.textContent = G.score;
  ui.overInfo.textContent = `${G.level} garden${G.level === 1 ? '' : 's'} lit · ${G.perfects} perfect` +
    (isBest ? ' · New best!' : ` · Best ${prev}`) + (G.daily ? ' (daily)' : '');
  show(ui.over);
  $('againBtn').focus();
}

// ---------- UI ----------
function hud() {
  ui.score.textContent = G.score;
  ui.level.textContent = G.level + 1;
  ui.oil.textContent = G.oil;
  ui.oilBar.style.width = Math.min(100, (G.oil / START_OIL) * 100) + '%';
  ui.oil.parentElement.classList.toggle('low', G.oil <= 5);
  ui.moves.textContent = G.moves + ' / ' + (G.lv ? G.lv.par : 0);
}
function refreshBests() {
  ui.best.textContent = store.get('best');
  ui.dailyBest.textContent = store.get('daily:' + today());
}
let toastTimer = 0;
function toast(msg) {
  ui.toast.textContent = msg; ui.toast.hidden = false;
  ui.toast.style.animation = 'none'; void ui.toast.offsetWidth; ui.toast.style.animation = '';
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { ui.toast.hidden = true; }, 1400);
}
function show(el) {
  for (const o of [ui.title, ui.pause, ui.over]) o.hidden = o !== el;
}
function pause() { if (G.mode === 'play') { G.mode = 'paused'; show(ui.pause); $('resumeBtn').focus(); } }
function resume() { if (G.mode === 'paused') { G.mode = 'play'; show(null); last = performance.now(); } }
function toTitle() { G.mode = 'title'; refreshBests(); show(ui.title); $('playBtn').focus(); }
function updateMute() { const m = isMuted(); $('muteBtn').textContent = m ? '🔇' : '🔊'; $('muteBtn').setAttribute('aria-label', m ? 'Unmute sound' : 'Mute sound'); }

$('playBtn').onclick = () => startRun(false);
$('dailyBtn').onclick = () => startRun(true);
$('resumeBtn').onclick = resume;
$('restartBtn').onclick = () => startRun(G.daily);
$('menuBtn').onclick = toTitle;
$('againBtn').onclick = () => startRun(G.daily);
$('overMenuBtn').onclick = toTitle;
$('pauseBtn').onclick = () => (G.mode === 'paused' ? resume() : pause());
$('muteBtn').onclick = () => { unlock(); setMuted(!isMuted()); updateMute(); sfx.click(); };
document.querySelectorAll('.pad [data-dir]').forEach((b) => {
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); unlock(); tryMove(+b.dataset.dir); });
});
document.querySelector('[data-act=reset]').onclick = resetLevel;
document.querySelector('[data-act=pause]').onclick = pause;

const KEYS = { ArrowUp: 0, KeyW: 0, ArrowRight: 1, KeyD: 1, ArrowDown: 2, KeyS: 2, ArrowLeft: 3, KeyA: 3 };
addEventListener('keydown', (e) => {
  if (e.code in KEYS && G.mode === 'play') { e.preventDefault(); if (!e.repeat || !busy()) tryMove(KEYS[e.code]); return; }
  if (e.code === 'KeyP' || e.code === 'Escape') { G.mode === 'paused' ? resume() : pause(); return; }
  if (e.code === 'KeyR' && G.mode === 'play') { resetLevel(); return; }
  if (e.code === 'KeyM') { $('muteBtn').click(); return; }
  if ((e.code === 'Enter' || e.code === 'Space') && G.mode === 'title' && document.activeElement === document.body) startRun(false);
});
let sw = null;
cv.addEventListener('pointerdown', (e) => { unlock(); sw = { x: e.clientX, y: e.clientY, id: e.pointerId }; });
cv.addEventListener('pointerup', (e) => {
  if (!sw || sw.id !== e.pointerId) return;
  const dx = e.clientX - sw.x, dy = e.clientY - sw.y; sw = null;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 22) return;
  tryMove(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0));
});
cv.addEventListener('pointercancel', () => { sw = null; });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
addEventListener('resize', resize);
if (window.ResizeObserver) new ResizeObserver(resize).observe(stage);

// ---------- loop ----------
let last = performance.now(), clock = 0;
const ease = (t) => 1 - (1 - t) * (1 - t) * (1 - t);
function update(dt) {
  clock += dt;
  for (let i = 0; i < 2; i++) {
    const v = V[i];
    if (v.t < 1) {
      v.t = Math.min(1, v.t + dt / 0.11);
      const e = ease(v.t);
      v.x = v.fx + (v.tx - v.fx) * e; v.y = v.fy + (v.ty - v.fy) * e;
      if (v.t >= 1) v.sq = 0.28;
    }
    if (v.bump > 0) v.bump = Math.max(0, v.bump - dt / 0.16);
    v.sq *= Math.pow(0.0008, dt);
    if (Math.random() < dt * 0.3) v.blink = 0.12;
    if (v.blink > 0) v.blink -= dt;
  }
  if (G.mode !== 'play') return;
  const moving = V[0].t < 1 || V[1].t < 1;
  if (!moving && G.pending) { G.pending = false; afterMove(); }
  if (G.falling > 0) {
    if (G.fellA) V[0].fall = Math.min(1, V[0].fall + dt / 0.45);
    if (G.fellB) V[1].fall = Math.min(1, V[1].fall + dt / 0.45);
    G.falling -= dt;
    if (G.falling <= 0) {
      G.falling = 0; G.fellA = G.fellB = false; placeTwins();
      if (G.oil <= 0) { G.overT = 0.4; sfx.lose(); } else toast('Splash! Back to the start');
    }
  }
  if (G.solving > 0) {
    G.solving -= dt;
    if (G.solving <= 0) { G.level++; loadLevel(); toast('Garden ' + (G.level + 1)); }
  }
  if (G.overT > 0) { G.overT -= dt; if (G.overT <= 0) { G.overT = 0; gameOver(); } }
  if (!busy() && G.queued >= 0) { const d = G.queued; G.queued = -1; tryMove(d); }
  for (let k = 0; k < PN; k++) {
    if (pl[k] <= 0) continue;
    pl[k] -= dt; px[k] += pvx[k] * dt; py[k] += pvy[k] * dt; pvx[k] *= 0.94; pvy[k] = pvy[k] * 0.94 + dt * (pc[k] === 2 ? 6 : -0.6);
  }
  shake = Math.max(0, shake - dt * 1.6);
}
function drawTwin(v, i, glowing) {
  const X = OX + (v.x + 0.5 + v.bdx * Math.sin(v.bump * Math.PI) * 0.12) * TS;
  const Y = OY + (v.y + 0.5 + v.bdy * Math.sin(v.bump * Math.PI) * 0.12) * TS;
  const s = 1 - v.fall, r = TS * 0.32 * s;
  if (r <= 0.5) return;
  const bob = Math.sin(clock * 3 + i * 1.7) * TS * 0.03 * s;
  const sqx = 1 + v.sq, sqy = 1 - v.sq;
  const glow = i === 0 ? P.glowA : P.glowB;
  const g = cx.createRadialGradient(X, Y, r * 0.2, X, Y, r * (glowing ? 3.2 : 2.3));
  g.addColorStop(0, glow + (glowing ? '0.55)' : '0.35)')); g.addColorStop(1, glow + '0)');
  cx.fillStyle = g; cx.beginPath(); cx.arc(X, Y, r * (glowing ? 3.2 : 2.3), 0, Math.PI * 2); cx.fill();
  cx.save();
  cx.translate(X, Y + bob + r * (1 - sqy));
  cx.scale(sqx, sqy);
  if (v.fall > 0) cx.rotate(v.fall * 4);
  cx.fillStyle = i === 0 ? P.amber : P.teal;
  cx.beginPath();
  if (i === 0) cx.arc(0, 0, r, 0, Math.PI * 2);
  else { cx.moveTo(0, -r * 1.15); cx.lineTo(r * 1.05, 0); cx.lineTo(0, r * 1.15); cx.lineTo(-r * 1.05, 0); cx.closePath(); }
  cx.fill();
  // handle
  cx.strokeStyle = P.eye; cx.globalAlpha = 0.5; cx.lineWidth = Math.max(1, r * 0.12);
  cx.beginPath(); cx.arc(0, -r * 1.05, r * 0.3, Math.PI, 0); cx.stroke(); cx.globalAlpha = 1;
  // face
  cx.fillStyle = P.eye;
  const eh = v.blink > 0 ? r * 0.04 : r * 0.14;
  cx.fillRect(-r * 0.38, -r * 0.15 - eh / 2, r * 0.18, eh);
  cx.fillRect(r * 0.2, -r * 0.15 - eh / 2, r * 0.18, eh);
  if (glowing) { cx.beginPath(); cx.arc(0, r * 0.2, r * 0.22, 0, Math.PI); cx.fill(); }
  cx.restore();
}
function drawGoal(cell, i) {
  const w = G.lv.w, x = cell % w, y = (cell / w) | 0;
  const X = OX + (x + 0.5) * TS, Y = OY + (y + 0.5) * TS;
  const pulse = 1 + Math.sin(clock * 4 + i) * 0.06, r = TS * 0.36 * pulse;
  cx.strokeStyle = i === 0 ? P.amber : P.teal; cx.lineWidth = Math.max(2, TS * 0.07);
  cx.globalAlpha = 0.85;
  cx.beginPath();
  if (i === 0) cx.arc(X, Y, r, 0, Math.PI * 2);
  else { cx.moveTo(X, Y - r * 1.1); cx.lineTo(X + r, Y); cx.lineTo(X, Y + r * 1.1); cx.lineTo(X - r, Y); cx.closePath(); }
  cx.stroke();
  cx.globalAlpha = 0.25; cx.fill(); cx.globalAlpha = 1;
}
const PCOL = () => [P.amber, P.teal, P.pond2];
function draw() {
  cx.setTransform(1, 0, 0, 1, 0, 0);
  cx.drawImage(staticCv, 0, 0);
  if (!G.lv) return;
  const sh = shake * shake * TS * 0.5;
  cx.setTransform(DPR, 0, 0, DPR, (Math.random() - 0.5) * sh * DPR, (Math.random() - 0.5) * sh * DPR);
  if (sh > 0.01) { cx.drawImage(staticCv, 0, 0, W, H); }
  drawGoal(G.lv.ga, 0); drawGoal(G.lv.gb, 1);
  const lit = G.solving > 0;
  drawTwin(V[0], 0, lit || G.a === G.lv.ga && V[0].t >= 1);
  drawTwin(V[1], 1, lit || G.b === G.lv.gb && V[1].t >= 1);
  const cols = PCOL();
  for (let k = 0; k < PN; k++) {
    if (pl[k] <= 0) continue;
    cx.globalAlpha = Math.max(0, pl[k] / pml[k]);
    cx.fillStyle = cols[pc[k]];
    const s = ps[k] * TS;
    cx.fillRect(OX + px[k] * TS - s / 2, OY + py[k] * TS - s / 2, s, s);
  }
  cx.globalAlpha = 1;
}
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (G.mode !== 'paused') update(dt);
  draw();
  if (location.search.includes("debug")) window.__ll = { G, tryMove };
requestAnimationFrame(frame);
}

// ---------- boot ----------
updateMute();
refreshBests();
resize();
G.lv = generate(0, mulberry32(7)); placeTwins(); buildStatic();
requestAnimationFrame(frame);
