import {
  createBody, computeAccelerations, step, recenter, orbiter, heaviest,
  predictPath, makePreset, PRESETS, centerOfMass, DEFAULT_SOFTENING,
} from './physics.js';
import { encodeGarden, decodeGarden, edgeMarker } from './garden.js';

const DT = 0.1;
const STEPS_PER_FRAME = 5;           // per 60 Hz frame at speed 1
const FRAME_MS = 1000 / 60;
const YEAR = (2 * Math.PI * 200) / 10; // period of a 200px orbit around a 20000 star
const TRAIL_MAX = 140;
const MAX_BODIES = 150;
const LAUNCH_GAIN = 0.06;
const STORE_KEY = 'orbit-garden:v1';
const PALETTE_IDX = [0, 1, 2, 3, 4, 5];

const $ = s => document.querySelector(s);
const canvas = $('#sky');
const ctx = canvas.getContext('2d');
const hintEl = $('#hint');
const statBodies = $('#stat-bodies'), statMerges = $('#stat-merges'), statTime = $('#stat-time');
const btnPause = $('#btn-pause'), btnTrails = $('#btn-trails');
const speedEl = $('#speed'), presetEl = $('#preset');

const state = {
  bodies: [], time: 0, merges: 0,
  paused: false, trails: true, speed: 1, mass: 150, preset: 'solar',
  zoom: 1, camX: 0, camY: 0, colorCursor: 0, launched: 0,
};
const history = [];   // undo stack, newest last: a body id, or { scene } snapshot before Clear / scene change
const pointers = new Map(); // active pointers: id -> { x, y }
let pinch = null;     // { mx, my, d } while two fingers are down
let pan = null;       // { id, x, y } while panning with mouse
let drag = null;      // { sx, sy, x, y, cx, cy, id }
let theme = {};
let W = 0, H = 0, DPR = 1;
let stars = [];
let acc = 0, trailAcc = 0, lastT = 0;

// ---------- theme ----------
function readTheme() {
  const cs = getComputedStyle(document.documentElement);
  const g = n => cs.getPropertyValue(n).trim();
  theme = {
    ink: g('--ink'), muted: g('--muted'), accent: g('--accent'),
    star: g('--star'), star2: g('--star2'), dot: g('--dot'),
    planets: g('--planets').split(',').map(s => s.trim()),
    dark: matchMedia('(prefers-color-scheme: dark)').matches,
  };
}
function colorOf(b) {
  if (b.color === 'star') return theme.star;
  if (b.color === 'star2') return theme.star2;
  const i = typeof b.color === 'number' ? b.color : 0;
  return theme.planets[i % theme.planets.length];
}
function nextColor() { return PALETTE_IDX[state.colorCursor++ % PALETTE_IDX.length]; }
function colorForMass(m) { return m >= 4000 ? (state.colorCursor++ % 2 ? 'star2' : 'star') : nextColor(); }

// ---------- view ----------
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const n = Math.round((W * H) / 9000);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  stars = Array.from({ length: n }, () => [rnd() * W, rnd() * H, rnd() * 1.2 + 0.2, rnd()]);
}
const scale = () => state.zoom * Math.min(W, H) / 820;
const toScreen = (x, y) => [W / 2 + (x - state.camX) * scale(), H / 2 + (y - state.camY) * scale()];
const toWorld = (sx, sy) => [(sx - W / 2) / scale() + state.camX, (sy - H / 2) / scale() + state.camY];

