import * as L from './logic.js';
import { sfx, unlock, isMuted, setMuted } from './audio.js';

const $ = (id) => document.getElementById(id);
const cv = $('cv');
const g = cv.getContext('2d');
const stage = $('stage');
const BEST_KEY = 'thornward.best';

let best = 0;
try { best = parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0; } catch (e) { /* ignore */ }
$('bestT').textContent = best;

let st = L.createState(newSeed());
let mode = 'title'; // title | play | paused | over
let speed = 1;
let tool = 'thorn';
let cursor = { x: 0, y: 0, visible: false };
let selected = null; // {x,y} of selected tower
let shake = 0;
let cell = 40, dpr = 1, W = 0, H = 0;
let rotated = false; // portrait screens show the board turned 90°, path flowing top to bottom
let bgCanvas = null;
let lastT = 0;
let hoverFromPointer = false;

function newSeed() { return (Math.random() * 1e9) | 0; }

// ---------- effect pools (no per-frame allocation) ----------
const MAXP = 360;
const parts = [];
for (let i = 0; i < MAXP; i++) parts.push({ on: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 1, color: '#fff', g: 0 });
let pIdx = 0;
function particle(x, y, vx, vy, life, size, color, grav = 0) {
  const p = parts[pIdx]; pIdx = (pIdx + 1) % MAXP;
  p.on = true; p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.life = life; p.max = life; p.size = size; p.color = color; p.g = grav;
}
function burst(x, y, n, color, spd = 2, life = 0.5, size = 0.06, grav = 0) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = spd * (0.3 + Math.random() * 0.7);
    particle(x, y, Math.cos(a) * s, Math.sin(a) * s, life * (0.6 + Math.random() * 0.6), size * (0.6 + Math.random() * 0.8), color, grav);
  }
}
const MAXR = 40;
const rings = [];
for (let i = 0; i < MAXR; i++) rings.push({ on: false, x: 0, y: 0, r: 0, life: 0, max: 1, color: '#fff' });
let rIdx = 0;
function ring(x, y, r, life, color) {
  const q = rings[rIdx]; rIdx = (rIdx + 1) % MAXR;
  q.on = true; q.x = x; q.y = y; q.r = r; q.life = life; q.max = life; q.color = color;
}
const MAXT = 30;
const texts = [];
for (let i = 0; i < MAXT; i++) texts.push({ on: false, x: 0, y: 0, life: 0, s: '', color: '#fff' });
let tIdx = 0;
const plusStr = [];
for (let i = 0; i <= 120; i++) plusStr.push('+' + i);
const minusStr = [];
for (let i = 0; i <= 10; i++) minusStr.push('−' + i);
function floatText(x, y, s, color) {
  const q = texts[tIdx]; tIdx = (tIdx + 1) % MAXT;
  q.on = true; q.x = x; q.y = y; q.life = 0.9; q.s = s; q.color = color;
}
const pops = new Float32Array(L.COLS * L.ROWS); // squash-and-stretch timers per tile

// ---------- palette ----------
const C = {
  grassA: '#1f3a2a', grassB: '#234230', soil: '#6b4c35', soilEdge: '#4d3525', pebble: '#8a6a4e',
  vault: '#ffcf5a', thorn: '#5fcf86', thornDark: '#2d7a48', puff: '#b98ae6', puffDark: '#6d3f99', sun: '#ffcb47', sunCore: '#fff3c4',
  beetle: '#3fa3c9', ant: '#e0653f', snail: '#c9a06b', moth: '#d9d1ff', hp: '#7cff9a', hpBack: 'rgba(0,0,0,.5)',
  range: 'rgba(255,255,255,.12)', rangeEdge: 'rgba(255,255,255,.45)', bad: 'rgba(255,90,80,.35)',
};

// ---------- layout ----------
function resize() {
  const r = stage.getBoundingClientRect();
  rotated = r.height > r.width * 1.05;
  const cw = rotated ? L.ROWS : L.COLS, ch = rotated ? L.COLS : L.ROWS;
  cell = Math.max(16, Math.floor(Math.min(r.width / cw, r.height / ch)));
  W = cell * cw; H = cell * ch;
  dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  cv.style.width = W + 'px'; cv.style.height = H + 'px';
  for (const o of document.querySelectorAll('.overlay')) { o.style.width = W + 'px'; o.style.height = H + 'px'; o.style.inset = 'auto'; }
  drawBackground();
}

