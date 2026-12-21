import {
  MAX_RINGS, MIN_STEPS, MAX_STEPS, MIN_CYCLE, MAX_CYCLE, clamp,
  makeRing, resizeRing, eventsInWindow, combinedGrid, ratioLabel,
  encode, decode, ringRadius, stepAngle, hitTest, PRESETS,
  euclid, rotatePattern, hitCount, VOICES,
} from './logic.js';

const STORE_KEY = 'polyrhythm-wheel:v1';
const PITCHES = [1046.5, 784, 587.3, 392]; // C6, G5, D5, G4
const RING_NAMES = ['Ring 1 · high', 'Ring 2', 'Ring 3', 'Ring 4 · low'];
const LOOKAHEAD = 0.12; // seconds of audio scheduled ahead
const LOOKAHEAD_HIDDEN = 1.6; // background tabs throttle timers to ~1 s

const $ = (s) => document.querySelector(s);
const canvas = $('#wheel');
const g = canvas.getContext('2d');

// ---------- state ----------
let state =
  decode(location.hash) ||
  decode(safeGet(STORE_KEY)) ||
  decode(PRESETS[0].code);

function safeGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
/** Re-plan the look-ahead window from now with the current rhythm. */
function reschedule() {
  if (!playing || !actx) return;
  flushScheduled();
  tick();
}
function persist() {
  reschedule();
  const code = encode(state);
  try { localStorage.setItem(STORE_KEY, code); } catch { /* storage unavailable */ }
  history.replaceState(null, '', '#' + code);
}

// ---------- audio ----------
let actx = null;
let master = null;
let playing = false;
let cycleStart = 0;      // audio-clock time at which a cycle began
let scheduledUntil = 0;
let pausedPhase = 0;
let timer = null;

function ensureAudio() {
  if (actx) return actx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  actx = new AC();
  master = actx.createGain();
  master.gain.value = 0.55;
  const comp = actx.createDynamicsCompressor();
  master.connect(comp).connect(actx.destination);
  return actx;
}

// Voices scheduled ahead of the audio clock; disconnected if the rhythm changes before they sound.
let pending = [];
let noiseBuf = null;
function noise() {
  if (noiseBuf) return noiseBuf;
  noiseBuf = actx.createBuffer(1, Math.round(actx.sampleRate * 0.25), actx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return noiseBuf;
}
function env(t, peak, attack, decay) {
  const v = actx.createGain();
  v.gain.setValueAtTime(0.0001, t);
  v.gain.exponentialRampToValueAtTime(peak, t + attack);
  v.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  return v;
}
function osc(type, f0, f1, t, glide, dur, dest) {
  const o = actx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + glide);
  o.connect(dest);
  o.start(t);
  o.stop(t + dur);
}

/** Schedule one hit of ring `ringIdx` at audio time t. */
function click(t, ringIdx, accent, voice = 0) {
  const pitch = PITCHES[ringIdx] || PITCHES[0];
  const lvl = accent ? 1 : 0.62;
  let out;
  if (voice === 1) { // wood block: short, hollow, pitched by ring
    const f = pitch * 0.75 * (accent ? 1.25 : 1);
    out = env(t, 0.8 * lvl, 0.002, 0.06);
    osc('sine', f, f * 0.9, t, 0.05, 0.08, out);
    osc('triangle', f * 2.4, f * 2.2, t, 0.03, 0.04, out);
  } else if (voice === 2) { // bell: inharmonic partials, long ring
    const f = pitch * (accent ? 1.5 : 1);
    out = env(t, 0.45 * lvl, 0.003, 0.9);
    osc('sine', f, f, t, 0, 1, out);
    osc('sine', f * 2.76, f * 2.76, t, 0, 0.5, out);
    osc('sine', f * 5.4, f * 5.4, t, 0, 0.25, out);
  } else if (voice === 3) { // drum: pitch-swept sine, deeper on inner rings
    const f = 140 - ringIdx * 18;
    out = env(t, 1.1 * lvl, 0.003, 0.32);
    osc('sine', f * (accent ? 2.2 : 1.8), f * 0.45, t, 0.18, 0.4, out);
  } else if (voice === 4) { // shaker: high-passed noise burst
    out = env(t, 0.5 * lvl, 0.008, 0.07);
    const src = actx.createBufferSource();
    src.buffer = noise();
    const hp = actx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 5000 + ringIdx * 900;
    src.connect(hp).connect(out);
    src.start(t);
    src.stop(t + 0.12);
  } else { // click: the original pitched click
    out = env(t, (accent ? 0.9 : 0.55), 0.004, 0.126);
    osc(ringIdx % 2 ? 'sine' : 'triangle', pitch * (accent ? 1.5 : 1), pitch * 0.98, t, 0.08, 0.15, out);
  }
  out.connect(master);
  pending.push({ t, out });
}

