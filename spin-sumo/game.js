import { CFG, createMatch, step, cpuInput } from './logic.js';
import { sfx, unlock, isMuted, setMuted } from './audio.js';

const BEST_KEY = 'spin-sumo:best';
const RUN_KEY = 'spin-sumo:run';
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const $ = (id) => document.getElementById(id);
const cv = $('c');
const ctx = cv.getContext('2d');

const RIVALS = ['Pebble', 'Wobble', 'Dumpling', 'Whirl', 'Brick', 'Tempest', 'Anvil', 'Cyclone', 'Monolith', 'Eclipse'];
const rivalName = (lvl) => RIVALS[(lvl - 1) % RIVALS.length] + (lvl > RIVALS.length ? ' ' + 'I'.repeat(Math.ceil(lvl / RIVALS.length)) : '');

let best = 0;
try { best = parseInt(localStorage.getItem(BEST_KEY), 10) || 0; } catch { /* ignore */ }
// The ladder run in progress (rival number), so a refresh or a trip to the menu doesn't cost the run.
function savedRun() {
  try { return Math.max(1, parseInt(localStorage.getItem(RUN_KEY), 10) || 1); } catch { return 1; }
}
function saveRun(lvl) {
  try { if (lvl > 1) localStorage.setItem(RUN_KEY, String(lvl)); else localStorage.removeItem(RUN_KEY); } catch { /* ignore */ }
}
const announcer = document.getElementById('sr');
function announce(t) { if (announcer) { announcer.textContent = ''; announcer.textContent = t; } }

// ---------- theme ----------
const col = {};
function readTheme() {
  const dark = matchMedia('(prefers-color-scheme: dark)').matches;
  Object.assign(col, dark ? {
    bg: '#15121d', arena: '#221d30', arenaIn: '#2a2440', ring: '#433a5c', edge: '#f2b134', mark: '#5a4f78',
    p0: '#ff7a59', p0d: '#b8442a', p1: '#3ad1bd', p1d: '#1d8577', ink: '#f4eee6', shadow: 'rgba(0,0,0,0.45)', dust: '#8a7fa3',
  } : {
    bg: '#f3ece0', arena: '#e6d8bd', arenaIn: '#efe3cc', ring: '#c7b18c', edge: '#d68a0c', mark: '#b49d77',
    p0: '#e4572e', p0d: '#a93a1a', p1: '#1f9d8b', p1d: '#14695d', ink: '#2b2433', shadow: 'rgba(60,40,20,0.22)', dust: '#a8916b',
  });
}
readTheme();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', readTheme);

// ---------- canvas sizing ----------
let W = 0, H = 0, DPR = 1, scale = 1, cx = 0, cy = 0;
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = innerWidth; H = innerHeight;
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  const usableH = H - 110;
  scale = Math.max(0.5, Math.min(W - 24, usableH) / (CFG.R0 * 2 + 16));
  cx = W / 2; cy = 58 + usableH / 2;
}
addEventListener('resize', resize);
resize();

// ---------- particles (fixed pool, no per-frame allocation) ----------
const POOL = 260;
const parts = [];
for (let i = 0; i < POOL; i++) parts.push({ on: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 1, kind: 0, c: 0 });
let pIdx = 0;
function spawn(x, y, vx, vy, life, size, kind, c) {
  const p = parts[pIdx]; pIdx = (pIdx + 1) % POOL;
  p.on = true; p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.life = p.max = life; p.size = size; p.kind = kind; p.c = c;
}
// kind 0 = spark dot, 1 = expanding ring; c: 0=p0 1=p1 2=edge 3=ink 4=dust
function burst(x, y, n, speed, c) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.9);
    spawn(x, y, Math.cos(a) * s, Math.sin(a) * s, 0.35 + Math.random() * 0.4, 1.2 + Math.random() * 2.2, 0, c);
  }
}
function colorOf(c) { return c === 0 ? col.p0 : c === 1 ? col.p1 : c === 2 ? col.edge : c === 3 ? col.ink : col.dust; }