function drawBackground() {
  bgCanvas = document.createElement('canvas');
  bgCanvas.width = cv.width; bgCanvas.height = cv.height;
  const b = bgCanvas.getContext('2d');
  const k0 = dpr * cell;
  if (rotated) b.setTransform(0, k0, -k0, 0, k0 * L.ROWS, 0); else b.setTransform(k0, 0, 0, k0, 0, 0);
  const rnd = L.mulberry32(st.seed ^ 0x5bd1e995);
  for (let y = 0; y < L.ROWS; y++) for (let x = 0; x < L.COLS; x++) {
    b.fillStyle = (x + y) % 2 ? C.grassA : C.grassB;
    b.fillRect(x, y, 1, 1);
    if (!st.pathSet[y * L.COLS + x]) {
      // grass tufts
      b.strokeStyle = 'rgba(140,220,150,.18)'; b.lineWidth = 0.03;
      for (let k = 0; k < 3; k++) {
        const gx = x + 0.15 + rnd() * 0.7, gy = y + 0.2 + rnd() * 0.65;
        b.beginPath(); b.moveTo(gx, gy); b.lineTo(gx - 0.04, gy - 0.12); b.moveTo(gx, gy); b.lineTo(gx + 0.05, gy - 0.1); b.stroke();
      }
      if (rnd() < 0.12) { b.fillStyle = rnd() < 0.5 ? '#f6e27a' : '#f5a3c7'; b.beginPath(); b.arc(x + 0.2 + rnd() * 0.6, y + 0.2 + rnd() * 0.6, 0.05, 0, 7); b.fill(); }
    }
  }
  // path: thick rounded stroke through centres
  const p = st.path;
  const trace = () => { b.beginPath(); b.moveTo(-0.5, p[0].y + 0.5); for (const c of p) b.lineTo(c.x + 0.5, c.y + 0.5); b.lineTo(L.COLS + 0.5, p[p.length - 1].y + 0.5); };
  b.lineJoin = 'round'; b.lineCap = 'round';
  trace(); b.strokeStyle = C.soilEdge; b.lineWidth = 0.86; b.stroke();
  trace(); b.strokeStyle = C.soil; b.lineWidth = 0.72; b.stroke();
  b.fillStyle = C.pebble;
  for (const c of p) for (let k = 0; k < 2; k++) { b.beginPath(); b.arc(c.x + 0.25 + rnd() * 0.5, c.y + 0.25 + rnd() * 0.5, 0.025 + rnd() * 0.03, 0, 7); b.fill(); }
  // vault at the exit
  const e = p[p.length - 1];
  const grd = b.createRadialGradient(L.COLS - 0.05, e.y + 0.5, 0.05, L.COLS - 0.05, e.y + 0.5, 0.9);
  grd.addColorStop(0, 'rgba(255,207,90,.9)'); grd.addColorStop(1, 'rgba(255,207,90,0)');
  b.fillStyle = grd; b.fillRect(L.COLS - 1, e.y - 0.5, 1, 2);
  b.fillStyle = C.vault; b.beginPath(); b.arc(L.COLS - 0.12, e.y + 0.5, 0.28, 0, 7); b.fill();
  // entrance arrow
  const s = p[0];
  b.fillStyle = 'rgba(255,255,255,.35)';
  b.beginPath(); b.moveTo(0.1, s.y + 0.32); b.lineTo(0.32, s.y + 0.5); b.lineTo(0.1, s.y + 0.68); b.fill();
}

