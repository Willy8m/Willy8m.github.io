// Halo Breaker — rendering, input and game flow.
import * as L from './logic.js';
import { sfx, unlock, isMuted, setMuted } from './audio.js';

const $ = (id) => document.getElementById(id);
const cv = $('cv'), g = cv.getContext('2d');
const stage = $('stage'), overlay = $('overlay');
const ui = {
  score: $('score'), level: $('level'), lives: $('lives'), best: $('best'),
  ovTitle: $('ovTitle'), ovText: $('ovText'), ovStats: $('ovStats'), ovBtn: $('ovBtn'),
  mute: $('muteBtn'), pause: $('pauseBtn'), pulse: $('pulseBtn'),
};

const BEST_KEY = 'halo-breaker:best';
let best = 0;
try { best = Number(localStorage.getItem(BEST_KEY)) || 0; } catch { /* ignore */ }

// ---------- theme ----------
const theme = {};
function readTheme() {
  const cs = getComputedStyle(document.documentElement);
  for (const k of ['bg', 'bg2', 'ink', 'muted', 'gold', 'teal', 'coral', 'violet', 'line']) theme[k] = cs.getPropertyValue('--' + k).trim();
  theme.dark = matchMedia('(prefers-color-scheme: dark)').matches;
  buildSprites();
}

// Pre-rendered glow sprites (no per-frame gradient allocation)
let ballGlow, fieldGlow, pulseGlow;
function glowSprite(size, color, alpha) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gr.addColorStop(0, color);
  gr.addColorStop(1, 'transparent');
  x.globalAlpha = alpha;
  x.fillStyle = gr;
  x.fillRect(0, 0, size, size);
  return c;
}
function buildSprites() {
  ballGlow = glowSprite(64, theme.gold, theme.dark ? 0.9 : 0.6);
  fieldGlow = glowSprite(256, theme.gold, theme.dark ? 0.22 : 0.28);
  pulseGlow = glowSprite(256, theme.coral, theme.dark ? 0.45 : 0.4);
}

// ---------- sizing ----------
let scale = 1, dpr = 1;
function resize() {
  const r = stage.getBoundingClientRect();
  scale = Math.min(r.width / L.W, r.height / L.H);
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  cv.style.width = Math.floor(L.W * scale) + 'px';
  cv.style.height = Math.floor(L.H * scale) + 'px';
  cv.width = Math.floor(L.W * scale * dpr);
  cv.height = Math.floor(L.H * scale * dpr);
}

// ---------- effects pools ----------
const MAXP = 360;
const px = new Float32Array(MAXP), py = new Float32Array(MAXP), pvx = new Float32Array(MAXP), pvy = new Float32Array(MAXP);
const plife = new Float32Array(MAXP), pmax = new Float32Array(MAXP), psize = new Float32Array(MAXP);
const pcol = new Array(MAXP).fill('#fff');
let pnext = 0;
function spawn(x, y, n, col, speed = 160, size = 3, life = 0.6) {
  for (let i = 0; i < n; i++) {
    const k = pnext; pnext = (pnext + 1) % MAXP;
    const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.7);
    px[k] = x; py[k] = y; pvx[k] = Math.cos(a) * s; pvy[k] = Math.sin(a) * s;
    plife[k] = pmax[k] = life * (0.6 + Math.random() * 0.6); psize[k] = size * (0.6 + Math.random() * 0.8); pcol[k] = col;
  }
}
const TRAIL = 14;
const tx = new Float32Array(TRAIL), ty = new Float32Array(TRAIL);
let thead = 0;
const floats = [];
for (let i = 0; i < 16; i++) floats.push({ x: 0, y: 0, life: 0, text: '', col: '' });
let fnext = 0;
function floatText(x, y, text, col) {
  const f = floats[fnext]; fnext = (fnext + 1) % floats.length;
  f.x = x; f.y = y; f.life = 1; f.text = text; f.col = col;
}
let shake = 0, flash = 0, banner = 0, bannerText = '';

// ---------- game flow ----------
let state = L.createState(seedNow());
let phase = 'title'; // title | playing | paused | over
let lastScore = -1, lastLevel = -1, lastLives = -1, prevLivesShown = 3;
// Display info for each power in L.POWERS order.
const POWER_UI = [
  { label: 'OVERCHARGE', glyph: '\u26A1\uFE0E', col: 'gold' },
  { label: 'WIDE FIELD', glyph: '◎', col: 'teal' },
  { label: 'WALL FROZEN', glyph: '\u2744\uFE0E', col: 'violet' },
  { label: '+1 LIFE', glyph: '\u2665\uFE0E', col: 'coral' },
];
function seedNow() { return (Date.now() ^ (Math.random() * 1e9)) >>> 0; }

