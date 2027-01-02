import * as L from './logic.js';

const { W, H, GRAIN0, WALL, PLANK } = L;
const LABEL = 7; // extra rows under the grid for jar labels
const ROWS = H + LABEL;
const STEP = 1 / 60;

const $ = (id) => document.getElementById(id);
const cv = $('cv');
const ctx = cv.getContext('2d');
const off = document.createElement('canvas');
off.width = W; off.height = H;
const octx = off.getContext('2d');
const img = octx.createImageData(W, H);
const buf = new Uint32Array(img.data.buffer);
const bg = new Uint32Array(W * H);

const dark = matchMedia('(prefers-color-scheme: dark)');
const HEX = ['#f2b24a', '#ef6f6c', '#3fc1b0', '#a78bfa'];
const GLYPH = ['●', '▲', '■', '◆'];
const NAME = ['amber', 'coral', 'teal', 'violet'];

function rgb(hex) { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function pack(r, g, b) { return (255 << 24) | (Math.max(0, Math.min(255, b)) << 16) | (Math.max(0, Math.min(255, g)) << 8) | Math.max(0, Math.min(255, r)); }
const grainCol = new Uint32Array(16);
HEX.forEach((h, c) => { const [r, g, b] = rgb(h); [-26, -10, 6, 22].forEach((d, s) => { grainCol[c * 4 + s] = pack(r + d, g + d, b + d); }); });
let wallCol, plankCol;

function buildBg() {
  const isDark = dark.matches;
  const top = isDark ? [27, 19, 54] : [92, 70, 128];
  const bot = isDark ? [14, 9, 30] : [58, 40, 88];
  wallCol = isDark ? pack(74, 60, 112) : pack(140, 116, 170);
  plankCol = pack(255, 238, 200);
  const jt = game.wd.jarTop;
  for (let y = 0; y < H; y++) {
    const t = y / H;
    let r = top[0] + (bot[0] - top[0]) * t, g = top[1] + (bot[1] - top[1]) * t, b = top[2] + (bot[2] - top[2]) * t;
    for (let x = 0; x < W; x++) {
      let rr = r, gg = g, bb = b;
      if (y >= jt) {
        const k = game.colJar[x];
        if (k >= 0) { const [cr, cg, cb] = rgb(HEX[game.jars[k].color]); rr = rr * 0.82 + cr * 0.08; gg = gg * 0.82 + cg * 0.08; bb = bb * 0.82 + cb * 0.08; }
      }
      const n = ((x * 7 + y * 13) % 5) - 2; // subtle dither
      bg[y * W + x] = pack(rr + n, gg + n, bb + n);
    }
  }
  bgVersion = game.layoutVersion; bgColors = jarColorKey();
}
let bgVersion = -1, bgColors = '';
const jarColorKey = () => game.jars.map((j) => j.color).join('');

// ---------- state ----------
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
};
let best = +store.get('grainfall.best', 0) || 0;
let muted = store.get('grainfall.muted', '0') === '1';
let game = L.createGame((Math.random() * 1e9) | 0);
let mode = 'title'; // title | play | pause | over
let acc = 0, last = 0;
let shake = 0;
let flipFlash = 0, sealFlash = 0, levelBanner = 0;
const input = { move: 0, targetX: NaN, flip: false };
const keys = { left: false, right: false };

// ---------- particles (pooled) ----------
const PMAX = 400;
const px = new Float32Array(PMAX), py = new Float32Array(PMAX), pvx = new Float32Array(PMAX), pvy = new Float32Array(PMAX), plife = new Float32Array(PMAX), pmax = new Float32Array(PMAX);
const pcol = new Uint8Array(PMAX); // 0..3 grain colour, 4 white, 5 red
let pnext = 0;
function spawn(x, y, vx, vy, life, col) {
  const i = pnext; pnext = (pnext + 1) % PMAX;
  px[i] = x; py[i] = y; pvx[i] = vx; pvy[i] = vy; plife[i] = life; pmax[i] = life; pcol[i] = col;
}
function burst(x, y, n, col, speed) {
  for (let k = 0; k < n; k++) { const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random()); spawn(x, y, Math.cos(a) * s, Math.sin(a) * s - speed * 0.4, 0.5 + Math.random() * 0.6, col); }
}
const PCOL = [...HEX, '#fff3d6', '#ff4d4d'];