// ---------- HUD ----------
const hud = { wave: $('sWave'), lives: $('sLives'), gold: $('sGold'), score: $('sScore') };
const shown = { wave: -1, lives: -1, gold: -1, score: -1 };
const HUD_KEYS = ['wave', 'lives', 'gold', 'score'];
function updateHud() {
  for (const k of HUD_KEYS) {
    const v = st[k];
    if (shown[k] !== v) {
      if (shown[k] >= 0 && (k === 'lives' || k === 'wave')) { const el = hud[k].parentNode; el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
      shown[k] = v; hud[k].textContent = v;
    }
  }
  updateDock();
}

const toolBtns = document.querySelectorAll('.tool');
const hintEl = $('hint'), selBox = $('selBox'), bUp = $('bUp'), bSell = $('bSell'), bNext = $('bNext');
const HINTS = {
  thorn: 'Thorn: quick single shots at the lead bug.',
  puff: 'Puffcap: spore pulse that slows and nicks everything nearby.',
  sun: 'Sunburst: slow, heavy blasts that splash a crowd.',
};
let dockKey = '';
function updateDock() {
  const t = selected && st.towers[selected.y * L.COLS + selected.x];
  const key = `${tool}|${st.gold}|${t ? t.x + ',' + t.y + ',' + t.level : ''}|${st.inWave}|${Math.ceil(st.countdown)}|${mode}`;
  if (key === dockKey) return;
  dockKey = key;
  for (const b of toolBtns) {
    const ty = b.dataset.type;
    b.setAttribute('aria-checked', String(ty === tool && !t));
    b.classList.toggle('poor', st.gold < L.TOWERS[ty].cost);
  }
  if (t) {
    selBox.classList.remove('hidden');
    const uc = L.upgradeCost(t);
    const s = L.towerStat(t.type, t.level);
    hintEl.textContent = `${L.TOWERS[t.type].name} · level ${t.level} · range ${s.range.toFixed(1)}`;
    bUp.textContent = t.level >= 3 ? 'Max level' : `Upgrade ◆${uc}`;
    bUp.disabled = t.level >= 3 || st.gold < uc;
    bSell.textContent = `Sell +${L.sellValue(t)}`;
  } else {
    selBox.classList.add('hidden');
    hintEl.textContent = st.wave === 0 && st.towers.every((q) => !q) ? 'Tap a grass tile beside the path to plant a ' + L.TOWERS[tool].name + '.' : HINTS[tool];
  }
  bNext.disabled = st.inWave || mode !== 'play';
  bNext.innerHTML = st.inWave ? `Wave ${st.wave}…` : `${st.wave === 0 ? 'Start' : 'Next wave'} ${Math.ceil(st.countdown)}s <kbd>N</kbd>`;
}

const banner = $('banner');
let bannerT = 0;
function showBanner(text) { banner.textContent = text; banner.classList.add('show'); bannerT = 1.6; }

// ---------- actions ----------
function setTool(ty) { tool = ty; selected = null; sfx.click(); dockKey = ''; updateDock(); }
function act(x, y) {
  if (mode !== 'play') return;
  const t = st.towers[y * L.COLS + x];
  if (t) { selected = (selected && selected.x === x && selected.y === y) ? null : { x, y }; sfx.click(); dockKey = ''; return; }
  selected = null;
  if (!L.canBuild(st, x, y)) { sfx.deny(); shakeTile(x, y); dockKey = ''; return; }
  if (!L.build(st, tool, x, y)) { sfx.deny(); floatText(x + 0.5, y + 0.4, 'need ◆' + L.TOWERS[tool].cost, '#ff8a7a'); }
  handleEvents();
}
function shakeTile() { shake = Math.max(shake, 0.06); }
function doUpgrade() {
  if (!selected || mode !== 'play') return;
  if (!L.upgrade(st, selected.x, selected.y)) sfx.deny();
  handleEvents();
}
function doSell() {
  if (!selected || mode !== 'play') return;
  if (L.sell(st, selected.x, selected.y)) selected = null;
  handleEvents();
}
function nextWave() { if (mode === 'play') { L.startWave(st); handleEvents(); } }

function handleEvents() {
  for (let i = 0; i < st.eventCount; i++) {
    const e = st.events[i];
    switch (e.type) {
      case 'fire': sfx.fire(e.kind); break;
      case 'pulse': ring(e.x, e.y, e.a, 0.45, C.puff); burst(e.x, e.y, 6, C.puff, 1.4, 0.5, 0.05); pops[((e.y - 0.5) * L.COLS + (e.x - 0.5)) | 0] = 0.25; sfx.pulse(); break;
      case 'hit': burst(e.x, e.y, 2, '#fff', 1.5, 0.2, 0.04); sfx.hit(); break;
      case 'boom': ring(e.x, e.y, e.a, 0.35, C.sun); burst(e.x, e.y, 14, C.sun, 3, 0.45, 0.07); shake = Math.max(shake, 0.04); sfx.boom(); break;
      case 'kill': {
        const col = C[e.kind] || '#fff';
        const big = e.kind === 'moth';
        burst(e.x, e.y, big ? 40 : 12, col, big ? 4 : 2.5, big ? 0.9 : 0.5, big ? 0.1 : 0.07, 3);
        floatText(e.x, e.y - 0.2, plusStr[Math.min(120, e.a)], '#ffcf5a');
        if (big) shake = Math.max(shake, 0.18);
        sfx.kill(big);
        break;
      }
      case 'leak': shake = Math.max(shake, 0.22); burst(L.COLS - 0.2, e.y, 18, '#ff6b5b', 3, 0.6, 0.08); floatText(L.COLS - 0.6, e.y - 0.3, minusStr[Math.min(10, e.a)], '#ff6b5b'); sfx.leak(); if (navigator.vibrate) navigator.vibrate(40); break;
      case 'build': { const k = ((e.y - 0.5) * L.COLS + (e.x - 0.5)) | 0; pops[k] = 0.35; burst(e.x, e.y, 14, C[e.kind], 2.2, 0.5, 0.06); sfx.build(); break; }
      case 'upgrade': { const k = ((e.y - 0.5) * L.COLS + (e.x - 0.5)) | 0; pops[k] = 0.35; ring(e.x, e.y, 0.7, 0.4, '#fff'); burst(e.x, e.y, 18, '#ffcf5a', 2.5, 0.6, 0.06); sfx.upgrade(e.a); break; }
      case 'sell': burst(e.x, e.y, 10, '#ffcf5a', 2, 0.5, 0.05); floatText(e.x, e.y - 0.2, 'sold', '#ffcf5a'); sfx.sell(); break;
      case 'wave': showBanner(e.a % 5 === 0 ? `Wave ${e.a} — a great moth!` : `Wave ${e.a}`); sfx.wave(); break;
      case 'cleared': showBanner(`Wave cleared  +◆${e.a}`); sfx.cleared(); break;
      case 'over': gameOver(); break;
    }
  }
  st.eventCount = 0;
}

// ---------- game flow ----------
function start() {
  unlock();
  st = L.createState(newSeed());
  selected = null; speed = 1; shake = 0;
  $('bSpeed').textContent = '1×'; $('bSpeed').setAttribute('aria-pressed', 'false');
  for (const p of parts) p.on = false;
  for (const q of rings) q.on = false;
  for (const q of texts) q.on = false;
  pops.fill(0);
  cursor = { x: st.path[0].x + 1, y: Math.max(0, st.path[0].y - 1), visible: false };
  drawBackground();
  hide('oTitle'); hide('oOver'); hide('oPause');
  mode = 'play';
  dockKey = ''; for (const k in shown) shown[k] = -1;
  updateHud();
  cv.focus();
}
function gameOver() {
  mode = 'over';
  sfx.over();
  const isBest = st.score > best;
  if (isBest) { best = st.score; try { localStorage.setItem(BEST_KEY, String(best)); } catch (e) { /* ignore */ } }
  $('bestT').textContent = best;
  $('overText').textContent = `You held out until wave ${st.wave} and squashed ${st.kills} bugs for ${st.score} points. Best: ${best}.`;
  $('newBest').classList.toggle('hidden', !isBest);
  setTimeout(() => { show('oOver'); $('bAgain').focus(); }, 700);
}
function pause(on) {
  if (on && mode === 'play') { mode = 'paused'; show('oPause'); $('bResume').focus(); }
  else if (!on && mode === 'paused') { mode = 'play'; hide('oPause'); lastT = performance.now(); cv.focus(); }
  dockKey = '';
}
function show(id) { $(id).classList.remove('hidden'); }
function hide(id) { $(id).classList.add('hidden'); }

// ---------- input ----------
function cellAt(ev) {
  const r = cv.getBoundingClientRect();
  let x, y;
  if (rotated) {
    x = Math.floor((ev.clientY - r.top) / (r.height / L.COLS));
    y = L.ROWS - 1 - Math.floor((ev.clientX - r.left) / (r.width / L.ROWS));
  } else {
    x = Math.floor((ev.clientX - r.left) / (r.width / L.COLS));
    y = Math.floor((ev.clientY - r.top) / (r.height / L.ROWS));
  }
  return { x: Math.max(0, Math.min(L.COLS - 1, x)), y: Math.max(0, Math.min(L.ROWS - 1, y)) };
}
cv.addEventListener('pointerdown', (ev) => {
  unlock();
  if (mode !== 'play') return;
  const c = cellAt(ev);
  cursor.x = c.x; cursor.y = c.y; cursor.visible = ev.pointerType === 'mouse';
  hoverFromPointer = true;
  act(c.x, c.y);
  ev.preventDefault();
});
cv.addEventListener('pointermove', (ev) => {
  if (ev.pointerType !== 'mouse') return;
  const c = cellAt(ev); cursor.x = c.x; cursor.y = c.y; cursor.visible = true; hoverFromPointer = true;
});
cv.addEventListener('pointerleave', () => { if (hoverFromPointer) cursor.visible = false; });

for (const b of toolBtns) b.addEventListener('click', () => { unlock(); setTool(b.dataset.type); });
bUp.addEventListener('click', doUpgrade);
bSell.addEventListener('click', doSell);
bNext.addEventListener('click', () => { unlock(); nextWave(); });
$('bPlay').addEventListener('click', start);
$('bAgain').addEventListener('click', start);
$('bResume').addEventListener('click', () => pause(false));
$('bRestart2').addEventListener('click', start);
$('bPause').addEventListener('click', () => { if (mode === 'play') pause(true); else if (mode === 'paused') pause(false); });
$('bSpeed').addEventListener('click', toggleSpeed);
const bMute = $('bMute');
function syncMute() { bMute.textContent = isMuted() ? '✕' : '♪'; bMute.setAttribute('aria-pressed', String(isMuted())); bMute.setAttribute('aria-label', isMuted() ? 'Unmute sound (M)' : 'Mute sound (M)'); }
bMute.addEventListener('click', () => { unlock(); setMuted(!isMuted()); syncMute(); });
syncMute();
function toggleSpeed() { speed = speed === 1 ? 2 : 1; $('bSpeed').textContent = speed + '×'; $('bSpeed').setAttribute('aria-pressed', String(speed === 2)); sfx.click(); }

window.addEventListener('keydown', (ev) => {
  const k = ev.key.toLowerCase();
  if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
  if (k === 'm') { unlock(); setMuted(!isMuted()); syncMute(); return; }
  if (mode === 'title') { if (k === 'enter' || k === ' ') { if (document.activeElement && document.activeElement.tagName === 'BUTTON') return; start(); ev.preventDefault(); } return; }
  if (k === 'r') { start(); return; }
  if (k === 'p' || k === 'escape') { pause(mode === 'play'); ev.preventDefault(); return; }
  if (mode !== 'play') return;
  const moves = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };
  if (moves[k]) {
    // on a turned board, screen right is logical up, screen down is logical right
    const dx = rotated ? moves[k][1] : moves[k][0], dy = rotated ? -moves[k][0] : moves[k][1];
    cursor.x = Math.max(0, Math.min(L.COLS - 1, cursor.x + dx));
    cursor.y = Math.max(0, Math.min(L.ROWS - 1, cursor.y + dy));
    cursor.visible = true; hoverFromPointer = false;
    ev.preventDefault(); return;
  }
  if (k === '1' || k === '2' || k === '3') {
    setTool(L.TOWER_KINDS[+k - 1]);
    if (cursor.visible && L.canBuild(st, cursor.x, cursor.y)) act(cursor.x, cursor.y);
    return;
  }
  if (k === 'enter' || (k === ' ' && document.activeElement === cv)) { cursor.visible = true; act(cursor.x, cursor.y); ev.preventDefault(); return; }
  if (k === 'u') { if (!selected) trySelectCursor(); doUpgrade(); return; }
  if (k === 's' || k === 'backspace' || k === 'delete') { if (!selected) trySelectCursor(); doSell(); return; }
  if (k === 'n') { nextWave(); return; }
  if (k === 'f') { toggleSpeed(); }
});
function trySelectCursor() { if (st.towers[cursor.y * L.COLS + cursor.x]) selected = { x: cursor.x, y: cursor.y }; }

