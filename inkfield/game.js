// Inkfield — rendering, input, audio and flow. Rules live in logic.js.
import {
  createGame, update, steer, share, ROCK, PICKUP_SPLASH, DIRS, ROUND_SECONDS,
} from './logic.js';

const $ = (id) => document.getElementById(id);
const cv = $('cv');
const ctx = cv.getContext('2d');
const stage = $('stage');
const overlay = $('overlay');
const LS_BEST = 'inkfield.best';
const LS_MUTE = 'inkfield.muted';

// ---------- persistent prefs ----------
function lsGet(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } }
function lsSet(k, v) { try { localStorage.setItem(k, String(v)); } catch { /* private mode */ } }
let best = parseInt(lsGet(LS_BEST, '0'), 10) || 0;
let muted = lsGet(LS_MUTE, '0') === '1';

// ---------- palette ----------
const pal = {};
function readPalette() {
  const cs = getComputedStyle(document.documentElement);
  const v = (n) => cs.getPropertyValue(n).trim();
  pal.bg = v('--bg'); pal.bg2 = v('--bg2'); pal.ink = v('--ink'); pal.muted = v('--muted');
  pal.p = [null, v('--p1'), v('--p2')];
  const light = matchMedia('(prefers-color-scheme: light)').matches;
  pal.light = light;
  pal.tile = light ? '#e6dbc7' : '#2b2540';
  pal.tileEdge = light ? '#d8cbb3' : '#231e35';
  pal.rock = light ? '#7d7290' : '#4a4263';
  pal.rockHi = light ? '#9b91ad' : '#61587e';
  pal.rockLo = light ? '#5c536d' : '#2f2944';
  pal.shadow = light ? 'rgba(60,40,20,.18)' : 'rgba(0,0,0,.35)';
}
readPalette();
matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', readPalette);

// ---------- audio ----------
let actx = null;
let master = null;
function audio() {
  if (!actx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    actx = new AC();
    master = actx.createGain();
    master.gain.value = 0.5;
    master.connect(actx.destination);
  }
  if (actx.state === 'suspended') actx.resume();
  return actx;
}
function tone(freq, dur = 0.08, type = 'sine', vol = 0.2, slide = 0, delay = 0) {
  if (muted) return;
  const a = audio();
  if (!a) return;
  const t = a.currentTime + delay;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}
let noiseBuf = null;
function noise(dur = 0.25, vol = 0.25, freq = 900) {
  if (muted) return;
  const a = audio();
  if (!a) return;
  if (!noiseBuf) {
    noiseBuf = a.createBuffer(1, a.sampleRate * 0.5, a.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const s = a.createBufferSource();
  s.buffer = noiseBuf;
  const f = a.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.setValueAtTime(freq * 2, a.currentTime);
  f.frequency.exponentialRampToValueAtTime(freq / 4, a.currentTime + dur);
  const g = a.createGain();
  g.gain.setValueAtTime(vol, a.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + dur);
  s.connect(f); f.connect(g); g.connect(master);
  s.start(); s.stop(a.currentTime + dur);
}
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
let lastBlip = [0, 0, 0];
const sfx = {
  paint(id, streak) {
    const now = performance.now();
    if (now - lastBlip[id] < 45) return;
    lastBlip[id] = now;
    const base = id === 1 ? 392 : 294;
    const step = SCALE[Math.min(SCALE.length - 1, Math.floor(streak / 2) % SCALE.length)];
    tone(base * Math.pow(2, step / 12), 0.07, 'triangle', game && game.players[id - 1].cpu ? 0.06 : 0.12);
  },
  steal(id) { tone(id === 1 ? 520 : 390, 0.09, 'square', 0.05, 0.6); },
  splash() { noise(0.35, 0.35, 1400); tone(180, 0.25, 'sine', 0.25, 0.4); },
  bolt() { tone(500, 0.18, 'sawtooth', 0.08, 3); },
  spawn() { tone(880, 0.12, 'sine', 0.06, 1.5); },
  tick(hot) { tone(hot ? 1046 : 784, 0.05, 'square', 0.05); },
  go() { tone(523, 0.1, 'triangle', 0.2); tone(784, 0.18, 'triangle', 0.2, 1, 0.1); },
  win() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.22, 'triangle', 0.18, 1, i * 0.1)); },
  lose() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.25, 'sine', 0.18, 1, i * 0.12)); },
  click() { tone(660, 0.04, 'square', 0.04); },
};