// ---------- audio ----------
let ac = null, master = null, noiseBuf = null;
function audio() {
  if (!ac) {
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      master = ac.createGain(); master.gain.value = muted ? 0 : 0.5; master.connect(ac.destination);
      noiseBuf = ac.createBuffer(1, ac.sampleRate * 0.5, ac.sampleRate);
      const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    } catch { ac = null; }
  }
  if (ac && ac.state === 'suspended') ac.resume();
  return ac;
}
function tone(freq, dur, type = 'sine', vol = 0.2, slide = 0, delay = 0) {
  if (!ac || muted) return;
  const t = ac.currentTime + delay;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, freq, vol = 0.15, q = 1) {
  if (!ac || muted) return;
  const t = ac.currentTime;
  const s = ac.createBufferSource(); s.buffer = noiseBuf;
  const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  const g = ac.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(master); s.start(t, Math.random() * 0.3); s.stop(t + dur + 0.02);
}
const PENT = [392, 440, 523.25, 587.33];
let lastGoodSfx = 0, lastBadSfx = 0;
const sfx = {
  good(c) { const n = performance.now(); if (n - lastGoodSfx < 70) return; lastGoodSfx = n; tone(PENT[c] * (1 + Math.min(game.mult - 1, 4) * 0.125), 0.07, 'triangle', 0.05); noise(0.05, 5000, 0.03, 2); },
  bad() { const n = performance.now(); if (n - lastBadSfx < 140) return; lastBadSfx = n; tone(110, 0.14, 'sawtooth', 0.07, 0.7); },
  flip() { noise(0.09, 1800, 0.12, 0.8); tone(660, 0.05, 'square', 0.03, 1.5); },
  seal(c) { const b = PENT[c]; [1, 1.25, 1.5, 2].forEach((m, i) => tone(b * m, 0.25, 'triangle', 0.12, 1, i * 0.07)); },
  level() { [523.25, 659.25, 783.99].forEach((f, i) => tone(f, 0.18, 'sine', 0.12, 1, i * 0.09)); },
  over() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.32, 'sawtooth', 0.07, 0.9, i * 0.14)); },
  click() { tone(880, 0.04, 'square', 0.03); },
};

// ---------- layout ----------
let scale = 4, dpr = 1;
function resize() {
  const st = $('stage');
  const aw = st.clientWidth - 4, ah = st.clientHeight - 30;
  scale = Math.max(2, Math.min(aw / W, ah / ROWS));
  dpr = Math.min(2, window.devicePixelRatio || 1);
  const cw = Math.floor(W * scale), ch = Math.floor(ROWS * scale);
  cv.style.width = cw + 'px'; cv.style.height = ch + 'px';
  cv.width = Math.floor(cw * dpr); cv.height = Math.floor(ch * dpr);
  draw();
}
addEventListener('resize', resize);