// ---------- persistence ----------
function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({
      bodies: state.bodies.map(b => [b.x, b.y, b.vx, b.vy, b.m, b.color]),
      time: state.time, merges: state.merges, trails: state.trails, speed: state.speed,
      mass: state.mass, preset: state.preset, zoom: state.zoom, camX: state.camX, camY: state.camY, colorCursor: state.colorCursor,
      launched: state.launched,
    }));
  } catch { /* storage unavailable: fine */ }
}
function load() {
  try {
    const d = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (!d) return false;
    Object.assign(state, {
      time: +d.time || 0, merges: +d.merges || 0, trails: d.trails !== false,
      speed: +d.speed || 1, mass: +d.mass || 150, preset: PRESETS[d.preset] ? d.preset : 'solar',
      zoom: Math.min(4, Math.max(0.25, +d.zoom || 1)), camX: +d.camX || 0, camY: +d.camY || 0, colorCursor: +d.colorCursor || 0,
      launched: +d.launched || 0,
    });
    if (Array.isArray(d.bodies) && d.bodies.length) {
      state.bodies = d.bodies
        .filter(a => Array.isArray(a) && a.slice(0, 5).every(Number.isFinite))
        .map(([x, y, vx, vy, m, color]) => createBody({ x, y, vx, vy, m, color }));
    }
    return state.bodies.length > 0;
  } catch { return false; }
}

// ---------- scene ops ----------
function snapshot() {
  return {
    bodies: state.bodies.map(b => ({ x: b.x, y: b.y, vx: b.vx, vy: b.vy, m: b.m, color: b.color, trail: b.trail.slice() })),
    time: state.time, merges: state.merges, preset: state.preset,
  };
}
function loadPreset(name, undoable = false) {
  const snap = undoable && state.bodies.length ? snapshot() : null;
  state.preset = name;
  state.bodies = makePreset(name, PALETTE_IDX);
  state.time = 0; state.merges = 0; history.length = 0;
  if (snap) {
    history.push({ scene: snap });
    setHint(`Loaded “${PRESETS[name]}”. Changed your mind? Undo (Z) brings your old garden back.`);
  }
  computeAccelerations(state.bodies, DEFAULT_SOFTENING);
  presetEl.value = name;
  save();
}
function loadBodies(list, preset = 'empty') {
  state.bodies = list.map(o => {
    const b = createBody(o);
    if (o.trail) b.trail = o.trail;
    return b;
  });
  state.preset = preset; presetEl.value = preset;
  computeAccelerations(state.bodies, DEFAULT_SOFTENING);
}
function addBody(b) {
  if (state.bodies.length >= MAX_BODIES) {
    setHint(`That's a crowded garden (${MAX_BODIES} bodies max). Clear some space first.`);
    return;
  }
  state.bodies.push(b);
  history.push(b.id);
  if (history.length > 200) history.shift();
  computeAccelerations(state.bodies, DEFAULT_SOFTENING);
  state.launched++;
  if (state.launched === 1) setHint('Nice! Tip: tap without dragging to drop a planet on a perfect circular orbit.');
  else if (state.launched === 3) setHint('Made a mess? Undo (Z) removes your last body. Pinch or scroll to zoom; right-drag or two fingers to pan.');
  else if (state.launched === 5) setHint('Try the Star mass, or the Figure-eight scene. Press F if things drift away.');
}
function addOrbiter() {
  const parent = heaviest(state.bodies);
  const m = Math.min(state.mass, 1000);
  if (!parent) { addBody(createBody({ m: 20000, color: 'star' })); return; }
  const r = parent.r * 3 + 40 + Math.random() * 260;
  addBody(orbiter(parent, r, Math.random() * Math.PI * 2, m, nextColor()));
}
function circularAt(x, y, m, color = null) {
  // Orbit the body exerting the strongest pull at this point.
  let best = null, bestF = 0;
  for (const b of state.bodies) {
    const f = b.m / ((b.x - x) ** 2 + (b.y - y) ** 2 + 1);
    if (f > bestF) { bestF = f; best = b; }
  }
  if (!best) return createBody({ x, y, m, color });
  const r = Math.hypot(x - best.x, y - best.y);
  if (r < best.r * 1.5) return null;
  const ang = Math.atan2(y - best.y, x - best.x);
  return orbiter(best, r, ang, m, color);
}
function setHint(t) { hintEl.textContent = t; }
function undo() {
  // Remove the most recent body you added that still exists (merged-away bodies are skipped).
  while (history.length) {
    const id = history.pop();
    if (typeof id === 'object') {
      const s = id.scene;
      loadBodies(s.bodies, s.preset);
      state.time = s.time; state.merges = s.merges;
      setHint('Your previous garden is back.');
      save();
      return;
    }
    const i = state.bodies.findIndex(b => b.id === id);
    if (i >= 0) {
      state.bodies.splice(i, 1);
      computeAccelerations(state.bodies, DEFAULT_SOFTENING);
      setHint('Removed your last body. Press Z again to keep undoing.');
      save();
      return;
    }
  }
  setHint('Nothing to undo. Bodies you add can be undone until they merge, and so can Clear or a scene change.');
}

