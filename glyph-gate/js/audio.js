// Glyph Gate — tiny Web Audio synth with a remembered mute toggle.
const MUTE_KEY = 'glyph-gate:muted';
let ctx = null, master = null, noiseBuf = null;
let muted = false;
try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch { /* private mode */ }

export function isMuted() { return muted; }
export function setMuted(m) {
  muted = m;
  try { localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch { /* ignore */ }
  if (master) master.gain.value = m ? 0 : 0.5;
}

/** Call from a user gesture to unlock audio. */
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
  const o = ctx.createOscillator(), g = ctx.createGain();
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

function noise(dur, vol = 0.3, freq = 1200, q = 0.8, slideTo = 0, delay = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf;
  f.type = 'bandpass';
  f.frequency.setValueAtTime(freq, t);
  if (slideTo) f.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  f.Q.value = q;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(master);
  s.start(t);
  s.stop(t + dur + 0.02);
}

const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];
const note = (semi) => 330 * Math.pow(2, semi / 12);

export const sfx = {
  move() { tone(520, 0.05, 'triangle', 0.12); },
  bump() { tone(140, 0.07, 'square', 0.08); },
  rotate() { tone(380, 0.09, 'triangle', 0.14, 620); noise(0.06, 0.05, 3000); },
  lock() { tone(988, 0.12, 'sine', 0.15); tone(1318, 0.16, 'sine', 0.1, 0, 0.05); },
  dash() { noise(0.35, 0.22, 400, 0.7, 3200); tone(200, 0.3, 'sawtooth', 0.06, 800); },
  pass(streak) {
    const i = Math.min(streak, PENTA.length - 3);
    tone(note(PENTA[i]), 0.25, 'triangle', 0.2);
    tone(note(PENTA[i + 1]), 0.25, 'triangle', 0.16, 0, 0.07);
    tone(note(PENTA[i + 2]), 0.4, 'sine', 0.16, 0, 0.14);
    noise(0.4, 0.12, 900, 0.5, 4000);
  },
  crash() {
    noise(0.5, 0.5, 300, 0.6, 80);
    tone(110, 0.4, 'sawtooth', 0.2, 40);
  },
  shield() { tone(660, 0.15, 'sine', 0.15); tone(990, 0.3, 'sine', 0.13, 0, 0.1); },
  start() { tone(262, 0.15, 'triangle', 0.15); tone(392, 0.2, 'triangle', 0.15, 0, 0.1); tone(523, 0.3, 'triangle', 0.15, 0, 0.2); },
  over() { tone(392, 0.3, 'triangle', 0.18, 0, 0); tone(311, 0.3, 'triangle', 0.18, 0, 0.22); tone(233, 0.7, 'triangle', 0.18, 180, 0.44); },
};
