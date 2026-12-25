// Crater Crest — rendering, input and turn flow. Rules live in logic.js.
import * as L from './logic.js';
import { sfx, unlock, isMuted, setMuted } from './audio.js';

const $ = (id) => document.getElementById(id);
const cv = $('c');
const cx = cv.getContext('2d');
const BEST_KEY = 'crater-crest:best';

// ---------- persistent best ----------
let best = { score: 0, stage: 0 };
try { best = Object.assign(best, JSON.parse(localStorage.getItem(BEST_KEY) || '{}')); } catch { /* ignore */ }
function saveBest() { try { localStorage.setItem(BEST_KEY, JSON.stringify(best)); } catch { /* ignore */ } }
function showBest() {
  $('best').textContent = best.score > 0 ? `Best ladder run: ${best.score} pts · reached stage ${best.stage}` : '';
}

// ---------- view ----------
let vw = 0, vh = 0, dpr = 1, scale = 1, ox = 0, oy = 0;
const bg = document.createElement('canvas');
const bgx = bg.getContext('2d');
function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  vw = window.innerWidth; vh = window.innerHeight;
  cv.width = Math.round(vw * dpr); cv.height = Math.round(vh * dpr);
  // fit the 1000x600 world, leaving room for the HUD at the top and controls below
  const topPad = 58, botPad = 64;
  const fitW = L.W - 60; // the outer 30 units on each side may crop on narrow screens
  scale = Math.min(vw / fitW, (vh - topPad - botPad) / L.H);
  scale = Math.max(scale, Math.min(vw / fitW, vh / L.H) * 0.8);
  ox = (vw - L.W * scale) / 2;
  // portrait: sit the battlefield a little below centre so shells have sky to fly in
  const spare = vh - L.H * scale;
  oy = Math.max(topPad * 0.6, spare > 200 ? spare * 0.6 : spare / 2 + (topPad - botPad) / 2);
  drawBackdrop();
}
window.addEventListener('resize', resize);

// ---------- palette ----------
const COL = {
  p: ['#ff7a59', '#3ad1bd'],
  pDark: ['#b3412a', '#1b8b7b'],
  rim: '#ffb35c',
  earthTop: '#6b4f8a',
  earthBot: '#2c2147',
  shell: '#ffd27a',
  cluster: '#ff5fa2',
};
const PCOL = ['#ffd27a', '#ff9a52', '#ff5fa2', '#8f74b8', '#5b4580', '#fff7ea', '#3ad1bd', '#ff7a59', '#c9bfdc'];

let hillSeed = 1;
function drawBackdrop() {
  bg.width = cv.width; bg.height = cv.height;
  const g = bgx.createLinearGradient(0, 0, 0, cv.height);
  g.addColorStop(0, '#1d1838'); g.addColorStop(0.55, '#4a2f63'); g.addColorStop(1, '#c4607a');
  bgx.fillStyle = g; bgx.fillRect(0, 0, bg.width, bg.height);
  const r = L.makeRng(hillSeed * 7 + 3);
  bgx.fillStyle = '#fff7ea';
  for (let i = 0; i < 90; i++) {
    bgx.globalAlpha = r.range(0.2, 0.8);
    const s = r.range(0.6, 1.8) * dpr;
    bgx.fillRect(r() * bg.width, r() * bg.height * 0.55, s, s);
  }
  bgx.globalAlpha = 1;
  // big low moon
  const mx = bg.width * r.range(0.2, 0.8), my = bg.height * 0.22, mr = Math.min(bg.width, bg.height) * 0.07;
  bgx.fillStyle = 'rgba(255,210,122,.18)'; bgx.beginPath(); bgx.arc(mx, my, mr * 1.8, 0, 7); bgx.fill();
  bgx.fillStyle = '#ffe2a8'; bgx.beginPath(); bgx.arc(mx, my, mr, 0, 7); bgx.fill();
  // distant hill layers
  const layers = [['#3a2758', 0.55], ['#30214c', 0.68]];
  for (const [c, base] of layers) {
    bgx.fillStyle = c; bgx.beginPath(); bgx.moveTo(0, bg.height);
    const a1 = r.range(0.03, 0.08), f1 = r.range(1, 3), ph = r.range(0, 6);
    for (let x = 0; x <= bg.width; x += 8 * dpr) {
      const u = x / bg.width;
      bgx.lineTo(x, bg.height * (base + a1 * Math.sin(u * Math.PI * 2 * f1 + ph) + 0.02 * Math.sin(u * 37 + ph)));
    }
    bgx.lineTo(bg.width, bg.height); bgx.fill();
  }
}