/** Drop hits scheduled for the future so edits, tempo changes and pause take effect at once. */
function flushScheduled() {
  if (!actx) return;
  const t = actx.currentTime;
  pending = pending.filter((p) => {
    if (p.t > t) { p.out.disconnect(); return false; }
    return p.t > t - 2; // keep recent ones briefly, then forget
  });
  scheduledUntil = t;
}

function tick() {
  if (!playing) return;
  const t = actx.currentTime;
  // After a stall never schedule beats in the past (they would fire as a burst).
  if (scheduledUntil < t) scheduledUntil = t;
  const until = t + (document.hidden ? LOOKAHEAD_HIDDEN : LOOKAHEAD);
  if (until <= scheduledUntil) return;
  for (const e of eventsInWindow(state.rings, cycleStart, state.cycle, scheduledUntil, until)) {
    click(e.t, e.ring, e.step === 0, state.rings[e.ring].voice);
  }
  scheduledUntil = until;
}

// Fallback clock when Web Audio is unavailable: visuals still run.
const now = () => (actx ? actx.currentTime : performance.now() / 1000);

let starting = false;
async function play() {
  if (playing || starting) return;
  starting = true;
  if (!ensureAudio() && !audioWarned) { audioWarned = true; toast('No Web Audio here — visuals only'); }
  try { if (actx && actx.state === 'suspended') await actx.resume(); } catch { /* still animate */ }
  starting = false;
  clearInterval(timer);
  const t = now() + 0.05;
  cycleStart = t - pausedPhase * state.cycle;
  scheduledUntil = t;
  playing = true;
  if (actx) timer = setInterval(tick, 25);
  updatePlayButton();
}
let audioWarned = false;
function pause() {
  if (!playing) return;
  pausedPhase = currentPhase();
  playing = false;
  clearInterval(timer);
  flushScheduled();
  updatePlayButton();
}
const toggle = () => (playing ? pause() : play());
document.addEventListener('visibilitychange', () => { if (playing && actx) tick(); });

function currentPhase() {
  if (!playing) return pausedPhase;
  const p = (now() - cycleStart) / state.cycle;
  return ((p % 1) + 1) % 1;
}

function setCycle(sec) {
  sec = clamp(sec, MIN_CYCLE, MAX_CYCLE);
  if (playing) {
    const t = now();
    const phase = (t - cycleStart) / state.cycle;
    cycleStart = t - phase * sec; // keep the playhead continuous
  }
  state.cycle = sec;
  renderTempo();
  persist();
}

// ---------- drawing ----------
let size = 0;
const colors = [];
function readColors() {
  const cs = getComputedStyle(document.documentElement);
  for (let i = 0; i < 4; i++) colors[i] = cs.getPropertyValue(`--c${i}`).trim();
  colors.ink = cs.getPropertyValue('--ink').trim();
  colors.line = cs.getPropertyValue('--line').trim();
  colors.surface = cs.getPropertyValue('--surface').trim();
}
readColors();
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { readColors(); renderRings(); });

