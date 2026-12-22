// Tiny Web Audio sound kit. All sounds are synthesised; mute persists in localStorage.
const KEY = 'pip-peril-muted';
let ctx = null;
let master = null;
let noiseBuf = null;
let muted = localStorage.getItem(KEY) === '1';

export const isMuted = () => muted;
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
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}

function tone(freq, dur, { type = 'sine', vol = 0.3, slide = 0, delay = 0 } = {}) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(dur, { vol = 0.3, freq = 1200, q = 1, delay = 0 } = {}) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f).connect(g).connect(master);
  s.start(t);
  s.stop(t + dur + 0.02);
}

export const sfx = {
  roll(n = 3) { for (let i = 0; i < n + 2; i++) noise(0.04, { vol: 0.25, freq: 2500 + Math.random() * 2000, q: 4, delay: i * 0.045 }); },
  select() { tone(660, 0.06, { type: 'triangle', vol: 0.15 }); },
  place(slot) { tone(slot === 'strike' ? 330 : slot === 'guard' ? 440 : 523, 0.09, { type: 'triangle', vol: 0.22, slide: 120 }); },
  match() { tone(784, 0.12, { type: 'square', vol: 0.08 }); tone(1047, 0.18, { type: 'square', vol: 0.08, delay: 0.08 }); },
  hit(big) { noise(0.18, { vol: 0.5, freq: 600, q: 0.7 }); tone(big ? 90 : 140, 0.22, { type: 'sawtooth', vol: 0.25, slide: -60 }); },
  block() { tone(1200, 0.15, { type: 'square', vol: 0.08, slide: -300 }); noise(0.08, { vol: 0.2, freq: 4000, q: 3 }); },
  hurt() { tone(220, 0.25, { type: 'sawtooth', vol: 0.22, slide: -140 }); noise(0.2, { vol: 0.3, freq: 300 }); },
  heal() { [523, 659, 784].forEach((f, i) => tone(f, 0.16, { type: 'sine', vol: 0.18, delay: i * 0.07 })); },
  armor() { tone(180, 0.2, { type: 'square', vol: 0.1, slide: 80 }); },
  win() { [392, 523, 659, 784, 1047].forEach((f, i) => tone(f, 0.2, { type: 'triangle', vol: 0.2, delay: i * 0.08 })); },
  lose() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.3, { type: 'triangle', vol: 0.22, delay: i * 0.16 })); },
  click() { tone(880, 0.04, { type: 'triangle', vol: 0.1 }); },
};