// ---------- particles (fixed pool, no per-frame allocation) ----------
const PN = 600;
const px = new Float32Array(PN), py = new Float32Array(PN), pvx = new Float32Array(PN), pvy = new Float32Array(PN);
const plife = new Float32Array(PN), pmax = new Float32Array(PN), psize = new Float32Array(PN), pgrav = new Float32Array(PN);
const pcol = new Uint8Array(PN);
let pNext = 0;
function spawn(x, y, vx, vy, life, size, col, grav) {
  const i = pNext; pNext = (pNext + 1) % PN;
  px[i] = x; py[i] = y; pvx[i] = vx; pvy[i] = vy; plife[i] = life; pmax[i] = life; psize[i] = size; pcol[i] = col; pgrav[i] = grav;
}
function burst(x, y, n, speed, life, size, col, grav, upBias = 0) {
  for (let k = 0; k < n; k++) {
    const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.7);
    spawn(x, y, Math.cos(a) * s, Math.sin(a) * s - upBias * Math.random(), life * (0.6 + Math.random() * 0.6), size * (0.5 + Math.random()), col, grav);
  }
}
function updateParticles(dt) {
  for (let i = 0; i < PN; i++) {
    if (plife[i] <= 0) continue;
    plife[i] -= dt;
    pvy[i] += pgrav[i] * dt;
    pvx[i] *= 0.985; pvy[i] *= 0.985;
    px[i] += pvx[i] * dt; py[i] += pvy[i] * dt;
    if (pgrav[i] > 0 && duel && px[i] > 0 && px[i] < L.W) {
      const g = L.heightAt(duel.terrain, px[i]);
      if (py[i] > g) { py[i] = g; pvy[i] *= -0.3; pvx[i] *= 0.6; }
    }
  }
}
function drawParticles() {
  for (let i = 0; i < PN; i++) {
    if (plife[i] <= 0) continue;
    const k = plife[i] / pmax[i];
    cx.globalAlpha = pgrav[i] < 0 ? k * 0.45 : Math.min(1, k * 1.5);
    cx.fillStyle = PCOL[pcol[i]];
    if (pgrav[i] < 0) {
      cx.beginPath(); cx.arc(px[i], py[i], psize[i] * (1.2 - k * 0.6), 0, 7); cx.fill();
    } else {
      const s = psize[i] * (0.5 + k * 0.5);
      cx.fillRect(px[i] - s / 2, py[i] - s / 2, s, s);
    }
  }
  cx.globalAlpha = 1;
}

// wind motes drift across the sky to make the wind readable
const MN = 36;
const mx = new Float32Array(MN), my = new Float32Array(MN), mph = new Float32Array(MN);
for (let i = 0; i < MN; i++) { mx[i] = Math.random() * L.W; my[i] = Math.random() * L.H * 0.75; mph[i] = Math.random() * 6; }

// floating damage numbers (small fixed pool)
const floaters = [];
for (let i = 0; i < 8; i++) floaters.push({ t: 0, x: 0, y: 0, text: '', col: '#fff' });
function floatText(x, y, text, col) {
  let f = floaters[0];
  for (const o of floaters) if (o.t <= 0) { f = o; break; }
  f.t = 1.2; f.x = x; f.y = y; f.text = text; f.col = col;
}

// ---------- game state ----------
let mode = 'solo';          // 'solo' | 'duo'
let stage = 1, score = 0, wins = [0, 0], roundNo = 1;
let duel = null;
let phase = 'title';        // title | aim | cpu | flight | settle | over
let paused = false;
let ammoSel = ['pebble', 'pebble'];
let shotsTaken = [0, 0];
let shots = [0, 0];          // human shots this duel (for score)
const shells = [L.makeShell(), L.makeShell(), L.makeShell()];
const dealt = [0, 0];
let timer = 0, shake = 0, slowmo = 0, flash = 0;
let cpuPlan = null, cpuFrom = { a: 0, p: 0 };
const squash = [0, 0], hurt = [0, 0], drawY = [0, 0];
const lastLand = [NaN, NaN];
const preview = new Float32Array(120);
let previewDirty = true;
let lastTickAngle = 0;
const keys = new Set();
let drag = null;

function isHuman(idx) { return mode === 'duo' || idx === 0; }
function cur() { return duel.players[duel.turn]; }

function startRun(m) {
  unlock(); sfx.ui();
  mode = m; stage = 1; score = 0; wins[0] = wins[1] = 0; roundNo = 1;
  $('n0').textContent = mode === 'solo' ? 'You' : 'Player 1';
  $('n1').textContent = mode === 'solo' ? 'CPU' : 'Player 2';
  show('title', false); show('result', false); show('pause', false);
  startDuel();
}