function newGame() {
  state = L.createState(seedNow());
  thead = 0;
  for (let i = 0; i < TRAIL; i++) { tx[i] = state.ball.x; ty[i] = state.ball.y; }
  phase = 'playing';
  ui.pause.textContent = '❚❚'; ui.pause.setAttribute('aria-label', 'Pause');
  launchReq = false; mousePulse = false; prevLivesShown = 3;
  hideOverlay();
  banner = 1.6; bannerText = 'Level 1';
}
function showOverlay(title, text, stats, btn) {
  ui.ovTitle.textContent = title;
  ui.ovText.innerHTML = text;
  ui.ovStats.textContent = stats;
  ui.ovBtn.textContent = btn;
  overlay.hidden = false;
  ui.ovBtn.focus({ preventScroll: true });
}
function hideOverlay() { overlay.hidden = true; cv.focus({ preventScroll: true }); }
function pause() {
  if (phase !== 'playing') return;
  phase = 'paused';
  ui.pause.textContent = '▶'; ui.pause.setAttribute('aria-label', 'Resume');
  showOverlay('Paused', 'Take a breath, because the wall is waiting.', `Score ${state.score} · Level ${state.level}`, 'Resume');
}
function resume() {
  if (phase !== 'paused') return;
  phase = 'playing';
  ui.pause.textContent = '❚❚'; ui.pause.setAttribute('aria-label', 'Pause');
  hideOverlay();
  last = performance.now();
}
function gameOver() {
  phase = 'over';
  const isBest = state.score > best;
  if (isBest) { best = state.score; try { localStorage.setItem(BEST_KEY, String(best)); } catch { /* ignore */ } }
  const why = state.overReason === 'breach' ? 'The wall broke through to your halo.' : 'The orb slipped past your halo one too many times.';
  showOverlay(isBest ? 'New best!' : 'Game over', why,
    `Score ${state.score} · Level ${state.level} · Best combo ×${state.bestCombo}${isBest ? '' : ' · Best ' + best}`, 'Play again');
}
ui.ovBtn.addEventListener('click', () => {
  unlock();
  if (phase === 'paused') resume(); else newGame();
});
ui.pause.addEventListener('click', () => { if (phase === 'playing') pause(); else if (phase === 'paused') resume(); });
function syncMute() { ui.mute.textContent = isMuted() ? '🔇' : '🔊'; ui.mute.setAttribute('aria-label', isMuted() ? 'Unmute sound' : 'Mute sound'); }
ui.mute.addEventListener('click', () => { unlock(); setMuted(!isMuted()); syncMute(); });
syncMute();