// ---------- particles (preallocated pool) ----------
const PMAX = 360;
const px = new Float32Array(PMAX), py = new Float32Array(PMAX);
const pvx = new Float32Array(PMAX), pvy = new Float32Array(PMAX);
const plife = new Float32Array(PMAX), pmax = new Float32Array(PMAX);
const psize = new Float32Array(PMAX), pcol = new Uint8Array(PMAX);
let pnext = 0;
function burst(cx, cy, n, colorId, speed = 120, size = 4) {
  for (let k = 0; k < n; k++) {
    const i = pnext; pnext = (pnext + 1) % PMAX;
    const a = Math.random() * Math.PI * 2;
    const s = speed * (0.3 + Math.random() * 0.9);
    px[i] = cx; py[i] = cy;
    pvx[i] = Math.cos(a) * s; pvy[i] = Math.sin(a) * s;
    pmax[i] = plife[i] = 0.35 + Math.random() * 0.4;
    psize[i] = size * (0.5 + Math.random());
    pcol[i] = colorId;
  }
}

// ---------- layout ----------
let W = 0, H = 0, dpr = 1, cell = 20, ox = 0, oy = 0;
function resize() {
  const r = stage.getBoundingClientRect();
  const size = Math.max(200, Math.floor(Math.min(r.width, r.height)));
  dpr = Math.min(2, window.devicePixelRatio || 1);
  W = H = size;
  cv.style.width = size + 'px';
  cv.style.height = size + 'px';
  cv.width = Math.round(size * dpr);
  cv.height = Math.round(size * dpr);
  const cols = game ? game.cols : 13;
  cell = Math.floor((size - 8) / cols);
  ox = Math.floor((size - cell * cols) / 2);
  oy = ox;
}
new ResizeObserver(resize).observe(stage);

// ---------- game flow ----------
let game = null;
let mode = 'title'; // title | countdown | play | paused | end
let twoPlayer = false;
let level = 1;
let tally = [0, 0, 0];
let countdown = 0;
let shake = 0;
let paintAge = null; // seconds since each tile was painted
let lastSec = -1;
let seed = (Date.now() & 0xffff) + 1;

function newRound() {
  seed = (seed * 1103515245 + 12345) >>> 0;
  game = createGame({ seed: seed & 0x7fffffff, level, twoPlayer, duration: ROUND_SECONDS });
  paintAge = new Float32Array(game.n).fill(9);
  paintAge[game.players[0].y * game.cols + game.players[0].x] = 0;
  paintAge[game.players[1].y * game.cols + game.players[1].x] = 0;
  resize();
  mode = 'countdown';
  countdown = 2.4;
  lastSec = -1;
  $('name1').textContent = twoPlayer ? 'P1' : 'You';
  $('name2').textContent = twoPlayer ? 'P2' : 'Ink-bot';
  $('level').textContent = twoPlayer ? `Duel ${tally[1]}–${tally[2]}` : `Round ${level}`;
  $('hint').textContent = twoPlayer ? 'P1 WASD · P2 arrows · swipe your half' : 'Arrows / WASD or swipe to steer';
  hideOverlay();
  updateHud(true);
}

function startMode(two) {
  twoPlayer = two;
  level = 1;
  tally = [0, 0, 0];
  sfx.click();
  newRound();
}

function showOverlay(title, text, stats, buttons) {
  $('ovTitle').textContent = title;
  $('ovText').textContent = text;
  $('ovStats').innerHTML = stats.map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join('');
  const box = $('ovButtons');
  box.innerHTML = '';
  for (const [label, fn, primary] of buttons) {
    const b = document.createElement('button');
    b.textContent = label;
    if (primary) b.className = 'primary';
    b.addEventListener('click', () => { sfx.click(); fn(); });
    box.appendChild(b);
  }
  $('ovKeys').hidden = title !== 'Inkfield';
  overlay.hidden = false;
  const first = box.querySelector('button');
  if (first) setTimeout(() => first.focus(), 30);
}
function hideOverlay() { overlay.hidden = true; }

