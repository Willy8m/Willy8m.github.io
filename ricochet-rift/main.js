// Ricochet Rift — rendering, input, juice. Game rules live in game.js.
import * as G from './game.js';
import { sfx, unlock, isMuted, setMuted } from './audio.js';

const $ = (id) => document.getElementById(id);
const cv = $('cv');
const ctx = cv.getContext('2d');
const stage = $('stage');
const BEST_KEY = 'ricochet-rift-best';

// ---------------------------------------------------------------- palette
const PALETTES = {
  dark: { bg: '#0f1020', arena: '#15162d', dot: 'rgba(255,255,255,0.07)', edge: 'rgba(140,150,255,0.25)',
    wall: '#33376a', wallHi: '#9aa2ff', bump: '#ff6f91', bumpHi: '#ffc2d1', target: '#64f0d2', targetHi: '#d8fff6',
    ball: '#ffcf5c', ballHi: '#fff4d0', path: '#ffcf5c', text: '#eef0ff', muted: '#9aa0c8', spent: '#7a7fa8' },
  light: { bg: '#f2efe6', arena: '#fbf8ef', dot: 'rgba(40,30,80,0.09)', edge: 'rgba(60,50,140,0.22)',
    wall: '#bdb6e3', wallHi: '#5a4fcf', bump: '#e0507a', bumpHi: '#ffd0dc', target: '#14a88f', targetHi: '#c9fff3',
    ball: '#e09a00', ballHi: '#fff0c4', path: '#c98a00', text: '#1f1d33', muted: '#5d5a78', spent: '#9b98b5' },
};
const mq = window.matchMedia('(prefers-color-scheme: light)');
let P = mq.matches ? PALETTES.light : PALETTES.dark;
let PCOL = [];
function setPalette() {
  P = mq.matches ? PALETTES.light : PALETTES.dark;
  PCOL = [P.target, P.ball, P.wallHi, P.bump, P.spent, P.targetHi];
  buildBg();
}
mq.addEventListener?.('change', setPalette);

// ---------------------------------------------------------------- layout
let dpr = 1, cw = 0, ch = 0, scale = 1, ox = 0, oy = 0;
const bg = document.createElement('canvas');
const bgx = bg.getContext('2d');
function resize() {
  const r = stage.getBoundingClientRect();
  dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  cw = Math.max(1, r.width); ch = Math.max(1, r.height);
  cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr);
  scale = Math.min(cw / G.W, ch / G.H);
  ox = (cw - G.W * scale) / 2; oy = (ch - G.H * scale) / 2;
  buildBg();
  draw();
}
function buildBg() {
  if (!cv.width) return;
  bg.width = cv.width; bg.height = cv.height;
  bgx.setTransform(1, 0, 0, 1, 0, 0);
  bgx.fillStyle = P.bg; bgx.fillRect(0, 0, bg.width, bg.height);
  bgx.setTransform(scale * dpr, 0, 0, scale * dpr, ox * dpr, oy * dpr);
  const gr = bgx.createLinearGradient(0, 0, 0, G.H);
  gr.addColorStop(0, P.arena); gr.addColorStop(1, P.bg);
  bgx.fillStyle = gr; bgx.fillRect(0, 0, G.W, G.H);
  bgx.fillStyle = P.dot;
  for (let y = 12; y < G.H; y += 24) for (let x = 12; x < G.W; x += 24) bgx.fillRect(x - 1, y - 1, 2, 2);
  bgx.strokeStyle = P.edge; bgx.lineWidth = 2;
  bgx.beginPath(); bgx.moveTo(1, G.H); bgx.lineTo(1, 1); bgx.lineTo(G.W - 1, 1); bgx.lineTo(G.W - 1, G.H); bgx.stroke();
  bgx.setLineDash([4, 6]); bgx.globalAlpha = 0.5;
  bgx.beginPath(); bgx.moveTo(0, G.H - 1); bgx.lineTo(G.W, G.H - 1); bgx.stroke();
  bgx.setLineDash([]); bgx.globalAlpha = 1;
}