// ---------- input ----------
const keys = { left: false, right: false, pulse: false };
let launchReq = false, spaceLaunchHeld = false, pointerX = null, touchPulse = false, mousePulse = false;
cv.tabIndex = 0;
addEventListener('keydown', (e) => {
  const k = e.key;
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') { keys.left = true; pointerX = null; }
  else if (k === 'ArrowRight' || k === 'd' || k === 'D') { keys.right = true; pointerX = null; }
  else if (k === ' ' || k === 'ArrowUp' || k === 'w' || k === 'W') {
    if (e.target instanceof HTMLButtonElement && !overlay.hidden) return; // let buttons activate
    e.preventDefault();
    unlock();
    if (phase === 'title' || phase === 'over') { if (!e.repeat) newGame(); spaceLaunchHeld = true; return; }
    if (phase !== 'playing') return;
    if (state.mode === 'serve') { launchReq = true; spaceLaunchHeld = true; }
    else if (!spaceLaunchHeld) keys.pulse = true;
  }
  else if (k === 'Enter') { if ((phase === 'title' || phase === 'over') && overlay.hidden === false && !(e.target instanceof HTMLButtonElement)) { unlock(); newGame(); } }
  else if (k === 'p' || k === 'P' || k === 'Escape') { if (phase === 'playing') pause(); else if (phase === 'paused') resume(); }
  else if (k === 'r' || k === 'R') { unlock(); newGame(); }
  else if (k === 'm' || k === 'M') { unlock(); setMuted(!isMuted()); syncMute(); }
  else return;
  if (k.startsWith('Arrow')) e.preventDefault();
});
addEventListener('keyup', (e) => {
  const k = e.key;
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') keys.left = false;
  else if (k === 'ArrowRight' || k === 'd' || k === 'D') keys.right = false;
  else if (k === ' ' || k === 'ArrowUp' || k === 'w' || k === 'W') { keys.pulse = false; spaceLaunchHeld = false; }
});
function toWorldX(clientX) {
  const r = cv.getBoundingClientRect();
  return (clientX - r.left) / scale;
}
cv.addEventListener('pointerdown', (e) => {
  unlock();
  pointerX = toWorldX(e.clientX);
  if (phase === 'playing' && state.mode === 'serve') launchReq = true;
  else if (phase === 'playing' && e.pointerType === 'mouse') mousePulse = true; // hold the mouse button to pulse
  cv.setPointerCapture?.(e.pointerId);
});
const endMousePulse = () => { mousePulse = false; };
cv.addEventListener('pointerup', endMousePulse);
cv.addEventListener('pointercancel', endMousePulse);
cv.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse' || e.buttons || e.pressure > 0) pointerX = toWorldX(e.clientX);
});
const setTouchPulse = (on) => (e) => { e.preventDefault(); unlock(); touchPulse = on; ui.pulse.classList.toggle('on', on); if (on && phase === 'playing' && state.mode === 'serve') launchReq = true; };
ui.pulse.addEventListener('pointerdown', setTouchPulse(true));
ui.pulse.addEventListener('pointerup', setTouchPulse(false));
ui.pulse.addEventListener('pointercancel', setTouchPulse(false));
ui.pulse.addEventListener('pointerleave', setTouchPulse(false));
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
addEventListener('blur', () => {
  keys.left = keys.right = keys.pulse = false; spaceLaunchHeld = false; mousePulse = false;
  touchPulse = false; ui.pulse.classList.remove('on');
});

const input = { move: 0, targetX: null, pulse: false, launch: false };

// ---------- events → juice ----------
function handleEvents() {
  const s = state;
  for (let i = 0; i < s.eventCount; i++) {
    const e = s.events[i];
    switch (e.type) {
      case 'bounce': sfx.bounce(e.a); spawn(e.x, e.y, e.a ? 14 : 6, theme.gold, e.a ? 220 : 120, 2.5, 0.4); shake = Math.max(shake, e.a ? 4 : 1.5); break;
      case 'wall': sfx.wall(); spawn(e.x, e.y, 3, theme.ink, 80, 2, 0.25); break;
      case 'hit': sfx.hit(); spawn(e.x, e.y, 5, theme.gold, 120, 2.5, 0.35); shake = Math.max(shake, 1.5); break;
      case 'break': {
        sfx.brk(s.combo);
        const col = e.a === 2 ? theme.gold : e.a === 3 ? theme.coral : (s.combo % 2 ? theme.teal : theme.violet);
        spawn(e.x, e.y, 16, col, 200, 3.5, 0.7);
        shake = Math.max(shake, 3);
        if (s.combo >= 3) floatText(e.x, e.y, '×' + L.comboMultiplier(s.combo), theme.gold);
        break;
      }
      case 'boom': sfx.boom(); spawn(e.x, e.y, 34, theme.coral, 320, 4, 0.8); shake = Math.max(shake, 9); flash = 0.35; break;
      case 'pulse': sfx.pulse(); break;
      case 'drop': sfx.drop(); break;
      case 'catch': {
        const p = POWER_UI[e.a];
        sfx.power(e.a);
        spawn(e.x, e.y, 22, theme[p.col], 240, 3, 0.6);
        floatText(e.x, L.HALO_Y - 52, p.label, theme[p.col]);
        flash = Math.max(flash, 0.12);
        break;
      }
      case 'launch': sfx.launch(); spawn(e.x, e.y, 8, theme.gold, 140, 2.5, 0.4); break;
      case 'lost': sfx.lost(); shake = 10; flash = 0.5; spawn(e.x, L.H - 4, 24, theme.coral, 260, 3, 0.7);
        if (e.a > 0) { banner = 1.3; bannerText = e.a === 1 ? 'Last life!' : e.a + ' lives left'; }
        break;
      case 'clear': sfx.clear(); floatText(L.W / 2, L.H / 2 + 30, '+' + e.a, theme.gold); banner = 1.4; bannerText = 'Wall cleared!'; flash = 0.3; break;
      case 'level': banner = 1.6; bannerText = 'Level ' + e.a; break;
      case 'over': sfx.over(); shake = 12; flash = 0.6; break;
    }
  }
}