// ---------- rendering ----------
function draw() {
  if (bgVersion !== game.layoutVersion || bgColors !== jarColorKey()) buildBg();
  const wd = game.wd, cells = wd.cells, shade = wd.shade;
  buf.set(bg);
  for (let i = 0; i < cells.length; i++) {
    const v = cells[i];
    if (v === 0) continue;
    buf[i] = v >= GRAIN0 ? grainCol[(v - GRAIN0) * 4 + shade[i]] : v === PLANK ? plankCol : wallCol;
  }
  octx.putImageData(img, 0, 0);

  const s = scale * dpr;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = dark.matches ? '#0c0819' : '#3a2858';
  ctx.fillRect(0, 0, cv.width, cv.height);
  let sx = 0, sy = 0;
  if (shake > 0.01) { sx = (Math.random() - 0.5) * shake; sy = (Math.random() - 0.5) * shake; }
  ctx.setTransform(s, 0, 0, s, sx * s, sy * s);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(off, 0, 0);

  // plank glow
  const half = (L.PLANK_LEN - 1) / 2;
  const x0 = Math.round(game.plankX) - half, x1 = Math.round(game.plankX) + half;
  const yA = L.plankRow(0, L.PLANK_LEN, game.plankDir) + 1, yB = L.plankRow(L.PLANK_LEN - 1, L.PLANK_LEN, game.plankDir) + 1;
  ctx.lineCap = 'round';
  ctx.strokeStyle = `rgba(255,238,200,${0.18 + flipFlash * 0.5})`;
  ctx.lineWidth = 3 + flipFlash * 2;
  ctx.beginPath(); ctx.moveTo(x0 + 0.5, yA); ctx.lineTo(x1 + 0.5, yB); ctx.stroke();
  // low-end arrow
  const lowX = game.plankDir > 0 ? x1 + 0.5 : x0 + 0.5, lowY = game.plankDir > 0 ? yB : yA;
  ctx.fillStyle = 'rgba(255,238,200,0.85)';
  ctx.beginPath(); ctx.moveTo(lowX + game.plankDir * 2.6, lowY + 1.2); ctx.lineTo(lowX + game.plankDir * 0.6, lowY - 0.6); ctx.lineTo(lowX + game.plankDir * 0.6, lowY + 3); ctx.closePath(); ctx.fill();

  // spout
  const spx = game.spoutX + 0.5;
  ctx.fillStyle = HEX[game.color];
  ctx.globalAlpha = 0.25; ctx.beginPath(); ctx.arc(spx, 1, 5, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
  ctx.fillStyle = dark.matches ? '#e9dcff' : '#fff3d6';
  ctx.beginPath(); ctx.moveTo(spx - 4, -0.5); ctx.lineTo(spx + 4, -0.5); ctx.lineTo(spx + 1.5, 2.2); ctx.lineTo(spx - 1.5, 2.2); ctx.closePath(); ctx.fill();
  ctx.font = 'bold 4px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = HEX[game.color]; ctx.fillText(GLYPH[game.color], spx, 5.2);
  // next colour chip (top-left) and batch left
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; roundRect(2, 2, 17, 7, 2); ctx.fill();
  ctx.font = 'bold 3.2px system-ui, sans-serif'; ctx.textAlign = 'left';
  ctx.fillStyle = '#fff3d6'; ctx.fillText('NEXT', 3.2, 5.6);
  ctx.fillStyle = HEX[game.nextColor]; ctx.font = 'bold 4.2px system-ui, sans-serif'; ctx.fillText(GLYPH[game.nextColor], 12.5, 5.6);
  const frac = Math.max(0, game.batchLeft / game.params.batch);
  ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(3, 7.4, 15, 0.8);
  ctx.fillStyle = HEX[game.color]; ctx.fillRect(3, 7.4, 15 * frac, 0.8);

  // jar rims and labels
  const jt = wd.jarTop;
  for (let k = 0; k < game.jars.length; k++) {
    const j = game.jars[k];
    const col = HEX[j.color];
    const cx = (j.x0 + j.x1 + 1) / 2;
    ctx.fillStyle = col;
    ctx.globalAlpha = 0.9;
    ctx.fillRect(j.x0, jt - 0.6, j.x1 - j.x0 + 1, 0.6);
    ctx.globalAlpha = 1;
    ctx.fillRect(j.x0 + 1, H + 1, j.x1 - j.x0 - 1, LABEL - 2);
    ctx.fillStyle = 'rgba(20,10,30,0.8)';
    ctx.font = 'bold 4px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(GLYPH[j.color], cx, H + LABEL / 2 + 0.2);
    // fill gauge (how close to sealing)
    const total = j.good + j.bad;
    if (total > 0) {
      const p = j.good / total;
      ctx.fillStyle = 'rgba(20,10,30,0.35)'; ctx.fillRect(j.x0 + 2, H + LABEL - 2.2, j.x1 - j.x0 - 3, 0.7);
      ctx.fillStyle = p > 0.8 ? 'rgba(20,10,30,0.85)' : 'rgba(150,20,20,0.9)';
      ctx.fillRect(j.x0 + 2, H + LABEL - 2.2, (j.x1 - j.x0 - 3) * p, 0.7);
    }
  }
  if (sealFlash > 0) { ctx.fillStyle = `rgba(255,243,214,${sealFlash * 0.25})`; ctx.fillRect(0, 0, W, ROWS); }

  // particles
  for (let i = 0; i < PMAX; i++) {
    if (plife[i] <= 0) continue;
    ctx.globalAlpha = Math.min(1, plife[i] / pmax[i] * 1.5);
    ctx.fillStyle = PCOL[pcol[i]];
    ctx.fillRect(px[i] - 0.45, py[i] - 0.45, 0.9, 0.9);
  }
  ctx.globalAlpha = 1;

  if (levelBanner > 0 && mode === 'play') {
    ctx.globalAlpha = Math.min(1, levelBanner * 2);
    ctx.font = 'bold 7px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillStyle = '#fff3d6';
    ctx.fillText('Level ' + game.level, W / 2, 30 - (1 - Math.min(1, levelBanner)) * 3);
    ctx.font = 'bold 3.4px system-ui, sans-serif';
    ctx.fillStyle = '#b9aed6';
    ctx.fillText(levelNote(game.level), W / 2, 36);
    ctx.globalAlpha = 1;
  }
}
function levelNote(l) {
  if (l === 3) return 'A third jar appears';
  if (l === 4) return 'Sealed jars now swap colours!';
  if (l === 5) return 'Pegs scatter the sand';
  if (l === 6) return 'Four jars — stay sharp';
  return 'Faster flow';
}
function roundRect(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }

// ---------- HUD ----------
const elScore = $('score'), elLevel = $('level'), elPur = $('purity'), elMult = $('mult');
let hudScore = -1, hudLevel = -1, hudPur = -1, hudMult = -1;
function hud() {
  if (game.score !== hudScore) { hudScore = game.score; elScore.textContent = game.score; }
  if (game.level !== hudLevel) { hudLevel = game.level; elLevel.textContent = game.level; }
  const p = Math.round(game.purity);
  if (p !== hudPur) { hudPur = p; elPur.style.transform = `scaleX(${p / 100})`; elPur.classList.toggle('low', p < 35); }
  if (game.mult !== hudMult) { hudMult = game.mult; elMult.textContent = '×' + game.mult; }
}

// ---------- loop ----------
function update(dt) {
  input.move = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  if (input.move) input.targetX = NaN;
  L.updateGame(game, dt, input);
  input.flip = false;
  const ev = game.ev;
  if (ev.flipped) { flipFlash = 1; sfx.flip(); const half = (L.PLANK_LEN - 1) / 2; for (let k = 0; k < 6; k++) { spawn(game.plankX + (Math.random() * 2 - 1) * half, L.PLANK_Y, (Math.random() - 0.5) * 8, -6 - Math.random() * 6, 0.35, 4); } }
  if (ev.good) sfx.good(game.color);
  if (ev.bad) {
    sfx.bad();
    shake = Math.min(3, shake + ev.bad * 0.35);
    if (Math.random() < 0.6) spawn(ev.badX, game.wd.jarTop, (Math.random() - 0.5) * 14, -8 - Math.random() * 8, 0.45, 5);
  }
  for (const s of ev.seals) {
    const cx = (s.x0 + s.x1) / 2;
    for (let k = 0; k < 60; k++) spawn(s.x0 + Math.random() * (s.x1 - s.x0), game.wd.jarTop + Math.random() * L.JAR_H, (Math.random() - 0.5) * 20, -12 - Math.random() * 26, 0.6 + Math.random() * 0.7, s.color);
    burst(cx, game.wd.jarTop, 18, 4, 18);
    if (!s.auto) { sealFlash = 1; shake = Math.min(4, shake + 2); sfx.seal(s.color); }
  }
  if (ev.levelUp) { levelBanner = 2.2; sfx.level(); }
  if (game.over) gameOver();
}
function tickFx(dt) {
  shake *= Math.pow(0.02, dt);
  flipFlash = Math.max(0, flipFlash - dt * 5);
  sealFlash = Math.max(0, sealFlash - dt * 3);
  levelBanner = Math.max(0, levelBanner - dt);
  for (let i = 0; i < PMAX; i++) {
    if (plife[i] <= 0) continue;
    plife[i] -= dt; pvy[i] += 40 * dt; px[i] += pvx[i] * dt; py[i] += pvy[i] * dt;
  }
}
function frame(t) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (t - last) / 1000 || 0);
  last = t;
  if (mode === 'play') {
    acc += dt;
    let n = 0;
    while (acc >= STEP && n < 4) { update(STEP); acc -= STEP; n++; if (mode !== 'play') break; }
    if (n === 4) acc = 0;
  }
  tickFx(dt);
  draw();
  hud();
}