// ---------------------------------------------------------------- state
let game = G.createGame(Date.now());
let state = 'title'; // title | play | paused | over
let aim = Math.PI / 2;
let previewDirty = true;
const preview = new Float32Array(2400);
let previewN = 0;
let shake = 0, hitstop = 0, squash = 0, clearTimer = 0, overTimer = 0, levelAge = 0, frameNo = 0;
let banner = '', bannerSub = '', bannerT = 0;
let crystals = 0, hintShown = true;
const keys = { left: false, right: false };
let best = { score: 0, level: 0 };
try { best = Object.assign(best, JSON.parse(localStorage.getItem(BEST_KEY) || '{}')); } catch (e) { /* ignore */ }

// particles (struct of arrays, fixed pool)
const NP = 420;
const px = new Float32Array(NP), py = new Float32Array(NP), pvx = new Float32Array(NP), pvy = new Float32Array(NP);
const plife = new Float32Array(NP), pmax = new Float32Array(NP), psize = new Float32Array(NP);
const pcol = new Uint8Array(NP);
let pNext = 0;
function burst(x, y, n, col, speed, size) {
  for (let i = 0; i < n; i++) {
    const k = pNext; pNext = (pNext + 1) % NP;
    const a = Math.random() * 6.283, s = speed * (0.3 + Math.random() * 0.7);
    px[k] = x; py[k] = y; pvx[k] = Math.cos(a) * s; pvy[k] = Math.sin(a) * s;
    pmax[k] = plife[k] = 0.35 + Math.random() * 0.45; psize[k] = size * (0.5 + Math.random() * 0.8); pcol[k] = col;
  }
}

// trail ring buffer
const NT = 18;
const tx = new Float32Array(NT), ty = new Float32Array(NT);
let tHead = 0, tCount = 0;

// popups
const popups = [];
for (let i = 0; i < 10; i++) popups.push({ life: 0, x: 0, y: 0, text: '', col: '' });
let popNext = 0;
function popup(x, y, text, col) {
  const p = popups[popNext]; popNext = (popNext + 1) % popups.length;
  p.life = 1; p.x = x; p.y = y; p.text = text; p.col = col;
}

// ---------------------------------------------------------------- events from the rules
function onEvent(type, x, y, n, m) {
  switch (type) {
    case 'bounce':
      sfx.bounce(n); burst(x, y, 6, 2, 160, 3); shake = Math.max(shake, 2.5); squash = 1;
      break;
    case 'hit': {
      sfx.hit(n); burst(x, y, 26, n > 1 ? 1 : 0, 300, 4); burst(x, y, 8, 5, 140, 5);
      shake = Math.max(shake, 4 + n * 1.5); hitstop = 0.035 + Math.min(n, 4) * 0.01; crystals++;
      popup(x, y - 18, '+' + G.scoreHit(n, m) + (n > 1 ? '  ×' + n : ''), n > 1 ? P.ball : P.target);
      break;
    }
    case 'spent': sfx.spent(); burst(x, y, 14, 4, 90, 3); break;
    case 'out': sfx.spent(); break;
    case 'clear': {
      const sweep = n === 1;
      sfx.clear(sweep); burst(G.W / 2, G.H / 2, 60, 1, 420, 4); shake = 8;
      banner = sweep ? 'Clean sweep!' : 'Rift cleared';
      bannerSub = '+' + G.clearBonus(game.level, n) + ' pts · +' + m + (m === 1 ? ' shot' : ' shots');
      bannerT = 1.4; clearTimer = 1.4;
      break;
    }
    case 'over':
      sfx.over(); overTimer = 0.9; shake = 6;
      banner = 'Out of shots'; bannerSub = ''; bannerT = 1;
      saveBest();
      break;
  }
}

function saveBest() {
  let changed = false;
  if (game.score > best.score) { best.score = game.score; changed = true; }
  if (game.level > best.level) { best.level = game.level; changed = true; }
  if (changed) try { localStorage.setItem(BEST_KEY, JSON.stringify(best)); } catch (e) { /* ignore */ }
}

// ---------------------------------------------------------------- HUD
let shownScore = -1, shownLevel = -1, shownBest = -1;
function hud() {
  if (game.score !== shownScore) { shownScore = game.score; $('hudScore').textContent = shownScore; }
  if (game.level !== shownLevel) { shownLevel = game.level; $('hudLevel').textContent = shownLevel; }
  const b = Math.max(best.score, game.score);
  if (b !== shownBest) { shownBest = b; $('hudBest').textContent = b; }
}
function updateMuteBtn() {
  const m = isMuted();
  $('btnMute').textContent = m ? '🔇' : '🔊';
  $('btnMute').setAttribute('aria-label', m ? 'Unmute sound' : 'Mute sound');
}

