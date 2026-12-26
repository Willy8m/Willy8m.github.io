// Moss Links — rendering, input, game flow.
import {
  W, H, BALL_R, CUP_R, HOLES, MAX_STROKES, mulberry32,
  generateCourse, createBall, createEvents, resetEvents, stepBall, shotVelocity,
  moverOffset, scoreName, formatRelative, relativeTotal, isNewBest,
  dateKey, dailySeed, seedToCode, codeToSeed,
} from './logic.js';
import { sfx, unlock, isMuted, setMuted } from './audio.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');
const BEST_KEY = 'mosslinks.best';

const ui = {
  hole: $('hud-hole'), par: $('hud-par'), strokes: $('hud-strokes'), total: $('hud-total'),
  mute: $('btn-mute'), pause: $('btn-pause'),
  title: $('screen-title'), paused: $('screen-pause'), final: $('screen-final'),
  titleBest: $('title-best'),
};

/* ---------------- persistent best ---------------- */
function loadBest() {
  try { const v = localStorage.getItem(BEST_KEY); return v === null ? null : Number(v); } catch (e) { return null; }
}
function saveBest(v) { try { localStorage.setItem(BEST_KEY, String(v)); } catch (e) { /* ignore */ } }
let best = loadBest();

// Today's daily-course best: { date: 'YYYY-MM-DD', score }.
const DAILY_KEY = 'mosslinks.daily';
function loadDailyBest(key) {
  try {
    const v = JSON.parse(localStorage.getItem(DAILY_KEY) || 'null');
    return v && v.date === key && Number.isFinite(v.score) ? v.score : null;
  } catch (e) { return null; }
}
function saveDailyBest(key, score) { try { localStorage.setItem(DAILY_KEY, JSON.stringify({ date: key, score })); } catch (e) { /* ignore */ } }

// A course shared by link: #c=CODE
function sharedSeedFromHash() {
  const m = /(?:^#|&)c=([0-9a-z]+)/i.exec(location.hash);
  return m ? codeToSeed(m[1]) : null;
}
function setHash(code) {
  try { history.replaceState(null, '', code ? '#c=' + code : location.pathname + location.search); } catch (e) { /* ignore */ }
}
function shareUrl() { return location.href.split('#')[0] + '#c=' + seedToCode(seed); }

/* ---------------- theme ---------------- */
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
let C = {};
function setPalette() {
  const dark = darkQuery.matches;
  C = {
    surround: dark ? '#10221c' : '#e4efdc',
    surroundDot: dark ? 'rgba(255,255,255,0.035)' : 'rgba(30,60,40,0.06)',
    rim: dark ? '#6b4f37' : '#8a6a4a',
    rimHi: dark ? '#8c6c4f' : '#a8875f',
    grassA: '#4f8a4b', grassB: '#5a9655',
    sand: '#e3c47f', sandDot: '#c9a45e',
    water: '#2f8fb8', waterHi: '#6cc6e6',
    wall: '#e2d2b1', wallSide: '#a8936d', shadow: 'rgba(10,30,15,0.28)',
    bumper: '#ff7a59', bumperHi: '#ffc2ae',
    mover: '#8e7dd8', moverHi: '#c4b8ff',
    cup: '#163027', flag: '#ff7a59', pole: '#f4ecd8',
    ball: '#fffaf0', tee: 'rgba(255,255,255,0.18)',
    aim: '#fffaf0', text: '#fffaf0',
  };
}
setPalette();

/* ---------------- state ---------------- */
let seed = 1, course = [], holeIdx = 0, hole = null;
let roundKind = 'random', roundDay = ''; // random | daily | shared
let ball = createBall(0, 0);
const ev = createEvents();
let mode = 'title'; // title | aim | rolling | splash | sunk | final
let paused = false;
let strokes = 0, cards = [];
let lastX = 0, lastY = 0;
let courseT = 0, modeT = 0;
let aimAngle = -Math.PI / 2, aimPower = 0.5;
let showHint = true;
let bumperFlash = new Float32Array(16);
let squash = 0, shake = 0, sinkAnim = 0;
const keys = { left: false, right: false, up: false, down: false, slow: false };
const drag = { active: false, id: -1, sx: 0, sy: 0, x: 0, y: 0, power: 0 };

/* ---------------- layout ---------------- */
let dpr = 1, cw = 0, ch = 0, sc = 1, ox = 0, oy = 0;
const staticLayer = document.createElement('canvas');
const sctx = staticLayer.getContext('2d');

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const r = canvas.getBoundingClientRect();
  cw = Math.max(1, r.width); ch = Math.max(1, r.height);
  canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
  const pad = 10;
  sc = Math.min((cw - pad * 2) / (W + 6), (ch - pad * 2) / (H + 6));
  ox = (cw - W * sc) / 2; oy = (ch - H * sc) / 2;
  buildStatic();
}

