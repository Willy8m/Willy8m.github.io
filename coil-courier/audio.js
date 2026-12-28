// Tiny Web Audio synth for sound effects. Mute state persists in localStorage.
const KEY = 'coil-courier:muted';
let ctx = null, master = null;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch {}

export function isMuted() { return muted; }
export function setMuted(m) {
  muted = m;
  try { localStorage.setItem(KEY, m ? '1' : '0'); } catch {}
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
  }
  if (ctx.state === 'suspended') ctx.resume();
}

function tone(freq, dur, type = 'sine', vol = 0.3, slide = 0, delay = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol = 0.3, freq = 800) {
  if (!ctx || muted) return;
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = buf; f.type = 'lowpass'; f.frequency.value = freq; g.gain.value = vol;
  src.connect(f); f.connect(g); g.connect(master); src.start();
}

const SCALE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5];
export const sfx = {
  turn() { tone(320, 0.04, 'triangle', 0.06); },
  pickup(c) { tone(392 + c * 40, 0.09, 'square', 0.08, 1.5); },
  deliver(chain) { const f = SCALE[Math.min(SCALE.length - 1, chain - 1)]; tone(f, 0.18, 'triangle', 0.22); tone(f * 1.5, 0.14, 'sine', 0.1, 0, 0.04); },
  bump() { tone(140, 0.12, 'sawtooth', 0.08, 0.7); },
  level() { [0, 2, 4, 5].forEach((i, k) => tone(SCALE[i], 0.16, 'triangle', 0.18, 0, k * 0.08)); },
  dead() { noise(0.5, 0.35, 900); tone(220, 0.6, 'sawtooth', 0.15, 0.3); },
  start() { tone(440, 0.08, 'triangle', 0.15); tone(660, 0.12, 'triangle', 0.15, 0, 0.07); },
  low() { tone(880, 0.05, 'square', 0.05); },
};
