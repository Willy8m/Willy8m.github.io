import { CFG, MOTE, THORN, SUN, EV, createGame, step, resize, worldSize, UPGRADES, upgradeCost, normalizeSave, buyUpgrade, modsFromLevels, dayKey, dailySeed, normalizeDaily } from './logic.js';
import { sfx, unlock, isMuted, setMuted } from './audio.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');
const BEST_KEY = 'lumen-lasso:best';
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const SAVE_KEY = 'lumen-lasso:upgrades';
let best = 0;
try { best = +localStorage.getItem(BEST_KEY) || 0; } catch { /* ignore */ }
let save = normalizeSave(null);
try { save = normalizeSave(JSON.parse(localStorage.getItem(SAVE_KEY) || 'null')); } catch { /* ignore */ }
const DAILY_KEY = 'lumen-lasso:daily';
let mode = 'free'; // free | daily
let dailyBestCache = 0;
function loadDaily() {
  try { return normalizeDaily(JSON.parse(localStorage.getItem(DAILY_KEY) || 'null'), dayKey()); } catch { return normalizeDaily(null, dayKey()); }
}
function saveDaily(d) { try { localStorage.setItem(DAILY_KEY, JSON.stringify(d)); } catch { /* ignore */ } }
function persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* ignore */ } }

// ---------- view / sizing ----------
let cssW = 0, cssH = 0, dpr = 1, scale = 1, bgLayer = null;
let state = 'title'; // title | play | paused | over
let game = null;
let seed = (Date.now() & 0xffff) + 1;

function layout() {
  cssW = innerWidth; cssH = innerHeight;
  dpr = Math.min(2, devicePixelRatio || 1);
  canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr);
  const ws = worldSize(cssW, cssH);
  scale = cssW / ws.w;
  if (game) resize(game, ws.w, ws.h);
  buildBackground();
}

function buildBackground() {
  bgLayer = document.createElement('canvas');
  bgLayer.width = canvas.width; bgLayer.height = canvas.height;
  const b = bgLayer.getContext('2d');
  const W = bgLayer.width, H = bgLayer.height;
  const g = b.createRadialGradient(W * 0.5, H * 1.1, 0, W * 0.5, H * 0.6, Math.max(W, H) * 0.9);
  g.addColorStop(0, '#2a2068'); g.addColorStop(0.55, '#141038'); g.addColorStop(1, '#0a0820');
  b.fillStyle = g; b.fillRect(0, 0, W, H);
  // stars
  let s = 1234;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const n = Math.round((W * H) / (9000 * dpr));
  for (let i = 0; i < n; i++) {
    b.globalAlpha = 0.15 + r() * 0.5;
    b.fillStyle = r() < 0.2 ? '#ffe8b0' : '#cfd6ff';
    b.fillRect(r() * W, r() * H * 0.8, dpr * (r() < 0.1 ? 2 : 1), dpr * (r() < 0.1 ? 2 : 1));
  }
  // grass silhouette
  b.globalAlpha = 1;
  b.fillStyle = '#07061a';
  b.beginPath(); b.moveTo(0, H);
  for (let x = 0; x <= W; x += 6 * dpr) b.lineTo(x, H - (14 + 10 * Math.sin(x * 0.013 / dpr) + 8 * r()) * dpr);
  b.lineTo(W, H); b.fill();
}

// ---------- glow sprites (pre-rendered once) ----------
function glowSprite(color, size = 64) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const b = c.getContext('2d'), h = size / 2;
  const gr = b.createRadialGradient(h, h, 0, h, h, h);
  gr.addColorStop(0, color); gr.addColorStop(0.25, color + 'aa'); gr.addColorStop(1, color + '00');
  b.fillStyle = gr; b.fillRect(0, 0, size, size);
  return c;
}
const GLOW = { mote: glowSprite('#7df9d0'), sun: glowSprite('#ffb347'), player: glowSprite('#ffd36e'), thorn: glowSprite('#ff5c93') };
function glow(img, x, y, r, a) { ctx.globalAlpha = a; ctx.drawImage(img, x - r, y - r, r * 2, r * 2); }

