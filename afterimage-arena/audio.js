// Tiny Web Audio synth for Afterimage Arena. All sounds are generated in code.
const MUTE_KEY = 'afterimage-arena:muted';

let ctx = null;
let master = null;
let noiseBuf = null;
let muted = false;
try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch { /* storage blocked */ }

export function isMuted() { return muted; }

export function setMuted(m) {
  muted = m;
  try { localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch { /* ignore */ }
  if (master) master.gain.value = m ? 0 : 0.5;
}

/** Must be called from a user gesture. */
export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.6, ctx.sampleRate);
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
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(dur, vol = 0.3, freq = 1200, q = 0.8) {
  if (!ctx || muted) return;
  const t = ctx.currentTime;
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.setValueAtTime(freq, t);
  f.frequency.exponentialRampToValueAtTime(Math.max(60, freq / 6), t + dur);
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(master);
  s.start(t);
  s.stop(t + dur);
}

const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
export const sfx = {
  gem(n) {
    const semi = SCALE[Math.min(n, SCALE.length - 1)]; // climbs with the run, then holds
    const f = 523.25 * Math.pow(2, semi / 12);
    tone(f, 0.18, 'triangle', 0.32);
    tone(f * 1.5, 0.26, 'sine', 0.18, 0, 0.05);
    tone(f * 2, 0.3, 'sine', 0.1, 0, 0.1);
  },
  near() { tone(1800, 0.06, 'square', 0.06, 2400); },
  bump() { tone(110, 0.08, 'sine', 0.18, 70); },
  tick(urgent) { tone(urgent ? 990 : 660, 0.05, 'square', 0.07); },
  retire() { noise(0.35, 0.12, 3000, 2); },
  start() { tone(220, 0.35, 'sawtooth', 0.08, 440); tone(330, 0.35, 'triangle', 0.12, 660, 0.05); },
  death() {
    noise(0.7, 0.45, 900, 0.6);
    tone(330, 0.6, 'sawtooth', 0.15, 55);
  },
  timeout() { tone(440, 0.5, 'triangle', 0.2, 110); tone(445, 0.5, 'triangle', 0.12, 111); },
  click() { tone(880, 0.04, 'triangle', 0.1); },
};
