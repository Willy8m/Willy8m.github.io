// Tiny Web Audio synth with a remembered mute toggle.
const KEY = 'lockstep-lanterns:muted';
let ctx = null, master = null;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch (e) { /* storage blocked */ }

export function isMuted() { return muted; }
export function setMuted(m) {
  muted = m;
  try { localStorage.setItem(KEY, m ? '1' : '0'); } catch (e) { /* ignore */ }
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
function tone(freq, dur, type = 'sine', vol = 0.3, delay = 0, slide = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol = 0.2, freq = 800) {
  if (!ctx || muted) return;
  const t = ctx.currentTime;
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = buf; f.type = 'bandpass'; f.frequency.value = freq; g.gain.value = vol;
  src.connect(f); f.connect(g); g.connect(master); src.start(t);
}
const SCALE = [392, 440, 494, 587, 659, 784];
let stepN = 0;
export const sfx = {
  step() { tone(SCALE[stepN++ % SCALE.length], 0.09, 'triangle', 0.12); },
  bump() { tone(120, 0.12, 'square', 0.08, 0, 0.6); },
  splash() { noise(0.4, 0.35, 600); tone(300, 0.35, 'sine', 0.15, 0, 0.3); },
  goal(i) { tone(SCALE[(i % 3) + 2] * 1.5, 0.15, 'sine', 0.1); },
  solve(perfect) {
    [0, 2, 4, 5].forEach((n, i) => tone(SCALE[n] * 2, 0.25, 'triangle', 0.16, i * 0.07));
    if (perfect) tone(SCALE[5] * 3, 0.5, 'sine', 0.12, 0.3);
  },
  lose() { [3, 2, 1, 0].forEach((n, i) => tone(SCALE[n], 0.3, 'sawtooth', 0.07, i * 0.12)); },
  click() { tone(880, 0.05, 'sine', 0.08); },
};
