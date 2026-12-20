import {
  W, H, GROUND, KITE_R, ORB_R, SAFE_TIP, createState, resetRound, step, aiTurn, aiStats,
  makeAiMem, applySoloResult, matchWinner,
} from './game.js';
import { sfx, unlock, isMuted, setMuted } from './audio.js';

const $ = (id) => document.getElementById(id);
const cv = $('c');
const ctx = cv.getContext('2d');
const BEST_KEY = 'kite-clash:best';
const DT = 1 / 120;
const TAIL = 18;

let best = 0;
try { best = +localStorage.getItem(BEST_KEY) || 0; } catch { /* storage blocked */ }

// ---------- view ----------
let vw = 0, vh = 0, dpr = 1, scale = 1, ox = 0, oy = 0, km = 1;
function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  vw = window.innerWidth; vh = window.innerHeight;
  cv.width = Math.round(vw * dpr); cv.height = Math.round(vh * dpr);
  scale = Math.min(vw / W, (vh - 8) / H);
  ox = (vw - W * scale) / 2;
  oy = Math.max(0, vh - H * scale - 4);
  km = Math.max(1, Math.min(1.8, 0.55 / scale)); // enlarge sprites on small screens
  buildBackdrop();
}
const darkMq = window.matchMedia('(prefers-color-scheme: dark)');
let pal;
function setPalette() {
  pal = darkMq.matches ? {
    sky0: '#1b1433', sky1: '#5a2f5e', sky2: '#e27a52', sun: '#ffcf8a', hill0: '#2c2042', hill1: '#1c1530',
    string: 'rgba(255,240,220,0.75)', star: 'rgba(255,255,255,0.7)', hint: 'rgba(255,255,255,0.18)',
  } : {
    sky0: '#7fc4e8', sky1: '#bfe3f0', sky2: '#fde3b8', sun: '#fff3c4', hill0: '#86b88a', hill1: '#5c9a6d',
    string: 'rgba(40,30,50,0.6)', star: 'rgba(255,255,255,0)', hint: 'rgba(30,40,60,0.12)',
  };
  buildBackdrop();
}
const KC = [
  { body: '#ff7a59', dark: '#b8402a', tail: '#ffc56b' },
  { body: '#3ad1bd', dark: '#1a8576', tail: '#c9a7ff' },
];

// pre-rendered sky + hills
const bg = document.createElement('canvas');
const bgx = bg.getContext('2d');
function buildBackdrop() {
  if (!pal || !vw) return;
  bg.width = cv.width; bg.height = cv.height;
  bgx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const g = bgx.createLinearGradient(0, 0, 0, vh);
  g.addColorStop(0, pal.sky0); g.addColorStop(0.6, pal.sky1); g.addColorStop(1, pal.sky2);
  bgx.fillStyle = g; bgx.fillRect(0, 0, vw, vh);
  const sx = vw * 0.72, sy = oy + (GROUND - 90) * scale;
  const sg = bgx.createRadialGradient(sx, sy, 0, sx, sy, 160 * scale);
  sg.addColorStop(0, pal.sun); sg.addColorStop(0.3, pal.sun + 'aa'); sg.addColorStop(1, pal.sun + '00');
  bgx.fillStyle = sg; bgx.beginPath(); bgx.arc(sx, sy, 160 * scale, 0, Math.PI * 2); bgx.fill();
  bgx.fillStyle = pal.star;
  for (let i = 0; i < 60; i++) {
    const x = ((i * 9301 + 49297) % 233280) / 233280 * vw;
    const y = ((i * 4271 + 1173) % 9973) / 9973 * vh * 0.5;
    bgx.fillRect(x, y, 1.5, 1.5);
  }
  const gy = oy + GROUND * scale;
  hill(bgx, gy, 60 * scale, 0.004 / scale, pal.hill0, 1.3);
  hill(bgx, gy, 28 * scale, 0.009 / scale, pal.hill1, 4.1);
  bgx.fillStyle = pal.hill1; bgx.fillRect(0, gy, vw, vh - gy);
}
function hill(c, gy, amp, freq, col, ph) {
  c.fillStyle = col; c.beginPath(); c.moveTo(0, vh);
  for (let x = 0; x <= vw + 10; x += 10) c.lineTo(x, gy - amp * (0.6 + 0.4 * Math.sin(x * freq + ph)) - amp * 0.3 * Math.sin(x * freq * 2.7));
  c.lineTo(vw, vh); c.closePath(); c.fill();
}