document.addEventListener('visibilitychange', () => { if (document.hidden) pause(true); });
window.addEventListener('blur', () => pause(true));
window.addEventListener('resize', resize);

// ---------- rendering ----------
const tmp = { x: 0, y: 0 };
function drawTower(t, time) {
  const cx = t.x + 0.5, cy = t.y + 0.5;
  const k = t.y * L.COLS + t.x;
  const p = pops[k];
  const sq = p > 0 ? Math.sin((p / 0.35) * Math.PI) * 0.25 : 0;
  g.save();
  g.translate(cx, cy + 0.32);
  g.scale(1 + sq, 1 - sq);
  g.translate(0, -0.32);
  // shadow
  g.fillStyle = 'rgba(0,0,0,.25)';
  g.beginPath(); g.ellipse(0, 0.3, 0.32, 0.1, 0, 0, 7); g.fill();
  const lv = t.level;
  if (t.type === 'thorn') {
    g.fillStyle = C.thornDark;
    g.beginPath(); g.arc(0, 0.05, 0.3, 0, 7); g.fill();
    g.rotate(t.aim);
    g.fillStyle = C.thorn;
    g.beginPath();
    const n = 6 + lv * 2;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, r = i === 0 ? 0.42 + (t.flash > 0 ? 0.08 : 0) : (i % 2 ? 0.16 : 0.3);
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    g.closePath(); g.fill();
    g.fillStyle = '#d8ffe2'; g.beginPath(); g.arc(0.06, 0, 0.06, 0, 7); g.fill();
  } else if (t.type === 'puff') {
    const breathe = Math.sin(time * 3 + k) * 0.02 + (t.flash > 0 ? 0.06 : 0);
    g.fillStyle = '#efe6d6'; g.fillRect(-0.08, -0.02, 0.16, 0.3);
    g.fillStyle = C.puffDark;
    g.beginPath(); g.ellipse(0, -0.02, 0.36 + breathe, 0.24 + breathe, 0, Math.PI, 0); g.fill();
    g.fillStyle = C.puff;
    g.beginPath(); g.ellipse(0, -0.05, 0.32 + breathe, 0.22 + breathe, 0, Math.PI, 0); g.fill();
    g.fillStyle = 'rgba(255,255,255,.8)';
    for (let i = 0; i < lv + 1; i++) { g.beginPath(); g.arc(-0.18 + i * 0.12, -0.14 - (i % 2) * 0.06, 0.035, 0, 7); g.fill(); }
  } else {
    g.rotate(time * 0.6 + k);
    g.fillStyle = C.sun;
    const n = 6 + lv * 2;
    for (let i = 0; i < n; i++) { g.rotate((Math.PI * 2) / n); g.beginPath(); g.ellipse(0.22, 0, 0.13, 0.065, 0, 0, 7); g.fill(); }
    g.fillStyle = t.flash > 0 ? '#ffffff' : C.sunCore;
    g.beginPath(); g.arc(0, 0, 0.14, 0, 7); g.fill();
  }
  g.restore();
  // level pips
  g.fillStyle = '#ffcf5a';
  for (let i = 1; i < lv; i++) { g.beginPath(); g.arc(cx - 0.32 + i * 0.12, cy + 0.38, 0.045, 0, 7); g.fill(); }
}

