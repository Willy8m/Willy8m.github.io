// Tiny Web Audio sound kit. Created lazily on the first user gesture.
const KEY = 'seamwalker.muted';
let ctx = null, master = null;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch { /* ignore */ }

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
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}

function noise(dur, vol = 0.3, freq = 800) {
  if (!ctx || muted) return;
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource(); src.buffer = buf;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq;
  const g = ctx.createGain(); g.gain.value = vol;
  src.connect(f); f.connect(g); g.connect(master);
  src.start();
}

export const sfx = {
  flip(side) { tone(side > 0 ? 520 : 300, 0.09, 'triangle', 0.18, side > 0 ? 760 : 200); },
  shard(mult) {
    const base = 660 * Math.pow(1.122, Math.min(mult - 1, 4) * 2);
    tone(base, 0.12, 'sine', 0.2); tone(base * 1.5, 0.1, 'sine', 0.12, 0, 0.05);
  },
  close() { tone(880, 0.08, 'square', 0.08); tone(1320, 0.12, 'square', 0.07, 0, 0.06); },
  lost() { tone(330, 0.15, 'sine', 0.1, 220); },
  death() { noise(0.45, 0.45, 1200); tone(220, 0.5, 'sawtooth', 0.15, 55); },
  start() { tone(392, 0.1, 'triangle', 0.18); tone(523, 0.1, 'triangle', 0.18, 0, 0.08); tone(784, 0.16, 'triangle', 0.18, 0, 0.16); },
  milestone() { tone(988, 0.1, 'triangle', 0.12); tone(1319, 0.18, 'triangle', 0.12, 0, 0.09); },
};