// ---------- loop ----------
const STEP = 1 / 120;
let last = performance.now(), acc = 0;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - last) / 1000; last = now;
  if (dt > 0.1) dt = 0.1;
  if (phase === 'playing') {
    input.move = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    input.targetX = pointerX;
    input.pulse = keys.pulse || touchPulse || mousePulse;
    acc += dt;
    while (acc >= STEP) {
      input.launch = launchReq;
      L.step(state, input, STEP);
      if (state.mode === 'play') launchReq = false;
      handleEvents();
      acc -= STEP;
      if (state.mode === 'over') { gameOver(); break; }
    }
    if (state.mode !== 'serve') launchReq = false;
  } else {
    acc = 0;
  }
  updateFx(phase === 'paused' ? 0 : dt);
  draw(now / 1000);
  updateHud();
}

function updateFx(dt) {
  for (let i = 0; i < MAXP; i++) {
    if (plife[i] <= 0) continue;
    plife[i] -= dt;
    px[i] += pvx[i] * dt; py[i] += pvy[i] * dt;
    pvx[i] *= 1 - 2.5 * dt; pvy[i] = pvy[i] * (1 - 2.5 * dt) + 220 * dt;
  }
  for (const f of floats) if (f.life > 0) { f.life -= dt * 1.1; f.y -= 40 * dt; }
  shake = Math.max(0, shake - dt * 30);
  flash = Math.max(0, flash - dt * 1.6);
  banner = Math.max(0, banner - dt);
  if (dt > 0) {
    thead = (thead + 1) % TRAIL;
    tx[thead] = state.ball.x; ty[thead] = state.ball.y;
  }
}

function updateHud() {
  if (state.score !== lastScore) { lastScore = state.score; ui.score.textContent = state.score; ui.best.textContent = Math.max(best, state.score); }
  if (state.level !== lastLevel) { lastLevel = state.level; ui.level.textContent = state.level; }
  if (state.lives !== lastLives) {
    lastLives = state.lives;
    ui.lives.textContent = '●'.repeat(Math.max(0, state.lives)) + '○'.repeat(Math.max(0, 3 - state.lives));
    if (lastLives !== -1 && state.lives > prevLivesShown) { ui.lives.classList.remove('gain'); void ui.lives.offsetWidth; ui.lives.classList.add('gain'); }
    prevLivesShown = state.lives;
    ui.lives.setAttribute('aria-label', state.lives + ' lives');
  }
}

function roundRect(x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y);
  g.closePath();
}