// ---------- state ----------
const s = createState(Date.now() & 0xffff);
const mem = makeAiMem();
let mode = 'solo';            // 'solo' | 'duo'
let phase = 'title';          // title | countdown | play | roundEnd | over
let paused = false;
let cd = 0, cdLast = 0, endTimer = 0, timeScale = 1, shake = 0;
const run = { score: 0, lives: 3, level: 0 };
const wins = [0, 0];
const tails = [new Float32Array(TAIL * 2), new Float32Array(TAIL * 2)];
let tailHead = 0, tailAcc = 0;

// particles (pooled)
const PMAX = 260;
const px = new Float32Array(PMAX), py = new Float32Array(PMAX), pvx = new Float32Array(PMAX), pvy = new Float32Array(PMAX);
const plife = new Float32Array(PMAX), pmax = new Float32Array(PMAX), prot = new Float32Array(PMAX), pcol = new Uint8Array(PMAX);
const PCOLS = ['#ff7a59', '#3ad1bd', '#ffe08a', '#ffffff', '#c9a7ff'];
let pNext = 0;
let aiSkill = 0.5;
function burst(x, y, n, col, spd, life) {
  for (let i = 0; i < n; i++) {
    const j = pNext; pNext = (pNext + 1) % PMAX;
    const a = Math.random() * Math.PI * 2, v = spd * (0.3 + Math.random() * 0.7);
    px[j] = x; py[j] = y; pvx[j] = Math.cos(a) * v; pvy[j] = Math.sin(a) * v - spd * 0.2;
    plife[j] = pmax[j] = life * (0.6 + Math.random() * 0.4); prot[j] = Math.random() * 6; pcol[j] = col;
  }
}

// ---------- input ----------
const keys = new Set();
const pointers = new Map();
let touchMode = false;
addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', ' '].includes(k) && phase !== 'title') e.preventDefault();
  if (k === 'm') { toggleMute(); return; }
  if ((k === 'p' || k === 'escape') && inGame()) { setPaused(!paused); return; }
  if (k === 'r' && (inGame() || phase === 'over')) { sfx.click(); newGame(mode); return; }
  if (k === 'enter' && phase === 'over') { newGame(mode); return; }
  keys.add(k); touchMode = false;
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => { keys.clear(); pointers.clear(); });
cv.addEventListener('pointerdown', (e) => {
  unlock(); touchMode = e.pointerType !== 'mouse' || touchMode;
  pointers.set(e.pointerId, e.clientX); cv.setPointerCapture?.(e.pointerId);
});
cv.addEventListener('pointermove', (e) => { if (pointers.has(e.pointerId)) pointers.set(e.pointerId, e.clientX); });
const lift = (e) => pointers.delete(e.pointerId);
cv.addEventListener('pointerup', lift); cv.addEventListener('pointercancel', lift);

function readTurn(i) {
  let t = 0;
  if (mode === 'solo') {
    if (keys.has('arrowleft') || keys.has('a')) t -= 1;
    if (keys.has('arrowright') || keys.has('d')) t += 1;
    for (const x of pointers.values()) t += x < vw / 2 ? -1 : 1;
  } else if (i === 0) {
    if (keys.has('a')) t -= 1;
    if (keys.has('d')) t += 1;
    for (const x of pointers.values()) { if (x < vw / 4) t -= 1; else if (x < vw / 2) t += 1; }
  } else {
    if (keys.has('arrowleft')) t -= 1;
    if (keys.has('arrowright')) t += 1;
    for (const x of pointers.values()) { if (x >= vw * 0.75) t += 1; else if (x >= vw / 2) t -= 1; }
  }
  return t > 0 ? 1 : t < 0 ? -1 : 0;
}

