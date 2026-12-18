// Tiny Web Audio synth for Deepvein Drill. Mute state persists in localStorage.
const MUTE_KEY = 'deepvein-drill:muted';
let ctx = null;
let master = null;
let noiseBuf = null;
let muted = false;
try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch { /* storage blocked */ }

export function isMuted() { return muted; }

export function setMuted(m) {
  muted = m;
  try { localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch { /* ignore */ }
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
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}

function tone(freq, dur, type = 'square', vol = 0.2, slideTo = 0, delay = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(dur, vol = 0.2, freq = 1200, q = 1) {
  if (!ctx || muted) return;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t, Math.random() * 0.3);
  src.stop(t + dur + 0.02);
}

export const sfx = {
  dig() { noise(0.06, 0.08, 500 + Math.random() * 300, 0.8); },
  rock() { noise(0.12, 0.25, 220, 2); tone(90, 0.12, 'square', 0.08, 50); },
  gem(mult) {
    const base = 660 * Math.pow(1.122, Math.min(mult, 5) - 1);
    tone(base, 0.09, 'triangle', 0.18);
    tone(base * 1.5, 0.14, 'triangle', 0.14, 0, 0.05);
  },
  fuel() { tone(330, 0.25, 'sine', 0.2, 880); tone(495, 0.2, 'triangle', 0.08, 990, 0.04); },
  lava() { noise(0.4, 0.35, 160, 0.7); tone(140, 0.35, 'sawtooth', 0.12, 45); },
  bump() { tone(110, 0.07, 'square', 0.1, 70); },
  grind() { noise(0.1, 0.2, 900, 4); tone(70 + Math.random() * 20, 0.1, 'sawtooth', 0.07); },
  breakRock() { noise(0.3, 0.35, 300, 1); tone(180, 0.2, 'square', 0.1, 60); },
  move() { tone(240, 0.04, 'triangle', 0.05, 300); },
  layer() { [392, 494, 587, 784].forEach((f, i) => tone(f, 0.22, 'triangle', 0.12, 0, i * 0.07)); },
  lowFuel() { tone(880, 0.06, 'square', 0.06); },
  dead() { tone(300, 0.7, 'sawtooth', 0.15, 40); noise(0.6, 0.25, 200, 0.6); },
  start() { tone(220, 0.12, 'square', 0.1, 440); tone(440, 0.18, 'triangle', 0.1, 660, 0.1); },
};