// ---------------------------------------------------------------- screens
function show(id, on) { $(id).classList.toggle('hidden', !on); }
function titleScreen() {
  state = 'title'; stopLoop();
  show('scrTitle', true); show('scrPause', false); show('scrOver', false);
  $('titleBest').textContent = best.score ? `Best: ${best.score} pts · level ${best.level}` : '';
  game = G.createGame(Date.now()); resetLevelFx(); hud(); draw();
  $('btnPlay').focus();
}
function startGame() {
  unlock(); sfx.click();
  game = G.createGame(Date.now() ^ (Math.random() * 1e9));
  crystals = 0; shake = 0; banner = ''; bannerT = 0; overTimer = 0; clearTimer = 0;
  for (let i = 0; i < NP; i++) plife[i] = 0;
  for (const p of popups) p.life = 0;
  aim = Math.PI / 2; resetLevelFx();
  state = 'play';
  show('scrTitle', false); show('scrPause', false); show('scrOver', false);
  cv.focus({ preventScroll: true });
  startLoop();
}
function pause() {
  if (state !== 'play') return;
  state = 'paused'; stopLoop(); draw();
  show('scrPause', true); $('btnResume').focus();
}
function resume() {
  if (state !== 'paused') return;
  unlock(); state = 'play'; show('scrPause', false); cv.focus({ preventScroll: true }); startLoop();
}
function gameOver() {
  state = 'over'; stopLoop();
  $('overScore').textContent = game.score;
  const rec = game.score > 0 && game.score >= best.score;
  $('ottl').textContent = rec ? 'New best!' : 'Out of shots';
  $('overInfo').textContent = `Level ${game.level} · ${crystals} crystal${crystals === 1 ? '' : 's'} shattered · best ${best.score}`;
  show('scrOver', true); $('btnRestart2').focus();
}
function resetLevelFx() {
  levelAge = 0; previewDirty = true; tCount = 0; squash = 0;
}

// ---------------------------------------------------------------- loop
let raf = 0, last = 0;
function startLoop() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } }
function stopLoop() { if (raf) cancelAnimationFrame(raf); raf = 0; }

function frame(now) {
  raf = requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 1 / 30);
  last = now; frameNo++;
  if (state === 'play') step(dt);
  draw();
}

function step(dt) {
  levelAge += dt;
  if (game.phase === 'aim') {
    const turn = (keys.left ? 1 : 0) - (keys.right ? 1 : 0);
    if (turn) { aim = G.clampAngle(aim + turn * 1.5 * dt); previewDirty = true; }
  }
  if (hitstop > 0) hitstop -= dt;
  else {
    G.update(game, dt, onEvent);
    const b = game.ball;
    if (b.alive) { tx[tHead] = b.x; ty[tHead] = b.y; tHead = (tHead + 1) % NT; if (tCount < NT) tCount++; }
    else if (tCount > 0 && frameNo % 2 === 0) tCount--;
  }
  if (game.phase === 'clear') {
    clearTimer -= dt;
    if (clearTimer <= 0) { G.nextLevel(game); resetLevelFx(); }
  }
  if (game.phase === 'over' && overTimer > 0) {
    overTimer -= dt;
    if (overTimer <= 0) gameOver();
  }
  // effects
  shake *= Math.pow(0.002, dt); if (shake < 0.1) shake = 0;
  squash *= Math.pow(0.0005, dt);
  if (bannerT > 0) bannerT -= dt;
  const lv = game.lv;
  for (const w of lv.walls) if (w.flash > 0) w.flash = Math.max(0, w.flash - dt * 4);
  for (const p of lv.bumpers) if (p.flash > 0) p.flash = Math.max(0, p.flash - dt * 4);
  const drag = Math.pow(0.05, dt);
  for (let i = 0; i < NP; i++) {
    if (plife[i] <= 0) continue;
    plife[i] -= dt; px[i] += pvx[i] * dt; py[i] += pvy[i] * dt;
    pvx[i] *= drag; pvy[i] = pvy[i] * drag + 300 * dt;
  }
  for (const p of popups) if (p.life > 0) { p.life -= dt * 1.1; p.y -= 30 * dt; }
  hud();
}