// ---------- flow ----------
const ov = { title: $('ovTitle'), pause: $('ovPause'), over: $('ovOver') };
function show(which) { for (const k in ov) ov[k].classList.toggle('hidden', k !== which); }
function start() {
  audio(); sfx.click();
  game = L.createGame((Math.random() * 1e9) | 0);
  acc = 0; shake = 0; levelBanner = 1.6; pnext = 0; plife.fill(0);
  input.targetX = NaN;
  mode = 'play'; show(null);
  const h = $('hint'); h.classList.remove('fade'); setTimeout(() => h.classList.add('fade'), 5000);
  cv.focus?.();
}
function pause() { if (mode !== 'play') return; mode = 'pause'; show('pause'); $('btnResume').focus(); }
function resume() { if (mode !== 'pause') return; audio(); mode = 'play'; acc = 0; show(null); }
function gameOver() {
  mode = 'over';
  sfx.over(); shake = 5;
  const isBest = game.score > best;
  if (isBest) { best = game.score; store.set('grainfall.best', String(best)); }
  $('finalScore').textContent = game.score;
  const m = Math.floor(game.time / 60), s = Math.floor(game.time % 60);
  $('finalInfo').textContent = `Level ${game.level} · ${game.sealsTotal} jar${game.sealsTotal === 1 ? '' : 's'} sealed · ${m}:${String(s).padStart(2, '0')}`;
  $('newBest').classList.toggle('hidden', !isBest);
  $('bestOver').textContent = best; $('bestTitle').textContent = best;
  setTimeout(() => { if (mode === 'over') { show('over'); $('btnAgain').focus(); } }, 700);
}
function setMute(m) {
  muted = m; store.set('grainfall.muted', m ? '1' : '0');
  const b = $('btnMute'); b.classList.toggle('off', m); b.setAttribute('aria-label', m ? 'Unmute sound (M)' : 'Mute sound (M)');
  if (master) master.gain.value = m ? 0 : 0.5;
}