// ---------- state ----------
let mode = 'solo', level = 1, match = null;
let screen = 'title'; // title | play | paused | result
let shake = 0, flash = 0, banner = '', bannerT = 0, slowmo = 0;
const keys = [false, false];
const touchOwner = new Map();
const touchHeld = [0, 0];

const hud = $('hud'), pauseBtn = $('pauseBtn'), muteBtn = $('muteBtn');

function renderBest() {
  $('best').textContent = best > 0 ? `Best: cleared ${best} rival${best === 1 ? '' : 's'}` : 'Tip: release spins you back — tap to fine-tune your aim.';
  const run = savedRun();
  const cont = $('contBtn');
  cont.hidden = run <= 1;
  if (run > 1) cont.textContent = `Continue run · rival ${run}`;
  $('soloBtn').textContent = run > 1 ? 'New solo run' : 'Solo ladder';
}
renderBest();

function setPips(el, n) {
  let h = '';
  for (let i = 0; i < CFG.WIN_ROUNDS; i++) h += `<i class="${i < n ? 'on' : ''}"></i>`;
  if (el.innerHTML !== h) el.innerHTML = h;
}
function updateHud() {
  setPips($('s0'), match.score[0]); setPips($('s1'), match.score[1]);
}

function show(id, on) { $(id).hidden = !on; }

function startMatch() {
  unlock();
  // drop focus from menu buttons so Space/Enter only ever drive the wrestler
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  if (mode === 'solo') saveRun(level);
  touchOwner.clear(); touchHeld[0] = touchHeld[1] = 0;
  match = createMatch({ mode, level, seed: (Date.now() ^ (Math.random() * 1e9)) >>> 0 });
  screen = 'play';
  show('title', false); show('pause', false); show('result', false);
  hud.hidden = false; pauseBtn.hidden = false;
  $('n0').textContent = mode === 'solo' ? 'You' : 'Coral';
  $('n1').textContent = mode === 'solo' ? rivalName(level) : 'Teal';
  $('lvl').textContent = mode === 'solo' ? `Rival ${level}` : 'First to 3';
  $('th0').textContent = mode === 'solo' ? 'Hold anywhere' : 'Coral: hold left';
  $('th1').textContent = mode === 'solo' ? '' : 'Teal: hold right';
  $('touchhint').hidden = !matchMedia('(pointer: coarse)').matches;
  for (const p of parts) p.on = false;
  keys[0] = keys[1] = false;
  setBanner('Round 1', 0.55);
  announce(mode === 'solo' ? `Rival ${level}: ${rivalName(level)}. Round 1.` : 'Coral versus Teal. Round 1.');
  sfx.beep(false);
  updateHud();
}

function setBanner(t, dur = 1.1) { banner = t; bannerT = dur; }

function toTitle() {
  screen = 'title'; match = null; slowmo = 0; shake = 0; flash = 0;
  show('pause', false); show('result', false); show('title', true);
  hud.hidden = true; pauseBtn.hidden = true; $('touchhint').hidden = true;
  renderBest();
  focusTitle();
}
function focusTitle() { ($('contBtn').hidden ? $('soloBtn') : $('contBtn')).focus(); }

function pause() {
  if (screen !== 'play') return;
  screen = 'paused'; show('pause', true); $('resumeBtn').focus();
}
function resume() {
  if (screen !== 'paused') return;
  screen = 'play'; show('pause', false); last = performance.now();
  keys[0] = keys[1] = false;
  touchOwner.clear(); touchHeld[0] = touchHeld[1] = 0;
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
}

