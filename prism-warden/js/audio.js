// Tiny Web Audio synth for Prism Warden. All sounds generated in code.
const KEY = 'prism-warden:muted';
let ctx = null;
let master = null;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch (e) { /* storage blocked */ }

// pentatonic notes per colour (Hz), shifted up by combo
const BASE = [392.0, 440.0, 523.25, 587.33];

function ensure() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, dur, type = 'sine', vol = 0.3, slideTo = 0, delay = 0) {
  const c = ensure();
  if (!c || muted) return;
  const t = c.currentTime + delay;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(dur, vol = 0.3, freq = 800) {
  const c = ensure();
  if (!c || muted) return;
  const len = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = c.createBufferSource();
  src.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = freq;
  const g = c.createGain();
  g.gain.value = vol;
  src.connect(f).connect(g).connect(master);
  src.start();
}

export const sfx = {
  unlock() { ensure(); },
  turn() { tone(220, 0.05, 'triangle', 0.08, 180); },
  hit(color, combo) {
    const octave = Math.pow(2, Math.min(Math.floor(combo / 5), 3) / 4);
    const f = BASE[color] * octave;
    tone(f, 0.18, 'triangle', 0.25);
    tone(f * 2, 0.12, 'sine', 0.08, 0, 0.02);
  },
  spark() {
    tone(784, 0.1, 'sine', 0.2);
    tone(1046.5, 0.1, 'sine', 0.2, 0, 0.07);
    tone(1568, 0.2, 'sine', 0.15, 0, 0.14);
  },
  miss() {
    tone(160, 0.3, 'sawtooth', 0.18, 60);
    noise(0.25, 0.35, 600);
  },
  level() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, 0.16, 'square', 0.07, 0, i * 0.07));
  },
  over() {
    [392, 330, 262, 196].forEach((f, i) => tone(f, 0.3, 'triangle', 0.2, 0, i * 0.14));
  },
  click() { tone(660, 0.05, 'sine', 0.1); },
};

export function isMuted() { return muted; }
export function setMuted(m) {
  muted = m;
  try { localStorage.setItem(KEY, m ? '1' : '0'); } catch (e) { /* ignore */ }
  if (master) master.gain.value = m ? 0 : 0.5;
}