$('btnPlay').onclick = start;
$('btnAgain').onclick = start;
$('btnRestart').onclick = start;
$('btnResume').onclick = resume;
$('btnPause').onclick = () => (mode === 'play' ? pause() : resume());
$('btnMute').onclick = () => { audio(); setMute(!muted); };
$('bestTitle').textContent = best;
setMute(muted);

addEventListener('keydown', (e) => {
  const k = e.key;
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') { keys.left = true; e.preventDefault(); }
  else if (k === 'ArrowRight' || k === 'd' || k === 'D') { keys.right = true; e.preventDefault(); }
  else if (k === ' ' || k === 'ArrowUp' || k === 'ArrowDown' || k === 'w' || k === 'W' || k === 's' || k === 'S') {
    if (e.target.tagName === 'BUTTON' && mode !== 'play') return;
    e.preventDefault();
    if (mode === 'play' && !e.repeat) input.flip = true;
    else if (mode === 'title' && k === ' ') start();
  }
  else if (k === 'p' || k === 'P' || k === 'Escape') { mode === 'play' ? pause() : resume(); }
  else if (k === 'r' || k === 'R') { if (mode !== 'title') start(); }
  else if (k === 'm' || k === 'M') { audio(); setMute(!muted); }
  else if (k === 'Enter' && mode === 'title') { e.preventDefault(); start(); }
});
addEventListener('keyup', (e) => {
  const k = e.key;
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') keys.left = false;
  if (k === 'ArrowRight' || k === 'd' || k === 'D') keys.right = false;
});
addEventListener('blur', () => { keys.left = keys.right = false; pause(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

// pointer: drag to slide (plank follows finger x), short tap to flip
let ptr = null;
function cellX(e) { const r = cv.getBoundingClientRect(); return ((e.clientX - r.left) / r.width) * W; }
cv.addEventListener('pointerdown', (e) => {
  if (mode !== 'play') return;
  audio();
  cv.setPointerCapture?.(e.pointerId);
  ptr = { id: e.pointerId, x: e.clientX, t: performance.now(), moved: false, offset: game.plankX - cellX(e) };
  e.preventDefault();
});
cv.addEventListener('pointermove', (e) => {
  if (!ptr || e.pointerId !== ptr.id || mode !== 'play') return;
  if (Math.abs(e.clientX - ptr.x) > 6) ptr.moved = true;
  if (ptr.moved) input.targetX = cellX(e) + ptr.offset;
});
function endPtr(e) {
  if (!ptr || e.pointerId !== ptr.id) return;
  if (!ptr.moved && performance.now() - ptr.t < 300 && mode === 'play') input.flip = true;
  ptr = null;
}
cv.addEventListener('pointerup', endPtr);
cv.addEventListener('pointercancel', (e) => { ptr = null; });
dark.addEventListener?.('change', () => { bgVersion = -1; });

resize();
requestAnimationFrame(frame);
