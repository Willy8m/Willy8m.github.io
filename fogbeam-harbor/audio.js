// Synthesised sound kit (Web Audio API). No assets.
const KEY = 'fogbeam-harbor.muted';

let ctx = null, master = null, noiseBuf = null;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch { /* storage blocked */ }

export function isMuted() { return muted; }
export function setMuted(m) {
  muted = m;
  try { localStorage.setItem(KEY, m ? '1' : '0'); } catch { /* ignore */ }
  if (master) master.gain.value = m ? 0 : 0.5;
}

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.8, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}

function tone(freq, dur, type = 'sine', vol = 0.3, slideTo = 0, delay = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.05);
}

function noise(dur, vol, freq, q = 1, delay = 0, type = 'bandpass') {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t);
  src.stop(t + dur + 0.05);
}

// A ship docks: bright bell chord that climbs with the combo.
export function dock(combo) {
  const base = 520 * Math.pow(1.06, Math.min(combo, 8) - 1);
  tone(base, 0.5, 'sine', 0.22);
  tone(base * 1.5, 0.6, 'sine', 0.14, 0, 0.07);
  tone(base * 2, 0.7, 'triangle', 0.08, 0, 0.14);
}
// A merchant hits the rocks.
export function wreck() {
  noise(0.5, 0.5, 300, 0.8);
  tone(110, 0.45, 'sawtooth', 0.18, 45);
}
// A pirate breaks on the rocks (good).
export function sink() {
  noise(0.35, 0.3, 900, 1.2);
  tone(330, 0.18, 'square', 0.06, 220, 0.05);
}
// Pirates slip into the harbour.
export function raid() {
  tone(196, 0.5, 'sawtooth', 0.16, 0, 0);
  tone(185, 0.6, 'sawtooth', 0.16, 0, 0.18);
  noise(0.4, 0.25, 500, 0.7, 0.1);
}
// The flare ignites.
export function flare() {
  noise(0.6, 0.35, 2400, 0.6, 0, 'highpass');
  tone(400, 0.5, 'triangle', 0.08, 1200);
}
// Lamp starts / game start: a low foghorn.
export function horn() {
  tone(98, 1.0, 'sawtooth', 0.12, 92);
  tone(147, 1.0, 'sine', 0.12, 140);
}
// A ship catches the light.
export function glint() { tone(1400, 0.12, 'sine', 0.05, 1800); }
export function over() {
  tone(220, 0.6, 'triangle', 0.18, 180);
  tone(165, 0.9, 'triangle', 0.18, 110, 0.3);
}