// ---------- simulation ----------
function update(frames) {
  if (state.paused) return;
  acc += STEPS_PER_FRAME * state.speed * frames;
  while (acc >= 1) {
    state.merges += step(state.bodies, DT, { eps: DEFAULT_SOFTENING, merge: true });
    state.time += DT;
    acc -= 1;
  }
  const c = centerOfMass(state.bodies);
  const before = state.bodies.length;
  state.bodies = state.bodies.filter(b => (b.x - c.x) ** 2 + (b.y - c.y) ** 2 < 8000 * 8000);
  if (state.bodies.length !== before) computeAccelerations(state.bodies, DEFAULT_SOFTENING);
  trailAcc += frames;
  const pushTrail = trailAcc >= 1;
  if (pushTrail) trailAcc %= 1;
  for (const b of state.bodies) {
    if (pushTrail) {
      b.trail.push([b.x, b.y]);
      if (b.trail.length > TRAIL_MAX) b.trail.shift();
    }
    if (b.flash) b.flash = Math.max(0, b.flash - 0.03 * frames);
  }
}

// ---------- drawing ----------
function drawStars() {
  ctx.fillStyle = theme.dot;
  for (const [x, y, r, a] of stars) {
    ctx.globalAlpha = theme.dark ? 0.25 + a * 0.6 : 0.5 + a * 0.4;
    ctx.beginPath(); ctx.arc(x, y, theme.dark ? r : r * 0.8, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}
function drawTrail(b, col) {
  const t = b.trail;
  if (t.length < 2) return;
  const s = scale(), ox = W / 2 - state.camX * s, oy = H / 2 - state.camY * s;
  const chunks = 7;
  const per = Math.ceil(t.length / chunks);
  ctx.strokeStyle = col;
  ctx.lineWidth = Math.max(1, Math.min(2.5, b.r * s * 0.5));
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (let c = 0; c < chunks; c++) {
    const a = c * per, e = Math.min(t.length - 1, (c + 1) * per);
    if (e <= a) continue;
    ctx.globalAlpha = ((c + 1) / chunks) * (theme.dark ? 0.55 : 0.45);
    ctx.beginPath();
    for (let i = a; i <= e; i++) {
      const sx = ox + t[i][0] * s, sy = oy + t[i][1] * s;
      i === a ? ctx.moveTo(sx, sy) : ctx.lineTo(sx, sy);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}
function drawBody(b) {
  const [x, y] = toScreen(b.x, b.y);
  const r = Math.max(1.5, b.r * scale());
  const col = colorOf(b);
  if (b.m >= 4000) {
    const g = ctx.createRadialGradient(x, y, r * 0.3, x, y, r * 3.2);
    g.addColorStop(0, col); g.addColorStop(1, 'transparent');
    ctx.globalAlpha = theme.dark ? 0.45 : 0.3;
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 3.2, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = col;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  // soft highlight
  ctx.fillStyle = theme.dark ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.35)';
  ctx.beginPath(); ctx.arc(x - r * 0.3, y - r * 0.3, r * 0.45, 0, Math.PI * 2); ctx.fill();
  if (b.flash > 0) {
    ctx.strokeStyle = col; ctx.lineWidth = 2;
    ctx.globalAlpha = b.flash;
    ctx.beginPath(); ctx.arc(x, y, r + (1 - b.flash) * 30, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1;
  }
}
function drawDrag() {
  if (!drag) return;
  const m = state.mass;
  const [x0, y0] = toScreen(drag.x, drag.y);
  const moved = Math.hypot(drag.csx - drag.sx, drag.csy - drag.sy) > 6;
  let cand;
  if (moved) {
    const [cx, cy] = toWorld(drag.csx, drag.csy);
    cand = { x: drag.x, y: drag.y, vx: (cx - drag.x) * LAUNCH_GAIN, vy: (cy - drag.y) * LAUNCH_GAIN, m };
  } else {
    cand = circularAt(drag.x, drag.y, m);
  }
  if (cand && state.bodies.length) {
    const n = state.bodies.length + 1;
    const steps = Math.max(200, Math.min(1100, Math.floor(90000 / (n * n))));
    const { points, hit } = predictPath(state.bodies, cand, steps, DT);
    ctx.fillStyle = theme.accent;
    for (let i = 0; i < points.length; i += 2) {
      const [px, py] = toScreen(points[i][0], points[i][1]);
      ctx.globalAlpha = 0.9 * (1 - i / points.length) + 0.1;
      ctx.beginPath(); ctx.arc(px, py, 1.6, 0, Math.PI * 2); ctx.fill();
    }
    if (hit) {
      const [hx, hy] = toScreen(...points[points.length - 1]);
      ctx.strokeStyle = theme.accent; ctx.lineWidth = 2; ctx.globalAlpha = 0.9;
      ctx.beginPath(); ctx.moveTo(hx - 5, hy - 5); ctx.lineTo(hx + 5, hy + 5);
      ctx.moveTo(hx + 5, hy - 5); ctx.lineTo(hx - 5, hy + 5); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  if (moved) {
    ctx.strokeStyle = theme.ink; ctx.globalAlpha = 0.5; ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(drag.csx, drag.csy); ctx.stroke();
    ctx.setLineDash([]); ctx.globalAlpha = 1;
  }
  const r = Math.max(2, (0.85 * Math.cbrt(m)) * scale());
  ctx.strokeStyle = theme.accent; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(x0, y0, Math.max(r, 2.5), 0, Math.PI * 2); ctx.stroke();
}
function drawOffscreen() {
  // Little arrows at the edge point to bodies that have wandered out of view.
  let n = 0;
  for (const b of state.bodies) {
    const [sx, sy] = toScreen(b.x, b.y);
    const r = b.r * scale();
    if (sx > -r && sx < W + r && sy > -r && sy < H + r) continue;
    const mk = edgeMarker(sx, sy, W, H, 12);
    if (!mk || ++n > 60) continue;
    const size = b.m >= 4000 ? 8 : b.m >= 1000 ? 6.5 : 5;
    ctx.save();
    ctx.translate(mk.x, mk.y); ctx.rotate(mk.angle);
    ctx.fillStyle = colorOf(b); ctx.globalAlpha = 0.85;
    ctx.beginPath(); ctx.moveTo(size, 0); ctx.lineTo(-size, -size * 0.75); ctx.lineTo(-size * 0.5, 0); ctx.lineTo(-size, size * 0.75);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
}
function draw() {
  ctx.clearRect(0, 0, W, H);
  drawStars();
  if (state.trails) for (const b of state.bodies) drawTrail(b, colorOf(b));
  const sorted = [...state.bodies].sort((a, b) => a.m - b.m);
  for (const b of sorted) drawBody(b);
  drawOffscreen();
  drawDrag();
}

let lastStats = '';
function updateStats() {
  const s = `${state.bodies.length}|${state.merges}|${Math.floor(state.time / YEAR)}`;
  if (s === lastStats) return;
  lastStats = s;
  statBodies.textContent = state.bodies.length;
  statMerges.textContent = state.merges;
  statTime.textContent = Math.floor(state.time / YEAR);
}

function frame(t) {
  // Advance by real elapsed time so 120 Hz screens don't run the sky twice as fast.
  const frames = lastT ? Math.min(Math.max(t - lastT, 0), 100) / FRAME_MS : 1;
  lastT = t;
  update(frames);
  draw();
  updateStats();
  requestAnimationFrame(frame);
}

// ---------- input ----------
// One finger / left mouse: launch. Two fingers: pinch to zoom and pan.
// Right or middle mouse, or Shift + drag: pan.
canvas.addEventListener('pointerdown', e => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) {
    drag = null; pan = null;          // a second finger turns a launch into a pinch
    pinch = pinchInfo();
    return;
  }
  if (pointers.size > 2 || pinch) return;
  if (e.pointerType === 'mouse' && (e.button === 1 || e.button === 2 || e.shiftKey)) {
    e.preventDefault();
    pan = { id: e.pointerId, x: e.clientX, y: e.clientY };
    canvas.classList.add('panning');
    return;
  }
  if (e.button !== 0 && e.pointerType === 'mouse') return;
  const [x, y] = toWorld(e.clientX, e.clientY);
  drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, csx: e.clientX, csy: e.clientY, x, y };
});
function pinchInfo() {
  const [a, b] = [...pointers.values()];
  return { mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
}
canvas.addEventListener('pointermove', e => {
  const p = pointers.get(e.pointerId);
  if (p) { p.x = e.clientX; p.y = e.clientY; }
  if (pinch && pointers.size === 2) {
    const n = pinchInfo();
    const [wx, wy] = toWorld(pinch.mx, pinch.my);   // world point that was under the fingers
    setZoom(state.zoom * n.d / pinch.d);
    state.camX = wx - (n.mx - W / 2) / scale();
    state.camY = wy - (n.my - H / 2) / scale();
    pinch = n;
    return;
  }
  if (pan && e.pointerId === pan.id) {
    state.camX -= (e.clientX - pan.x) / scale();
    state.camY -= (e.clientY - pan.y) / scale();
    pan.x = e.clientX; pan.y = e.clientY;
    return;
  }
  if (!drag || e.pointerId !== drag.id) return;
  drag.csx = e.clientX; drag.csy = e.clientY;
});
function endDrag(e, cancel) {
  pointers.delete(e.pointerId);
  if (pinch) { if (pointers.size < 2) pinch = null; return; }
  if (pan && e.pointerId === pan.id) { pan = null; canvas.classList.remove('panning'); save(); return; }
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag; drag = null;
  if (cancel) return;
  const m = state.mass;
  if (Math.hypot(d.csx - d.sx, d.csy - d.sy) > 6) {
    const [cx, cy] = toWorld(d.csx, d.csy);
    addBody(createBody({ x: d.x, y: d.y, vx: (cx - d.x) * LAUNCH_GAIN, vy: (cy - d.y) * LAUNCH_GAIN, m, color: colorForMass(m) }));
  } else {
    const b = circularAt(d.x, d.y, m, colorForMass(m));
    if (b) addBody(b); else setHint('Too close to that body — tap a little further out.');
  }
}
canvas.addEventListener('pointerup', e => endDrag(e, false));
canvas.addEventListener('pointercancel', e => endDrag(e, true));
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('wheel', e => {
  e.preventDefault();
  zoomAt(state.zoom * Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY);
}, { passive: false });

/** Zoom so the world point under screen point (sx, sy) stays put. */
function zoomAt(z, sx = W / 2, sy = H / 2) {
  const [wx, wy] = toWorld(sx, sy);
  setZoom(z);
  state.camX = wx - (sx - W / 2) / scale();
  state.camY = wy - (sy - H / 2) / scale();
}
function setZoom(z) { state.zoom = Math.min(4, Math.max(0.25, z)); }
function setPaused(p) {
  state.paused = p;
  btnPause.textContent = p ? 'Play' : 'Pause';
  btnPause.classList.toggle('paused', p);
}
function setTrails(t) {
  state.trails = t;
  btnTrails.setAttribute('aria-pressed', String(t));
  if (!t) for (const b of state.bodies) b.trail.length = 0;
}
function setMass(m) {
  state.mass = m;
  const r = document.querySelector(`input[name=mass][value="${m}"]`);
  if (r) r.checked = true;
}
async function share() {
  if (!state.bodies.length) { setHint('Add something to the garden before sharing it.'); return; }
  const url = location.href.split('#')[0] + '#g=' + encodeGarden(state.bodies);
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      await navigator.share({ title: 'My Orbit Garden', url });
      return;
    }
    await navigator.clipboard.writeText(url);
    setHint('Link copied! Anyone who opens it sees your garden exactly as it is now.');
  } catch (err) {
    if (err && err.name === 'AbortError') return;
    window.history.replaceState(null, '', url);
    setHint('Couldn’t copy automatically. The link is now in the address bar: copy it from there.');
  }
}
function loadFromHash() {
  const m = /[#&]g=([A-Za-z0-9_-]+)/.exec(location.hash);
  if (!m) return false;
  const list = decodeGarden(m[1]);
  window.history.replaceState(null, '', location.href.split('#')[0]);
  if (!list) { setHint('That shared link looks broken, so here is your own garden instead.'); return false; }
  if (state.bodies.length) history.push({ scene: snapshot() });
  loadBodies(list, 'empty');
  state.time = 0; state.merges = 0;
  state.zoom = 1; state.camX = 0; state.camY = 0;
  setHint('You’re viewing a shared garden. Fling away! Undo (Z) brings back your own.');
  save();
  return true;
}
function doRecenter() {
  recenter(state.bodies);
  state.zoom = 1; state.camX = 0; state.camY = 0;
  save();
}

btnPause.addEventListener('click', () => setPaused(!state.paused));
$('#btn-add').addEventListener('click', addOrbiter);
$('#btn-undo').addEventListener('click', undo);
btnTrails.addEventListener('click', () => { setTrails(!state.trails); save(); });
$('#btn-center').addEventListener('click', doRecenter);
$('#btn-clear').addEventListener('click', () => loadPreset('empty', true));
$('#btn-share').addEventListener('click', share);
document.querySelectorAll('input[name=mass]').forEach(r =>
  r.addEventListener('change', () => { state.mass = +r.value; save(); }));
speedEl.addEventListener('input', () => { state.speed = +speedEl.value; });
speedEl.addEventListener('change', save);
for (const [k, label] of Object.entries(PRESETS)) {
  const o = document.createElement('option'); o.value = k; o.textContent = label; presetEl.append(o);
}
presetEl.addEventListener('change', () => loadPreset(presetEl.value, true));

window.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const tag = e.target.tagName;
  if (tag === 'SELECT' || (tag === 'INPUT' && e.key.startsWith('Arrow'))) return;
  const k = e.key.toLowerCase();
  if (k === ' ') {
    if (tag === 'BUTTON' || tag === 'INPUT') return;
    e.preventDefault(); setPaused(!state.paused);
  }
  else if (k === 'a') addOrbiter();
  else if (k === 't') { setTrails(!state.trails); save(); }
  else if (k === 'f') doRecenter();
  else if (k === 'c') loadPreset('empty', true);
  else if (k === 's') share();
  else if (k === 'z' || k === 'backspace') { e.preventDefault(); undo(); }
  else if (k === '+' || k === '=') zoomAt(state.zoom * 1.2);
  else if (k === '-' || k === '_') zoomAt(state.zoom / 1.2);
  else if (k.startsWith('arrow')) {
    e.preventDefault();
    const step = 60 / scale();
    if (k === 'arrowleft') state.camX -= step;
    else if (k === 'arrowright') state.camX += step;
    else if (k === 'arrowup') state.camY -= step;
    else state.camY += step;
  }
  else if (k >= '1' && k <= '4') { setMass([20, 150, 1000, 8000][+k - 1]); save(); }
  else if (k === 'escape') { drag = null; pan = null; }
});

window.addEventListener('resize', resize);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', readTheme);
window.addEventListener('pagehide', save);
document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });
setInterval(save, 4000);

// ---------- boot ----------
readTheme();
resize();
const restored = load();
if (!restored) loadPreset(state.preset);
else computeAccelerations(state.bodies, DEFAULT_SOFTENING);
presetEl.value = state.preset;
speedEl.value = state.speed;
setMass(state.mass);
setTrails(state.trails);
setPaused(false);
const fromLink = loadFromHash();
window.addEventListener('hashchange', loadFromHash);
if (!fromLink && state.launched > 0) setHint('Welcome back — your garden kept its orbits. Drag to fling, tap for a circular orbit.');
requestAnimationFrame(frame);
