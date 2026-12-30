// Rune Rain — rendering, input, audio. Game rules live in logic.js.
import * as L from './logic.js';

const $ = (id) => document.getElementById(id);
const cv = $('cv'), ctx = cv.getContext('2d');
const stage = $('stage');
const ui = {
  score: $('score'), combo: $('combo'), level: $('level'), lives: $('lives'),
  overlay: $('overlay'), title: $('ovTitle'), text: $('ovText'), legend: $('ovLegend'), stats: $('ovStats'),
  best: $('best'), play: $('playBtn'), restart: $('restartBtn'), mute: $('muteBtn'), pause: $('pauseBtn'), kbd: $('kbd'),
};
const BEST_KEY = 'runeRain.best', MUTE_KEY = 'runeRain.muted';
let best = +localStorage.getItem(BEST_KEY) || 0;
let muted = localStorage.getItem(MUTE_KEY) === '1';
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

let g = null, mode = 'title';
let scale = 1, offX = 0, offY = 0, worldW = 100, cw = 0, ch = 0, dpr = 1;
let shake = 0, flash = 0, flashColor = '#ff6b8b', cracks = 0, levelBanner = 0;
const wob = new Float32Array(L.MAX_WORDS);

// ---------- audio ----------
let ac = null, master = null;
function audio() {
  if (!ac) {
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      master = ac.createGain(); master.gain.value = muted ? 0 : 0.5; master.connect(ac.destination);
    } catch { ac = null; }
  }
  if (ac && ac.state === 'suspended') ac.resume();
  return ac;
}
function tone(freq, dur, type = 'sine', vol = 0.3, delay = 0, slide = 0) {
  if (!ac || muted) return;
  const t = ac.currentTime + delay;
  const o = ac.createOscillator(), gn = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
  gn.gain.setValueAtTime(0.0001, t);
  gn.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(gn); gn.connect(master); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol = 0.3, freq = 800) {
  if (!ac || muted) return;
  const len = Math.floor(ac.sampleRate * dur), buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), gn = ac.createGain();
  f.type = 'lowpass'; f.frequency.value = freq; gn.gain.value = vol;
  s.buffer = buf; s.connect(f); f.connect(gn); gn.connect(master); s.start();
}
const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28, 31];
const note = (n) => 392 * 2 ** (n / 12);
const sfx = {
  hit: (i) => tone(note(PENTA[Math.min(i, PENTA.length - 1)]), 0.09, 'triangle', 0.22),
  clear: (kind) => {
    const base = kind === 1 ? 7 : kind === 3 ? 4 : kind === 2 ? 0 : 12;
    [0, 4, 7, 12].forEach((n, k) => tone(note(base + n), 0.5 - k * 0.06, 'sine', 0.16, k * 0.045));
    tone(note(base - 12), 0.9, 'sine', 0.12); // bell body
  },
  nova: () => { noise(0.6, 0.35, 2400); tone(110, 0.8, 'sawtooth', 0.12, 0, 0.3); },
  miss: () => tone(150, 0.13, 'square', 0.12, 0, 0.7),
  breach: () => { noise(0.45, 0.5, 500); tone(70, 0.5, 'sine', 0.4, 0, 0.5); },
  level: () => [0, 7, 12, 19].forEach((n, k) => tone(note(n), 0.35, 'triangle', 0.14, k * 0.08)),
  over: () => [12, 7, 3, 0].forEach((n, k) => tone(note(n - 12), 0.5, 'triangle', 0.18, k * 0.16)),
};
function setMuted(m) {
  muted = m; localStorage.setItem(MUTE_KEY, m ? '1' : '0');
  ui.mute.textContent = m ? '🔇' : '🔊'; ui.mute.setAttribute('aria-label', m ? 'Unmute sound' : 'Mute sound');
  if (master) master.gain.value = m ? 0 : 0.5;
}