function startDuel() {
  const seed = (Math.random() * 1e9) | 0;
  const cfg = mode === 'solo' ? L.stageConfig(stage) : { windMax: 0.7, roughness: 1.1, level: 0 };
  duel = L.createDuel(seed, { windMax: cfg.windMax, roughness: cfg.roughness, firstTurn: mode === 'duo' ? (roundNo + 1) % 2 : 0 });
  hillSeed = seed; drawBackdrop();
  for (const sh of shells) sh.active = false;
  ammoSel[0] = ammoSel[1] = 'pebble';
  shotsTaken[0] = shotsTaken[1] = 0; shots[0] = shots[1] = 0;
  lastLand[0] = lastLand[1] = NaN;
  for (let i = 0; i < 2; i++) { drawY[i] = duel.players[i].y; squash[i] = 0; hurt[i] = 0; }
  for (let i = 0; i < PN; i++) plife[i] = 0;
  paused = false; slowmo = 0;
  $('hud').hidden = false; $('pauseBtn').hidden = false;
  beginTurn();
}

function beginTurn() {
  const p = cur();
  previewDirty = true;
  if (isHuman(duel.turn)) {
    phase = 'aim';
    $('controls').hidden = false;
    announce(`${nameOf(duel.turn)} to fire. Wind ${windText()}.`);
  } else {
    phase = 'cpu';
    $('controls').hidden = true;
    timer = 0;
    cpuFrom.a = p.angle; cpuFrom.p = p.power;
    cpuPlan = L.cpuChooseShot(duel, duel.turn, stage - 1, shotsTaken[duel.turn]);
    announce(`CPU is aiming. Wind ${windText()}.`);
  }
  updateHud();
}

function nameOf(i) { return mode === 'solo' ? (i === 0 ? 'You' : 'CPU') : `Player ${i + 1}`; }
function windText() {
  const w = duel.wind;
  if (Math.abs(w) < 0.05) return 'calm';
  return `${Math.round(Math.abs(w) * 10)} ${w > 0 ? 'to the right' : 'to the left'}`;
}

function fire() {
  if (phase !== 'aim' && phase !== 'cpu') return;
  const idx = duel.turn, p = cur();
  let kind = ammoSel[idx];
  if (phase === 'cpu') kind = cpuPlan.kind;
  if (kind === 'cluster') { if (p.cluster > 0) p.cluster--; else kind = 'pebble'; }
  ammoSel[idx] = 'pebble';
  L.launch(shells[0], p, kind);
  shotsTaken[idx]++; if (isHuman(idx)) shots[idx]++;
  phase = 'flight';
  $('controls').hidden = true;
  squash[idx] = 1;
  const m = L.muzzle(p);
  burst(m.x, m.y, 14, 90, 0.7, 7, 8, -20);
  burst(m.x, m.y, 8, 160, 0.3, 3, 0, 0);
  shake = Math.max(shake, 3 + p.power * 4);
  sfx.launch(p.power);
  drag = null;
  updateHud();
}

function toggleAmmo() {
  if (phase !== 'aim') return;
  const idx = duel.turn, p = cur();
  if (ammoSel[idx] === 'pebble' && p.cluster > 0) ammoSel[idx] = 'cluster';
  else ammoSel[idx] = 'pebble';
  sfx.switch(); updateHud();
}

function onExplode(sh) {
  const big = sh.kind === 'pebble';
  L.explode(duel, sh.x, sh.y, sh.kind, dealt);
  if (sh === shells[0] || sh.kind === 'pebble') lastLand[sh.owner] = sh.x;
  burst(sh.x, sh.y, big ? 36 : 18, big ? 260 : 180, 1.1, 6, 3, 520, 160);   // dirt
  burst(sh.x, sh.y, big ? 22 : 12, big ? 200 : 140, 0.5, 4, 0, 0);          // sparks
  burst(sh.x, sh.y, big ? 14 : 8, 50, 1.3, 14, 4, -30);                      // smoke
  burst(sh.x, sh.y, 10, 320, 0.25, 3, 5, 0);
  shake = Math.max(shake, big ? 12 : 7);
  flash = Math.max(flash, big ? 0.35 : 0.2);
  sfx.boom(big);
  for (let i = 0; i < 2; i++) {
    if (dealt[i] > 0) {
      const p = duel.players[i];
      floatText(p.x, p.y - 50, `-${dealt[i]}`, COL.p[i]);
      hurt[i] = 1;
      burst(p.x, p.y - 12, 16, 220, 0.6, 4, i === 0 ? 7 : 6, 300, 100);
      sfx.hit();
      if (p.hp <= 0) { slowmo = 0.9; shake = 18; burst(p.x, p.y - 12, 40, 340, 1.2, 6, 1, 300, 200); }
    }
  }
  sh.active = false;
}

