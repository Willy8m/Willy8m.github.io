// Tiny Web Audio sound kit. Everything is synthesised; nothing is loaded.
const KEY = 'froth-jar:muted';
let ctx = null, master = null, noiseBuf = null;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch { /* storage blocked */ }

export function isMuted() { return muted; }
export function setMuted(m) {
  muted = m;
  try { localStorage.setItem(KEY, m ? '1' : '0'); } catch { /* ignore */ }
  if (master) master.gain.value = m ? 0 : 0.6;
  if (m) stopGrow();
}

/** Must be called from a user gesture before sounds play. */
export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.6;
    master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}

function tone(freq, dur, type = 'sine', vol = 0.3, slideTo = 0, delay = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}

function noise(dur, vol, freq = 2000) {
  if (!ctx || muted) return;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = noiseBuf;
  f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.8;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t); src.stop(t + dur);
}

let growOsc = null, growGain = null;
export function startGrow() {
  if (!ctx || muted) return;
  stopGrow();
  growOsc = ctx.createOscillator(); growGain = ctx.createGain();
  growOsc.type = 'triangle';
  growOsc.frequency.value = 700;
  growGain.gain.setValueAtTime(0.0001, ctx.currentTime);
  growGain.gain.exponentialRampToValueAtTime(0.08, ctx.currentTime + 0.05);
  growOsc.connect(growGain).connect(master);
  growOsc.start();
}
/** r01 is the bubble size 0..1: pitch slides down as the bubble swells. */
export function updateGrow(r01) {
  if (growOsc) growOsc.frequency.setTargetAtTime(700 - r01 * 520, ctx.currentTime, 0.03);
}
export function stopGrow() {
  if (!growOsc) return;
  const t = ctx.currentTime;
  growGain.gain.cancelScheduledValues(t);
  growGain.gain.setValueAtTime(growGain.gain.value, t);
  growGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
  growOsc.stop(t + 0.06);
  growOsc = null; growGain = null;
}

export const sfx = {
  set(big) { tone(big ? 330 : 520, 0.18, 'sine', 0.3, big ? 990 : 1040); if (big) tone(660, 0.25, 'triangle', 0.15, 1320, 0.06); },
  fizzle() { noise(0.08, 0.08, 4000); },
  pop() { noise(0.25, 0.5, 1400); tone(240, 0.25, 'square', 0.12, 60); },
  bounce() { tone(1400 + Math.random() * 400, 0.04, 'sine', 0.04); },
  deny() { tone(160, 0.08, 'square', 0.06); },
  clear() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.25, 'triangle', 0.2, 0, i * 0.08)); },
  over() { [392, 330, 262].forEach((f, i) => tone(f, 0.35, 'sine', 0.22, f * 0.8, i * 0.14)); },
  click() { tone(880, 0.05, 'sine', 0.1); },
};
