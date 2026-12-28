// Tiny Web Audio synth for Coral Carom. All sounds are generated, no files.
const KEY = 'coral-carom.muted';
let ctx = null, master = null, noiseBuf = null;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch { /* storage blocked */ }

export function isMuted() { return muted; }
export function setMuted(m) {
  muted = m;
  try { localStorage.setItem(KEY, m ? '1' : '0'); } catch { /* ignore */ }
  if (master) master.gain.setTargetAtTime(m ? 0 : 0.5, ctx.currentTime, 0.02);
}

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.4, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}

function tone(freq, dur, type = 'sine', vol = 0.25, slideTo = 0, delay = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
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

function noise(dur, vol = 0.2, freq = 1800, q = 1, delay = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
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
  src.start(t);
  src.stop(t + dur + 0.02);
}

let bumpN = 0;
export const sfx = {
  flip() { noise(0.05, 0.25, 2600, 2); tone(140, 0.06, 'square', 0.06, 90); },
  bumper() {
    const base = [392, 440, 494, 523, 587][bumpN++ % 5];
    tone(base, 0.16, 'triangle', 0.22, base * 1.6);
    tone(base * 2, 0.08, 'sine', 0.08);
  },
  sling() { noise(0.07, 0.3, 900, 3); tone(220, 0.08, 'square', 0.07, 330); },
  clam(lit) {
    if (lit) { tone(880, 0.35, 'sine', 0.18); tone(1320, 0.3, 'sine', 0.08, 0, 0.04); }
    else tone(660, 0.08, 'triangle', 0.12);
  },
  jelly() { tone(300, 0.22, 'sine', 0.2, 620); tone(150, 0.2, 'triangle', 0.1, 300); },
  wall(v) { noise(0.04, Math.min(0.18, v / 4000), 500, 1.5); },
  bank() { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.3, 'triangle', 0.18, 0, i * 0.07)); },
  serve() { tone(240, 0.25, 'sine', 0.14, 520); noise(0.2, 0.08, 3000, 0.7); },
  save() { tone(523, 0.15, 'sine', 0.16); tone(784, 0.25, 'sine', 0.16, 0, 0.1); },
  drain() { tone(330, 0.6, 'sawtooth', 0.1, 70); noise(0.5, 0.12, 300, 0.8); },
  over() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.4, 'triangle', 0.16, 0, i * 0.16)); },
  nudge() { noise(0.12, 0.3, 160, 0.8); },
  click() { tone(700, 0.05, 'sine', 0.1); },
};