function drawEnemy(e, time) {
  const ang = Math.atan2(e.y - tmp.y, e.x - tmp.x); // heading set by caller via tmp
  g.save();
  g.translate(e.x, e.y);
  g.rotate(ang);
  const r = e.r;
  const wob = Math.sin(time * 14 + e.id) * 0.04;
  const hit = e.hitT > 0;
  const slowed = e.slowT > 0;
  if (e.kind === 'beetle') {
    g.fillStyle = hit ? '#fff' : C.beetle;
    g.beginPath(); g.ellipse(0, 0, r, r * 0.82, 0, 0, 7); g.fill();
    g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 0.025;
    g.beginPath(); g.moveTo(r * 0.2, 0); g.lineTo(-r, 0); g.stroke();
    g.fillStyle = '#16303a'; g.beginPath(); g.arc(r * 0.85, 0, r * 0.38, 0, 7); g.fill();
    g.strokeStyle = '#16303a';
    for (let s = -1; s <= 1; s += 2) for (let i = -1; i <= 1; i++) { g.beginPath(); g.moveTo(i * r * 0.4, s * r * 0.7); g.lineTo(i * r * 0.4 + wob * s, s * r * 1.15); g.stroke(); }
  } else if (e.kind === 'ant') {
    g.fillStyle = hit ? '#fff' : C.ant;
    for (let i = 0; i < 3; i++) { g.beginPath(); g.arc((1 - i) * r * 0.95, (i === 1 ? wob : 0), r * (i === 2 ? 0.75 : 0.55), 0, 7); g.fill(); }
  } else if (e.kind === 'snail') {
    g.fillStyle = '#d9c7a1'; g.beginPath(); g.ellipse(r * 0.2, r * 0.35, r * 1.1, r * 0.35, 0, 0, 7); g.fill();
    g.fillStyle = hit ? '#fff' : C.snail; g.beginPath(); g.arc(-r * 0.1, 0, r * 0.85, 0, 7); g.fill();
    g.strokeStyle = '#7a5a33'; g.lineWidth = 0.035;
    g.beginPath(); for (let a = 0; a < 12; a += 0.4) { const rr = (a / 12) * r * 0.7; g.lineTo(-r * 0.1 + Math.cos(a) * rr, Math.sin(a) * rr); } g.stroke();
  } else {
    const flap = Math.sin(time * 9 + e.id) * 0.5 + 0.6;
    g.fillStyle = hit ? '#fff' : C.moth;
    for (let s = -1; s <= 1; s += 2) { g.beginPath(); g.ellipse(-r * 0.1, s * r * 0.55 * flap, r * 0.75, r * 0.5 * flap + 0.05, s * 0.4, 0, 7); g.fill(); }
    g.fillStyle = '#6b5fa8'; g.beginPath(); g.ellipse(0, 0, r * 0.6, r * 0.25, 0, 0, 7); g.fill();
    g.fillStyle = '#ffcf5a'; for (let s = -1; s <= 1; s += 2) { g.beginPath(); g.arc(-r * 0.15, s * r * 0.55 * flap, r * 0.12, 0, 7); g.fill(); }
  }
  if (slowed) { g.fillStyle = 'rgba(185,138,230,.35)'; g.beginPath(); g.arc(0, 0, r * 1.25, 0, 7); g.fill(); }
  g.restore();
  if (e.hp < e.maxHp) {
    const w = Math.max(0.36, r * 2);
    g.fillStyle = C.hpBack; g.fillRect(e.x - w / 2, e.y - r - 0.16, w, 0.07);
    g.fillStyle = e.hp / e.maxHp > 0.35 ? C.hp : '#ff6b5b';
    g.fillRect(e.x - w / 2, e.y - r - 0.16, (w * Math.max(0, e.hp)) / e.maxHp, 0.07);
  }
}