// ---------- update ----------
const STEP = 1 / 120;
let acc = 0;
function update(dt) {
  updateParticles(dt);
  for (let i = 0; i < MN; i++) {
    const w = duel ? duel.wind : 0.2;
    mx[i] += (w * 140 + 8) * dt; my[i] += Math.sin(mph[i] += dt * 1.3) * 6 * dt;
    if (mx[i] > L.W + 20) mx[i] -= L.W + 40; if (mx[i] < -20) mx[i] += L.W + 40;
  }
  for (const f of floaters) if (f.t > 0) { f.t -= dt; f.y -= 30 * dt; }
  for (let i = 0; i < 2; i++) {
    squash[i] *= Math.exp(-dt * 7); hurt[i] = Math.max(0, hurt[i] - dt * 2.5);
    if (duel) {
      const ty = duel.players[i].y;
      drawY[i] += (ty - drawY[i]) * Math.min(1, dt * 10);
    }
  }
  shake *= Math.exp(-dt * 9); flash = Math.max(0, flash - dt);
  if (!duel) return;

  if (phase === 'aim') {
    const p = cur();
    const fine = keys.has('Shift') ? 0.3 : 1;
    let changed = false;
    if (keys.has('ArrowLeft') || keys.has('a')) { p.angle = L.clamp(p.angle + 55 * fine * dt, 5, 175); changed = true; }
    if (keys.has('ArrowRight') || keys.has('d')) { p.angle = L.clamp(p.angle - 55 * fine * dt, 5, 175); changed = true; }
    if (keys.has('ArrowUp') || keys.has('w')) { p.power = L.clamp(p.power + 0.45 * fine * dt, 0, 1); changed = true; }
    if (keys.has('ArrowDown') || keys.has('s')) { p.power = L.clamp(p.power - 0.45 * fine * dt, 0, 1); changed = true; }
    if (changed) aimChanged();
  } else if (phase === 'cpu') {
    timer += dt;
    const p = cur();
    const k = Math.min(1, timer / 1.0);
    const e = k * k * (3 - 2 * k);
    p.angle = cpuFrom.a + (cpuPlan.angle - cpuFrom.a) * e;
    p.power = cpuFrom.p + (cpuPlan.power - cpuFrom.p) * e;
    if (timer > 1.35) fire();
  } else if (phase === 'flight') {
    acc += dt;
    while (acc >= STEP) {
      acc -= STEP;
      let any = false;
      for (let k = 0; k < 3; k++) {
        const sh = shells[k];
        if (!sh.active) continue;
        any = true;
        const ev = L.stepShell(duel, sh, STEP);
        if (ev === L.EV_GROUND || ev === L.EV_PLAYER) onExplode(sh);
        else if (ev === L.EV_SPLIT) {
          L.splitInto(sh, shells[1], shells[2]);
          burst(sh.x, sh.y, 14, 140, 0.4, 3, 2, 0); sfx.split();
        } else if (ev === L.EV_NONE && Math.random() < 0.35) {
          spawn(sh.x, sh.y, -sh.vx * 0.05, -sh.vy * 0.05, 0.45, sh.kind === 'cluster' ? 3 : 4, sh.kind === 'cluster' ? 2 : 1, 0);
        }
      }
      if (!any) { phase = 'settle'; timer = 0; settle(); break; }
    }
  } else if (phase === 'settle') {
    timer += dt;
    if (timer > 0.85) {
      const w = L.winner(duel);
      if (w >= 0) endDuel(w);
      else { L.nextTurn(duel); beginTurn(); }
    }
  }
}

function settle() {
  L.settlePlayers(duel, dealt);
  for (let i = 0; i < 2; i++) {
    if (dealt[i] > 0) {
      const p = duel.players[i];
      floatText(p.x, p.y - 40, `-${dealt[i]} fall`, COL.p[i]);
      sfx.thud(); shake = Math.max(shake, 6);
      if (p.hp <= 0) slowmo = 0.6;
    }
  }
  updateHud();
}

function endDuel(w) {
  phase = 'over';
  $('controls').hidden = true;
  updateHud();
  let title, text, next;
  if (mode === 'solo') {
    if (w === 0) {
      const gained = L.duelScore(stage, duel.players[0].hp, shots[0]);
      score += gained;
      title = `Stage ${stage} cleared!`;
      text = `+${gained} pts (${duel.players[0].hp} hp left, ${shots[0]} shots). Total ${score}. The next rival aims sharper and the wind grows.`;
      stage++;
      next = 'Next stage';
      sfx.win();
    } else {
      title = w === 2 ? 'Mutual crater!' : 'Knocked out';
      text = `You reached stage ${stage} with ${score} pts.`;
      if (score > best.score || stage > best.stage) {
        if (score > best.score) { best.score = score; text += ' New best score!'; }
        best.stage = Math.max(best.stage, stage);
        saveBest();
      }
      next = 'Try again';
      sfx.lose();
      stage = -1; // flag: next button starts a new run
    }
    if (w === 0 && score > best.score) { best.score = score; best.stage = Math.max(best.stage, stage); saveBest(); }
  } else {
    if (w < 2) wins[w]++;
    const done = wins[0] >= 2 || wins[1] >= 2;
    title = w === 2 ? 'Both blown away!' : `Player ${w + 1} takes round ${roundNo}`;
    text = done ? `Player ${wins[0] >= 2 ? 1 : 2} wins the match ${Math.max(...wins)}–${Math.min(...wins)}!` : `Score ${wins[0]}–${wins[1]}. First to 2 rounds wins.`;
    next = done ? 'Rematch' : 'Next round';
    if (done) roundNo = -1; else roundNo++;
    sfx.win();
  }
  setTimeout(() => {
    $('resTitle').textContent = title;
    $('resText').textContent = text;
    $('nextBtn').textContent = next;
    show('result', true);
    $('nextBtn').focus();
    announce(`${title}. ${text}`);
  }, 900);
}

