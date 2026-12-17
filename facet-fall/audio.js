// Tiny Web Audio synth for Facet Fall. Everything is generated; nothing is loaded.
const KEY = 'facetfall.muted';
let ctx = null, master = null, noise = null;
let muted = localStorage.getItem(KEY) === '1';

export function isMuted() { return muted; }
export function setMuted(m) {
  muted = m;
  localStorage.setItem(KEY, m ? '1' : '0');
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
    const len = ctx.sampleRate * 0.5;
    noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}

function ok() { return ctx && !muted && ctx.state === 'running'; }

function tone(freq, dur, type = 'sine', vol = 0.3, slideTo = 0, delay = 0) {
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}

function hiss(dur, freq, q, vol, type = 'bandpass', slideTo = 0) {
  const t = ctx.currentTime;
  const s = ctx.createBufferSource(); s.buffer = noise;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (slideTo) f.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(master);
  s.start(t, Math.random() * 0.3); s.stop(t + dur);
}

export const sfx = {
  slice() { if (!ok()) return; hiss(0.12, 5200, 1.2, 0.35, 'bandpass', 1800); tone(1400 + Math.random() * 300, 0.09, 'triangle', 0.08, 700); },
  dissolve(combo) {
    if (!ok()) return;
    const steps = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26];
    const f = 523.25 * Math.pow(2, steps[Math.min(combo - 1, steps.length - 1)] / 12);
    tone(f, 0.35, 'sine', 0.18); tone(f * 2, 0.25, 'triangle', 0.05, 0, 0.02);
  },
  gold() { if (!ok()) return; tone(1046, 0.4, 'triangle', 0.12); tone(1568, 0.5, 'sine', 0.1, 0, 0.06); },
  crack() { if (!ok()) return; tone(110, 0.45, 'sawtooth', 0.22, 40); hiss(0.4, 400, 0.8, 0.4, 'lowpass', 120); },
  boom() { if (!ok()) return; hiss(0.7, 1200, 0.5, 0.7, 'lowpass', 80); tone(70, 0.6, 'sine', 0.5, 30); },
  fizz() { if (!ok()) return; hiss(0.25, 2500, 2, 0.12, 'highpass'); },
  start() { if (!ok()) return; [523, 659, 784].forEach((f, i) => tone(f, 0.2, 'triangle', 0.12, 0, i * 0.08)); },
  over() { if (!ok()) return; [392, 330, 262, 196].forEach((f, i) => tone(f, 0.35, 'triangle', 0.14, 0, i * 0.14)); },
};