/* ---------------- static course layer ---------------- */
function buildStatic() {
  staticLayer.width = canvas.width; staticLayer.height = canvas.height;
  const g = sctx;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = C.surround; g.fillRect(0, 0, cw, ch);
  // soft dotted surround texture
  g.fillStyle = C.surroundDot;
  for (let y = 8; y < ch; y += 18) for (let x = (y / 18) % 2 ? 8 : 17; x < cw; x += 18) { g.beginPath(); g.arc(x, y, 1.6, 0, 7); g.fill(); }
  if (!hole) return;
  g.translate(ox, oy); g.scale(sc, sc);
  // rim
  g.fillStyle = 'rgba(0,0,0,0.25)';
  roundRect(g, -2.5, -1.5, W + 5, H + 5, 4); g.fill();
  g.fillStyle = C.rim; roundRect(g, -2.5, -2.5, W + 5, H + 5, 4); g.fill();
  g.fillStyle = C.rimHi; roundRect(g, -2.5, -2.5, W + 5, 1.4, 1); g.fill();
  // grass stripes
  g.save(); g.beginPath(); g.rect(0, 0, W, H); g.clip();
  for (let y = 0, i = 0; y < H; y += 10, i++) { g.fillStyle = i % 2 ? C.grassA : C.grassB; g.fillRect(0, y, W, 10); }
  // inner shadow along top/left edge
  g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(0, 0, W, 1.2); g.fillRect(0, 0, 1.2, H);
  const rng = mulberry32(seed * 31 + holeIdx);
  // tiny grass tufts
  g.fillStyle = 'rgba(20,60,25,0.25)';
  for (let i = 0; i < 90; i++) { g.fillRect(rng() * W, rng() * H, 0.35, 1.1); }
  // water
  for (const w of hole.water) {
    g.fillStyle = 'rgba(20,50,30,0.35)'; g.beginPath(); g.arc(w.x, w.y, w.r + 1, 0, 7); g.fill();
    const grd = g.createRadialGradient(w.x - w.r * 0.3, w.y - w.r * 0.3, 1, w.x, w.y, w.r);
    grd.addColorStop(0, C.waterHi); grd.addColorStop(1, C.water);
    g.fillStyle = grd; g.beginPath(); g.arc(w.x, w.y, w.r, 0, 7); g.fill();
  }
  // sand
  for (const s of hole.sand) {
    g.fillStyle = 'rgba(120,90,40,0.25)'; g.beginPath(); g.arc(s.x + 0.4, s.y + 0.6, s.r + 0.3, 0, 7); g.fill();
    g.fillStyle = C.sand; g.beginPath(); g.arc(s.x, s.y, s.r, 0, 7); g.fill();
    g.fillStyle = C.sandDot;
    const n = Math.round(s.r * s.r * 0.5);
    for (let i = 0; i < n; i++) {
      const a = rng() * 6.283, d = Math.sqrt(rng()) * (s.r - 0.6);
      g.fillRect(s.x + Math.cos(a) * d, s.y + Math.sin(a) * d, 0.35, 0.35);
    }
  }
  // tee mat
  g.fillStyle = C.tee; roundRect(g, hole.tee.x - 5, hole.tee.y - 3, 10, 6, 1.5); g.fill();
  // walls
  for (const r of hole.walls) drawBlock(g, r, C.wall, C.wallSide);
  g.restore();
}

function drawBlock(g, r, top, side) {
  g.fillStyle = C.shadow; roundRect(g, r.x + 0.8, r.y + 1.4, r.w, r.h, 1); g.fill();
  g.fillStyle = side; roundRect(g, r.x, r.y + 0.6, r.w, r.h, 1); g.fill();
  g.fillStyle = top; roundRect(g, r.x, r.y, r.w, r.h - 0.6, 1); g.fill();
}

