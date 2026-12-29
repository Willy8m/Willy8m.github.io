// Tiny Web Audio synth for Hushfoot. Mute state persists in localStorage.
const KEY = 'hushfoot.muted';
let ctx = null, master = null;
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
  }
  if (ctx.state === 'suspended') ctx.resume();
}

function tone(freq, dur, { type = 'sine', vol = 0.3, slide = 0, delay = 0, attack = 0.005 } = {}) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol = 0.2, freq = 1200, delay = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const s = ctx.createBufferSource(); s.buffer = buf;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 1.2;
  const g = ctx.createGain(); g.gain.value = vol;
  s.connect(f).connect(g).connect(master);
  s.start(t);
}

export const sfx = {
  step() { noise(0.04, 0.05, 700 + Math.random() * 300); },
  gem(i = 0) { const b = 660 * Math.pow(2, (i % 6) / 12); tone(b, 0.18, { type: 'triangle', vol: 0.25 }); tone(b * 1.5, 0.25, { vol: 0.15, delay: 0.06 }); },
  open() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.3, { type: 'triangle', vol: 0.18, delay: i * 0.07 })); },
  alert() { tone(520, 0.16, { type: 'square', vol: 0.08, slide: 300 }); },
  caught() { tone(330, 0.5, { type: 'sawtooth', vol: 0.18, slide: -220 }); noise(0.3, 0.25, 300); },
  toss() { noise(0.08, 0.12, 2400); },
  clink() { tone(1800, 0.08, { type: 'square', vol: 0.06 }); tone(2600, 0.1, { vol: 0.08, delay: 0.05 }); noise(0.05, 0.1, 3000); },
  clear() { [392, 494, 587, 784, 988].forEach((f, i) => tone(f, 0.35, { type: 'triangle', vol: 0.2, delay: i * 0.08 })); },
  over() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.4, { type: 'triangle', vol: 0.2, delay: i * 0.14 })); },
  click() { tone(880, 0.05, { vol: 0.08 }); },
};
