// Tiny Web Audio synth for Cloudkeeper.
const MUTE_KEY = 'cloudkeeper.muted';
let ctx = null;
let master = null;
let muted = localStorage.getItem(MUTE_KEY) === '1';

export function isMuted() {
  return muted;
}

export function setMuted(m) {
  muted = m;
  localStorage.setItem(MUTE_KEY, m ? '1' : '0');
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
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(dur, vol = 0.2, freq = 1200, delay = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = 0.8;
  const g = ctx.createGain();
  g.gain.value = vol;
  src.connect(f).connect(g).connect(master);
  src.start(t);
}

const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
export const sfx = {
  gust(combo) {
    const n = SCALE[Math.min(Math.max(combo - 1, 0), SCALE.length - 1)];
    const f = 330 * Math.pow(2, n / 12);
    noise(0.12, 0.12, 900);
    tone(f, 0.16, 'triangle', 0.25, f * 0.25);
  },
  whiff() {
    noise(0.15, 0.08, 500);
  },
  wall() {
    tone(160, 0.06, 'sine', 0.12);
  },
  bump() {
    tone(220, 0.08, 'sine', 0.15, -60);
  },
  star() {
    tone(880, 0.12, 'triangle', 0.22);
    tone(1175, 0.12, 'triangle', 0.22, 0, 0.07);
    tone(1568, 0.2, 'triangle', 0.22, 0, 0.14);
  },
  drop() {
    tone(392, 0.4, 'sawtooth', 0.15, -280);
  },
  pop() {
    noise(0.25, 0.3, 2400);
    tone(600, 0.18, 'square', 0.12, -450);
  },
  level() {
    tone(523, 0.12, 'triangle', 0.2);
    tone(659, 0.12, 'triangle', 0.2, 0, 0.1);
    tone(784, 0.25, 'triangle', 0.2, 0, 0.2);
  },
  over() {
    tone(392, 0.25, 'triangle', 0.2, 0, 0);
    tone(330, 0.25, 'triangle', 0.2, 0, 0.22);
    tone(262, 0.5, 'triangle', 0.2, -60, 0.44);
  },
  spawn() {
    tone(700, 0.1, 'sine', 0.1, 200);
  },
};