function resize() {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  size = rect.width;
  canvas.width = Math.round(rect.width * dpr);
  canvas.height = Math.round(rect.height * dpr);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
}
new ResizeObserver(resize).observe(canvas);

const maxR = () => (size / 2) * 0.94;
const withAlpha = (hex, a) => {
  const m = hex.match(/^#([0-9a-f]{6})$/i);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
};

function draw() {
  requestAnimationFrame(draw);
  if (!size) return;
  const cx = size / 2, cy = size / 2, R = maxR();
  const phase = currentPhase();
  const n = state.rings.length;
  g.clearRect(0, 0, size, size);

  state.rings.forEach((ring, r) => {
    const rad = ringRadius(r, n) * R;
    const col = colors[r];
    const dim = ring.muted ? 0.35 : 1;
    // guide circle
    g.beginPath();
    g.arc(cx, cy, rad, 0, Math.PI * 2);
    g.strokeStyle = colors.line;
    g.lineWidth = 1.5;
    g.stroke();

    const pts = [];
    for (let i = 0; i < ring.steps; i++) {
      const a = stepAngle(i, ring.steps);
      pts.push({ x: cx + Math.sin(a) * rad, y: cy - Math.cos(a) * rad, on: ring.pattern[i], i });
    }
    // polygon of active beats
    const on = pts.filter((p) => p.on);
    if (on.length >= 2) {
      g.beginPath();
      on.forEach((p, k) => (k ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
      g.closePath();
      g.fillStyle = withAlpha(col, 0.09 * dim);
      g.fill();
      g.strokeStyle = withAlpha(col, 0.5 * dim);
      g.lineWidth = 1.5;
      g.stroke();
    }
    // dots
    const dotR = clamp(R * 0.035, 5, 11);
    for (const p of pts) {
      const since = (((phase - p.i / ring.steps) % 1) + 1) % 1 * state.cycle;
      const flash = playing && p.on && !ring.muted ? Math.max(0, 1 - since / 0.22) : 0;
      const rr = dotR * (1 + flash * 0.7) * (p.i === 0 ? 1.15 : 1);
      if (flash > 0) {
        g.beginPath();
        g.arc(p.x, p.y, rr * 2.2, 0, Math.PI * 2);
        g.fillStyle = withAlpha(col, 0.25 * flash);
        g.fill();
      }
      g.beginPath();
      g.arc(p.x, p.y, rr, 0, Math.PI * 2);
      if (p.on) {
        g.fillStyle = withAlpha(col, dim);
        g.fill();
      } else {
        g.fillStyle = colors.surface;
        g.fill();
        g.strokeStyle = withAlpha(col, 0.6 * dim);
        g.lineWidth = 2;
        g.stroke();
      }
    }
  });

  // playhead
  const a = phase * Math.PI * 2;
  g.beginPath();
  g.moveTo(cx + Math.sin(a) * R * 0.2, cy - Math.cos(a) * R * 0.2);
  g.lineTo(cx + Math.sin(a) * R, cy - Math.cos(a) * R);
  g.strokeStyle = colors.ink;
  g.lineWidth = 2.5;
  g.lineCap = 'round';
  g.stroke();
}

function eventToRingStep(ev) {
  const rect = canvas.getBoundingClientRect();
  const R = maxR();
  const dx = (ev.clientX - rect.left - rect.width / 2) / R;
  const dy = (ev.clientY - rect.top - rect.height / 2) / R;
  return hitTest(state.rings, dx, dy, 0.1);
}
canvas.addEventListener('pointerdown', (ev) => {
  const hit = eventToRingStep(ev);
  if (hit) toggleStep(hit.ring, hit.step);
});
canvas.addEventListener('pointermove', (ev) => {
  canvas.style.cursor = eventToRingStep(ev) ? 'pointer' : 'default';
});

// ---------- controls ----------
function toggleStep(r, i) {
  state.rings[r].pattern[i] = !state.rings[r].pattern[i];
  persist();
  renderRings(`chip-${r}-${i}`);
}

function renderTempo() {
  $('#cycle').value = state.cycle;
  $('#cycleOut').textContent = `${state.cycle.toFixed(1)} s`;
  const r0 = state.rings[0];
  $('#pulse').textContent = r0
    ? `Ring 1 pulse ≈ ${Math.round((r0.steps * 60) / state.cycle)} BPM`
    : '';
}

function renderRings(focusId) {
  const list = $('#rings');
  list.innerHTML = '';
  state.rings.forEach((ring, r) => {
    const li = document.createElement('li');
    li.className = 'ring' + (ring.muted ? ' muted-ring' : '');
    li.style.setProperty('--rc', `var(--c${r})`);
    const hits = hitCount(ring);
    const chips = ring.pattern
      .map((on, i) => `<button class="chip" id="chip-${r}-${i}" data-act="step" data-i="${i}" aria-pressed="${on}" aria-label="${RING_NAMES[r]}, step ${i + 1}">${i + 1}</button>`)
      .join('');
    li.innerHTML = `
      <div class="ring-head">
        <span class="ring-name">${RING_NAMES[r]}</span>
        <span class="stepper" role="group" aria-label="Steps for ${RING_NAMES[r]}">
          <button data-act="dec" id="dec-${r}" aria-label="Fewer steps" ${ring.steps <= MIN_STEPS ? 'disabled' : ''}>−</button>
          <span aria-live="polite">${ring.steps}</span>
          <button data-act="inc" id="inc-${r}" aria-label="More steps" ${ring.steps >= MAX_STEPS ? 'disabled' : ''}>+</button>
        </span>
        <button class="icon-btn" data-act="mute" id="mute-${r}" aria-pressed="${ring.muted}">${ring.muted ? 'Muted' : 'Mute'}</button>
        <button class="icon-btn" data-act="remove" aria-label="Remove ${RING_NAMES[r]}" title="Remove ring" ${state.rings.length <= 1 ? 'disabled' : ''}>✕</button>
      </div>
      <div class="chips">${chips}</div>
      <div class="tools">
        <span class="stepper" role="group" aria-label="Evenly spread hits for ${RING_NAMES[r]}" title="Spread this many hits evenly (Euclidean rhythm)">
          <button data-act="hdec" id="hdec-${r}" aria-label="Fewer hits, spread evenly" ${hits <= 0 ? 'disabled' : ''}>−</button>
          <span class="hits"><span aria-live="polite">${hits}</span> hits</span>
          <button data-act="hinc" id="hinc-${r}" aria-label="More hits, spread evenly" ${hits >= ring.steps ? 'disabled' : ''}>+</button>
        </span>
        <span class="stepper" role="group" aria-label="Rotate ${RING_NAMES[r]}">
          <button data-act="rotl" id="rotl-${r}" aria-label="Rotate pattern earlier" title="Rotate earlier">↶</button>
          <button data-act="rotr" id="rotr-${r}" aria-label="Rotate pattern later" title="Rotate later">↷</button>
        </span>
        <button class="icon-btn" data-act="invert" id="invert-${r}" title="Swap hits and rests">Invert</button>
        <label class="voice" title="Sound for this ring"><span class="sr-only">Sound for ${RING_NAMES[r]}</span>
          <select id="voice-${r}" data-act="voice">${VOICES.map((v, i) => `<option value="${i}" ${i === ring.voice ? 'selected' : ''}>${v}</option>`).join('')}</select>
        </label>
      </div>`;
    li.querySelector('select[data-act=voice]').addEventListener('change', (ev) => {
      ring.voice = +ev.target.value;
      persist();
      renderRings(`voice-${r}`);
      audition(r);
    });
    li.addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-act]');
      if (!b || b.disabled) return;
      const act = b.dataset.act;
      if (act === 'step') return toggleStep(r, +b.dataset.i);
      if (act === 'inc' || act === 'dec') {
        state.rings[r] = resizeRing(ring, ring.steps + (act === 'inc' ? 1 : -1));
        persist();
        renderRings(b.id);
        return;
      }
      if (act === 'hinc' || act === 'hdec') {
        ring.pattern = euclid(hits + (act === 'hinc' ? 1 : -1), ring.steps);
        persist(); renderRings(b.id); return;
      }
      if (act === 'rotl' || act === 'rotr') {
        ring.pattern = rotatePattern(ring.pattern, act === 'rotr' ? 1 : -1);
        persist(); renderRings(b.id); return;
      }
      if (act === 'invert') { ring.pattern = ring.pattern.map((on) => !on); persist(); renderRings(b.id); return; }
      if (act === 'mute') { ring.muted = !ring.muted; persist(); renderRings(b.id); return; }
      if (act === 'remove') { state.rings.splice(r, 1); persist(); renderRings('addRing'); }
    });
    list.appendChild(li);
  });
  $('#addRing').disabled = state.rings.length >= MAX_RINGS;
  $('#ratio').textContent = ratioLabel(state.rings);
  const grid = combinedGrid(state.rings);
  $('#grid').textContent = state.rings.length > 1 ? `meets every ${grid} subdivisions` : 'single ring';
  renderTempo();
  if (focusId) {
    const el = document.getElementById(focusId);
    if (el && !el.disabled) el.focus({ preventScroll: true });
  }
}