function matchOver() {
  screen = 'result';
  const w = match.matchWinner;
  let title, text, next;
  if (mode === 'solo') {
    if (w === 0) {
      best = Math.max(best, level);
      try { localStorage.setItem(BEST_KEY, String(best)); } catch { /* ignore */ }
      title = 'Rival down!';
      text = `${rivalName(level)} is out of the ring ${match.score[0]}–${match.score[1]}. The next one is sharper.`;
      next = `Fight rival ${level + 1}`;
      level++;
      saveRun(level);
      sfx.win();
    } else {
      title = 'Ring out';
      text = `${rivalName(level)} pushed you out ${match.score[1]}–${match.score[0]}. You cleared ${level - 1} rival${level - 1 === 1 ? '' : 's'} this run · best ${best}.`;
      next = 'New run';
      level = 1;
      saveRun(1);
      sfx.lose();
    }
  } else {
    title = w === 0 ? 'Coral wins!' : 'Teal wins!';
    text = `Final score ${match.score[0]}–${match.score[1]}.`;
    next = 'Rematch';
    sfx.win();
  }
  $('resTitle').textContent = title;
  $('resTitle').style.color = w === 0 ? col.p0 : col.p1;
  $('resText').textContent = text;
  $('nextBtn').textContent = next;
  show('result', true);
  announce(`${title} ${text}`);
  $('nextBtn').focus();
}

// ---------- input ----------
const P0_KEYS = new Set(['KeyA', 'KeyZ', 'ShiftLeft', 'ArrowLeft']);
const P1_KEYS = new Set(['KeyL', 'Slash', 'ShiftRight', 'ArrowRight', 'Enter']);
function keyPlayer(code) {
  if (mode === 'solo') return (code === 'Space' || P0_KEYS.has(code) || P1_KEYS.has(code) || code === 'ArrowUp') ? 0 : -1;
  if (P0_KEYS.has(code)) return 0;
  if (P1_KEYS.has(code) || code === 'Space') return 1;
  return -1;
}
addEventListener('keydown', (e) => {
  if (e.code === 'KeyM') { toggleMute(); return; }
  if (screen === 'play') {
    if (e.code === 'KeyP' || e.code === 'Escape') { pause(); e.preventDefault(); return; }
    if (e.code === 'KeyR') { startMatch(); return; }
    const p = keyPlayer(e.code);
    if (p >= 0) { keys[p] = true; e.preventDefault(); unlock(); }
  } else if (screen === 'paused') {
    if (e.code === 'KeyP' || e.code === 'Escape') { resume(); e.preventDefault(); }
    else if (e.code === 'KeyR') startMatch();
  } else if (screen === 'result' && e.code === 'Escape') toTitle();
});
addEventListener('keyup', (e) => {
  const p = keyPlayer(e.code);
  if (p >= 0) { keys[p] = false; if (screen === 'play') e.preventDefault(); }
});
cv.addEventListener('pointerdown', (e) => {
  if (screen !== 'play') return;
  unlock();
  const p = mode === 'solo' ? 0 : (e.clientX < W / 2 ? 0 : 1);
  touchOwner.set(e.pointerId, p);
  touchHeld[p]++;
  cv.setPointerCapture?.(e.pointerId);
  e.preventDefault();
});
function releasePointer(e) {
  const p = touchOwner.get(e.pointerId);
  if (p === undefined) return;
  touchOwner.delete(e.pointerId);
  touchHeld[p] = Math.max(0, touchHeld[p] - 1);
}
cv.addEventListener('pointerup', releasePointer);
cv.addEventListener('pointercancel', releasePointer);
cv.addEventListener('contextmenu', (e) => e.preventDefault());

function toggleMute() {
  setMuted(!isMuted());
  muteBtn.classList.toggle('muted', isMuted());
  muteBtn.setAttribute('aria-label', isMuted() ? 'Unmute sound' : 'Mute sound');
  unlock(); sfx.click();
}
muteBtn.classList.toggle('muted', isMuted());
muteBtn.setAttribute('aria-label', isMuted() ? 'Unmute sound' : 'Mute sound');
muteBtn.addEventListener('click', toggleMute);
pauseBtn.addEventListener('click', pause);
$('soloBtn').addEventListener('click', () => { mode = 'solo'; level = 1; startMatch(); });
$('contBtn').addEventListener('click', () => { mode = 'solo'; level = savedRun(); startMatch(); });
$('duoBtn').addEventListener('click', () => { mode = 'duo'; startMatch(); });
$('resumeBtn').addEventListener('click', resume);
$('restartBtn').addEventListener('click', startMatch);
$('menuBtn').addEventListener('click', toTitle);
$('menuBtn2').addEventListener('click', toTitle);
$('nextBtn').addEventListener('click', startMatch);
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
addEventListener('blur', () => { keys[0] = keys[1] = false; });