function nextFromResult() {
  sfx.ui();
  show('result', false);
  if (mode === 'solo' && stage < 0) { startRun('solo'); return; }
  if (mode === 'duo' && roundNo < 0) { startRun('duo'); return; }
  startDuel();
}

function aimChanged() {
  previewDirty = true;
  const a = Math.round(cur().angle);
  if (a !== lastTickAngle && a % 5 === 0) { sfx.tick(); }
  lastTickAngle = a;
  updateAimRead();
}

// ---------- HUD ----------
function updateHud() {
  if (!duel) return;
  for (let i = 0; i < 2; i++) {
    const p = duel.players[i];
    $('hp' + i).style.width = `${p.hp}%`;
    $('n' + i).parentElement.classList.toggle('turn', duel.turn === i && phase !== 'over');
    $('w' + i).textContent = mode === 'duo' ? '★'.repeat(wins[i]) : (i === 0 ? `${score} pts` : '');
  }
  $('mid').textContent = mode === 'solo' ? `Stage ${stage}` : `Round ${roundNo}`;
  const p = cur();
  const sel = ammoSel[duel.turn];
  $('ammoLabel').textContent = sel === 'cluster' ? `Cluster ×${p.cluster}` : `Pebble${p.cluster ? ` · ${p.cluster} cluster` : ''}`;
  $('ammoBtn').classList.toggle('cluster', sel === 'cluster');
  $('ammoBtn').disabled = p.cluster <= 0 && sel === 'pebble';
  updateAimRead();
}
function updateAimRead() {
  if (!duel) return;
  const p = cur();
  const facing = duel.players[1 - duel.turn].x > p.x;
  const a = facing ? p.angle : 180 - p.angle;
  $('aimread').textContent = `${Math.round(a)}° · ${Math.round(p.power * 100)}%`;
}
function announce(t) { $('live').textContent = t; }
function show(id, on) { $(id).hidden = !on; }

// ---------- render ----------
function render() {
  cx.setTransform(1, 0, 0, 1, 0, 0);
  cx.drawImage(bg, 0, 0);
  if (!duel) return;
  const sx = (Math.random() - 0.5) * shake, sy = (Math.random() - 0.5) * shake;
  cx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * (ox + sx), dpr * (oy + sy));

  // wind motes
  cx.strokeStyle = 'rgba(255,247,234,.35)'; cx.lineWidth = 1.2;
  cx.beginPath();
  const len = duel.wind * 22;
  for (let i = 0; i < MN; i++) { cx.moveTo(mx[i], my[i]); cx.lineTo(mx[i] - len - 2, my[i]); }
  cx.stroke();

  drawTerrain();
  if (phase === 'aim' || phase === 'cpu') drawAim();
  for (let i = 0; i < 2; i++) drawBunker(i);
  drawShells();
  drawParticles();
  cx.textAlign = 'center'; cx.font = `800 ${Math.round(20 * Math.max(1, 0.6 / scale))}px system-ui, sans-serif`;
  for (const f of floaters) {
    if (f.t <= 0) continue;
    cx.globalAlpha = Math.min(1, f.t * 2);
    cx.lineWidth = 4; cx.strokeStyle = 'rgba(20,16,40,.8)'; cx.strokeText(f.text, f.x, f.y);
    cx.fillStyle = f.col; cx.fillText(f.text, f.x, f.y);
  }
  cx.globalAlpha = 1;
  cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (phase !== 'title') drawWind();
  if (flash > 0) {
    cx.fillStyle = `rgba(255,226,168,${flash * 0.5})`;
    cx.fillRect(0, 0, vw, vh);
  }
}