// ---------- pools: particles, floating text, loop flashes ----------
const PMAX = 500;
const px = new Float32Array(PMAX), py = new Float32Array(PMAX), pvx = new Float32Array(PMAX), pvy = new Float32Array(PMAX);
const plife = new Float32Array(PMAX), pmax = new Float32Array(PMAX), psize = new Float32Array(PMAX);
const pcol = new Uint8Array(PMAX);
let pNext = 0;
const COLORS = ['#7df9d0', '#ff5c93', '#ffb347', '#ffd36e', '#ffffff'];
function burst(x, y, n, col, speed, size = 3, life = 0.7) {
  if (reduceMotion) n = Math.ceil(n / 3);
  for (let i = 0; i < n; i++) {
    const k = pNext; pNext = (pNext + 1) % PMAX;
    const a = Math.random() * 6.283, s = speed * (0.3 + Math.random() * 0.7);
    px[k] = x; py[k] = y; pvx[k] = Math.cos(a) * s; pvy[k] = Math.sin(a) * s;
    plife[k] = pmax[k] = life * (0.6 + Math.random() * 0.6); psize[k] = size * (0.5 + Math.random()); pcol[k] = col;
  }
}

const texts = [];
for (let i = 0; i < 16; i++) texts.push({ life: 0, x: 0, y: 0, str: '', col: '#fff', size: 20 });
let textNext = 0;
function floatText(x, y, str, col, size = 22) {
  const t = texts[textNext]; textNext = (textNext + 1) % texts.length;
  t.life = 1.1; t.x = x; t.y = y; t.str = str; t.col = col; t.size = size;
}

const FLASH_N = 4;
const flashes = [];
for (let i = 0; i < FLASH_N; i++) flashes.push({ life: 0, n: 0, xs: new Float32Array(CFG.trailMax + 2), ys: new Float32Array(CFG.trailMax + 2), good: true });
let flashNext = 0;

let shake = 0, hurtFlash = 0, combo = 0, comboT = 0, squash = 0;

// ---------- input ----------
const keys = { up: false, down: false, left: false, right: false };
const input = { dx: 0, dy: 0, target: false, tx: 0, ty: 0 };
let pointerActive = false, pointerX = 0, pointerY = 0, mouseMode = false;

const KEYMAP = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };
addEventListener('keydown', (e) => {
  const k = KEYMAP[e.code];
  if (k) { keys[k] = true; mouseMode = false; if (state === 'play') e.preventDefault(); return; }
  if (e.code === 'KeyP' || e.code === 'Escape') { if (state === 'play') pause(); else if (state === 'paused') resume(); }
  else if (e.code === 'KeyR' && (state === 'play' || state === 'paused' || state === 'over')) start();
  else if (e.code === 'KeyY' && state === 'title') start('daily');
  else if (e.code === 'KeyM') toggleMute();
  else if ((e.code === 'Enter' || e.code === 'Space') && (state === 'title' || state === 'over') && document.activeElement?.tagName !== 'BUTTON') { e.preventDefault(); start(state === 'title' ? 'free' : mode); }
});
addEventListener('keyup', (e) => { const k = KEYMAP[e.code]; if (k) keys[k] = false; });

function toWorld(e) { pointerX = e.clientX / scale; pointerY = e.clientY / scale; }
canvas.addEventListener('pointerdown', (e) => {
  unlock(); toWorld(e); pointerActive = true; mouseMode = e.pointerType === 'mouse';
  try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
});
// tracked on window so the target stays current while overlays cover the canvas
addEventListener('pointermove', (e) => {
  toWorld(e);
  if (e.pointerType === 'mouse' && state === 'play') mouseMode = true;
});
const endPointer = (e) => { if (e.pointerType !== 'mouse') pointerActive = false; };
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