function roundRect(g, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

/* ---------------- particles (pooled, allocation-free) ---------------- */
const PMAX = 320;
const px = new Float32Array(PMAX), py = new Float32Array(PMAX), pvx = new Float32Array(PMAX), pvy = new Float32Array(PMAX);
const plife = new Float32Array(PMAX), pmax = new Float32Array(PMAX), psize = new Float32Array(PMAX), pgrav = new Float32Array(PMAX);
const pcol = new Uint8Array(PMAX);
const PCOLORS = ['#fffaf0', '#e3c47f', '#6cc6e6', '#ff7a59', '#c4b8ff', '#9be08f', '#ffd166'];
let pnext = 0;
function emit(x, y, n, speed, col, size = 0.8, life = 0.6, grav = 0, spread = 6.283, dir = 0) {
  for (let i = 0; i < n; i++) {
    const k = pnext; pnext = (pnext + 1) % PMAX;
    const a = dir + (Math.random() - 0.5) * spread;
    const s = speed * (0.35 + Math.random() * 0.65);
    px[k] = x; py[k] = y; pvx[k] = Math.cos(a) * s; pvy[k] = Math.sin(a) * s;
    pmax[k] = plife[k] = life * (0.6 + Math.random() * 0.6);
    psize[k] = size * (0.6 + Math.random() * 0.8); pgrav[k] = grav;
    pcol[k] = typeof col === 'number' ? col : (Math.random() * PCOLORS.length) | 0;
  }
}
function updateParticles(dt) {
  for (let k = 0; k < PMAX; k++) {
    if (plife[k] <= 0) continue;
    plife[k] -= dt;
    pvy[k] += pgrav[k] * dt;
    pvx[k] *= 0.96; pvy[k] *= 0.96;
    px[k] += pvx[k] * dt; py[k] += pvy[k] * dt;
  }
}
function drawParticles() {
  for (let k = 0; k < PMAX; k++) {
    if (plife[k] <= 0) continue;
    const t = plife[k] / pmax[k];
    ctx.globalAlpha = t;
    ctx.fillStyle = PCOLORS[pcol[k]];
    const s = psize[k] * (0.4 + 0.6 * t);
    ctx.fillRect(px[k] - s / 2, py[k] - s / 2, s, s);
  }
  ctx.globalAlpha = 1;
}

/* ---------------- trail ring buffer ---------------- */
const TRAIL = 18;
const tx = new Float32Array(TRAIL), ty = new Float32Array(TRAIL);
let tHead = 0, tCount = 0;
function pushTrail(x, y) { tx[tHead] = x; ty[tHead] = y; tHead = (tHead + 1) % TRAIL; if (tCount < TRAIL) tCount++; }

/* ---------------- floating texts ---------------- */
const texts = [];
for (let i = 0; i < 6; i++) texts.push({ on: false, str: '', x: 0, y: 0, t: 0, life: 1, size: 8, color: '#fff' });
function floatText(str, x, y, size = 8, life = 1.4, color = C.text) {
  let f = texts[0];
  for (const t of texts) if (!t.on) { f = t; break; }
  f.on = true; f.str = str; f.x = x; f.y = y; f.t = 0; f.life = life; f.size = size; f.color = color;
}

/* ---------------- game flow ---------------- */
function startRound(kind = 'random', fixedSeed = null) {
  if (kind === 'replay') kind = roundKind;
  else if (kind === 'daily') { roundDay = dateKey(new Date()); seed = dailySeed(roundDay); }
  else if (fixedSeed !== null) seed = fixedSeed;
  else seed = (Math.random() * 1e9) >>> 0;
  roundKind = kind;
  setHash(kind === 'shared' ? seedToCode(seed) : '');
  $('pause-code').textContent = seedToCode(seed) + (kind === 'daily' ? ' · daily' : '');
  course = generateCourse(seed);
  cards = [];
  holeIdx = 0;
  loadHole();
  hide(ui.title); hide(ui.final); hide(ui.paused);
  paused = false;
  canvas.focus({ preventScroll: true });
}

function loadHole() {
  hole = course[holeIdx];
  strokes = 0;
  ball.x = lastX = hole.tee.x; ball.y = lastY = hole.tee.y; ball.vx = ball.vy = 0;
  aimAngle = Math.atan2(hole.cup.y - hole.tee.y, hole.cup.x - hole.tee.x);
  aimPower = 0.55;
  tCount = 0; sinkAnim = 0; courseT = 0;
  bumperFlash.fill(0);
  mode = 'aim'; modeT = 0;
  buildStatic();
  updateHud();
  floatText(`Hole ${holeIdx + 1} · Par ${hole.par}`, W / 2, H / 2, 9, 1.8);
}

function shoot(power) {
  if (mode !== 'aim' || paused || power < 0.04) return;
  const v = shotVelocity(aimAngle, power);
  lastX = ball.x; lastY = ball.y;
  ball.vx = v.vx; ball.vy = v.vy;
  strokes++;
  showHint = false;
  mode = 'rolling'; modeT = 0;
  squash = 0.35 * power;
  shake = Math.max(shake, power * 0.6);
  emit(ball.x, ball.y, 8 + power * 10, 25 + power * 30, 5, 0.9, 0.5, 0, 1.6, aimAngle + Math.PI);
  sfx.putt(power);
  updateHud(true);
}

function finishHole() {
  const recorded = Math.min(strokes, MAX_STROKES);
  cards.push({ par: hole.par, strokes: recorded });
  updateHud();
  if (holeIdx + 1 >= HOLES) { setTimeout(showFinal, 300); mode = 'final'; return; }
  holeIdx++;
  loadHole();
}

function showFinal() {
  const total = relativeTotal(cards);
  const newBest = isNewBest(total, best);
  if (newBest) { best = total; saveBest(total); }
  let dailyLine = '';
  if (roundKind === 'daily') {
    const prev = loadDailyBest(roundDay);
    if (isNewBest(total, prev)) saveDailyBest(roundDay, total);
    dailyLine = ` · today's best ${formatRelative(prev === null ? total : Math.min(prev, total))}`;
  }
  $('final-code').textContent = seedToCode(seed) + (roundKind === 'daily' ? ' · daily' : '');
  $('share-status').textContent = '';
  $('final-h').textContent = roundKind === 'daily' ? 'Daily course complete' : 'Round complete';
  $('final-total').textContent = formatRelative(total);
  $('final-badge').classList.toggle('hidden', !newBest);
  const sum = cards.reduce((a, c) => a + c.strokes, 0), parSum = cards.reduce((a, c) => a + c.par, 0);
  $('final-strokes').textContent = `${sum} strokes on a par ${parSum} course · best ${formatRelative(best)}${dailyLine}`;
  let html = '<tr><th scope="row">Hole</th>' + cards.map((_, i) => `<td>${i + 1}</td>`).join('') + '</tr>';
  html += '<tr><th scope="row">Par</th>' + cards.map((c) => `<td>${c.par}</td>`).join('') + '</tr>';
  html += '<tr><th scope="row">You</th>' + cards.map((c) => `<td class="${c.strokes < c.par ? 'under' : c.strokes > c.par ? 'over' : ''}">${c.strokes}</td>`).join('') + '</tr>';
  $('final-card').innerHTML = html;
  show(ui.final);
  sfx.fanfare();
  $('btn-again').focus();
}

function updateHud(bumpStrokes) {
  ui.hole.textContent = `${holeIdx + 1}/${HOLES}`;
  ui.par.textContent = hole ? hole.par : '–';
  ui.strokes.textContent = strokes;
  ui.total.textContent = formatRelative(relativeTotal(cards));
  if (bumpStrokes) { ui.strokes.classList.remove('bump'); void ui.strokes.offsetWidth; ui.strokes.classList.add('bump'); }
}

function setPaused(p) {
  if (mode === 'title' || mode === 'final') p = false;
  paused = p;
  ui.paused.classList.toggle('hidden', !p);
  ui.pause.textContent = p ? '▶' : '❚❚';
  ui.pause.setAttribute('aria-label', p ? 'Resume' : 'Pause');
  drag.active = false;
  if (p) $('btn-resume').focus(); else canvas.focus({ preventScroll: true });
}

function toTitle() {
  mode = 'title'; paused = false;
  hide(ui.paused); hide(ui.final); show(ui.title);
  ui.titleBest.textContent = best === null ? '—' : formatRelative(best);
  const today = dateKey(new Date());
  const db = loadDailyBest(today);
  $('title-daily').textContent = db === null ? '—' : formatRelative(db);
  $('btn-daily').textContent = 'Daily course · ' + new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const shared = sharedSeedFromHash();
  $('btn-play').textContent = shared === null ? 'Tee off' : 'Play shared course';
  $('title-shared').textContent = shared === null ? '' : `Someone sent you course ${seedToCode(shared)}.`;
  $('title-shared').classList.toggle('hidden', shared === null);
  $('btn-play').focus();
}

const show = (el) => el.classList.remove('hidden');
const hide = (el) => el.classList.add('hidden');

/* ---------------- simulation ---------------- */
const SUB = 1 / 240;
let acc = 0;

function update(dt) {
  modeT += dt;
  courseT += dt;
  // keyboard aiming
  if (mode === 'aim') {
    const rs = keys.slow ? 0.35 : 1.6;
    if (keys.left) aimAngle -= rs * dt;
    if (keys.right) aimAngle += rs * dt;
    if (keys.up) aimPower = Math.min(1, aimPower + 0.7 * dt);
    if (keys.down) aimPower = Math.max(0.05, aimPower - 0.7 * dt);
  }
  acc += dt;
  let wallHit = 0, bumped = -1, splashed = false, sunk = false, sand = false, lip = false;
  while (acc >= SUB) {
    acc -= SUB;
    if (mode === 'rolling' || mode === 'aim') {
      resetEvents(ev);
      const moving = stepBall(hole, ball, courseT, SUB, ev);
      if (ev.wall > wallHit) wallHit = ev.wall;
      if (ev.bumper >= 0) bumped = ev.bumper;
      splashed = splashed || ev.splash; sunk = sunk || ev.sunk; sand = sand || ev.sand; lip = lip || ev.lip;
      if (mode === 'rolling' && modeT > 12) { ball.vx = ball.vy = 0; }
      if (mode === 'rolling' && (!moving || ev.splash || ev.sunk)) break;
      if (mode === 'aim' && (moving || ev.splash)) mode = 'rolling'; // nudged by a mover
    }
  }
  if (acc > SUB * 4) acc = 0;

  if (wallHit > 12) {
    sfx.wall(wallHit);
    const k = Math.min(1, wallHit / 140);
    squash = Math.max(squash, 0.3 * k);
    shake = Math.max(shake, k * 0.8);
    emit(ball.x, ball.y, 3 + k * 8, 20 + 40 * k, 0, 0.6, 0.35);
  }
  if (bumped >= 0) {
    bumperFlash[bumped] = 1;
    sfx.bumper();
    shake = Math.max(shake, 0.9);
    const b = hole.bumpers[bumped];
    emit(b.x, b.y, 14, 45, 3, 1, 0.5);
  }
  if (lip) sfx.lip();
  if (mode === 'rolling') {
    if (sand && modeT > 0.05 && Math.random() < 0.3) { emit(ball.x, ball.y, 1, 12, 1, 0.7, 0.4, 20); }
    if (sand && !wasInSand) sfx.sand();
    wasInSand = sand;
    pushTrail(ball.x, ball.y);
  }

  if (mode === 'rolling') {
    if (splashed) {
      mode = 'splash'; modeT = 0;
      strokes++;
      sfx.splash();
      shake = Math.max(shake, 0.8);
      emit(ball.x, ball.y, 26, 40, 2, 1.1, 0.8, 30);
      floatText('Splash! +1', ball.x, ball.y - 6, 6, 1.2, C.waterHi);
      updateHud(true);
    } else if (sunk) {
      mode = 'sunk'; modeT = 0; sinkAnim = 1;
      const name = scoreName(strokes, hole.par);
      const good = strokes < hole.par;
      sfx.sink(good);
      shake = Math.max(shake, good ? 1.2 : 0.5);
      emit(hole.cup.x, hole.cup.y, good ? 60 : 24, good ? 70 : 40, good ? undefined : 0, 1.1, good ? 1.1 : 0.6, good ? 40 : 0);
      floatText(name, W / 2, H / 2, strokes === 1 ? 11 : 10, 1.6, good ? '#ffd166' : C.text);
    } else if (ball.vx === 0 && ball.vy === 0) {
      mode = 'aim'; modeT = 0;
      tCount = 0;
      if (strokes >= MAX_STROKES) {
        floatText('Picked up', ball.x, ball.y - 6, 6, 1.2);
        mode = 'sunk'; modeT = 0; sinkAnim = 0;
      } else {
        aimAngle = Math.atan2(hole.cup.y - ball.y, hole.cup.x - ball.x);
      }
    }
  } else if (mode === 'splash' && modeT > 0.9) {
    ball.x = lastX; ball.y = lastY; ball.vx = ball.vy = 0;
    mode = 'aim'; modeT = 0; tCount = 0;
    emit(ball.x, ball.y, 10, 20, 0, 0.6, 0.4);
    if (strokes >= MAX_STROKES) { floatText('Picked up', ball.x, ball.y - 6, 6, 1.2); mode = 'sunk'; modeT = 0; }
  } else if (mode === 'sunk' && modeT > 1.7) {
    finishHole();
  }

  // decay effects
  squash *= Math.exp(-10 * dt);
  shake *= Math.exp(-7 * dt);
  if (shake < 0.01) shake = 0;
  sinkAnim = Math.max(0, sinkAnim - dt * 2.5);
  for (let i = 0; i < bumperFlash.length; i++) bumperFlash[i] = Math.max(0, bumperFlash[i] - dt * 4);
  updateParticles(dt);
  for (const t of texts) if (t.on) { t.t += dt; if (t.t > t.life) t.on = false; }
}
let wasInSand = false;

/* ---------------- render ---------------- */
function render(now) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(staticLayer, 0, 0);
  if (!hole) return;
  const sx = shake ? (Math.random() - 0.5) * shake * 2.2 : 0;
  const sy = shake ? (Math.random() - 0.5) * shake * 2.2 : 0;
  ctx.setTransform(dpr * sc, 0, 0, dpr * sc, dpr * (ox + sx * sc * 0.6), dpr * (oy + sy * sc * 0.6));
  const time = now / 1000;

  // water shimmer
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 0.35;
  for (let i = 0; i < hole.water.length; i++) {
    const w = hole.water[i];
    const ph = (time * 0.5 + i * 0.37) % 1;
    ctx.globalAlpha = 1 - ph;
    ctx.beginPath(); ctx.arc(w.x, w.y, w.r * (0.25 + ph * 0.7), -2.4, -0.8); ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // cup & flag
  const cup = hole.cup;
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.beginPath(); ctx.arc(cup.x, cup.y, CUP_R + 0.5, 0, 7); ctx.fill();
  ctx.fillStyle = C.cup;
  ctx.beginPath(); ctx.arc(cup.x, cup.y, CUP_R, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.arc(cup.x, cup.y + 0.6, CUP_R - 0.8, 0, 7); ctx.fill();

  // movers
  for (const m of hole.movers) {
    const off = moverOffset(m, courseT);
    drawMoverBlock(m.x + off, m.y, m.w, m.h);
  }
  // bumpers
  for (let i = 0; i < hole.bumpers.length; i++) {
    const b = hole.bumpers[i];
    const f = bumperFlash[i];
    const r = b.r * (1 + f * 0.25);
    ctx.fillStyle = C.shadow; ctx.beginPath(); ctx.arc(b.x + 0.7, b.y + 1.2, r, 0, 7); ctx.fill();
    ctx.fillStyle = f > 0.05 ? C.bumperHi : C.bumper; ctx.beginPath(); ctx.arc(b.x, b.y, r, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.beginPath(); ctx.arc(b.x - r * 0.3, b.y - r * 0.35, r * 0.3, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 0.4;
    ctx.beginPath(); ctx.arc(b.x, b.y, r * 0.62, 0, 7); ctx.stroke();
  }

  // aim guide
  if (mode === 'aim' && !paused) drawAim(time);

  // trail
  if (tCount > 1) {
    for (let i = 0; i < tCount; i++) {
      const k = (tHead - tCount + i + TRAIL) % TRAIL;
      const a = i / tCount;
      ctx.globalAlpha = a * 0.35;
      ctx.fillStyle = C.ball;
      ctx.beginPath(); ctx.arc(tx[k], ty[k], BALL_R * (0.3 + a * 0.6), 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // ball
  const inCup = mode === 'sunk' && sinkAnim >= 0 && Math.hypot(ball.x - cup.x, ball.y - cup.y) < 0.1;
  if (!(mode === 'splash' && modeT > 0.05)) {
    const sp = Math.hypot(ball.vx, ball.vy);
    const stretch = 1 + Math.min(sp / 400, 0.22);
    const sq = 1 - squash;
    const scale = inCup ? Math.max(0, sinkAnim) * 0.9 : 1;
    if (scale > 0.02) {
      const ang = sp > 1 ? Math.atan2(ball.vy, ball.vx) : 0;
      ctx.fillStyle = C.shadow;
      ctx.beginPath(); ctx.ellipse(ball.x + 0.6, ball.y + 1, BALL_R * scale, BALL_R * 0.8 * scale, 0, 0, 7); ctx.fill();
      ctx.save();
      ctx.translate(ball.x, ball.y); ctx.rotate(ang);
      ctx.scale(stretch * sq * scale, (1 / stretch) * (2 - sq) * scale);
      ctx.fillStyle = C.ball; ctx.beginPath(); ctx.arc(0, 0, BALL_R, 0, 7); ctx.fill();
      ctx.restore();
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.beginPath(); ctx.arc(ball.x + 0.5 * scale, ball.y + 0.6 * scale, BALL_R * 0.6 * scale, 0, 7); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(ball.x - 0.7 * scale, ball.y - 0.7 * scale, 0.6 * scale, 0, 7); ctx.fill();
    }
  }

  // flag (above ball so it reads), fades when the ball is near
  const near = Math.hypot(ball.x - cup.x, ball.y - cup.y);
  const flagA = Math.min(1, Math.max(0.25, (near - 6) / 14));
  ctx.globalAlpha = flagA;
  ctx.strokeStyle = C.pole; ctx.lineWidth = 0.6;
  ctx.beginPath(); ctx.moveTo(cup.x, cup.y); ctx.lineTo(cup.x, cup.y - 16); ctx.stroke();
  ctx.fillStyle = C.flag;
  ctx.beginPath();
  ctx.moveTo(cup.x, cup.y - 16);
  const wave = Math.sin(time * 4) * 0.8;
  ctx.quadraticCurveTo(cup.x + 4, cup.y - 15.5 + wave, cup.x + 8, cup.y - 13.8 + wave * 0.5);
  ctx.quadraticCurveTo(cup.x + 4, cup.y - 12 - wave, cup.x, cup.y - 11);
  ctx.closePath(); ctx.fill();
  ctx.globalAlpha = 1;

  drawParticles();

  // floating texts
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const t of texts) {
    if (!t.on) continue;
    const p = t.t / t.life;
    const pop = p < 0.15 ? 0.6 + (p / 0.15) * 0.5 : p < 0.25 ? 1.1 - (p - 0.15) : 1;
    ctx.globalAlpha = p > 0.75 ? 1 - (p - 0.75) / 0.25 : 1;
    ctx.font = `900 ${t.size * pop}px ui-rounded, "Nunito", system-ui, sans-serif`;
    const y = t.y - p * 6;
    ctx.lineWidth = t.size * 0.22; ctx.strokeStyle = 'rgba(15,35,25,0.75)'; ctx.lineJoin = 'round';
    ctx.strokeText(t.str, t.x, y);
    ctx.fillStyle = t.color; ctx.fillText(t.str, t.x, y);
  }
  ctx.globalAlpha = 1;

  if (showHint && mode === 'aim' && holeIdx === 0 && strokes === 0 && !drag.active) {
    ctx.globalAlpha = 0.6 + Math.sin(time * 4) * 0.3;
    ctx.font = `800 4.2px ui-rounded, "Nunito", system-ui, sans-serif`;
    ctx.fillStyle = C.text;
    ctx.fillText('Drag back anywhere · release to putt', W / 2, Math.min(H - 6, ball.y + 9));
    ctx.globalAlpha = 1;
  }
}

function drawMoverBlock(x, y, w, h) {
  ctx.fillStyle = C.shadow; roundRect(ctx, x + 0.8, y + 1.4, w, h, 1.2); ctx.fill();
  ctx.fillStyle = '#5d4fa0'; roundRect(ctx, x, y + 0.6, w, h, 1.2); ctx.fill();
  ctx.fillStyle = C.mover; roundRect(ctx, x, y, w, h - 0.6, 1.2); ctx.fill();
  ctx.fillStyle = C.moverHi; ctx.fillRect(x + 1.2, y + 0.6, w - 2.4, 0.5);
}

function drawAim(time) {
  const power = drag.active ? drag.power : aimPower;
  const len = 6 + power * 34;
  const cos = Math.cos(aimAngle), sin = Math.sin(aimAngle);
  const r = Math.round(120 + power * 135), g = Math.round(230 - power * 140);
  const col = `rgb(${r},${g},110)`;
  // dotted guide
  ctx.fillStyle = drag.active || keys.left || keys.right || keys.up || keys.down ? col : 'rgba(255,250,240,0.55)';
  const step = 2.6, offset = (time * 8) % step;
  for (let d = BALL_R + 1.5 + offset; d < len; d += step) {
    const a = 1 - d / (len + 4);
    ctx.globalAlpha = Math.max(0.15, a);
    ctx.beginPath(); ctx.arc(ball.x + cos * d, ball.y + sin * d, 0.55 + a * 0.35, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // arrow head
  const hx = ball.x + cos * (len + 1), hy = ball.y + sin * (len + 1);
  ctx.beginPath();
  ctx.moveTo(hx + cos * 2, hy + sin * 2);
  ctx.lineTo(hx - sin * 1.4, hy + cos * 1.4);
  ctx.lineTo(hx + sin * 1.4, hy - cos * 1.4);
  ctx.closePath(); ctx.fill();
  // power ring around the ball
  ctx.strokeStyle = col; ctx.lineWidth = 0.7;
  ctx.beginPath(); ctx.arc(ball.x, ball.y, BALL_R + 2.2, -Math.PI / 2, -Math.PI / 2 + power * Math.PI * 2); ctx.stroke();
  // pull-back band while dragging
  if (drag.active && drag.power > 0.02) {
    ctx.strokeStyle = 'rgba(255,250,240,0.35)'; ctx.lineWidth = 0.5;
    ctx.setLineDash([1, 1]);
    ctx.beginPath(); ctx.moveTo(ball.x, ball.y); ctx.lineTo(ball.x - cos * power * 14, ball.y - sin * power * 14); ctx.stroke();
    ctx.setLineDash([]);
  }
}

/* ---------------- main loop ---------------- */
let lastNow = 0;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - lastNow) / 1000;
  lastNow = now;
  if (dt > 0.05) dt = 0.05;
  if (!paused && mode !== 'title' && mode !== 'final') update(dt);
  else if (mode === 'final' || mode === 'title') { updateParticles(dt); }
  render(now);
}

/* ---------------- input ---------------- */
const DRAG_FULL = 46; // world units of pull for full power
canvas.addEventListener('pointerdown', (e) => {
  unlock();
  if (paused || mode === 'title' || mode === 'final') return;
  if (mode === 'sunk' && modeT > 0.5) { finishHole(); return; }
  if (mode !== 'aim' || drag.active) return;
  drag.active = true; drag.id = e.pointerId;
  drag.sx = drag.x = e.clientX; drag.sy = drag.y = e.clientY; drag.power = 0;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag.active || e.pointerId !== drag.id) return;
  drag.x = e.clientX; drag.y = e.clientY;
  const dx = drag.sx - drag.x, dy = drag.sy - drag.y;
  const len = Math.hypot(dx, dy) / sc;
  if (len > 1.5) aimAngle = Math.atan2(dy, dx);
  drag.power = Math.min(1, len / DRAG_FULL);
});
function endDrag(e) {
  if (!drag.active || e.pointerId !== drag.id) return;
  drag.active = false;
  if (e.type === 'pointerup' && drag.power >= 0.06) { aimPower = drag.power; shoot(drag.power); }
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

const KEYMAP = { ArrowLeft: 'left', a: 'left', A: 'left', ArrowRight: 'right', d: 'right', D: 'right', ArrowUp: 'up', w: 'up', W: 'up', ArrowDown: 'down', s: 'down', S: 'down' };
window.addEventListener('keydown', (e) => {
  if (e.key === 'Shift') keys.slow = true;
  if (e.key === 'm' || e.key === 'M') { toggleMute(); return; }
  if (mode === 'title') {
    if ((e.key === 'Enter' || e.key === ' ') && document.activeElement === document.body) { e.preventDefault(); unlock(); playFromTitle(); }
    return;
  }
  if (mode === 'final') return;
  if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') { e.preventDefault(); setPaused(!paused); return; }
  if (paused) return;
  if (e.key === 'r' || e.key === 'R') { startRound('replay'); return; }
  const k = KEYMAP[e.key];
  if (k) { keys[k] = true; e.preventDefault(); return; }
  if (e.key === ' ' || e.key === 'Enter') {
    e.preventDefault(); unlock();
    if (e.repeat) return;
    if (mode === 'aim') shoot(aimPower);
    else if (mode === 'sunk' && modeT > 0.5) finishHole();
  }
});
window.addEventListener('keyup', (e) => {
  if (e.key === 'Shift') keys.slow = false;
  const k = KEYMAP[e.key];
  if (k) keys[k] = false;
});
window.addEventListener('blur', () => { keys.left = keys.right = keys.up = keys.down = keys.slow = false; });

function toggleMute() {
  setMuted(!isMuted());
  syncMute();
  unlock(); sfx.click();
}
function syncMute() {
  ui.mute.textContent = isMuted() ? '🔇' : '🔊';
  ui.mute.setAttribute('aria-label', isMuted() ? 'Unmute sound' : 'Mute sound');
  ui.mute.setAttribute('aria-pressed', String(isMuted()));
}

ui.mute.addEventListener('click', toggleMute);
ui.pause.addEventListener('click', () => { unlock(); setPaused(!paused); });
function playFromTitle() {
  const shared = sharedSeedFromHash();
  if (shared === null) startRound('random'); else startRound('shared', shared);
}
async function copyShareLink() {
  const url = shareUrl();
  const status = $('share-status');
  try {
    await navigator.clipboard.writeText(url);
    status.textContent = 'Link copied. Anyone who opens it plays this exact course.';
  } catch (e) {
    status.textContent = url;
  }
}
$('btn-play').addEventListener('click', () => { unlock(); sfx.click(); playFromTitle(); });
$('btn-daily').addEventListener('click', () => { unlock(); sfx.click(); startRound('daily'); });
$('btn-replay').addEventListener('click', () => { sfx.click(); startRound('replay'); });
$('btn-share').addEventListener('click', () => { sfx.click(); copyShareLink(); });
$('btn-resume').addEventListener('click', () => { sfx.click(); setPaused(false); });
$('btn-restart').addEventListener('click', () => { sfx.click(); startRound('replay'); });
$('btn-menu').addEventListener('click', () => { sfx.click(); toTitle(); });
$('btn-again').addEventListener('click', () => { sfx.click(); startRound('random'); });
$('btn-final-menu').addEventListener('click', () => { sfx.click(); toTitle(); });

document.addEventListener('visibilitychange', () => {
  if (document.hidden && mode !== 'title' && mode !== 'final' && !paused) setPaused(true);
});
window.addEventListener('resize', resize);
darkQuery.addEventListener?.('change', () => { setPalette(); buildStatic(); });

/* ---------------- boot ---------------- */
// A decorative course behind the title screen.
seed = 7; course = generateCourse(seed); hole = course[2]; holeIdx = 2;
ball.x = hole.tee.x; ball.y = hole.tee.y;
syncMute();
resize();
toTitle();
requestAnimationFrame((t) => { lastNow = t; frame(t); });