function titleScreen() {
  mode = 'title';
  showOverlay('Inkfield',
    'Roll across the field — every tile you touch turns your colour. Own more of it than your rival when the 45 seconds run out.',
    best ? [[best, 'best run (rounds won)']] : [],
    [['Solo vs Ink-bot', () => startMode(false), true], ['2 players', () => startMode(true)]]);
}

function pause() {
  if (mode !== 'play' && mode !== 'countdown') return;
  mode = 'paused';
  showOverlay('Paused', 'Take a breath. The ink can wait.', [],
    [['Resume', resume, true], ['Restart round', newRound], ['Menu', titleScreen]]);
}
function resume() {
  if (mode !== 'paused') return;
  hideOverlay();
  mode = countdown > 0 ? 'countdown' : 'play';
  last = performance.now();
}

function endRound() {
  mode = 'end';
  const s1 = Math.round(share(game, 1) * 100);
  const s2 = Math.round(share(game, 2) * 100);
  const w = game.winner;
  const stats = [[s1 + '%', twoPlayer ? 'P1' : 'you'], [s2 + '%', twoPlayer ? 'P2' : 'Ink-bot']];
  if (twoPlayer) {
    if (w) tally[w]++;
    sfx.win();
    const title = w ? `P${w} wins the field!` : 'Dead heat!';
    showOverlay(title, `Series: P1 ${tally[1]} – ${tally[2]} P2`, stats,
      [['Next duel', newRound, true], ['Menu', titleScreen]]);
    return;
  }
  if (w === 1) {
    const won = level;
    if (won > best) { best = won; lsSet(LS_BEST, best); }
    sfx.win();
    level++;
    showOverlay(`Round ${won} won!`, `Ink-bot gets faster and sharper in round ${level}.`,
      [...stats, [best, 'best']], [['Next round', newRound, true], ['Menu', titleScreen]]);
  } else if (w === 0) {
    sfx.click();
    showOverlay('Dead heat!', 'Exactly even — replay this round.', stats,
      [['Replay round', newRound, true], ['Menu', titleScreen]]);
  } else {
    sfx.lose();
    const won = level - 1;
    const isBest = won > 0 && won >= best;
    showOverlay('Out-inked!', won ? `You won ${won} round${won > 1 ? 's' : ''} this run.${isBest ? ' New best!' : ''}` : 'Ink-bot took this one. Grab splash bombs — they paint a whole patch!',
      [...stats, [best, 'best']], [['Try again', () => startMode(false), true], ['Menu', titleScreen]]);
  }
}

// ---------- HUD ----------
let hudPct1 = -1, hudPct2 = -1, hudTime = -1;
function updateHud(force) {
  if (!game) return;
  const a = Math.round(share(game, 1) * 100);
  const b = Math.round(share(game, 2) * 100);
  if (force || a !== hudPct1 || b !== hudPct2) {
    hudPct1 = a; hudPct2 = b;
    $('pct1').textContent = a + '%';
    $('pct2').textContent = b + '%';
    $('bar1').style.width = (share(game, 1) * 100) + '%';
    $('bar2').style.width = (share(game, 2) * 100) + '%';
  }
  const t = Math.ceil(game.duration - game.time);
  if (force || t !== hudTime) {
    hudTime = t;
    const el = $('timer');
    el.textContent = t;
    el.classList.toggle('hot', t <= 5 && mode === 'play');
  }
}

// ---------- events from logic ----------
function cx(x) { return ox + (x + 0.5) * cell; }
function cy(y) { return oy + (y + 0.5) * cell; }
function handleEvents() {
  const ev = game.events;
  for (let i = 0; i < ev.length; i++) {
    const e = ev[i];
    switch (e.type) {
      case 'paint':
      case 'steal': {
        paintAge[e.y * game.cols + e.x] = 0;
        const p = game.players[e.id - 1];
        if (e.type === 'steal') { burst(cx(e.x), cy(e.y), 7, e.id, cell * 4, cell * 0.12); sfx.steal(e.id); }
        else { burst(cx(e.x), cy(e.y), 3, e.id, cell * 2.5, cell * 0.09); sfx.paint(e.id, p.streak); }
        break;
      }
      case 'splash':
        shake = Math.min(14, shake + 9);
        burst(cx(e.x), cy(e.y), 40, e.id, cell * 9, cell * 0.16);
        sfx.splash();
        break;
      case 'bolt':
        burst(cx(e.x), cy(e.y), 18, 3, cell * 6, cell * 0.1);
        sfx.bolt();
        break;
      case 'spawn':
        burst(cx(e.x), cy(e.y), 10, 3, cell * 3, cell * 0.08);
        sfx.spawn();
        break;
      case 'over':
        break;
    }
  }
  ev.length = 0;
}