function readInput() {
  const dx = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  const dy = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
  if (dx || dy) { input.target = false; input.dx = dx; input.dy = dy; }
  else if (mouseMode || pointerActive) { input.target = true; input.tx = pointerX; input.ty = pointerY; }
  else { input.target = false; input.dx = 0; input.dy = 0; }
}

// ---------- UI ----------
const overlays = { title: $('title'), paused: $('paused'), over: $('over') };
function show(name) {
  for (const k in overlays) overlays[k].classList.toggle('show', k === name);
  const btn = name && overlays[name].querySelector('button.primary');
  if (btn) btn.focus({ preventScroll: true });
}
function updateBestLabel() {
  $('titleBest').textContent = best > 0 ? `Best: ${best}` : '';
  const owned = UPGRADES.reduce((a, u) => a + (save.levels[u.id] || 0), 0);
  const d = loadDaily();
  $('titleDaily').textContent = d.tries > 0 ? `Today's daily best: ${d.best} · ${d.tries} tr${d.tries === 1 ? 'y' : 'ies'}` : 'Daily glow: the same night for everyone today, no upgrades';
  $('titleBank').textContent = save.bank > 0 || owned > 0 ? `Bank ${save.bank} pts · ${owned} upgrade level${owned === 1 ? '' : 's'} owned · shop opens after each run` : '';
}

// ---------- upgrade shop (game-over screen) ----------
function renderShop(flashId) {
  $('bank').textContent = save.bank;
  const list = $('shopList');
  const focusedId = document.activeElement?.dataset?.up;
  list.textContent = '';
  for (const u of UPGRADES) {
    const lv = save.levels[u.id] || 0, cost = upgradeCost(u, lv), maxed = lv >= u.max;
    const li = document.createElement('li');
    if (u.id === flashId) li.className = 'bought';
    const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = u.name;
    const pips = document.createElement('span'); pips.className = 'pips'; pips.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < u.max; i++) { const p = document.createElement('i'); if (i < lv) p.className = 'on'; pips.append(p); }
    nm.append(pips);
    const ds = document.createElement('span'); ds.className = 'ds'; ds.textContent = `${u.desc} · level ${lv}/${u.max}`;
    const b = document.createElement('button'); b.type = 'button'; b.dataset.up = u.id;
    const afford = !maxed && cost <= save.bank;
    b.textContent = maxed ? 'Max' : `${cost} pts`;
    b.disabled = !afford;
    if (afford) b.classList.add('afford');
    b.setAttribute('aria-label', maxed ? `${u.name}: maxed out` : `Buy ${u.name} level ${lv + 1} for ${cost} points${afford ? '' : ' (not enough points)'}`);
    b.onclick = () => buy(u.id);
    li.append(nm, b, ds);
    list.append(li);
  }
  if (focusedId) {
    const again = list.querySelector(`button[data-up="${focusedId}"]`);
    (again && !again.disabled ? again : $('btnAgain')).focus({ preventScroll: true });
  }
}
function buy(id) {
  if (!buyUpgrade(save, id)) return;
  persist(); sfx.sun();
  const u = UPGRADES.find((x) => x.id === id);
  $('live').textContent = `Bought ${u.name} level ${save.levels[id]}. ${save.bank} points left.`;
  renderShop(id); updateBestLabel();
}