// ---------- UI ----------
const ui = {
  hud: $('hud'), v0: $('v0'), v1: $('v1'), n0: $('n0'), n1: $('n1'), mid: $('mid'), banner: $('banner'),
  title: $('title'), pause: $('pause'), over: $('over'), pauseBtn: $('pauseBtn'), muteBtn: $('muteBtn'),
};
let bannerTimer = 0;
function banner(html, secs = 1.1) {
  ui.banner.innerHTML = html; ui.banner.classList.add('show'); bannerTimer = secs;
}
function inGame() { return phase === 'countdown' || phase === 'play' || phase === 'roundEnd'; }
function show(el, on) { el.hidden = !on; }
function updateBest() { $('bestLine').textContent = best > 0 ? `Best solo ladder: ${best} cut${best === 1 ? '' : 's'}` : ''; }
function updateHud() {
  if (mode === 'solo') {
    ui.n0.textContent = 'Cuts'; ui.n1.textContent = 'Rival';
    ui.v0.innerHTML = `${run.score} <span class="hearts" aria-label="${run.lives} lives">${'♥'.repeat(Math.max(0, run.lives))}${'♡'.repeat(Math.max(0, 3 - run.lives))}</span>`;
    ui.v1.textContent = `Lv ${run.level + 1}`;
    ui.mid.textContent = '';
  } else {
    ui.n0.textContent = 'Coral'; ui.n1.textContent = 'Teal';
    ui.v0.textContent = wins[0]; ui.v1.textContent = wins[1];
    ui.mid.textContent = 'First to 3';
  }
}
function toggleMute() {
  setMuted(!isMuted()); syncMute(); unlock(); sfx.click();
}
function syncMute() {
  ui.muteBtn.classList.toggle('muted', isMuted());
  ui.muteBtn.setAttribute('aria-label', isMuted() ? 'Unmute sound' : 'Mute sound');
}
function setPaused(p) {
  if (!inGame()) return;
  paused = p; show(ui.pause, p); keys.clear();
  if (p) $('resumeBtn').focus();
}

ui.muteBtn.addEventListener('click', toggleMute);
ui.pauseBtn.addEventListener('click', () => setPaused(true));
$('soloBtn').addEventListener('click', () => newGame('solo'));
$('duoBtn').addEventListener('click', () => newGame('duo'));
$('resumeBtn').addEventListener('click', () => setPaused(false));
$('restartBtn').addEventListener('click', () => newGame(mode));
$('againBtn').addEventListener('click', () => newGame(mode));
$('menuBtn').addEventListener('click', toMenu);
$('menuBtn2').addEventListener('click', toMenu);
document.addEventListener('visibilitychange', () => { if (document.hidden && inGame()) setPaused(true); });

function toMenu() {
  sfx.click(); paused = false; phase = 'title';
  show(ui.pause, false); show(ui.over, false); show(ui.hud, false); show(ui.pauseBtn, false); show(ui.title, true);
  updateBest(); resetRound(s); $('soloBtn').focus();
}

function newGame(m) {
  unlock(); sfx.click();
  mode = m; paused = false;
  run.score = 0; run.lives = 3; run.level = 0; wins[0] = wins[1] = 0;
  show(ui.title, false); show(ui.pause, false); show(ui.over, false); show(ui.hud, true); show(ui.pauseBtn, true);
  cv.focus?.();
  startRound();
}

function startRound() {
  resetRound(s, (Math.random() * 1e9) | 0);
  const k0 = s.kites[0], k1 = s.kites[1];
  k0.speed = 175; k0.turnRate = 3.0;
  if (mode === 'solo') {
    const st = aiStats(run.level);
    k1.speed = st.speed; k1.turnRate = st.turn; aiSkill = st.skill;
  } else { k1.speed = 175; k1.turnRate = 3.0; }
  mem.wait = 0;
  for (let i = 0; i < 2; i++) {
    const t = tails[i];
    for (let j = 0; j < TAIL; j++) { t[j * 2] = s.kites[i].x; t[j * 2 + 1] = s.kites[i].y + j * 3; }
  }
  phase = 'countdown'; cd = 2.4; cdLast = 4; timeScale = 1;
  updateHud();
}

