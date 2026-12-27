// Hexkiln — tiny Web Audio sound kit. All sounds are synthesised; nothing is downloaded.
const KEY = 'hexkiln.mute';
let ctx = null, master = null, noiseBuf = null;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch { /* storage blocked */ }

export function isMuted() { return muted; }
export function setMuted(m) {
  muted = m;
  try { localStorage.setItem(KEY, m ? '1' : '0'); } catch { /* ignore */ }
  if (master) master.gain.value = m ? 0 : 0.5;
}

/** Must be called from a user gesture before sounds can play. */
export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}

function ready() { return ctx && !muted && ctx.state === 'running'; }

function tone(freq, dur, { type = 'sine', vol = 0.3, at = 0, slide = 0, attack = 0.005 } = {}) {
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}

function noise(dur, { vol = 0.2, freq = 1200, q = 1, type = 'bandpass', at = 0, sweep = 0 } = {}) {
  const t = ctx.currentTime + at;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (sweep) f.frequency.exponentialRampToValueAtTime(freq * sweep, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t); src.stop(t + dur + 0.02);
}

const SCALE = [0, 2, 4, 7, 9]; // major pentatonic
function tierFreq(tier) {
  const step = tier - 1;
  const oct = Math.floor(step / SCALE.length);
  return 261.63 * 2 ** ((SCALE[step % SCALE.length] + 12 * oct) / 12);
}

export const sfx = {
  slide() { if (!ready()) return; noise(0.12, { vol: 0.12, freq: 700, sweep: 2.2, q: 0.8 }); },
  merge(tier, count) {
    if (!ready()) return;
    const f = tierFreq(tier);
    tone(f, 0.35, { type: 'triangle', vol: 0.28 });
    tone(f * 2, 0.25, { type: 'sine', vol: 0.1, at: 0.02 });
    if (count > 1) tone(f * 1.5, 0.3, { type: 'triangle', vol: 0.14, at: 0.06 });
  },
  spawn() { if (!ready()) return; tone(880, 0.06, { type: 'sine', vol: 0.05 }); },
  slag() { if (!ready()) return; tone(90, 0.3, { type: 'square', vol: 0.08, slide: 0.6 }); noise(0.2, { vol: 0.12, freq: 300, type: 'lowpass' }); },
  crack() { if (!ready()) return; noise(0.12, { vol: 0.3, freq: 2400, q: 3 }); tone(140, 0.12, { type: 'square', vol: 0.06, slide: 0.5 }); },
  shatter() {
    if (!ready()) return;
    noise(0.4, { vol: 0.35, freq: 3000, sweep: 0.3, q: 1.5 });
    tone(523, 0.2, { type: 'triangle', vol: 0.15, at: 0.03 });
    tone(784, 0.25, { type: 'triangle', vol: 0.12, at: 0.08 });
  },
  bump() { if (!ready()) return; tone(110, 0.09, { type: 'sine', vol: 0.2, slide: 0.7 }); },
  record() { if (!ready()) return; [0, 4, 7, 12].forEach((s, i) => tone(523 * 2 ** (s / 12), 0.25, { type: 'triangle', vol: 0.15, at: i * 0.07 })); },
  over() { if (!ready()) return; [7, 4, 0, -5].forEach((s, i) => tone(330 * 2 ** (s / 12), 0.4, { type: 'triangle', vol: 0.18, at: i * 0.14 })); },
  click() { if (!ready()) return; tone(660, 0.05, { type: 'sine', vol: 0.08 }); },
};