// ---------- drawing ----------
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h);
}
function drawBoard(time) {
  const { cols, rows, grid } = game;
  const pad = Math.max(1, cell * 0.06);
  const rad = cell * 0.22;
  ctx.fillStyle = pal.bg2;
  rr(ox - 4, oy - 4, cols * cell + 8, rows * cell + 8, 14);
  ctx.fill();
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      const v = grid[i];
      const X = ox + x * cell, Y = oy + y * cell;
      if (v === ROCK) {
        ctx.fillStyle = pal.rockLo;
        rr(X + pad, Y + pad + cell * 0.06, cell - pad * 2, cell - pad * 2, rad * 1.4); ctx.fill();
        ctx.fillStyle = pal.rock;
        rr(X + pad, Y + pad, cell - pad * 2, cell - pad * 2 - cell * 0.06, rad * 1.4); ctx.fill();
        ctx.fillStyle = pal.rockHi;
        rr(X + cell * 0.25, Y + cell * 0.2, cell * 0.28, cell * 0.14, cell * 0.07); ctx.fill();
        continue;
      }
      if (v <= 0) {
        ctx.fillStyle = pal.tile;
        rr(X + pad, Y + pad, cell - pad * 2, cell - pad * 2, rad); ctx.fill();
        continue;
      }
      const age = paintAge[i];
      // squash-and-settle pop when freshly painted
      let s = 1;
      if (age < 0.35) {
        const k = age / 0.35;
        s = k < 0.4 ? 0.55 + k * 1.6 : 1 + Math.sin((k - 0.4) / 0.6 * Math.PI) * 0.12 * (1 - k);
      }
      const sz = (cell - pad * 2) * s;
      const off = (cell - sz) / 2;
      ctx.fillStyle = pal.tile;
      if (s < 1) { rr(X + pad, Y + pad, cell - pad * 2, cell - pad * 2, rad); ctx.fill(); }
      ctx.fillStyle = pal.p[v];
      rr(X + off, Y + off, sz, sz, rad); ctx.fill();
      // glossy fleck
      ctx.fillStyle = 'rgba(255,255,255,.16)';
      rr(X + off + sz * 0.15, Y + off + sz * 0.14, sz * 0.32, sz * 0.12, sz * 0.06); ctx.fill();
    }
  }
  // pickups
  for (let k = 0; k < game.pickups.length; k++) {
    const p = game.pickups[k];
    const bob = Math.sin(time * 4 + p.x) * cell * 0.06;
    const X = cx(p.x), Y = cy(p.y) + bob;
    const r = cell * 0.32;
    ctx.fillStyle = pal.shadow;
    ctx.beginPath(); ctx.ellipse(X, cy(p.y) + cell * 0.3, r * 0.7, r * 0.22, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = pal.light ? '#fff' : '#f6f0ff';
    ctx.beginPath(); ctx.arc(X, Y, r * (1 + Math.sin(time * 6) * 0.05), 0, Math.PI * 2); ctx.fill();
    if (p.type === PICKUP_SPLASH) {
      ctx.fillStyle = '#5b8cff';
      ctx.beginPath();
      ctx.moveTo(X, Y - r * 0.7);
      ctx.bezierCurveTo(X + r * 0.65, Y - r * 0.05, X + r * 0.5, Y + r * 0.6, X, Y + r * 0.6);
      ctx.bezierCurveTo(X - r * 0.5, Y + r * 0.6, X - r * 0.65, Y - r * 0.05, X, Y - r * 0.7);
      ctx.fill();
    } else {
      ctx.fillStyle = '#f5b400';
      ctx.beginPath();
      ctx.moveTo(X + r * 0.15, Y - r * 0.72);
      ctx.lineTo(X - r * 0.42, Y + r * 0.1);
      ctx.lineTo(X - r * 0.02, Y + r * 0.1);
      ctx.lineTo(X - r * 0.18, Y + r * 0.72);
      ctx.lineTo(X + r * 0.42, Y - r * 0.12);
      ctx.lineTo(X + r * 0.02, Y - r * 0.12);
      ctx.closePath();
      ctx.fill();
    }
  }
}