function start(newMode = mode) {
  unlock(); sfx.start();
  mode = newMode;
  const ws = worldSize(cssW, cssH);
  dailyBestCache = loadDaily().best;
  game = mode === 'daily'
    ? createGame(ws.w, ws.h, dailySeed(dayKey()), modsFromLevels())
    : createGame(ws.w, ws.h, seed++, modsFromLevels(save.levels));
  for (const t of texts) t.life = 0;
  for (const f of flashes) f.life = 0;
  plife.fill(0);
  combo = 0; shake = 0; hurtFlash = 0;
  state = 'play'; show(null);
  canvas.focus?.();
  last = performance.now();
}
function pause() { if (state !== 'play') return; state = 'paused'; show('paused'); sfx.click(); }
function resume() { if (state !== 'paused') return; unlock(); state = 'play'; show(null); last = performance.now(); }
function gameOver() {
  state = 'over';
  const isBest = game.score > best;
  if (isBest) { best = game.score; try { localStorage.setItem(BEST_KEY, String(best)); } catch { /* ignore */ } }
  $('finalScore').textContent = game.score;
  save.bank += game.score; persist();
  $('bankEarned').textContent = game.score > 0 ? `+${game.score} banked ·` : '';
  renderShop();
  let headline = isBest && best > 0 ? 'New best!' : 'The night falls';
  const secs = Math.round(game.t);
  let info = `${game.loops} loops · biggest lasso ${game.bestLoop} · ${secs}s survived · best ${best}`;
  if (mode === 'daily') {
    const d = loadDaily();
    d.tries++;
    const dailyBest = game.score > d.best;
    if (dailyBest) d.best = game.score;
    saveDaily(d);
    if (dailyBest && !isBest && game.score > 0) headline = 'New daily best!';
    info = `Daily glow ${d.day} · try ${d.tries} · daily best ${d.best}\n` + info;
  }
  $('o-h').textContent = headline;
  $('overInfo').textContent = info;
  $('btnAgain').textContent = mode === 'daily' ? 'Retry daily' : 'Play again';
  $('btnSwitch').textContent = mode === 'daily' ? 'Free play' : 'Daily glow';
  $('live').textContent = `Game over. ${game.score} points.`;
  updateBestLabel();
  setTimeout(() => { if (state === 'over') show('over'); }, 700);
}
function toggleMute() { setMuted(!isMuted()); $('btnMute').setAttribute('aria-pressed', String(isMuted())); }

$('btnPlay').onclick = () => start('free');
$('btnDaily').onclick = () => start('daily');
$('btnSwitch').onclick = () => start(mode === 'daily' ? 'free' : 'daily');
$('btnAgain').onclick = () => start();
$('btnRestart1').onclick = () => start();
$('btnResume').onclick = resume;
$('btnHome').onclick = () => { state = 'title'; game = null; updateBestLabel(); show('title'); };
$('btnPause').onclick = () => { if (state === 'play') pause(); else if (state === 'paused') resume(); };
$('btnMute').onclick = () => { unlock(); toggleMute(); };
$('btnMute').setAttribute('aria-pressed', String(isMuted()));
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
addEventListener('blur', () => pause());
addEventListener('resize', layout);
updateBestLabel();

// ---------- events from logic ----------
function handleEvents() {
  const g = game;
  for (let i = 0; i < g.evN; i++) {
    const e = g.events[i];
    switch (e.type) {
      case EV.MOTE: burst(e.x, e.y, 14, 0, 220, 3); sfx.mote(combo + e.a - 1); break;
      case EV.SUN: burst(e.x, e.y, 30, 2, 300, 4, 1); sfx.sun(); floatText(e.x, e.y - 20, '+light', '#ffb347', 18); break;
      case EV.THORN_POP: burst(e.x, e.y, 24, 1, 320, 3.5); sfx.pop(); shake = Math.max(shake, 6); break;
      case EV.CAPTURE: {
        const f = flashes[flashNext]; flashNext = (flashNext + 1) % FLASH_N;
        const tr = g.trail;
        f.n = tr.pn; f.xs.set(tr.px.subarray(0, tr.pn)); f.ys.set(tr.py.subarray(0, tr.pn));
        f.life = 1; f.good = e.a > 0;
        sfx.loop(e.a);
        if (e.a > 0) {
          combo = Math.min(combo + 1, 5); comboT = 3;
          floatText(e.x, e.y, `+${e.b}`, e.a >= 4 ? '#ffd36e' : '#7df9d0', 20 + Math.min(e.a, 8) * 3);
          if (e.a >= 4) { floatText(e.x, e.y + 30, `${e.a}× lasso!`, '#ffffff', 16); shake = Math.max(shake, 5); }
          squash = 1;
        }
        break;
      }
      case EV.CUT: burst(e.x, e.y, 16, 1, 200, 2.5); sfx.cut(); floatText(e.x, e.y - 18, 'snap!', '#ff5c93', 16); break;
      case EV.HURT: burst(e.x, e.y, 30, 1, 360, 3.5); sfx.hurt(); shake = 14; hurtFlash = 1; combo = 0;
        $('live').textContent = `Stung! ${e.a} hearts left.`; break;
      case EV.SPAWN_THORN: sfx.warn(); break;
      case EV.OVER: sfx.over(); burst(e.x, e.y, 60, 3, 260, 3, 1.4); gameOver(); break;
    }
  }
}