/** Let the user hear a ring's sound right away (only when stopped, to keep the groove clean). */
function audition(r) {
  if (playing || !ensureAudio()) return;
  if (actx.state === 'suspended') actx.resume().catch(() => {});
  click(actx.currentTime + 0.03, r, true, state.rings[r].voice);
}

function updatePlayButton() {
  const btn = $('#play');
  btn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  $('#playIcon').innerHTML = playing
    ? '<rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor"/><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor"/>'
    : '<path d="M7 4.5v15l13-7.5z" fill="currentColor"/>';
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 1800);
}

// presets
const sel = $('#preset');
PRESETS.forEach((p, i) => sel.add(new Option(p.name, String(i))));
sel.addEventListener('change', () => {
  const p = PRESETS[+sel.value];
  if (!p) return;
  const next = decode(p.code);
  const wasPlaying = playing;
  if (playing) pause();
  pausedPhase = 0;
  state = next;
  persist();
  renderRings();
  if (wasPlaying) play();
  sel.value = '';
  toast(`Loaded “${p.name}”`);
});

$('#play').addEventListener('click', toggle);
$('#cycle').addEventListener('input', (e) => setCycle(parseFloat(e.target.value)));
$('#addRing').addEventListener('click', () => {
  if (state.rings.length >= MAX_RINGS) return;
  const used = state.rings.map((r) => r.steps);
  const steps = [3, 4, 5, 7, 2, 6].find((s) => !used.includes(s)) || 4;
  state.rings.push(makeRing(steps));
  persist();
  renderRings();
});
$('#share').addEventListener('click', async () => {
  persist();
  try {
    await navigator.clipboard.writeText(location.href);
    toast('Link copied — send it to a friend');
  } catch {
    toast('Copy the address bar to share');
  }
});

document.addEventListener('keydown', (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  const tag = e.target.tagName;
  if (tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA') return;
  const n = /^Digit([1-4])$/.exec(e.code);
  if (n) {
    const r = +n[1] - 1;
    if (!state.rings[r]) return;
    state.rings[r].muted = !state.rings[r].muted;
    persist();
    renderRings();
    toast(`${RING_NAMES[r]} ${state.rings[r].muted ? 'muted' : 'on'}`);
    return;
  }
  if (e.code !== 'Space' || tag === 'BUTTON') return;
  e.preventDefault();
  toggle();
});
window.addEventListener('hashchange', () => {
  const next = decode(location.hash);
  if (next && encode(next) !== encode(state)) { state = next; renderRings(); }
});

persist();
renderRings();
updatePlayButton();
requestAnimationFrame(draw);
