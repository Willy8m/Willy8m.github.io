// Tiny Web Audio sound kit with a remembered mute toggle.
const KEY = 'updraft-post:muted';
let ctx = null, master = null, noiseBuf = null, burner = null, burnerGain = null;
let muted = localStorage.getItem(KEY) === '1';

export function isMuted() { return muted; }
export function setMuted(m) {
  muted = m;
  localStorage.setItem(KEY, m ? '1' : '0');
  if (master) master.gain.value = m ? 0 : 0.6;
}

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.6;
    master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // continuous burner roar, gated by gain
    burner = ctx.createBufferSource();
    burner.buffer = noiseBuf;
    burner.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = 420; f.Q.value = 0.8;
    burnerGain = ctx.createGain();
    burnerGain.gain.value = 0;
    burner.connect(f).connect(burnerGain).connect(master);
    burner.start();
  }
  if (ctx.state === 'suspended') ctx.resume();
}

export function setBurner(on) {
  if (!burnerGain) return;
  burnerGain.gain.setTargetAtTime(on ? 0.22 : 0, ctx.currentTime, 0.04);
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

function noise(dur, vol, freq) {
  if (!ctx || muted) return;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass'; f.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t, Math.random() * 0.5);
  src.stop(t + dur);
}

export const sfx = {
  pickup() { tone(660, 0.12, 'triangle', 0.25); tone(990, 0.16, 'triangle', 0.2, 0, 0.07); },
  deliver(streak) {
    const base = 520 * Math.pow(1.06, Math.min(streak, 8));
    [0, 4, 7, 12].forEach((s, i) => tone(base * Math.pow(2, s / 12), 0.22, 'square', 0.09, 0, i * 0.07));
  },
  spark() { tone(1400, 0.09, 'sine', 0.18, 600); },
  hit() { noise(0.3, 0.5, 900); tone(180, 0.3, 'sawtooth', 0.2, -120); },
  bump() { noise(0.12, 0.25, 300); },
  gust() { noise(0.9, 0.12, 1600); },
  over() { [0, -3, -7, -12].forEach((s, i) => tone(392 * Math.pow(2, s / 12), 0.3, 'triangle', 0.2, 0, i * 0.16)); },
  start() { tone(440, 0.1, 'triangle', 0.2); tone(660, 0.14, 'triangle', 0.2, 0, 0.08); },
};