function finishRound() {
  const w = s.winner;
  const cutWin = s.reason === 'cut';
  if (mode === 'solo') {
    applySoloResult(run, w);
    if (w === 0) { banner(`Cut! <small>${cutWin ? 'rival string snapped' : 'rival hit the ground'}</small>`, 1.4); sfx.win(); }
    else if (w === 1) { banner(`${cutWin ? 'Snipped' : 'Grounded'} <small>${run.lives} ${run.lives === 1 ? 'life' : 'lives'} left</small>`, 1.4); sfx.lose(); }
    else banner('Double crash <small>no score</small>', 1.4);
    if (run.score > best) { best = run.score; try { localStorage.setItem(BEST_KEY, String(best)); } catch { /* ignore */ } }
  } else {
    if (w === 0 || w === 1) { wins[w]++; sfx.win(); }
    const name = w === 0 ? 'Coral' : w === 1 ? 'Teal' : '';
    banner(w === 2 ? 'Double crash' : `${name} takes it <small>${cutWin ? 'clean cut' : 'rival grounded'}</small>`, 1.4);
  }
  updateHud();
  phase = 'roundEnd'; endTimer = 1.9;
}

function afterRound() {
  if (mode === 'solo' && run.lives <= 0) return gameOver();
  if (mode === 'duo' && matchWinner(wins) >= 0) return gameOver();
  startRound();
}

function gameOver() {
  phase = 'over'; show(ui.pauseBtn, false);
  if (mode === 'solo') {
    $('overTitle').textContent = 'Out of string';
    $('overScore').textContent = run.score;
    $('overNote').textContent = run.score >= best && run.score > 0 ? 'New best ladder!' : `Best: ${best}`;
  } else {
    const mw = matchWinner(wins);
    $('overTitle').textContent = mw === 0 ? 'Coral wins!' : 'Teal wins!';
    $('overScore').textContent = `${wins[0]} – ${wins[1]}`;
    $('overNote').textContent = 'Rematch? Press Enter or tap Play again.';
  }
  show(ui.over, true); $('againBtn').focus();
}

// ---------- simulation ----------
function sim(dt) {
  const t0 = readTurn(0);
  const t1 = mode === 'solo' ? aiTurn(s, 1, aiSkill, mem, dt) : readTurn(1);
  step(s, t0, t1, dt);
  const ev = s.ev;
  if (ev.cut >= 0) {
    shake = 16; timeScale = 0.25;
    burst(s.hit.x, s.hit.y, 40, 3, 260, 0.9); burst(s.hit.x, s.hit.y, 20, ev.cut === 0 ? 0 : 1, 180, 1.2);
    sfx.cut();
  }
  if (ev.clash) { shake = 8; burst((s.kites[0].x + s.kites[1].x) / 2, (s.kites[0].y + s.kites[1].y) / 2, 24, 2, 220, 0.5); sfx.clash(); }
  if (ev.crash >= 0) {
    shake = 12;
    for (let i = 0; i < 2; i++) if (s.kites[i].fallen) burst(s.kites[i].x, GROUND - 6, 30, i, 200, 0.8);
    sfx.crash();
  }
  if (ev.orb >= 0) { burst(s.kites[ev.orb].x, s.kites[ev.orb].y, 26, 2, 200, 0.7); sfx.orb(); }
  if (ev.bounce >= 0) { sfx.bounce(); shake = Math.max(shake, 2); }
  if (s.over && phase === 'play') finishRound();
}

function updateTails(dt) {
  tailAcc += dt;
  if (tailAcc < 1 / 60) return;
  tailAcc = 0;
  tailHead = (tailHead + TAIL - 1) % TAIL;
  for (let i = 0; i < 2; i++) {
    const k = s.kites[i];
    const bx = k.x - Math.cos(k.a) * 15, by = k.y - Math.sin(k.a) * 15;
    tails[i][tailHead * 2] = bx; tails[i][tailHead * 2 + 1] = by;
  }
}

function updateParticles(dt) {
  for (let j = 0; j < PMAX; j++) {
    if (plife[j] <= 0) continue;
    plife[j] -= dt;
    pvy[j] += 160 * dt; pvx[j] *= 1 - 1.5 * dt; pvy[j] *= 1 - 1.5 * dt;
    px[j] += pvx[j] * dt; py[j] += pvy[j] * dt; prot[j] += dt * 8;
  }
}