function draw(t) {
  const s = state;
  const k = scale * dpr;
  const sx = shake ? (Math.random() * 2 - 1) * shake : 0, sy = shake ? (Math.random() * 2 - 1) * shake : 0;
  g.setTransform(k, 0, 0, k, sx * k, sy * k);
  // background
  g.fillStyle = theme.bg;
  g.fillRect(-20, -20, L.W + 40, L.H + 40);
  g.strokeStyle = theme.line; g.lineWidth = 1;
  g.beginPath();
  for (let x = 30; x < L.W; x += 30) { g.moveTo(x, 0); g.lineTo(x, L.H); }
  for (let y = 30; y < L.H; y += 30) { g.moveTo(0, y); g.lineTo(L.W, y); }
  g.globalAlpha = 0.35; g.stroke(); g.globalAlpha = 1;

  // breach line
  let lowest = 0;
  for (let i = 0; i < s.bricks.length; i++) { const b = s.bricks[i]; if (b.alive && b.y + b.h > lowest) lowest = b.y + b.h; }
  const danger = Math.max(0, Math.min(1, (lowest - (L.BREACH_Y - 160)) / 160));
  g.setLineDash([6, 6]);
  g.strokeStyle = theme.coral;
  g.globalAlpha = 0.25 + danger * (0.5 + 0.25 * Math.sin(t * 10));
  g.lineWidth = 2;
  g.beginPath(); g.moveTo(0, L.BREACH_Y); g.lineTo(L.W, L.BREACH_Y); g.stroke();
  g.setLineDash([]); g.globalAlpha = 1;

  // bricks
  for (let i = 0; i < s.bricks.length; i++) {
    const b = s.bricks[i];
    if (!b.alive) continue;
    let col = (b.row % 2) ? theme.violet : theme.teal;
    if (b.kind === 'armor') col = theme.gold;
    else if (b.kind === 'bomb') col = theme.coral;
    g.fillStyle = col;
    roundRect(b.x, b.y, b.w, b.h, 4); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.22)';
    g.fillRect(b.x + 4, b.y + 2, b.w - 8, 3);
    if (b.kind === 'armor') {
      g.fillStyle = theme.bg;
      for (let p = 0; p < b.hp; p++) { g.beginPath(); g.arc(b.x + b.w / 2 + (p - (b.hp - 1) / 2) * 8, b.y + b.h / 2 + 1, 2.4, 0, 6.283); g.fill(); }
      if (b.hp < b.maxHp) { g.strokeStyle = theme.bg; g.lineWidth = 1.2; g.beginPath(); g.moveTo(b.x + 8, b.y + 3); g.lineTo(b.x + 15, b.y + 10); g.lineTo(b.x + 12, b.y + 14); g.stroke(); }
    } else if (b.kind === 'bomb') {
      g.strokeStyle = theme.bg; g.lineWidth = 2;
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2, r = 4 + Math.sin(t * 8 + i) * 0.8;
      g.beginPath(); g.arc(cx, cy, r, 0, 6.283); g.stroke();
      g.beginPath(); g.moveTo(cx - r - 3, cy); g.lineTo(cx + r + 3, cy); g.moveTo(cx, cy - r - 3); g.lineTo(cx, cy + r + 3); g.stroke();
    }
    if (b.flash > 0) { g.globalAlpha = b.flash; g.fillStyle = '#fff'; roundRect(b.x, b.y, b.w, b.h, 4); g.fill(); g.globalAlpha = 1; }
  }

  // halo field
  const hx = s.haloX, hy = L.HALO_Y;
  const FR = L.fieldRadius(s);
  const fr = FR * (s.pulsing ? 1.08 + Math.sin(t * 40) * 0.03 : 1);
  g.drawImage(s.pulsing ? pulseGlow : fieldGlow, hx - fr, hy - fr, fr * 2, fr * 2);
  g.strokeStyle = s.pulsing ? theme.coral : theme.gold;
  g.globalAlpha = s.pulsing ? 0.55 : 0.18;
  g.lineWidth = 1.5;
  g.beginPath(); g.arc(hx, hy, FR, Math.PI, 0); g.stroke();
  g.globalAlpha = 1;
  // core with squash
  const sq = s.squash * Math.sin(s.squash * 12) * 0.25;
  g.save();
  g.translate(hx, hy);
  g.scale(1 + sq, 1 - sq);
  g.fillStyle = theme.bg2;
  g.beginPath(); g.arc(0, 0, L.CORE_R, 0, 6.283); g.fill();
  g.strokeStyle = s.pulsing ? theme.coral : theme.gold;
  g.lineWidth = 5; g.lineCap = 'round';
  g.beginPath(); g.arc(0, 0, L.CORE_R - 2, Math.PI * 1.05, Math.PI * 1.95); g.stroke();
  // energy arc
  g.strokeStyle = s.power.charge > 0 ? theme.gold : s.energy > 0.25 ? theme.teal : theme.coral;
  g.lineWidth = 3;
  g.beginPath(); g.arc(0, 0, L.CORE_R - 9, Math.PI * 0.15, Math.PI * (0.15 + 0.7 * s.energy)); g.stroke();
  g.restore();

  // ball trail + ball
  {
    for (let i = 1; i < TRAIL; i++) {
      const idx = (thead - i + TRAIL) % TRAIL;
      const a = 1 - i / TRAIL;
      g.globalAlpha = a * 0.45;
      g.fillStyle = theme.gold;
      g.beginPath(); g.arc(tx[idx], ty[idx], L.BALL_R * a, 0, 6.283); g.fill();
    }
    g.globalAlpha = 1;
  }
  const bx = s.ball.x, by = s.ball.y;
  g.drawImage(ballGlow, bx - 26, by - 26, 52, 52);
  g.fillStyle = theme.dark ? '#fff3d1' : theme.gold;
  g.beginPath(); g.arc(bx, by, L.BALL_R, 0, 6.283); g.fill();

  // capsules
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '800 11px ui-rounded, system-ui, sans-serif';
  for (let i = 0; i < s.drops.length; i++) {
    const d = s.drops[i];
    if (!d.active) continue;
    const p = POWER_UI[d.kind], col = theme[p.col];
    const wob = Math.sin(t * 6 + i) * 0.12;
    g.save(); g.translate(d.x, d.y); g.rotate(wob);
    g.globalAlpha = 0.35; g.drawImage(ballGlow, -18, -18, 36, 36); g.globalAlpha = 1;
    g.fillStyle = col; roundRect(-13, -8, 26, 16, 8); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.3)'; g.fillRect(-8, -6, 16, 2.5);
    g.fillStyle = theme.bg; g.fillText(p.glyph, 0, 1);
    g.restore();
  }
  // active power timers (top-left chips)
  {
    let cx = 14;
    for (let i = 0; i < 3; i++) {
      const left = s.power[L.POWERS[i].kind];
      if (!(left > 0)) continue;
      const p = POWER_UI[i], col = theme[p.col], frac = left / L.POWERS[i].dur;
      const blink = left < 2 ? 0.5 + 0.5 * Math.sin(t * 18) : 1;
      g.globalAlpha = 0.9 * blink;
      g.fillStyle = theme.bg2; g.beginPath(); g.arc(cx + 8, 20, 11, 0, 6.283); g.fill();
      g.strokeStyle = col; g.lineWidth = 3;
      g.beginPath(); g.arc(cx + 8, 20, 11, -Math.PI / 2, -Math.PI / 2 + 6.283 * frac); g.stroke();
      g.fillStyle = col; g.font = '800 11px ui-rounded, system-ui, sans-serif';
      g.fillText(p.glyph, cx + 8, 21);
      g.globalAlpha = 1;
      cx += 30;
    }
  }

  // particles
  for (let i = 0; i < MAXP; i++) {
    if (plife[i] <= 0) continue;
    g.globalAlpha = plife[i] / pmax[i];
    g.fillStyle = pcol[i];
    const sz = psize[i];
    g.fillRect(px[i] - sz / 2, py[i] - sz / 2, sz, sz);
  }
  g.globalAlpha = 1;

  // floating texts
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '800 16px ui-rounded, system-ui, sans-serif';
  for (const f of floats) {
    if (f.life <= 0) continue;
    g.globalAlpha = Math.min(1, f.life * 2);
    g.fillStyle = f.col;
    g.fillText(f.text, f.x, f.y);
  }
  g.globalAlpha = 1;

  // serve hint
  if (phase === 'playing' && s.mode === 'serve') {
    g.globalAlpha = 0.6 + 0.4 * Math.sin(t * 5);
    g.fillStyle = theme.ink;
    g.font = '700 13px ui-rounded, system-ui, sans-serif';
    g.fillText(coarse.matches ? 'Tap to launch' : 'Space or click to launch', L.W / 2, L.HALO_Y + 44);
    g.globalAlpha = 1;
  }
  if (banner > 0) {
    g.globalAlpha = Math.min(1, banner * 2);
    g.fillStyle = theme.ink;
    g.font = '900 30px ui-rounded, system-ui, sans-serif';
    const pop = 1 + Math.max(0, banner - 1.2) * 0.6;
    g.save(); g.translate(L.W / 2, L.H / 2 - 30); g.scale(pop, pop);
    g.fillText(bannerText, 0, 0);
    g.restore();
    g.globalAlpha = 1;
  }
  if (flash > 0) {
    g.globalAlpha = flash * 0.5;
    g.fillStyle = theme.coral;
    g.fillRect(-20, -20, L.W + 40, L.H + 40);
    g.globalAlpha = 1;
  }
}

// ---------- boot ----------
const coarse = matchMedia('(pointer: coarse)');
readTheme();
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', readTheme);
resize();
addEventListener('resize', resize);
new ResizeObserver(resize).observe(stage);
ui.best.textContent = best;
showOverlay('Halo Breaker',
  'Steer the halo under the orb. Its force field bends the orb\'s path, so hold <b>Pulse</b> to push harder. Clear the wall before it reaches you, and catch falling capsules for power-ups.',
  best ? `Best score ${best}` : '', 'Play');
for (let i = 0; i < TRAIL; i++) { tx[i] = state.ball.x; ty[i] = state.ball.y; }
requestAnimationFrame(frame);