let earthGrad = null, gradFor = 0;
function drawTerrain() {
  const t = duel.terrain;
  const bottom = (vh - oy) / scale + 20;
  if (!earthGrad || gradFor !== bottom) {
    earthGrad = cx.createLinearGradient(0, L.H * 0.3, 0, L.H);
    earthGrad.addColorStop(0, COL.earthTop); earthGrad.addColorStop(1, COL.earthBot);
    gradFor = bottom;
  }
  const left = -ox / scale - 20, right = (vw - ox) / scale + 20;
  cx.fillStyle = earthGrad;
  cx.beginPath();
  cx.moveTo(left, bottom); cx.lineTo(left, t[0]);
  for (let i = 0; i <= L.COLS; i++) cx.lineTo(i * L.COL_W, t[i]);
  cx.lineTo(right, t[L.COLS]); cx.lineTo(right, bottom); cx.closePath();
  cx.fill();
  // strata lines
  cx.strokeStyle = 'rgba(255,255,255,.05)'; cx.lineWidth = 2;
  cx.beginPath();
  for (let band = 1; band <= 3; band++) {
    cx.moveTo(left, Math.max(t[0] + band * 26, L.H * 0.5 + band * 34 + Math.sin(band) * 8));
    for (let i = 0; i <= L.COLS; i += 2) {
      cx.lineTo(i * L.COL_W, Math.max(t[i] + band * 26, L.H * 0.5 + band * 34 + Math.sin(i * 0.08 + band) * 8));
    }
    cx.lineTo(right, Math.max(t[L.COLS] + band * 26, L.H * 0.5 + band * 34));
  }
  cx.stroke();
  // glowing rim
  cx.strokeStyle = COL.rim; cx.lineWidth = 3.5; cx.lineJoin = 'round';
  cx.beginPath(); cx.moveTo(left, t[0]);
  for (let i = 0; i <= L.COLS; i++) cx.lineTo(i * L.COL_W, t[i]);
  cx.lineTo(right, t[L.COLS]);
  cx.stroke();
}

function drawBunker(i) {
  const p = duel.players[i];
  const x = p.x, y = drawY[i];
  const sq = squash[i];
  const dead = p.hp <= 0;
  cx.save();
  cx.translate(x + (hurt[i] > 0 ? Math.sin(hurt[i] * 40) * 3 * hurt[i] : 0), y);
  cx.scale(1 + sq * 0.25, 1 - sq * 0.22);
  // barrel
  const a = p.angle * Math.PI / 180;
  cx.strokeStyle = dead ? '#555' : '#2a2140'; cx.lineWidth = 9; cx.lineCap = 'round';
  cx.beginPath(); cx.moveTo(0, -14); cx.lineTo(Math.cos(a) * (24 - sq * 6), -14 - Math.sin(a) * (24 - sq * 6)); cx.stroke();
  cx.strokeStyle = dead ? '#777' : COL.p[i]; cx.lineWidth = 5;
  cx.beginPath(); cx.moveTo(0, -14); cx.lineTo(Math.cos(a) * (22 - sq * 6), -14 - Math.sin(a) * (22 - sq * 6)); cx.stroke();
  // dome
  cx.fillStyle = dead ? '#4a4458' : (hurt[i] > 0.5 ? '#fff7ea' : COL.p[i]);
  cx.beginPath(); cx.ellipse(0, -2, 20, 20, 0, Math.PI, 0); cx.closePath(); cx.fill();
  cx.fillStyle = dead ? '#3a3448' : COL.pDark[i];
  cx.fillRect(-22, -4, 44, 7);
  // eyes look along the barrel
  if (!dead) {
    const ex = Math.cos(a) * 2.5, ey = -Math.sin(a) * 2.5;
    cx.fillStyle = '#fff7ea';
    cx.beginPath(); cx.arc(-6, -11, 4.2, 0, 7); cx.arc(6, -11, 4.2, 0, 7); cx.fill();
    cx.fillStyle = '#2a2140';
    cx.beginPath(); cx.arc(-6 + ex, -11 + ey, 2, 0, 7); cx.arc(6 + ex, -11 + ey, 2, 0, 7); cx.fill();
  } else {
    cx.strokeStyle = '#2a2140'; cx.lineWidth = 2;
    cx.beginPath(); cx.moveTo(-9, -14); cx.lineTo(-3, -8); cx.moveTo(-3, -14); cx.lineTo(-9, -8);
    cx.moveTo(3, -14); cx.lineTo(9, -8); cx.moveTo(9, -14); cx.lineTo(3, -8); cx.stroke();
  }
  cx.restore();
  // turn marker
  if (duel.turn === i && (phase === 'aim' || phase === 'cpu')) {
    const bob = Math.sin(performance.now() / 200) * 3;
    cx.fillStyle = COL.shell;
    cx.beginPath(); cx.moveTo(x - 7, y - 58 + bob); cx.lineTo(x + 7, y - 58 + bob); cx.lineTo(x, y - 48 + bob); cx.fill();
  }
  // last landing marker
  if (!Number.isNaN(lastLand[i]) && (phase === 'aim') && duel.turn === i) {
    const lx = lastLand[i], ly = L.heightAt(duel.terrain, lx);
    cx.strokeStyle = COL.p[i]; cx.globalAlpha = 0.7; cx.lineWidth = 2;
    cx.beginPath(); cx.moveTo(lx - 7, ly - 7); cx.lineTo(lx + 7, ly + 7); cx.moveTo(lx + 7, ly - 7); cx.lineTo(lx - 7, ly + 7); cx.stroke();
    cx.globalAlpha = 1;
  }
}