// ---------- events from logic ----------
function handleEvents() {
  const m = match;
  for (let i = 0; i < m.evN; i++) {
    const e = m.events[i];
    switch (e.type) {
      case 'boost': {
        sfx.boost(e.p);
        const p = m.players[e.p];
        for (let k = 0; k < 6; k++) {
          const a = p.a + Math.PI + (Math.random() - 0.5) * 1.2;
          spawn(p.x, p.y, Math.cos(a) * 60, Math.sin(a) * 60, 0.35, 2, 0, 4);
        }
        break;
      }
      case 'hit': {
        const k = Math.min(1, e.s / 180);
        sfx.hit(e.s);
        if (!reduceMotion.matches) { shake = Math.max(shake, 3 + 9 * k); flash = 0.12 + 0.2 * k; }
        burst(e.x, e.y, 10 + (k * 18) | 0, 70 + 140 * k, 3);
        spawn(e.x, e.y, 0, 0, 0.35, 4, 1, 3);
        if (k > 0.6 && !reduceMotion.matches) slowmo = 0.18;
        break;
      }
      case 'out': {
        sfx.out();
        if (!reduceMotion.matches) shake = Math.max(shake, 10);
        burst(e.x, e.y, 26, 120, e.p);
        burst(e.x, e.y, 12, 80, 2);
        spawn(e.x, e.y, 0, 0, 0.6, 6, 1, e.p);
        break;
      }
      case 'round': {
        if (e.p < 0) setBanner('Double ring-out!');
        else if (mode === 'solo') setBanner(e.p === 0 ? 'Point!' : 'Ouch!');
        else setBanner(e.p === 0 ? 'Point Coral' : 'Point Teal');
        updateHud();
        if (m.matchWinner < 0) {
          const who = e.p < 0 ? 'Both out, no point.' : `${e.p === 0 ? (mode === 'solo' ? 'You score' : 'Coral scores') : (mode === 'solo' ? rivalName(level) + ' scores' : 'Teal scores')}.`;
          announce(`${who} ${m.score[0]} to ${m.score[1]}.`);
        }
        break;
      }
      case 'go': sfx.beep(true); setBanner('Push!'); break;
      case 'tired': sfx.tired(); break;
      case 'shrink': sfx.shrink(); spawn(0, 0, 0, 0, 0.5, e.s, 1, 2); break;
      case 'match': matchOver(); break;
    }
  }
}

// ---------- update & draw ----------
let last = performance.now();
let countdownShown = -1;
const STEP = 1 / 120;
let acc = 0;

function update(dt) {
  if (screen !== 'play' || !match) return;
  let sim = dt;
  if (slowmo > 0) { slowmo -= dt; sim *= 0.35; }
  acc += sim;
  let n = 0;
  while (acc >= STEP && n < 12) {
    acc -= STEP; n++;
    const in0 = keys[0] || touchHeld[0] > 0;
    const in1 = mode === 'solo' ? cpuInput(match, 1, STEP) : (keys[1] || touchHeld[1] > 0);
    step(match, STEP, in0, in1);
    handleEvents();
    if (screen !== 'play') break;
    if (match.phase === 'countdown') {
      const c = Math.ceil(match.t / (CFG.COUNTDOWN / 2));
      if (c !== countdownShown) {
        countdownShown = c;
        if (match.t < CFG.COUNTDOWN - 0.01) sfx.beep(false);
        if (match.round > 1 && match.t > CFG.COUNTDOWN - 0.05) setBanner('Round ' + match.round, 0.55);
      }
    } else countdownShown = -1;
    // boosting trail
    for (let i = 0; i < 2; i++) {
      const p = match.players[i];
      if (p.hold && Math.random() < 0.5) {
        const a = p.a + Math.PI + (Math.random() - 0.5) * 0.7;
        spawn(p.x + Math.cos(a) * CFG.RAD, p.y + Math.sin(a) * CFG.RAD, Math.cos(a) * 50, Math.sin(a) * 50, 0.3, 1.6 + Math.random() * 1.5, 0, i);
      }
    }
  }
  if (acc > STEP * 4) acc = 0;
  for (let i = 0; i < POOL; i++) {
    const p = parts[i];
    if (!p.on) continue;
    p.life -= dt;
    if (p.life <= 0) { p.on = false; continue; }
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.vx *= 0.92; p.vy *= 0.92;
  }
  shake *= Math.exp(-9 * dt);
  flash = Math.max(0, flash - dt);
  bannerT = Math.max(0, bannerT - dt);
}

