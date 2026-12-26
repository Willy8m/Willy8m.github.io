// Tiny Web Audio sound kit. All sounds are synthesised; no assets.
const KEY = 'roost-balance.muted';

let ctx = null, master = null, noiseBuf = null;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch { /* storage blocked */ }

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
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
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

function noise(dur, vol, freq, q = 1, delay = 0, type = 'bandpass') {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t);
  src.stop(t + dur + 0.02);
}

export const sfx = {
  chirp(w) {
    const base = 2400 / (0.6 + w);
    tone(base, 0.07, 'sine', 0.12, base * 1.4);
    tone(base * 1.2, 0.08, 'sine', 0.1, base * 1.7, 0.09);
  },
  land(w) {
    noise(0.08, 0.25, 900 / w, 2);
    tone(220 / Math.sqrt(w), 0.12, 'triangle', 0.25, 120 / Math.sqrt(w));
  },
  nice() { tone(660, 0.1, 'sine', 0.18); tone(990, 0.14, 'sine', 0.16, 0, 0.08); },
  calm(streak) { tone(880 + Math.min(streak, 8) * 60, 0.09, 'sine', 0.08); },
  leave() { noise(0.18, 0.12, 2500, 0.8); tone(1500, 0.12, 'sine', 0.06, 2600); },
  fall() { tone(700, 0.4, 'square', 0.08, 140); noise(0.25, 0.2, 400, 1, 0.3); },
  creak() { tone(70 + Math.random() * 30, 0.18, 'sawtooth', 0.07, 55); },
  snap() { noise(0.5, 0.6, 600, 0.6); tone(120, 0.6, 'sawtooth', 0.2, 40); },
  gust() { noise(1.2, 0.18, 500, 0.4, 0, 'lowpass'); },
  level() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.16, 'triangle', 0.16, 0, i * 0.08)); },
  over() { [392, 330, 262].forEach((f, i) => tone(f, 0.25, 'triangle', 0.18, 0, i * 0.14)); },
  click() { tone(500, 0.05, 'square', 0.06); },
};