// ---------------------------------------------------------------- drawing
function roundRect(c, x, y, w, h, r) {
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
const ease = (t) => (t >= 1 ? 1 : t <= 0 ? 0 : 1 - Math.pow(1 - t, 3) + Math.sin(t * Math.PI) * 0.25);

function draw() {
  if (!cv.width) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(bg, 0, 0);
  const sx = shake ? (Math.random() - 0.5) * shake * 2 : 0, sy = shake ? (Math.random() - 0.5) * shake * 2 : 0;
  ctx.setTransform(scale * dpr, 0, 0, scale * dpr, (ox + sx * scale) * dpr, (oy + sy * scale) * dpr);
  const lv = game.lv, t = game.t;

  // walls
  for (let i = 0; i < lv.walls.length; i++) {
    const w = lv.walls[i];
    const pop = ease(levelAge * 3 - i * 0.08);
    if (pop <= 0) continue;
    const cx = w.x + w.w / 2, cy = w.y + w.h / 2;
    ctx.save(); ctx.translate(cx, cy); ctx.scale(pop, pop);
    roundRect(ctx, -w.w / 2, -w.h / 2, w.w, w.h, 5);
    ctx.fillStyle = P.wall; ctx.fill();
    ctx.lineWidth = 2 + w.flash * 2; ctx.strokeStyle = P.wallHi; ctx.globalAlpha = 0.45 + w.flash * 0.55; ctx.stroke();
    ctx.restore();
  }
  // bumpers
  for (let i = 0; i < lv.bumpers.length; i++) {
    const b = lv.bumpers[i];
    const r = b.r * ease(levelAge * 3 - 0.2 - i * 0.1) * (1 + b.flash * 0.18);
    if (r <= 0) continue;
    ctx.globalAlpha = 0.18 + b.flash * 0.3; ctx.fillStyle = P.bump;
    ctx.beginPath(); ctx.arc(b.x, b.y, r + 6, 0, 6.283); ctx.fill();
    ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(b.x, b.y, r, 0, 6.283); ctx.fill();
    ctx.fillStyle = P.bumpHi; ctx.globalAlpha = 0.5 + b.flash * 0.5;
    ctx.beginPath(); ctx.arc(b.x, b.y, r * 0.45, 0, 6.283); ctx.fill();
    ctx.globalAlpha = 1;
  }
  // targets
  for (let i = 0; i < lv.targets.length; i++) {
    const tg = lv.targets[i];
    if (!tg.alive) continue;
    if (tg.amp) {
      ctx.strokeStyle = P.target; ctx.globalAlpha = 0.18; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(tg.bx - tg.amp, tg.y); ctx.lineTo(tg.bx + tg.amp, tg.y); ctx.stroke();
    }
    const pop = ease(levelAge * 3 - 0.3 - i * 0.06);
    if (pop <= 0) continue;
    const R = G.TARGET_R * pop * (1 + Math.sin(t * 3 + i) * 0.05);
    ctx.save(); ctx.translate(tg.x, tg.y); ctx.rotate(Math.sin(t * 0.8 + i) * 0.3 + Math.PI / 4);
    ctx.globalAlpha = 0.16; ctx.fillStyle = P.target; ctx.fillRect(-R - 5, -R - 5, 2 * R + 10, 2 * R + 10);
    ctx.globalAlpha = 1; ctx.fillRect(-R * 0.78, -R * 0.78, R * 1.56, R * 1.56);
    ctx.fillStyle = P.targetHi; ctx.globalAlpha = 0.75; ctx.fillRect(-R * 0.6, -R * 0.6, R * 0.55, R * 0.55);
    ctx.restore(); ctx.globalAlpha = 1;
  }

  // aim preview
  const aiming = (state === 'play' || state === 'title' || state === 'paused') && game.phase === 'aim';
  if (aiming) {
    if (previewDirty) { previewN = G.previewPath(lv, aim, preview); previewDirty = false; }
    ctx.fillStyle = P.path;
    const off = (frameNo >> 1) % 6;
    for (let i = 6 + off; i < previewN; i += 6) {
      ctx.globalAlpha = 0.85 * (1 - i / previewN) + 0.1;
      ctx.fillRect(preview[i * 2] - 1.5, preview[i * 2 + 1] - 1.5, 3, 3);
    }
    ctx.globalAlpha = 1;
  }

  // trail
  const b = game.ball;
  for (let k = 0; k < tCount; k++) {
    const idx = (tHead - 1 - k + NT * 2) % NT;
    const f = 1 - k / NT;
    ctx.globalAlpha = f * 0.5; ctx.fillStyle = P.ball;
    ctx.beginPath(); ctx.arc(tx[idx], ty[idx], G.BALL_R * f, 0, 6.283); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // ball
  if (b.alive) {
    ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(Math.atan2(b.vy, b.vx));
    ctx.scale(1.25 - squash * 0.45, 0.85 + squash * 0.4);
    ctx.globalAlpha = 0.25; ctx.fillStyle = P.ball;
    ctx.beginPath(); ctx.arc(0, 0, G.BALL_R * 2, 0, 6.283); ctx.fill();
    ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(0, 0, G.BALL_R, 0, 6.283); ctx.fill();
    ctx.fillStyle = P.ballHi; ctx.beginPath(); ctx.arc(1, -1, G.BALL_R * 0.45, 0, 6.283); ctx.fill();
    ctx.restore();
    // remaining bounces orbiting the ball
    const left = lv.maxBounces - b.bounces + 1;
    ctx.fillStyle = P.ball;
    for (let k = 0; k < left; k++) {
      const a = t * 6 + (k * 6.283) / Math.max(left, 1);
      ctx.fillRect(b.x + Math.cos(a) * 13 - 1, b.y + Math.sin(a) * 13 - 1, 2, 2);
    }
  }

  // shooter
  const s = lv.shooter;
  ctx.save(); ctx.translate(s.x, s.y);
  ctx.strokeStyle = P.wallHi; ctx.lineWidth = 6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(aim) * 22, -Math.sin(aim) * 22); ctx.stroke();
  ctx.fillStyle = P.wall; ctx.beginPath(); ctx.arc(0, 4, 16, Math.PI, 0); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = P.wallHi; ctx.lineWidth = 2; ctx.stroke();
  if (game.phase === 'aim' && game.shots > 0) {
    const pulse = 1 + Math.sin(t * 6) * 0.12;
    ctx.fillStyle = P.ball; ctx.beginPath(); ctx.arc(0, -2, G.BALL_R * pulse, 0, 6.283); ctx.fill();
  }
  ctx.restore();

  // shots left (bottom-left) and bounce budget (bottom-right)
  for (let i = 0; i < G.MAX_SHOTS; i++) {
    const on = i < game.shots;
    ctx.globalAlpha = on ? 1 : 0.18; ctx.fillStyle = P.ball;
    ctx.beginPath(); ctx.arc(16 + i * 15, G.H - 16, on ? 5 : 4, 0, 6.283); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = P.muted; ctx.font = '600 11px system-ui, sans-serif'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  ctx.fillText('bounces ' + lv.maxBounces, G.W - 12, G.H - 16);

  // particles
  for (let i = 0; i < NP; i++) {
    if (plife[i] <= 0) continue;
    const f = plife[i] / pmax[i], sz = psize[i] * f;
    ctx.globalAlpha = f; ctx.fillStyle = PCOL[pcol[i]];
    ctx.fillRect(px[i] - sz / 2, py[i] - sz / 2, sz, sz);
  }
  ctx.globalAlpha = 1;
  // popups
  ctx.textAlign = 'center'; ctx.font = '800 15px system-ui, sans-serif';
  for (const p of popups) {
    if (p.life <= 0) continue;
    ctx.globalAlpha = Math.min(1, p.life * 2); ctx.fillStyle = p.col; ctx.fillText(p.text, p.x, p.y);
  }
  ctx.globalAlpha = 1;
  // banner
  if (bannerT > 0) {
    const k = Math.min(1, (1.4 - bannerT) * 6), fade = Math.min(1, bannerT * 3);
    ctx.globalAlpha = fade; ctx.fillStyle = P.text;
    ctx.save(); ctx.translate(G.W / 2, G.H * 0.42); ctx.scale(0.6 + 0.4 * ease(k), 0.6 + 0.4 * ease(k));
    ctx.font = '900 34px system-ui, sans-serif'; ctx.fillText(banner, 0, 0);
    if (bannerSub) { ctx.font = '700 15px system-ui, sans-serif'; ctx.fillStyle = P.ball; ctx.fillText(bannerSub, 0, 30); }
    ctx.restore(); ctx.globalAlpha = 1;
  }
  // level tag at start of each level
  if (state === 'play' && levelAge < 1.6 && game.phase === 'aim') {
    ctx.globalAlpha = Math.min(1, (1.6 - levelAge) * 2); ctx.fillStyle = P.muted;
    ctx.font = '800 13px system-ui, sans-serif'; ctx.fillText('LEVEL ' + game.level, G.W / 2, G.H - 96);
    ctx.globalAlpha = 1;
  }
}

// ---------------------------------------------------------------- input
function toLogical(e) {
  const r = cv.getBoundingClientRect();
  return [(e.clientX - r.left - ox) / scale, (e.clientY - r.top - oy) / scale];
}
function aimAt(e) {
  const [x, y] = toLogical(e);
  const s = game.lv.shooter;
  let a = Math.atan2(s.y - y, x - s.x);
  if (a < 0) a = x < s.x ? Math.PI : 0; // pointer below the shooter: aim flat
  const na = G.clampAngle(a);
  if (na !== aim) { aim = na; previewDirty = true; }
}
function shoot() {
  if (state !== 'play') return;
  if (G.fire(game, aim)) {
    sfx.fire(); tCount = 0; shake = Math.max(shake, 2);
    burst(game.lv.shooter.x + Math.cos(aim) * 22, game.lv.shooter.y - Math.sin(aim) * 22, 10, 1, 180, 3);
    if (hintShown) { hintShown = false; $('hint').classList.add('gone'); }
  }
}
let dragging = false;
cv.addEventListener('pointerdown', (e) => {
  unlock();
  if (state !== 'play' || game.phase !== 'aim') return;
  dragging = true; cv.setPointerCapture(e.pointerId); aimAt(e); e.preventDefault();
});
cv.addEventListener('pointermove', (e) => {
  if (state !== 'play' || game.phase !== 'aim') return;
  if (dragging || e.pointerType === 'mouse') aimAt(e);
});
cv.addEventListener('pointerup', (e) => {
  if (!dragging) return;
  dragging = false; aimAt(e); shoot();
});
cv.addEventListener('pointercancel', () => { dragging = false; });

window.addEventListener('keydown', (e) => {
  const k = e.key;
  if (k === 'm' || k === 'M') { toggleMute(); return; }
  if (state === 'play') {
    if (k === 'ArrowLeft' || k === 'a' || k === 'A') { keys.left = true; e.preventDefault(); }
    else if (k === 'ArrowRight' || k === 'd' || k === 'D') { keys.right = true; e.preventDefault(); }
    else if (k === ' ' || k === 'Enter' || k === 'ArrowUp' || k === 'w' || k === 'W') { if (!e.repeat) shoot(); e.preventDefault(); }
    else if (k === 'p' || k === 'P' || k === 'Escape') pause();
    else if (k === 'r' || k === 'R') startGame();
  } else if (state === 'paused') {
    if (k === 'p' || k === 'P' || k === 'Escape') resume();
    else if (k === 'r' || k === 'R') startGame();
  }
});
window.addEventListener('keyup', (e) => {
  const k = e.key;
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') keys.left = false;
  if (k === 'ArrowRight' || k === 'd' || k === 'D') keys.right = false;
});
window.addEventListener('blur', () => { keys.left = keys.right = false; });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

function toggleMute() { setMuted(!isMuted()); updateMuteBtn(); if (!isMuted()) { unlock(); sfx.click(); } }
$('btnMute').addEventListener('click', toggleMute);
$('btnPause').addEventListener('click', () => (state === 'paused' ? resume() : pause()));
$('btnPlay').addEventListener('click', startGame);
$('btnResume').addEventListener('click', resume);
$('btnRestart1').addEventListener('click', startGame);
$('btnRestart2').addEventListener('click', startGame);
$('btnMenu').addEventListener('click', titleScreen);
$('btnMenu2').addEventListener('click', titleScreen);
cv.tabIndex = 0;

new ResizeObserver(resize).observe(stage);
setPalette();
updateMuteBtn();
resize();
titleScreen();