let shx = 0, shy = 0;
function render(time, dt) {
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.drawImage(bgCanvas, 0, 0);
  const s = shake > 0 ? shake * cell * dpr : 0;
  const k = dpr * cell;
  shx = s ? (Math.random() - 0.5) * s : 0; shy = s ? (Math.random() - 0.5) * s : 0;
  if (rotated) g.setTransform(0, k, -k, 0, k * L.ROWS + shx, shy); else g.setTransform(k, 0, 0, k, shx, shy);

  // range preview for selection / cursor
  const selT = selected && st.towers[selected.y * L.COLS + selected.x];
  if (selT) {
    drawRange(selT.x, selT.y, L.towerStat(selT.type, selT.level).range, true);
  } else if (cursor.visible && mode === 'play') {
    const ok = L.canBuild(st, cursor.x, cursor.y);
    const ct = st.towers[cursor.y * L.COLS + cursor.x];
    if (ct) drawRange(ct.x, ct.y, L.towerStat(ct.type, ct.level).range, true);
    else if (ok) drawRange(cursor.x, cursor.y, L.TOWERS[tool].range, st.gold >= L.TOWERS[tool].cost);
  }

  for (const t of st.towers) if (t) drawTower(t, time);

  for (const e of st.enemies) {
    if (!e.alive) continue;
    L.pointAt(st.path, e.dist - 0.05, tmp);
    drawEnemy(e, time);
  }

  // projectiles
  for (const sh of st.shots) {
    if (!sh.alive) continue;
    if (sh.type === 'sun') {
      g.fillStyle = C.sun; g.beginPath(); g.arc(sh.x, sh.y, 0.11, 0, 7); g.fill();
      g.fillStyle = C.sunCore; g.beginPath(); g.arc(sh.x, sh.y, 0.05, 0, 7); g.fill();
    } else {
      const a = Math.atan2(sh.ty - sh.y, sh.tx - sh.x);
      g.strokeStyle = C.thorn; g.lineWidth = 0.06; g.lineCap = 'round';
      g.beginPath(); g.moveTo(sh.x - Math.cos(a) * 0.16, sh.y - Math.sin(a) * 0.16); g.lineTo(sh.x, sh.y); g.stroke();
    }
  }

  // rings
  for (const q of rings) {
    if (!q.on) continue;
    q.life -= dt;
    if (q.life <= 0) { q.on = false; continue; }
    const k = 1 - q.life / q.max;
    g.globalAlpha = 1 - k;
    g.strokeStyle = q.color; g.lineWidth = 0.08 * (1 - k) + 0.02;
    g.beginPath(); g.arc(q.x, q.y, q.r * (0.3 + 0.7 * k), 0, 7); g.stroke();
  }
  // particles
  for (const p of parts) {
    if (!p.on) continue;
    p.life -= dt;
    if (p.life <= 0) { p.on = false; continue; }
    p.vy += p.g * dt; p.vx *= 0.96; p.vy *= 0.96;
    p.x += p.vx * dt; p.y += p.vy * dt;
    g.globalAlpha = p.life / p.max;
    g.fillStyle = p.color;
    g.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
  }
  g.globalAlpha = 1;
  // floating text
  const kk = dpr * cell;
  g.setTransform(kk, 0, 0, kk, shx, shy);
  g.font = '700 0.32px system-ui, sans-serif';
  g.textAlign = 'center';
  for (const q of texts) {
    if (!q.on) continue;
    q.life -= dt;
    if (q.life <= 0) { q.on = false; continue; }
    q.y -= dt * 0.7;
    g.globalAlpha = Math.min(1, q.life * 2);
    const tx = rotated ? L.ROWS - q.y : q.x, ty = rotated ? q.x : q.y;
    g.fillStyle = 'rgba(0,0,0,.5)'; g.fillText(q.s, tx + 0.02, ty + 0.02);
    g.fillStyle = q.color; g.fillText(q.s, tx, ty);
  }
  g.globalAlpha = 1;
  if (rotated) g.setTransform(0, kk, -kk, 0, kk * L.ROWS + shx, shy);

  // cursor
  if (cursor.visible && mode === 'play') {
    const ok = L.canBuild(st, cursor.x, cursor.y) || st.towers[cursor.y * L.COLS + cursor.x];
    g.strokeStyle = ok ? 'rgba(255,255,255,.85)' : 'rgba(255,110,100,.85)';
    g.lineWidth = 0.05;
    const pulse = Math.sin(time * 6) * 0.03;
    g.strokeRect(cursor.x + 0.06 - pulse, cursor.y + 0.06 - pulse, 0.88 + pulse * 2, 0.88 + pulse * 2);
  }
  // countdown ring at the entrance
  if (!st.inWave && mode === 'play') {
    const p0 = st.path[0];
    const k = st.countdown / L.WAVE_GAP;
    g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 0.06;
    g.beginPath(); g.arc(0.5, p0.y + 0.5, 0.32, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); g.stroke();
  }
  // low-health vignette
  if (st.lives <= 5 && mode === 'play') {
    g.globalAlpha = 0.25 + Math.sin(time * 5) * 0.1;
    g.strokeStyle = '#ff3b30'; g.lineWidth = 0.25;
    g.strokeRect(0, 0, L.COLS, L.ROWS);
    g.globalAlpha = 1;
  }
}

function drawRange(x, y, r, ok) {
  g.fillStyle = ok ? C.range : C.bad;
  g.strokeStyle = C.rangeEdge; g.lineWidth = 0.03;
  g.beginPath(); g.arc(x + 0.5, y + 0.5, r, 0, 7); g.fill(); g.stroke();
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - lastT) / 1000 || 0);
  lastT = now;
  const time = now / 1000;
  if (mode === 'play') {
    for (let i = 0; i < speed; i++) { L.step(st, dt); handleEvents(); if (mode !== 'play') break; }
  }
  const fx = mode === 'paused' ? 0 : dt;
  if (shake > 0) shake = Math.max(0, shake - dt * 0.8);
  for (let i = 0; i < pops.length; i++) if (pops[i] > 0) pops[i] -= fx;
  if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) banner.classList.remove('show'); }
  render(time, fx);
  updateHud();
}

resize();
updateHud();
requestAnimationFrame((t) => { lastT = t; frame(t); });
$('bPlay').focus();
