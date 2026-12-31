// Tiny Web Audio synth for Halo Breaker. Created lazily on first gesture.
const KEY = 'halo-breaker:muted';
let ctx = null, master = null;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch { /* storage unavailable */ }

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

function tone(freq, dur, type = 'sine', vol = 0.3, slide = 0, delay = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, slide), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}

function noise(dur, vol = 0.3, freq = 900) {
  if (!ctx || muted) return;
  const t = ctx.currentTime;
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = buf; f.type = 'lowpass'; f.frequency.value = freq; g.gain.value = vol;
  src.connect(f); f.connect(g); g.connect(master);
  src.start(t);
}

const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
export const sfx = {
  bounce(strong) { tone(strong ? 330 : 220, 0.14, 'triangle', 0.35, strong ? 660 : 330); },
  wall() { tone(520, 0.05, 'sine', 0.12); },
  hit() { tone(180, 0.08, 'square', 0.12, 140); },
  brk(combo) {
    const n = SCALE[Math.min(combo, SCALE.length - 1)];
    tone(440 * Math.pow(2, n / 12), 0.16, 'triangle', 0.22);
    tone(880 * Math.pow(2, n / 12), 0.08, 'sine', 0.08);
  },
  boom() { noise(0.35, 0.45, 700); tone(110, 0.3, 'sine', 0.35, 40); },
  pulse() { tone(140, 0.25, 'sawtooth', 0.08, 280); },
  launch() { tone(300, 0.12, 'sine', 0.2, 600); },
  lost() { tone(330, 0.5, 'triangle', 0.3, 80); },
  clear() { [0, 4, 7, 12].forEach((s, i) => tone(523 * Math.pow(2, s / 12), 0.25, 'triangle', 0.22, 0, i * 0.09)); },
  drop() { tone(660, 0.07, 'sine', 0.06, 880); },
  power(kind) {
    const base = [523, 392, 330, 440][kind] || 440;
    [0, 7, 12].forEach((s, i) => tone(base * Math.pow(2, s / 12), 0.14, 'triangle', 0.2, 0, i * 0.05));
  },
  over() { [7, 3, 0, -5].forEach((s, i) => tone(330 * Math.pow(2, s / 12), 0.35, 'triangle', 0.22, 0, i * 0.14)); },
};