// ---------- drawing ----------
function drawThorn(x, y, r, rot, alpha) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.globalAlpha = alpha;
  ctx.fillStyle = '#ff5c93';
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * 6.283, rr = i % 2 ? r * 0.45 : r * 1.15;
    if (i) ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); else ctx.moveTo(rr, 0);
  }
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#3a0c22'; ctx.beginPath(); ctx.arc(0, 0, r * 0.3, 0, 6.283); ctx.fill();
  ctx.restore();
}

function draw(dt, now) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(bgLayer, 0, 0);
  if (!game) { drawIdle(now); return; }
  const g = game;
  let sx = 0, sy = 0;
  if (shake > 0 && !reduceMotion) { sx = (Math.random() - 0.5) * shake; sy = (Math.random() - 0.5) * shake; }
  const k = scale * dpr;
  ctx.setTransform(k, 0, 0, k, sx * dpr, sy * dpr);

  // loop flashes
  for (const f of flashes) {
    if (f.life <= 0) continue;
    f.life -= dt * 1.8;
    if (f.life <= 0) continue;
    ctx.beginPath(); ctx.moveTo(f.xs[0], f.ys[0]);
    for (let i = 1; i < f.n; i++) ctx.lineTo(f.xs[i], f.ys[i]);
    ctx.closePath();
    ctx.globalAlpha = f.life * (f.good ? 0.35 : 0.12);
    ctx.fillStyle = f.good ? '#ffd36e' : '#8c86c4'; ctx.fill();
    ctx.globalAlpha = f.life; ctx.lineWidth = 3; ctx.strokeStyle = f.good ? '#fff3c4' : '#8c86c4'; ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // trail
  const tr = g.trail;
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  for (let i = 1; i < tr.n; i++) {
    const age = (g.t - tr.ts[i]) / g.mods.trailLife;
    const a = 1 - age;
    if (a <= 0) continue;
    ctx.globalAlpha = a * 0.9;
    ctx.strokeStyle = a > 0.25 ? '#ffd36e' : '#ff9d5c';
    ctx.lineWidth = 2 + a * 5;
    ctx.beginPath(); ctx.moveTo(tr.xs[i - 1], tr.ys[i - 1]); ctx.lineTo(tr.xs[i], tr.ys[i]); ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // entities
  for (const e of g.ents) {
    if (!e.on) continue;
    if (e.kind === MOTE) {
      const pulse = 1 + Math.sin(now * 0.004 + e.phase * 3) * 0.15;
      glow(GLOW.mote, e.x, e.y, e.r * 3.2 * pulse, 0.8);
      ctx.globalAlpha = 1; ctx.fillStyle = '#d9fff2';
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r * 0.75 * pulse, 0, 6.283); ctx.fill();
    } else if (e.kind === SUN) {
      const fade = e.age > 7 ? (Math.sin(e.age * 20) > 0 ? 1 : 0.35) : 1;
      glow(GLOW.sun, e.x, e.y, e.r * 4, 0.9 * fade);
      ctx.globalAlpha = fade; ctx.strokeStyle = '#ffd36e'; ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) { const a = i * 0.785 + e.age * 1.5; ctx.moveTo(e.x + Math.cos(a) * e.r * 1.2, e.y + Math.sin(a) * e.r * 1.2); ctx.lineTo(e.x + Math.cos(a) * e.r * 2, e.y + Math.sin(a) * e.r * 2); }
      ctx.stroke();
      ctx.fillStyle = '#fff1c9'; ctx.beginPath(); ctx.arc(e.x, e.y, e.r, 0, 6.283); ctx.fill();
    }
  }
  ctx.globalCompositeOperation = 'source-over';
  for (const e of g.ents) {
    if (!e.on || e.kind !== THORN) continue;
    if (e.age < 0.8) {
      // spawn warning ring
      ctx.globalAlpha = 0.6; ctx.strokeStyle = '#ff5c93'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r * (3 - e.age * 2.5), 0, 6.283); ctx.stroke();
      drawThorn(e.x, e.y, e.r * e.age / 0.8, e.age * 3, 0.5);
    } else { ctx.globalCompositeOperation = 'lighter'; glow(GLOW.thorn, e.x, e.y, e.r * 2.6, 0.45); ctx.globalCompositeOperation = 'source-over'; drawThorn(e.x, e.y, e.r, e.age * 3, 1); }
  }
  ctx.globalAlpha = 1;

  // particles
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < PMAX; i++) {
    if (plife[i] <= 0) continue;
    plife[i] -= dt;
    px[i] += pvx[i] * dt; py[i] += pvy[i] * dt;
    pvx[i] *= 0.94; pvy[i] *= 0.94;
    const a = plife[i] / pmax[i];
    if (a <= 0) continue;
    ctx.globalAlpha = a; ctx.fillStyle = COLORS[pcol[i]];
    const s = psize[i] * (0.4 + a);
    ctx.fillRect(px[i] - s / 2, py[i] - s / 2, s, s);
  }
  ctx.globalCompositeOperation = 'source-over';

  // player
  if (!g.over) {
    const blink = g.invuln > 0 && Math.floor(g.invuln * 12) % 2 === 0;
    if (!blink) {
      const ang = Math.atan2(g.hy, g.hx);
      squash = Math.max(0, squash - dt * 4);
      const st = 1 + squash * 0.35;
      ctx.save(); ctx.translate(g.x, g.y); ctx.rotate(ang); ctx.scale(st, 1 / st);
      ctx.globalCompositeOperation = 'lighter';
      glow(GLOW.player, 0, 0, CFG.playerR * 3.4, 0.85);
      ctx.globalCompositeOperation = 'source-over';
      const flap = Math.sin(now * 0.05) * 0.5;
      ctx.globalAlpha = 0.75; ctx.fillStyle = '#e8e4ff';
      ctx.beginPath(); ctx.ellipse(-3, -8, 8, 4, -0.6 + flap, 0, 6.283); ctx.fill();
      ctx.beginPath(); ctx.ellipse(-3, 8, 8, 4, 0.6 - flap, 0, 6.283); ctx.fill();
      ctx.globalAlpha = 1; ctx.fillStyle = '#2b2350';
      ctx.beginPath(); ctx.ellipse(3, 0, 7, 5, 0, 0, 6.283); ctx.fill();
      ctx.fillStyle = '#fff4c2';
      ctx.beginPath(); ctx.ellipse(-6, 0, 7, 6, 0, 0, 6.283); ctx.fill();
      ctx.restore();
    }
  }

  // floating text
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const t of texts) {
    if (t.life <= 0) continue;
    t.life -= dt; t.y -= dt * 40;
    ctx.globalAlpha = Math.min(1, t.life * 2);
    ctx.font = `800 ${t.size}px ui-rounded, system-ui, sans-serif`;
    ctx.fillStyle = t.col; ctx.fillText(t.str, t.x, t.y);
  }
  ctx.globalAlpha = 1;

  // hurt vignette
  if (hurtFlash > 0) {
    hurtFlash -= dt * 2;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = Math.max(0, hurtFlash) * 0.35; ctx.fillStyle = '#ff2d6f';
    ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.globalAlpha = 1;
  }
  if (shake > 0) shake = Math.max(0, shake - dt * 40);
  drawHud(g, now);
}