// ---------- particles / effects (fixed pools) ----------
const PMAX = 400;
const px = new Float32Array(PMAX), py = new Float32Array(PMAX), pvx = new Float32Array(PMAX), pvy = new Float32Array(PMAX);
const plife = new Float32Array(PMAX), pmax = new Float32Array(PMAX), psize = new Float32Array(PMAX);
const pcol = new Uint8Array(PMAX); let pnext = 0;
const COLORS = ['#ffc96b', '#88e1ff', '#d49bff', '#ff6b8b', '#ffffff', '#b8f2a0'];
function burst(x, y, n, col, speed = 30, size = 0.9) {
  for (let i = 0; i < n; i++) {
    const k = pnext; pnext = (pnext + 1) % PMAX;
    const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random());
    px[k] = x; py[k] = y; pvx[k] = Math.cos(a) * s; pvy[k] = Math.sin(a) * s - speed * 0.3;
    pmax[k] = plife[k] = 0.4 + Math.random() * 0.6; psize[k] = size * (0.5 + Math.random()); pcol[k] = col;
  }
}
const BMAX = 8; // bolts from the tower to a letter
const bx = new Float32Array(BMAX), by = new Float32Array(BMAX), blife = new Float32Array(BMAX); let bnext = 0;
const TMAX = 10; // floating score text
const pops = Array.from({ length: TMAX }, () => ({ x: 0, y: 0, life: 0, text: '', col: 0 })); let tnext = 0;
function popText(x, y, text, col) { const p = pops[tnext]; tnext = (tnext + 1) % TMAX; p.x = x; p.y = y; p.life = 1; p.text = text; p.col = col; }

// ---------- background ----------
let sky = null, wallCanvas = null;
const STARS = Array.from({ length: 90 }, () => ({ x: Math.random(), y: Math.random() * 0.8, r: Math.random() * 1.4 + 0.3, t: Math.random() * 6 }));
const RAIN = Array.from({ length: 50 }, () => ({ x: Math.random(), y: Math.random(), s: 0.6 + Math.random() }));
function towerX() { return worldW / 2; }
const TOWER_TOP = L.GROUND - 9;

function resize() {
  const r = stage.getBoundingClientRect();
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  cw = Math.max(1, r.width); ch = Math.max(1, r.height);
  cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr);
  scale = ch / 100;
  worldW = cw / scale;
  offX = 0; offY = 0;
  if (worldW > 170) { worldW = 170; offX = (cw - 170 * scale) / 2; }
  if (worldW < 56) { worldW = 56; scale = cw / 56; offY = ch - 100 * scale; }
  if (g) L.setWidth(g, worldW);
  sky = ctx.createLinearGradient(0, 0, 0, ch);
  const light = matchMedia('(prefers-color-scheme: light)').matches;
  sky.addColorStop(0, light ? '#4b3f8c' : '#0d0b22'); sky.addColorStop(0.65, light ? '#7d6bbf' : '#2a1f55'); sky.addColorStop(1, light ? '#c99fd0' : '#4a2c5e');
  buildWall();
}
function buildWall() {
  wallCanvas = document.createElement('canvas');
  const w = Math.ceil(worldW * scale * dpr), h = Math.ceil((100 - L.GROUND + 2) * scale * dpr);
  wallCanvas.width = Math.max(1, w); wallCanvas.height = Math.max(1, h);
  const c = wallCanvas.getContext('2d'); const u = scale * dpr;
  c.fillStyle = '#3a2f52'; c.fillRect(0, 0, w, h);
  const bh = 2.6 * u, bw = 7 * u;
  for (let row = 0; row * bh < h; row++) {
    for (let x = -(row % 2) * bw / 2; x < w; x += bw) {
      const shade = 70 + ((x * 7 + row * 13) % 17);
      c.fillStyle = `rgb(${shade - 12},${shade - 22},${shade + 12})`;
      c.fillRect(x + 0.25 * u, row * bh + 0.25 * u, bw - 0.5 * u, bh - 0.5 * u);
    }
  }
  c.fillStyle = 'rgba(255,201,107,.35)'; c.fillRect(0, 0, w, 0.5 * u);
}

// ---------- drawing ----------
const KIND_FILL = { plain: '#2d2557', gold: '#5a4210', frost: '#173f57', nova: '#43215f' };
const KIND_EDGE = { plain: '#8b7fd0', gold: '#ffc96b', frost: '#88e1ff', nova: '#d49bff' };
function wx(x) { return (offX + x * scale) * dpr; }
function wy(y) { return (offY + y * scale) * dpr; }

