// Sieve Storm — Web Audio sound effects (no assets).
const KEY = 'sieve-storm-muted';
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
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.6, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}

function tone(freq, dur, type = 'sine', vol = 0.3, when = 0, slide = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + when;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}

function noise(dur, freq, vol = 0.3, q = 1, type = 'bandpass', when = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + when;
  const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = noiseBuf; f.type = type; f.frequency.value = freq; f.Q.value = q;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f); f.connect(g); g.connect(master);
  src.start(t); src.stop(t + dur + 0.02);
}

// One pitch per prime: a pentatonic ladder.
const PITCH = { 2: 392, 3: 440, 5: 523.25, 7: 587.33, 11: 659.25 };

export const sfx = {
  strike(p, hits) {
    noise(0.12, 3200, 0.22, 0.8, 'highpass');
    tone(PITCH[p] || 440, 0.16, 'square', 0.08);
    tone((PITCH[p] || 440) * 2, 0.22, 'triangle', 0.12, 0.01);
    if (hits > 1) tone((PITCH[p] || 440) * 3, 0.18, 'sine', 0.08, 0.04);
  },
  shatter(i) {
    const base = 880 * Math.pow(1.122, Math.min(i, 8));
    tone(base, 0.25, 'triangle', 0.16, 0.03);
    tone(base * 1.5, 0.3, 'sine', 0.1, 0.07);
    noise(0.18, 6000, 0.12, 2);
  },
  fizzle() { tone(150, 0.3, 'sawtooth', 0.12, 0, 0.5); noise(0.45, 220, 0.3, 0.7, 'lowpass'); },
  ground() { tone(90, 0.5, 'sine', 0.45, 0, 0.4); noise(0.5, 400, 0.4, 0.6, 'lowpass'); },
  level() { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, 0.22, 'triangle', 0.14, i * 0.08)); },
  life() { tone(659.25, 0.2, 'sine', 0.15); tone(987.77, 0.3, 'sine', 0.15, 0.1); },
  over() { [392, 349.23, 311.13, 261.63].forEach((f, i) => tone(f, 0.4, 'triangle', 0.15, i * 0.16)); noise(1.2, 160, 0.3, 0.5, 'lowpass'); },
  click() { tone(660, 0.06, 'sine', 0.08); },
};