function drawAim() {
  const p = cur();
  if (previewDirty) {
    // short preview of the arc, ignoring wind: reading the wind is your job
    L.simulate(duel, p, p.angle, p.power, 0, 0.42 + p.power * 0.2, preview, 3);
    previewDirty = phase === 'cpu';
  }
  cx.fillStyle = COL.shell;
  const n = preview.count | 0;
  for (let k = 1; k < n; k++) {
    cx.globalAlpha = 1 - k / n;
    cx.beginPath(); cx.arc(preview[k * 2], preview[k * 2 + 1], 2.6, 0, 7); cx.fill();
  }
  cx.globalAlpha = 1;
  // power ring
  const y = drawY[duel.turn] - 14;
  cx.strokeStyle = 'rgba(255,247,234,.2)'; cx.lineWidth = 4;
  cx.beginPath(); cx.arc(p.x, y, 34, 0, 7); cx.stroke();
  cx.strokeStyle = COL.shell;
  cx.beginPath(); cx.arc(p.x, y, 34, -Math.PI / 2, -Math.PI / 2 + p.power * Math.PI * 2); cx.stroke();
  if (drag && drag.active) {
    cx.strokeStyle = 'rgba(255,247,234,.5)'; cx.lineWidth = 2; cx.setLineDash([5, 6]);
    cx.beginPath(); cx.moveTo(drag.wx0, drag.wy0); cx.lineTo(drag.wx, drag.wy); cx.stroke();
    cx.setLineDash([]);
    cx.fillStyle = 'rgba(255,247,234,.6)'; cx.beginPath(); cx.arc(drag.wx, drag.wy, 6, 0, 7); cx.fill();
  }
}

function drawShells() {
  for (let k = 0; k < 3; k++) {
    const sh = shells[k];
    if (!sh.active) continue;
    const col = sh.kind === 'cluster' ? COL.cluster : COL.shell;
    const top = -oy / scale + 8;
    if (sh.y < top) {
      // above the screen: show an arrow at the top edge
      cx.fillStyle = col;
      cx.beginPath(); cx.moveTo(sh.x, top); cx.lineTo(sh.x - 7, top + 12); cx.lineTo(sh.x + 7, top + 12); cx.fill();
      continue;
    }
    cx.fillStyle = col; cx.globalAlpha = 0.3;
    cx.beginPath(); cx.arc(sh.x, sh.y, 10, 0, 7); cx.fill();
    cx.globalAlpha = 1;
    cx.beginPath(); cx.arc(sh.x, sh.y, sh.kind === 'cluster' ? 4 : 5.5, 0, 7); cx.fill();
    cx.fillStyle = '#fff7ea'; cx.beginPath(); cx.arc(sh.x - 1.5, sh.y - 1.5, 1.8, 0, 7); cx.fill();
  }
}

function drawWind() {
  const w = duel.wind;
  const x = vw / 2, y = vw < 520 ? 74 : 66;
  cx.fillStyle = 'rgba(20,16,40,.45)';
  cx.beginPath(); if (cx.roundRect) cx.roundRect(x - 70, y - 15, 140, 30, 15); else cx.rect(x - 70, y - 15, 140, 30); cx.fill();
  cx.fillStyle = '#fff7ea'; cx.font = '700 12px system-ui, sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
  if (Math.abs(w) < 0.05) { cx.fillText('WIND · CALM', x, y); cx.textBaseline = 'alphabetic'; return; }
  cx.fillText(`${Math.round(Math.abs(w) * 10)}`, x, y);
  const dir = w > 0 ? 1 : -1, l = 12 + Math.abs(w) * 36;
  cx.strokeStyle = COL.shell; cx.fillStyle = COL.shell; cx.lineWidth = 3; cx.lineCap = 'round';
  const x0 = x + dir * 12;
  cx.beginPath(); cx.moveTo(x0, y); cx.lineTo(x0 + dir * l, y); cx.stroke();
  cx.beginPath(); cx.moveTo(x0 + dir * (l + 7), y); cx.lineTo(x0 + dir * (l - 2), y - 6); cx.lineTo(x0 + dir * (l - 2), y + 6); cx.fill();
  cx.textBaseline = 'alphabetic';
}

// ---------- loop ----------
let last = performance.now();
function frame(now) {
  let dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!paused) {
    if (slowmo > 0) { slowmo -= dt; dt *= 0.35; }
    update(dt);
  }
  render();
  requestAnimationFrame(frame);
}