function drawPlayer(p, time) {
  const fx = p.moving ? p.x + (p.tx - p.x) * p.t : p.x;
  const fy = p.moving ? p.y + (p.ty - p.y) * p.t : p.y;
  const X = ox + (fx + 0.5) * cell;
  const Y = oy + (fy + 0.5) * cell;
  const r = cell * 0.36;
  const d = p.dir >= 0 ? p.dir : (p.id === 1 ? 2 : 0);
  const dx = DIRS[d][0], dy = DIRS[d][1];
  // squash & stretch: stretch along motion mid-step, squash on landing
  let stretch = 1;
  if (p.moving) stretch = 1 + Math.sin(p.t * Math.PI) * 0.22;
  else stretch = 0.9 + Math.sin(time * 5 + p.id) * 0.04;
  const along = r * stretch, across = r / Math.sqrt(stretch);
  const rx = dx !== 0 ? along : across;
  const ry = dy !== 0 ? along : across;
  // boost trail
  if (p.boost > 0) {
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = pal.p[p.id];
    for (let k = 1; k <= 3; k++) {
      ctx.beginPath();
      ctx.ellipse(X - dx * cell * 0.22 * k, Y - dy * cell * 0.22 * k, rx * (1 - k * 0.2), ry * (1 - k * 0.2), 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = pal.shadow;
  ctx.beginPath(); ctx.ellipse(X, Y + r * 0.85, rx * 0.9, r * 0.28, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = pal.p[p.id];
  ctx.strokeStyle = pal.light ? 'rgba(0,0,0,.25)' : 'rgba(255,255,255,.55)';
  ctx.lineWidth = Math.max(1.5, cell * 0.06);
  ctx.beginPath(); ctx.ellipse(X, Y, rx, ry, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  // eyes look where it's heading
  const ex = dx * r * 0.32, ey = dy * r * 0.32 - (dy === 0 ? r * 0.12 : 0);
  const sep = r * 0.36;
  const blink = (Math.sin(time * 1.3 + p.id * 2) > 0.985) ? 0.2 : 1;
  for (const s of [-1, 1]) {
    const exx = X + ex + (dx === 0 ? s * sep : 0);
    const eyy = Y + ey + (dx !== 0 ? s * sep * 0.6 - r * 0.1 : 0);
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.ellipse(exx, eyy, r * 0.2, r * 0.24 * blink, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1b1726';
    ctx.beginPath(); ctx.arc(exx + dx * r * 0.07, eyy + dy * r * 0.07, r * 0.1 * Math.max(blink, 0.6), 0, Math.PI * 2); ctx.fill();
  }
}

function drawParticles(dt) {
  for (let i = 0; i < PMAX; i++) {
    if (plife[i] <= 0) continue;
    plife[i] -= dt;
    if (plife[i] <= 0) continue;
    pvx[i] *= 0.9; pvy[i] = pvy[i] * 0.9 + 260 * dt;
    px[i] += pvx[i] * dt; py[i] += pvy[i] * dt;
    const k = plife[i] / pmax[i];
    ctx.globalAlpha = k;
    ctx.fillStyle = pcol[i] === 3 ? '#ffd34d' : pal.p[pcol[i]];
    const s = psize[i] * (0.4 + k * 0.6);
    ctx.fillRect(px[i] - s / 2, py[i] - s / 2, s, s);
  }
  ctx.globalAlpha = 1;
}

function drawCountdown() {
  const n = Math.ceil(countdown - 0.4);
  const label = n > 0 ? String(n) : 'Go!';
  const k = (countdown - 0.4) % 1;
  ctx.save();
  ctx.fillStyle = pal.light ? 'rgba(42,34,54,.85)' : 'rgba(255,255,255,.92)';
  ctx.font = `800 ${Math.round(cell * 3 * (1 + (n > 0 ? k : 0) * 0.3))}px ui-rounded, system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, W / 2, H / 2);
  ctx.restore();
}

// ---------- main loop ----------
let last = performance.now();
let clock = 0;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.05) dt = 0.05;
  if (!game) { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H); return; }
  const live = mode === 'play' || mode === 'countdown';
  if (live) clock += dt;
  if (mode === 'countdown') {
    const before = Math.ceil(countdown - 0.4);
    countdown -= dt;
    const after = Math.ceil(countdown - 0.4);
    if (after !== before) { if (after > 0) sfx.tick(false); else sfx.go(); }
    if (countdown <= 0) { countdown = 0; mode = 'play'; }
  } else if (mode === 'play') {
    update(game, dt);
    handleEvents();
    const sec = Math.ceil(game.duration - game.time);
    if (sec !== lastSec) { if (sec <= 5 && sec > 0) sfx.tick(true); lastSec = sec; }
    if (game.over) endRound();
  }
  if (live) for (let i = 0; i < paintAge.length; i++) if (paintAge[i] < 9) paintAge[i] += dt;
  updateHud(false);

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (shake > 0) {
    ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    shake = Math.max(0, shake - dt * 40);
  }
  drawBoard(clock);
  drawPlayer(game.players[1], clock);
  drawPlayer(game.players[0], clock);
  drawParticles(live ? dt : 0);
  if (mode === 'countdown') drawCountdown();
}

// ---------- input ----------
const KEYS1 = { KeyW: 0, KeyD: 1, KeyS: 2, KeyA: 3 };
const KEYS2 = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3 };
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyM') { toggleMute(); return; }
  if (e.code === 'KeyP' || e.code === 'Escape') {
    if (mode === 'paused') resume(); else pause();
    e.preventDefault();
    return;
  }
  if (e.code === 'KeyR' && game && mode !== 'title') { newRound(); return; }
  if (!game || (mode !== 'play' && mode !== 'countdown')) return;
  let d = KEYS1[e.code];
  if (d !== undefined) { steer(game, 0, d); e.preventDefault(); return; }
  d = KEYS2[e.code];
  if (d !== undefined) { steer(game, twoPlayer ? 1 : 0, d); e.preventDefault(); }
});

const touches = new Map();
stage.addEventListener('pointerdown', (e) => {
  audio();
  const rect = stage.getBoundingClientRect();
  const who = twoPlayer && e.clientX > rect.left + rect.width / 2 ? 1 : 0;
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY, who });
  stage.setPointerCapture?.(e.pointerId);
});
stage.addEventListener('pointermove', (e) => {
  const t = touches.get(e.pointerId);
  if (!t || !game) return;
  const dx = e.clientX - t.x, dy = e.clientY - t.y;
  const th = Math.max(16, cell * 0.5);
  if (dx * dx + dy * dy < th * th) return;
  const d = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0);
  if (mode === 'play' || mode === 'countdown') steer(game, t.who, d);
  t.x = e.clientX; t.y = e.clientY;
});
const endTouch = (e) => touches.delete(e.pointerId);
stage.addEventListener('pointerup', endTouch);
stage.addEventListener('pointercancel', endTouch);

function toggleMute() {
  muted = !muted;
  lsSet(LS_MUTE, muted ? '1' : '0');
  const b = $('btnMute');
  b.classList.toggle('off', muted);
  b.setAttribute('aria-pressed', String(muted));
  if (!muted) sfx.click();
}
$('btnMute').classList.toggle('off', muted);
$('btnMute').setAttribute('aria-pressed', String(muted));
$('btnMute').addEventListener('click', toggleMute);
$('btnPause').addEventListener('click', () => { if (mode === 'paused') resume(); else pause(); });
$('btnRestart').addEventListener('click', () => { if (game && mode !== 'title') newRound(); });
$('btnSolo').addEventListener('click', () => startMode(false));
$('btn2p').addEventListener('click', () => startMode(true));
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
window.addEventListener('blur', () => pause());

// demo board behind the title screen
game = createGame({ seed: 4242, level: 1, twoPlayer: false });
paintAge = new Float32Array(game.n).fill(9);
resize();
titleScreen();
updateHud(true);
requestAnimationFrame(frame);