const TAU = Math.PI * 2;
const fontFamily = getComputedStyle(document.body).fontFamily || 'sans-serif';

function drawArena(r, t) {
  // outer floor shadow
  ctx.fillStyle = col.shadow;
  ctx.beginPath(); ctx.arc(0, 5, CFG.R0 + 7, 0, TAU); ctx.fill();
  ctx.fillStyle = col.arena;
  ctx.beginPath(); ctx.arc(0, 0, CFG.R0 + 6, 0, TAU); ctx.fill();
  // collapsed zone hatch rings
  ctx.strokeStyle = col.ring; ctx.lineWidth = 1.2;
  for (let rr = CFG.R0; rr > r + 3; rr -= 7) { ctx.beginPath(); ctx.arc(0, 0, rr, 0, TAU); ctx.stroke(); }
  // live ring
  ctx.fillStyle = col.arenaIn;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
  ctx.strokeStyle = col.mark; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(0, 0, Math.min(r * 0.45, 34), 0, TAU); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-8, -14); ctx.lineTo(-8, 14); ctx.moveTo(8, -14); ctx.lineTo(8, 14); ctx.stroke();
  // pulsing edge
  const danger = 1 - (r - CFG.RMIN) / (CFG.R0 - CFG.RMIN);
  ctx.strokeStyle = col.edge;
  ctx.lineWidth = 2.2 + danger * 1.5 + Math.sin(t * (4 + danger * 8)) * 0.6 * danger;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke();
}