// ---------- render ----------
function drawString(k, i) {
  const dx = k.x - k.ax, dy = k.y - k.ay;
  const d = Math.hypot(dx, dy) || 1;
  const slack = Math.max(0, k.len - d);
  const sag = Math.min(14, slack * 0.08);
  ctx.strokeStyle = pal.string; ctx.lineWidth = 1.4 * km;
  ctx.beginPath(); ctx.moveTo(k.ax, k.ay);
  if (!k.alive) {
    // cut: dangling remainder
    const hx = k.ax + dx * 0.35, hy = k.ay + dy * 0.35 + 30;
    ctx.quadraticCurveTo(k.ax + dx * 0.2, k.ay + dy * 0.2 + 10, hx, hy);
    ctx.stroke();
    return;
  }
  ctx.quadraticCurveTo((k.ax + k.x) / 2, (k.ay + k.y) / 2 + sag, k.x, k.y);
  ctx.stroke();
  // tension glow near kite when taut
  if (slack < 2) {
    ctx.strokeStyle = KC[i].tail; ctx.globalAlpha = 0.5; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(k.x - dx / d * (SAFE_TIP + 40), k.y - dy / d * (SAFE_TIP + 40)); ctx.lineTo(k.x, k.y); ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

function drawTail(i) {
  const t = tails[i];
  ctx.strokeStyle = KC[i].tail; ctx.lineWidth = 3 * km; ctx.lineCap = 'round';
  ctx.beginPath();
  for (let j = 0; j < TAIL; j++) {
    const idx = ((tailHead + j) % TAIL) * 2;
    const wob = Math.sin(s.t * 9 + j * 0.8) * j * 0.25;
    if (j === 0) ctx.moveTo(t[idx], t[idx + 1]); else ctx.lineTo(t[idx] + wob, t[idx + 1]);
  }
  ctx.stroke();
  for (let j = 4; j < TAIL; j += 5) {
    const idx = ((tailHead + j) % TAIL) * 2;
    ctx.fillStyle = j % 2 ? KC[i].body : KC[i].tail;
    ctx.beginPath(); ctx.arc(t[idx], t[idx + 1], 3.2 * km, 0, Math.PI * 2); ctx.fill();
  }
}

function drawKite(k, i) {
  ctx.save();
  ctx.translate(k.x, k.y); ctx.rotate(k.a); ctx.scale(km, km);
  const flap = 1 + Math.sin(s.t * 14 + i) * 0.05;
  ctx.scale(1, flap);
  if (k.boost > 0) {
    ctx.fillStyle = 'rgba(255,230,140,0.35)';
    ctx.beginPath(); ctx.arc(0, 0, KITE_R * 2 + Math.sin(s.t * 20) * 3, 0, Math.PI * 2); ctx.fill();
  }
  const c = KC[i];
  ctx.fillStyle = c.body;
  ctx.beginPath(); ctx.moveTo(19, 0); ctx.lineTo(0, -14); ctx.lineTo(-15, 0); ctx.lineTo(0, 14); ctx.closePath(); ctx.fill();
  ctx.fillStyle = c.dark;
  ctx.beginPath(); ctx.moveTo(19, 0); ctx.lineTo(0, 14); ctx.lineTo(-15, 0); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 1.3;
  ctx.beginPath(); ctx.moveTo(19, 0); ctx.lineTo(-15, 0); ctx.moveTo(0, -14); ctx.lineTo(0, 14); ctx.stroke();
  // blade edge glint on the nose
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(17, 0, 2.2, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawAnchor(k, i) {
  ctx.fillStyle = KC[i].dark;
  ctx.beginPath(); ctx.arc(k.ax, k.ay - 9, 9 * km, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = KC[i].body;
  ctx.beginPath(); ctx.arc(k.ax, k.ay - 9, 5, 0, Math.PI * 2); ctx.fill();
  ctx.fillRect(k.ax - 2, k.ay - 9, 4, 12);
}

function drawOrb() {
  const o = s.orb;
  if (!o.active) return;
  const r = ORB_R * 0.55 * Math.min(km, 1.4) + Math.sin(s.t * 5) * 2;
  ctx.fillStyle = 'rgba(255,224,138,0.25)';
  ctx.beginPath(); ctx.arc(o.x, o.y, r * 1.8, 0, Math.PI * 2); ctx.fill();
  ctx.save(); ctx.translate(o.x, o.y); ctx.rotate(s.t * 2);
  ctx.fillStyle = '#ffe08a';
  ctx.beginPath();
  for (let j = 0; j < 8; j++) {
    const a = j * Math.PI / 4, rr = j % 2 ? r * 0.45 : r;
    if (j === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  ctx.closePath(); ctx.fill(); ctx.restore();
}

function drawParticles() {
  for (let j = 0; j < PMAX; j++) {
    if (plife[j] <= 0) continue;
    ctx.globalAlpha = plife[j] / pmax[j];
    ctx.fillStyle = PCOLS[pcol[j]];
    const sz = (4 * Math.abs(Math.cos(prot[j])) + 1) * km;
    ctx.fillRect(px[j] - sz / 2, py[j] - 2 * km, sz, 4 * km);
  }
  ctx.globalAlpha = 1;
}

function drawTouchHints() {
  if (!touchMode || !inGame()) return;
  ctx.fillStyle = pal.hint; ctx.font = `700 ${Math.round(22 * km)}px system-ui, sans-serif`; ctx.textAlign = 'center';
  const y = GROUND + 40;
  if (mode === 'solo') { ctx.fillText('◀ hold', 160, y); ctx.fillText('hold ▶', W - 160, y); }
  else { ctx.fillText('◀', 125, y); ctx.fillText('▶', 375, y); ctx.fillText('◀', 625, y); ctx.fillText('▶', 875, y); }
}

function render() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(bg, 0, 0);
  const sh = shake * (paused ? 0 : 1);
  const shx = (Math.random() - 0.5) * sh, shy = (Math.random() - 0.5) * sh;
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * (ox + shx), dpr * (oy + shy));
  // reel-in boundary when strings shrink
  if (s.maxLen < 600 && inGame()) {
    ctx.strokeStyle = pal.hint; ctx.lineWidth = 2; ctx.setLineDash([8, 10]);
    for (let i = 0; i < 2; i++) { const k = s.kites[i]; ctx.beginPath(); ctx.arc(k.ax, k.ay, s.maxLen, Math.PI, Math.PI * 2); ctx.stroke(); }
    ctx.setLineDash([]);
  }
  drawOrb();
  for (let i = 0; i < 2; i++) drawString(s.kites[i], i);
  for (let i = 0; i < 2; i++) drawTail(i);
  for (let i = 0; i < 2; i++) drawKite(s.kites[i], i);
  for (let i = 0; i < 2; i++) drawAnchor(s.kites[i], i);
  drawParticles();
  drawTouchHints();
}

// ---------- loop ----------
let last = performance.now(), acc = 0;
function frame(now) {
  let dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (bannerTimer > 0) { bannerTimer -= dt; if (bannerTimer <= 0) ui.banner.classList.remove('show'); }
  if (paused) dt = 0;
  if (phase === 'title') {
    // idle demo: kites drift lazily
    s.t += dt;
    for (let i = 0; i < 2; i++) {
      const k = s.kites[i];
      k.x = k.ax + Math.sin(s.t * 0.7 + i * 2) * 140; k.y = 300 + Math.cos(s.t * 0.9 + i) * 70;
      k.a = -Math.PI / 2 + Math.cos(s.t * 0.7 + i * 2) * 0.6;
    }
    updateTails(dt);
  } else if (phase === 'countdown') {
    cd -= dt;
    const n = Math.ceil(cd / 0.8);
    if (n !== cdLast && n > 0) { cdLast = n; banner(String(n), 0.6); sfx.tick(false); }
    for (let i = 0; i < 2; i++) { const k = s.kites[i]; k.y = 400 + Math.sin(s.t * 3 + i) * 6; }
    s.t += dt;
    updateTails(dt);
    if (cd <= 0) { phase = 'play'; banner('Fly!', 0.5); sfx.tick(true); s.t = 0; }
  } else if (phase === 'play' || phase === 'roundEnd') {
    if (timeScale < 1) timeScale = Math.min(1, timeScale + dt * 1.2);
    acc += dt * timeScale;
    while (acc >= DT) { sim(DT); acc -= DT; }
    updateTails(dt * timeScale);
    if (phase === 'roundEnd') { endTimer -= dt; if (endTimer <= 0) afterRound(); }
  }
  updateParticles(dt);
  shake = Math.max(0, shake - dt * 40);
  render();
  requestAnimationFrame(frame);
}

darkMq.addEventListener?.('change', setPalette);
addEventListener('resize', resize);
resize(); setPalette(); syncMute(); updateBest();
requestAnimationFrame(frame);