function draw(t) {
  const u = scale * dpr;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = sky; ctx.fillRect(0, 0, cv.width, cv.height);
  let sx = 0, sy = 0;
  if (shake > 0 && !reduceMotion) { sx = (Math.random() - 0.5) * shake * u; sy = (Math.random() - 0.5) * shake * u; }
  ctx.translate(sx, sy);
  // stars + moon
  for (const s of STARS) {
    ctx.globalAlpha = 0.35 + 0.35 * Math.sin(t * 1.3 + s.t);
    ctx.fillStyle = '#fff'; ctx.fillRect(s.x * cv.width, s.y * cv.height, s.r * dpr, s.r * dpr);
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(255,240,210,.9)';
  ctx.beginPath(); ctx.arc(wx(worldW * 0.82), wy(14), 5 * u, 0, 7); ctx.fill();
  ctx.fillStyle = sky; ctx.beginPath(); ctx.arc(wx(worldW * 0.82 + 2), wy(13), 4.6 * u, 0, 7); ctx.fill();
  // rain (faster when level is high; slower under frost)
  const frost = g && g.frost > 0;
  ctx.strokeStyle = frost ? 'rgba(170,230,255,.35)' : 'rgba(180,170,255,.18)'; ctx.lineWidth = dpr;
  ctx.beginPath();
  const rs = (g ? L.fallSpeed(g.level) : 6) * (frost ? 0.35 : 1) * 0.06;
  for (const r of RAIN) {
    const y = ((r.y + t * rs * r.s) % 1) * cv.height, x = r.x * cv.width;
    ctx.moveTo(x, y); ctx.lineTo(x - 2 * dpr, y + 10 * dpr * r.s);
  }
  ctx.stroke();

  // wall + tower
  if (wallCanvas) ctx.drawImage(wallCanvas, wx(0), wy(L.GROUND));
  drawCracks(u);
  drawTower(u, t);

  if (g) drawWords(u, t);

  // bolts
  ctx.lineCap = 'round';
  for (let i = 0; i < BMAX; i++) {
    if (blife[i] <= 0) continue;
    ctx.globalAlpha = blife[i] / 0.14; ctx.strokeStyle = '#ffe3a6'; ctx.lineWidth = 0.5 * u;
    ctx.beginPath(); ctx.moveTo(wx(towerX()), wy(TOWER_TOP - 2));
    const mx = (towerX() + bx[i]) / 2 + (Math.random() - 0.5) * 6, my = (TOWER_TOP + by[i]) / 2;
    ctx.lineTo(wx(mx), wy(my)); ctx.lineTo(wx(bx[i]), wy(by[i])); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // particles
  for (let i = 0; i < PMAX; i++) {
    if (plife[i] <= 0) continue;
    ctx.globalAlpha = plife[i] / pmax[i]; ctx.fillStyle = COLORS[pcol[i]];
    const s = psize[i] * u; ctx.fillRect(wx(px[i]) - s / 2, wy(py[i]) - s / 2, s, s);
  }
  // pops
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `800 ${Math.round(3.6 * u)}px ui-rounded, system-ui, sans-serif`;
  for (const p of pops) {
    if (p.life <= 0) continue;
    ctx.globalAlpha = Math.min(1, p.life * 2); ctx.fillStyle = COLORS[p.col];
    ctx.fillText(p.text, wx(p.x), wy(p.y));
  }
  ctx.globalAlpha = 1;
  if (levelBanner > 0 && g) {
    ctx.globalAlpha = Math.min(1, levelBanner);
    ctx.font = `900 ${Math.round(8 * u)}px ui-rounded, system-ui, sans-serif`;
    ctx.fillStyle = '#ffc96b'; ctx.fillText('Level ' + g.level, wx(worldW / 2), wy(42));
    ctx.globalAlpha = 1;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (flash > 0) { ctx.globalAlpha = flash * 0.35; ctx.fillStyle = flashColor; ctx.fillRect(0, 0, cv.width, cv.height); ctx.globalAlpha = 1; }
  if (frost) { ctx.globalAlpha = Math.min(1, g.frost) * 0.12; ctx.fillStyle = '#88e1ff'; ctx.fillRect(0, 0, cv.width, cv.height); ctx.globalAlpha = 1; }
}

function drawCracks(u) {
  if (!cracks) return;
  ctx.strokeStyle = 'rgba(20,10,30,.85)'; ctx.lineWidth = 0.5 * u;
  for (let c = 0; c < cracks; c++) {
    const x0 = worldW * (0.2 + 0.3 * c);
    ctx.beginPath(); ctx.moveTo(wx(x0), wy(L.GROUND));
    ctx.lineTo(wx(x0 + 1.5), wy(L.GROUND + 2.5)); ctx.lineTo(wx(x0 - 1), wy(L.GROUND + 4.5)); ctx.lineTo(wx(x0 + 2), wy(L.GROUND + 7));
    ctx.stroke();
  }
}
function drawTower(u, t) {
  const x = towerX();
  ctx.fillStyle = '#4b3d6b';
  ctx.beginPath();
  ctx.moveTo(wx(x - 5), wy(L.GROUND)); ctx.lineTo(wx(x - 4), wy(TOWER_TOP)); ctx.lineTo(wx(x), wy(TOWER_TOP - 6));
  ctx.lineTo(wx(x + 4), wy(TOWER_TOP)); ctx.lineTo(wx(x + 5), wy(L.GROUND)); ctx.closePath(); ctx.fill();
  // bell window glow
  const glow = 0.6 + 0.4 * Math.sin(t * 2) + (g && g.target >= 0 ? 0.4 : 0);
  ctx.fillStyle = `rgba(255,201,107,${Math.min(1, glow)})`;
  ctx.beginPath(); ctx.arc(wx(x), wy(TOWER_TOP + 3), 2 * u, Math.PI, 0); ctx.lineTo(wx(x + 2), wy(TOWER_TOP + 6)); ctx.lineTo(wx(x - 2), wy(TOWER_TOP + 6)); ctx.fill();
  ctx.fillStyle = '#2a1f40';
  ctx.beginPath(); ctx.arc(wx(x), wy(TOWER_TOP + 3.6), 1.1 * u, Math.PI, 0); ctx.lineTo(wx(x + 1.4), wy(TOWER_TOP + 5.2)); ctx.lineTo(wx(x - 1.4), wy(TOWER_TOP + 5.2)); ctx.fill();
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function drawWords(u, t) {
  const fs = Math.round(L.FONT * u);
  ctx.font = `700 ${fs}px ui-monospace, "SF Mono", Menlo, Consolas, monospace`;
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  const cwp = L.CHAR_W * u;
  for (let i = 0; i < g.words.length; i++) {
    const w = g.words[i];
    if (!w.active) continue;
    const targeted = g.target === i;
    const danger = Math.max(0, (w.y - 60) / (L.GROUND - 60));
    const s = 1 + wob[i] * 0.18;
    const cx = wx(w.x + w.w / 2), cy = wy(w.y);
    const bw = w.w * u * s, bh = (L.FONT + 2.2) * u * (2 - s);
    ctx.save();
    ctx.translate(cx, cy);
    if (danger > 0 && !reduceMotion) ctx.translate((Math.random() - 0.5) * danger * 0.6 * u, 0);
    ctx.fillStyle = KIND_FILL[w.kind];
    if (targeted) { ctx.shadowColor = '#ffc96b'; ctx.shadowBlur = 14 * dpr; }
    else if (w.kind !== 'plain') { ctx.shadowColor = KIND_EDGE[w.kind]; ctx.shadowBlur = (6 + 4 * Math.sin(t * 5 + i)) * dpr; }
    roundRect(-bw / 2, -bh / 2, bw, bh, 1.4 * u); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = (targeted ? 0.55 : 0.3) * u;
    ctx.strokeStyle = targeted ? '#ffc96b' : danger > 0.5 ? '#ff6b8b' : KIND_EDGE[w.kind];
    ctx.stroke();
    // letters
    const x0 = -(w.text.length * cwp) / 2;
    for (let k = 0; k < w.text.length; k++) {
      const done = k < w.progress;
      ctx.fillStyle = done ? 'rgba(255,201,107,.55)' : (targeted && k === w.progress ? '#ffe9b8' : '#f4eeff');
      ctx.fillText(w.text[k], x0 + k * cwp, done ? -0.4 * u : 0.15 * u);
    }
    ctx.restore();
  }
}

// ---------- game flow ----------
function newGame() {
  audio();
  g = L.createGame((Math.random() * 2 ** 32) >>> 0, worldW);
  cracks = 0; shake = 0; flash = 0; levelBanner = 1.5; wob.fill(0);
  plife.fill(0); blife.fill(0); for (const p of pops) p.life = 0;
  mode = 'play'; hideOverlay(); updateHud(true); lastHint = null; updateKeys();
}
function letterPos(i, k) {
  const w = g.words[i];
  return [w.x + w.w / 2 - (w.text.length * L.CHAR_W) / 2 + (k + 0.5) * L.CHAR_W, w.y];
}
function handleEvents() {
  for (const e of g.events) {
    if (e.type === 'hit') {
      const [x, y] = letterPos(e.a, e.b - 1);
      bx[bnext] = x; by[bnext] = y; blife[bnext] = 0.14; bnext = (bnext + 1) % BMAX;
      burst(x, y, 6, 0, 22, 0.7); wob[e.a] = 1; sfx.hit(e.b - 1);
    } else if (e.type === 'clear') {
      const w = g.words[e.a];
      const cx = w.x + w.w / 2, col = e.c === 1 ? 0 : e.c === 2 ? 2 : e.c === 3 ? 1 : 4;
      burst(cx, w.y, 26 + w.text.length * 3, col, 40, 1.1); burst(cx, w.y, 10, 0, 18, 0.6);
      popText(cx, w.y - 4, '+' + e.b, col);
      shake = Math.max(shake, 1.2); sfx.clear(e.c);
      if (e.c === 2) { sfx.nova(); flashColor = '#d49bff'; flash = 1; shake = 3; }
      if (e.c === 3) { popText(cx, w.y - 9, 'FROST', 1); }
    } else if (e.type === 'shatter') {
      const w = g.words[e.a];
      burst(w.x + w.w / 2, w.y, 20, 2, 35, 1);
    } else if (e.type === 'miss') {
      sfx.miss(); flashColor = '#ff6b8b'; flash = Math.max(flash, 0.35);
      if (e.a >= 0) wob[e.a] = -0.6;
    } else if (e.type === 'breach') {
      burst(e.b, L.GROUND, 40, 3, 45, 1.2); burst(e.b, L.GROUND, 20, 4, 25, 0.8);
      shake = 4; flashColor = '#ff6b8b'; flash = 1; cracks = Math.min(3, cracks + 1); sfx.breach();
    } else if (e.type === 'level') {
      levelBanner = 1.8; sfx.level();
    } else if (e.type === 'over') {
      gameOver();
    }
  }
  updateHud();
  updateKeys();
}

let hudCache = '';
function updateHud(force) {
  if (!g) return;
  const sig = g.score + '|' + g.combo + '|' + g.level + '|' + g.lives;
  if (!force && sig === hudCache) return;
  hudCache = sig;
  ui.score.textContent = g.score; ui.combo.textContent = g.combo ? '×' + g.combo : '0';
  ui.level.textContent = g.level; ui.lives.textContent = '♦'.repeat(Math.max(0, g.lives)) + '◇'.repeat(3 - Math.max(0, g.lives));
}

function gameOver() {
  mode = 'over';
  sfx.over();
  const newBest = g.score > best;
  if (newBest) { best = g.score; localStorage.setItem(BEST_KEY, String(best)); }
  const mins = Math.max(g.time / 60, 1 / 60);
  let chars = 0; // rough words-per-minute from correct keystrokes
  chars = g.hits;
  showOverlay(newBest ? 'New best!' : 'The tower falls', newBest ? 'The bells ring your name across the valley.' : 'Three runes broke through the wall.', [
    ['Score', g.score], ['Runes', g.cleared], ['Best combo', '×' + g.bestCombo], ['Accuracy', Math.round(L.accuracy(g) * 100) + '%'],
    ['Level', g.level], ['WPM', Math.round(chars / 5 / mins)],
  ], 'Play again');
}

function showOverlay(title, text, stats, playLabel, showRestart = false) {
  ui.title.textContent = title; ui.text.textContent = text;
  ui.legend.hidden = !!stats && mode !== 'title';
  if (stats) {
    ui.stats.hidden = false; ui.stats.replaceChildren(...stats.map(([k, v]) => {
      const d = document.createElement('div'); const s = document.createElement('span'); s.textContent = k;
      const b = document.createElement('b'); b.textContent = v; d.append(s, b); return d;
    }));
  } else ui.stats.hidden = true;
  ui.best.textContent = best;
  ui.play.textContent = playLabel; ui.restart.hidden = !showRestart;
  ui.overlay.hidden = false;
  ui.play.focus({ preventScroll: true });
}
function hideOverlay() { ui.overlay.hidden = true; cv.focus?.(); }

function pause() {
  if (mode !== 'play') return;
  mode = 'paused';
  showOverlay('Paused', 'The runes hang in the air, waiting.', null, 'Resume', true);
}
function resume() { if (mode === 'paused') { mode = 'play'; hideOverlay(); last = performance.now(); } }
function primary() {
  if (mode === 'paused') resume(); else newGame();
}

// ---------- input ----------
function letter(ch) {
  if (mode !== 'play') return;
  L.typeKey(g, ch);
  handleEvents();
}
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key;
  if (mode === 'play') {
    if (k.length === 1 && /[a-z]/i.test(k)) { e.preventDefault(); letter(k); return; }
    if (k === 'Backspace' || k === 'Delete') { e.preventDefault(); L.release(g); updateKeys(); return; }
    if (k === 'Escape' || k === ' ' || k === 'Enter') { e.preventDefault(); pause(); return; }
  } else {
    if (k === 'Escape' && mode === 'paused') { e.preventDefault(); resume(); return; }
    if (k === 'm' || k === 'M') { setMuted(!muted); return; }
    if ((k === 'Enter' || k === ' ') && document.activeElement?.tagName !== 'BUTTON') { e.preventDefault(); primary(); }
    if (k === 'r' && mode === 'paused') newGame();
  }
});
ui.play.addEventListener('click', primary);
ui.restart.addEventListener('click', newGame);
ui.mute.addEventListener('click', () => { audio(); setMuted(!muted); ui.mute.blur(); });
ui.pause.addEventListener('click', () => { ui.pause.blur(); mode === 'play' ? pause() : resume(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
addEventListener('blur', pause);

// on-screen keyboard
const keyEls = {};
for (const row of ['qwertyuiop', 'asdfghjkl', 'zxcvbnm⌫']) {
  const r = document.createElement('div'); r.className = 'krow';
  for (const c of row) {
    const b = document.createElement('button');
    b.className = 'key' + (c === '⌫' ? ' wide' : ''); b.textContent = c; b.type = 'button'; b.tabIndex = -1;
    b.setAttribute('aria-label', c === '⌫' ? 'Let go of rune' : c);
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault(); audio();
      b.classList.add('down'); setTimeout(() => b.classList.remove('down'), 90);
      if (c === '⌫') { if (g && mode === 'play') { L.release(g); updateKeys(); } } else letter(c);
    });
    keyEls[c] = b; r.append(b);
  }
  ui.kbd.append(r);
}
let lastHint = null;
function updateKeys() {
  if (!document.body.classList.contains('touch')) return;
  const h = g && mode === 'play' ? L.hintLetters(g) : '';
  if (h === lastHint) return;
  lastHint = h;
  for (const c in keyEls) keyEls[c].classList.toggle('hot', c !== '⌫' && h.includes(c));
}
function enableTouch() {
  if (document.body.classList.contains('touch')) return;
  document.body.classList.add('touch'); lastHint = null; requestAnimationFrame(resize);
}
if (matchMedia('(pointer: coarse)').matches) enableTouch();
addEventListener('touchstart', enableTouch, { passive: true, once: true });

// ---------- loop ----------
let last = performance.now(), hintTimer = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const t = now / 1000;
  if (mode === 'play') {
    L.step(g, dt);
    if (g.events.length) handleEvents();
    hintTimer += dt; if (hintTimer > 0.25) { hintTimer = 0; updateKeys(); }
  }
  if (mode !== 'paused') {
    for (let i = 0; i < PMAX; i++) {
      if (plife[i] <= 0) continue;
      plife[i] -= dt; px[i] += pvx[i] * dt; py[i] += pvy[i] * dt; pvy[i] += 60 * dt; pvx[i] *= 0.98;
    }
    for (let i = 0; i < BMAX; i++) if (blife[i] > 0) blife[i] -= dt;
    for (const p of pops) if (p.life > 0) { p.life -= dt * 1.2; p.y -= 8 * dt; }
    for (let i = 0; i < wob.length; i++) wob[i] *= Math.max(0, 1 - dt * 12);
    shake = Math.max(0, shake - dt * 10); flash = Math.max(0, flash - dt * 3); levelBanner = Math.max(0, levelBanner - dt);
  }
  draw(t);
  requestAnimationFrame(frame);
}

new ResizeObserver(resize).observe(stage);
resize();
setMuted(muted);
ui.best.textContent = best;
ui.overlay.hidden = false;
requestAnimationFrame(frame);