// ---------- pause ----------
function playing() { return duel && phase !== 'title' && $('title').hidden && $('result').hidden; }
function setPaused(v) {
  if (v && !playing()) return;
  paused = v;
  show('pause', v);
  if (v) $('resumeBtn').focus();
  keys.clear(); drag = null;
}
document.addEventListener('visibilitychange', () => { if (document.hidden) setPaused(true); });

// ---------- input ----------
const KEYMAP = { A: 'a', D: 'd', W: 'w', S: 's' };
window.addEventListener('keydown', (e) => {
  const k = KEYMAP[e.key] || e.key;
  if (k === 'm' || k === 'M') { toggleMute(); return; }
  if (!$('title').hidden || !$('result').hidden) return;
  if (k === 'p' || k === 'P' || k === 'Escape') { setPaused(!paused); e.preventDefault(); return; }
  if (paused) return;
  if (k === 'r' || k === 'R') { startRun(mode); return; }
  if (phase !== 'aim') return;
  if (k === ' ' || k === 'Enter') { if (!e.repeat) fire(); e.preventDefault(); return; }
  if (k === 'q' || k === 'Q' || k === 'e' || k === 'E' || k === 'x' || k === 'X') { toggleAmmo(); e.preventDefault(); return; }
  if (k.startsWith('Arrow') || 'adws'.includes(k) || k === 'Shift') { keys.add(k); e.preventDefault(); }
});
window.addEventListener('keyup', (e) => { keys.delete(KEYMAP[e.key] || e.key); });
window.addEventListener('blur', () => keys.clear());

function toWorld(e) { return { x: (e.clientX - ox) / scale, y: (e.clientY - oy) / scale }; }
cv.addEventListener('pointerdown', (e) => {
  unlock();
  if (phase !== 'aim' || paused) return;
  const w = toWorld(e);
  drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, wx0: w.x, wy0: w.y, wx: w.x, wy: w.y, active: false, a0: cur().angle, p0: cur().power };
  cv.setPointerCapture(e.pointerId);
});
cv.addEventListener('pointermove', (e) => {
  if (!drag || drag.id !== e.pointerId || phase !== 'aim') return;
  const w = toWorld(e);
  drag.wx = w.x; drag.wy = w.y;
  const dx = (e.clientX - drag.x0) / scale, dy = (e.clientY - drag.y0) / scale;
  if (!drag.active && Math.hypot(dx, dy) > 10) drag.active = true;
  if (drag.active) {
    const aim = L.dragToAim(dx, dy, 170);
    const p = cur();
    p.angle = aim.angle; p.power = aim.power;
    aimChanged();
  }
});
function endDrag(e, cancel) {
  if (!drag || drag.id !== e.pointerId) return;
  const d = drag; drag = null;
  if (phase !== 'aim') return;
  const dx = (e.clientX - d.x0) / scale, dy = (e.clientY - d.y0) / scale;
  if (cancel || !d.active || Math.hypot(dx, dy) < 22) {
    if (d.active) { const p = cur(); p.angle = d.a0; p.power = d.p0; aimChanged(); }
    return;
  }
  fire();
}
cv.addEventListener('pointerup', (e) => endDrag(e, false));
cv.addEventListener('pointercancel', (e) => endDrag(e, true));

function toggleMute() {
  unlock();
  setMuted(!isMuted());
  $('muteBtn').classList.toggle('muted', isMuted());
  $('muteBtn').setAttribute('aria-label', isMuted() ? 'Unmute sound' : 'Mute sound');
  if (!isMuted()) sfx.ui();
}

$('soloBtn').addEventListener('click', () => startRun('solo'));
$('duoBtn').addEventListener('click', () => startRun('duo'));
$('fireBtn').addEventListener('click', () => { unlock(); fire(); });
$('ammoBtn').addEventListener('click', () => { unlock(); toggleAmmo(); });
$('pauseBtn').addEventListener('click', () => setPaused(!paused));
$('muteBtn').addEventListener('click', toggleMute);
$('resumeBtn').addEventListener('click', () => { sfx.ui(); setPaused(false); });
$('restartBtn').addEventListener('click', () => { setPaused(false); startRun(mode); });
$('menuBtn').addEventListener('click', toMenu);
$('resMenuBtn').addEventListener('click', toMenu);
$('nextBtn').addEventListener('click', nextFromResult);
function toMenu() {
  sfx.ui();
  paused = false; phase = 'title';
  show('pause', false); show('result', false); show('title', true);
  $('hud').hidden = true; $('controls').hidden = true; $('pauseBtn').hidden = true;
  showBest(); $('soloBtn').focus();
}

// ---------- boot: a demo field behind the title ----------
$('muteBtn').classList.toggle('muted', isMuted());
duel = L.createDuel(12345, { windMax: 0.4 });
hillSeed = 12345;
for (let i = 0; i < 2; i++) drawY[i] = duel.players[i].y;
resize();
showBest();
requestAnimationFrame(frame);