function drawHud(g, now) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const pad = 14, narrow = cssW < 480;
  ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  ctx.fillStyle = '#f2eefe';
  ctx.font = `800 ${narrow ? 24 : 30}px ui-rounded, system-ui, sans-serif`;
  ctx.fillText(String(g.score), pad, pad);
  ctx.font = '600 12px ui-rounded, system-ui, sans-serif';
  ctx.fillStyle = '#a9a3cf';
  ctx.fillText(mode === 'daily' ? `DAILY · BEST ${Math.max(dailyBestCache, g.score)}` : `BEST ${Math.max(best, g.score)}`, pad, pad + (narrow ? 28 : 34));
  // hearts
  for (let i = 0; i < g.maxHearts; i++) {
    const x = pad + 8 + i * 22, y = pad + (narrow ? 56 : 64);
    ctx.fillStyle = i < g.hearts ? '#ff5c93' : 'rgba(255,255,255,0.15)';
    ctx.beginPath();
    ctx.moveTo(x, y + 6);
    ctx.bezierCurveTo(x - 9, y - 1, x - 5, y - 8, x, y - 3);
    ctx.bezierCurveTo(x + 5, y - 8, x + 9, y - 1, x, y + 6);
    ctx.fill();
  }
  // light bar
  const bw = Math.min(320, cssW - 2 * 120), bx = (cssW - bw) / 2, by = pad + 12;
  const frac = g.light / CFG.lightMax;
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  roundRect(bx, by, bw, 10, 5); ctx.fill();
  const low = frac < 0.25;
  ctx.fillStyle = low ? (Math.sin(now * 0.015) > 0 ? '#ff5c93' : '#ff9d5c') : '#ffd36e';
  roundRect(bx, by, Math.max(10, bw * frac), 10, 5); ctx.fill();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#a9a3cf'; ctx.font = '600 11px ui-rounded, system-ui, sans-serif';
  ctx.fillText(low ? 'LOW LIGHT · LASSO MOTES!' : 'LIGHT', cssW / 2, by + 15);
  if (g.t < 5 && !g.over) {
    ctx.globalAlpha = Math.min(1, 5 - g.t);
    ctx.font = `600 ${narrow ? 14 : 15}px ui-rounded, system-ui, sans-serif`; ctx.fillStyle = '#f2eefe';
    if (narrow) {
      ctx.fillText('Loop around the glowing motes', cssW / 2, cssH - 88);
      ctx.fillText('and cross your own trail', cssW / 2, cssH - 68);
    } else ctx.fillText('Loop around the glowing motes and cross your trail', cssW / 2, cssH - 70);
    ctx.globalAlpha = 1;
  }
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

// attract-mode fireflies on the title screen
function drawIdle(now) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 14; i++) {
    const t = now * 0.0003 + i * 1.7;
    const x = cssW * (0.5 + 0.42 * Math.sin(t * 1.3 + i)), y = cssH * (0.5 + 0.4 * Math.cos(t * 0.9 + i * 2));
    glow(i % 4 ? GLOW.mote : GLOW.player, x, y, 22, 0.5 + 0.3 * Math.sin(now * 0.003 + i));
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
}

// ---------- loop ----------
let last = performance.now();
function frame(now) {
  let dt = (now - last) / 1000; last = now;
  if (dt > 0.1) dt = 0.1;
  if (state === 'play' && game) {
    readInput();
    // fixed sub-steps for stable collisions
    let rem = dt;
    while (rem > 0) {
      const h = Math.min(rem, 1 / 60);
      step(game, h, input);
      handleEvents();
      rem -= h;
      if (game.over) break;
    }
    if (comboT > 0) { comboT -= dt; if (comboT <= 0) combo = 0; }
  }
  const animDt = state === 'paused' ? 0 : dt;
  draw(animDt, now);
  requestAnimationFrame(frame);
}

layout();
show('title');
requestAnimationFrame(frame);