function drawPlayer(p, i, t) {
  const main = i === 0 ? col.p0 : col.p1, dark = i === 0 ? col.p0d : col.p1d;
  let s = 1, alpha = 1;
  if (p.out) { s = Math.max(0, 1 - p.fall * 1.3); alpha = s; if (s <= 0) return; }
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.globalAlpha = alpha;
  // aim guide
  if (!p.out && !p.hold && (!match || match.phase !== 'roundover')) {
    ctx.fillStyle = main;
    for (let k = 1; k <= 4; k++) {
      ctx.globalAlpha = alpha * (0.5 - k * 0.1);
      const d = CFG.RAD + 4 + k * 7;
      ctx.beginPath(); ctx.arc(Math.cos(p.a) * d, Math.sin(p.a) * d, 1.6, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = alpha;
  }
  // shadow
  ctx.fillStyle = col.shadow;
  ctx.beginPath(); ctx.ellipse(0, 3 * s, CFG.RAD * s, CFG.RAD * 0.8 * s, 0, 0, TAU); ctx.fill();
  // stamina ring
  if (!p.out) {
    ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.strokeStyle = col.ring;
    ctx.beginPath(); ctx.arc(0, 0, CFG.RAD + 4, 0, TAU); ctx.stroke();
    ctx.strokeStyle = p.tired ? col.edge : main;
    if (p.stam > 0.01) { ctx.beginPath(); ctx.arc(0, 0, CFG.RAD + 4, -Math.PI / 2, -Math.PI / 2 + TAU * p.stam); ctx.stroke(); }
  }
  ctx.rotate(p.a);
  const sq = p.squash + (p.hold ? 0.08 : 0);
  ctx.scale(s * (1 + sq * 0.6), s * (1 - sq * 0.5));
  // body
  ctx.fillStyle = dark;
  ctx.beginPath(); ctx.arc(0, 0, CFG.RAD, 0, TAU); ctx.fill();
  ctx.fillStyle = main;
  ctx.beginPath(); ctx.arc(-1, -1, CFG.RAD - 1.6, 0, TAU); ctx.fill();
  // belt
  ctx.strokeStyle = dark; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-3, -CFG.RAD + 1.5); ctx.lineTo(-3, CFG.RAD - 1.5); ctx.stroke();
  // eyes facing forward
  const blink = (Math.sin(t * 1.7 + i * 2) > 0.985) ? 0.3 : 1;
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.ellipse(4, -3.2, 2.2, 2.2 * blink, 0, 0, TAU); ctx.ellipse(4, 3.2, 2.2, 2.2 * blink, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = '#1b1622';
  const look = p.hold ? 1.2 : 0.6;
  ctx.beginPath(); ctx.arc(4 + look, -3.2, 1.1, 0, TAU); ctx.arc(4 + look, 3.2, 1.1, 0, TAU); ctx.fill();
  if (p.tired) {
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(-1, 0, 3 + Math.sin(t * 10), 0, TAU); ctx.stroke();
  }
  ctx.restore();
}

function draw(t) {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = col.bg;
  ctx.fillRect(0, 0, W, H);
  const sx = shake > 0.1 ? (Math.random() - 0.5) * shake : 0;
  const sy = shake > 0.1 ? (Math.random() - 0.5) * shake : 0;
  ctx.translate(cx + sx, cy + sy);
  ctx.scale(scale, scale);
  if (!match) {
    // attract mode: idle arena with two drifting wrestlers
    drawArena(CFG.R0, t);
    demo.players[0].a = t * 1.3; demo.players[1].a = -t * 1.1 + 2;
    demo.players[0].x = Math.cos(t * 0.4) * -40; demo.players[0].y = Math.sin(t * 0.5) * 20;
    demo.players[1].x = Math.cos(t * 0.4) * 40; demo.players[1].y = -Math.sin(t * 0.5) * 20;
    drawPlayer(demo.players[0], 0, t); drawPlayer(demo.players[1], 1, t);
    return;
  }
  drawArena(match.radius, t);
  for (let i = 0; i < POOL; i++) {
    const p = parts[i];
    if (!p.on) continue;
    const k = p.life / p.max;
    ctx.globalAlpha = k;
    if (p.kind === 0) {
      ctx.fillStyle = colorOf(p.c);
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.4 + 0.6 * k), 0, TAU); ctx.fill();
    } else {
      ctx.strokeStyle = colorOf(p.c); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size + (1 - k) * 24, 0, TAU); ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  // draw the falling player first so the survivor stays on top
  const [a, b] = match.players;
  if (a.out) { drawPlayer(a, 0, t); drawPlayer(b, 1, t); } else { drawPlayer(b, 1, t); drawPlayer(a, 0, t); }

  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (flash > 0) { ctx.fillStyle = col.ink; ctx.globalAlpha = flash * 0.25; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
  // banner / countdown
  let txt = '';
  let k = 0;
  if (match.phase === 'countdown') { txt = bannerT > 0 ? banner : String(Math.max(1, Math.ceil(match.t / (CFG.COUNTDOWN / 2)))); k = 1; }
  else if (bannerT > 0) { txt = banner; k = Math.min(1, bannerT * 3); }
  if (txt) {
    const size = Math.min(64, W / 8);
    ctx.globalAlpha = k;
    ctx.font = `800 ${size | 0}px ${fontFamily}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const pop = 1 + Math.max(0, bannerT - 0.85) * 1.2;
    ctx.save(); ctx.translate(cx, cy - CFG.R0 * scale * 0.55); ctx.scale(pop, pop);
    ctx.lineWidth = 6; ctx.strokeStyle = col.bg; ctx.strokeText(txt, 0, 0);
    ctx.fillStyle = col.ink; ctx.fillText(txt, 0, 0);
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}

const demo = { players: [0, 1].map((i) => ({ x: 0, y: 0, a: 0, hold: false, out: false, fall: 0, squash: 0, stam: 1, tired: false, id: i })) };

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  draw(now / 1000);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
focusTitle();
