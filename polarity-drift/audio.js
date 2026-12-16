// Tiny Web Audio synth for sound effects, with a persisted mute toggle.
const KEY = 'polarity-drift.muted';
let ctx = null;
let master = null;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch { /* storage unavailable */ }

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
  }
  if (ctx.state === 'suspended') ctx.resume();
}

export function suspend() { if (ctx && ctx.state === 'running') ctx.suspend(); }

function tone(freq, dur, type = 'sine', vol = 0.3, slideTo = 0, delay = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}

function noise(dur, vol = 0.3, cutoff = 1200) {
  if (!ctx || muted) return;
  const t = ctx.currentTime;
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass'; f.frequency.value = cutoff;
  const g = ctx.createGain(); g.gain.value = vol;
  src.connect(f); f.connect(g); g.connect(master);
  src.start(t);
}

const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
export const sfx = {
  flip(charge) { tone(charge > 0 ? 520 : 390, 0.09, 'triangle', 0.18, charge > 0 ? 780 : 260); },
  collect(combo) {
    const n = SCALE[Math.min(SCALE.length - 1, combo % 11)];
    const f = 440 * Math.pow(2, n / 12);
    tone(f, 0.12, 'square', 0.08); tone(f * 2, 0.1, 'sine', 0.08, 0, 0.03);
  },
  bounce() { tone(180, 0.07, 'triangle', 0.14, 120); },
  hit() { noise(0.4, 0.5, 900); tone(160, 0.35, 'sawtooth', 0.18, 50); },
  star() { [0, 4, 7, 12].forEach((n, i) => tone(660 * Math.pow(2, n / 12), 0.16, 'sine', 0.14, 0, i * 0.05)); },
  level() { [0, 7, 12].forEach((n, i) => tone(330 * Math.pow(2, n / 12), 0.2, 'triangle', 0.14, 0, i * 0.08)); },
  miss() { tone(300, 0.15, 'sine', 0.1, 200); },
  shift() { tone(900, 0.05, 'square', 0.04, 600); },
  over() { [0, -3, -7, -12].forEach((n, i) => tone(330 * Math.pow(2, n / 12), 0.3, 'triangle', 0.16, 0, i * 0.13)); },
  click() { tone(700, 0.05, 'sine', 0.1); },
};
