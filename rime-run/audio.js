// Tiny Web Audio synth for Rime Run. Mute state persists in localStorage.
const KEY = 'rime-run:muted';
let ctx = null, master = null, noiseBuf = null;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch (e) { /* ignore */ }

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
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}

function tone(freq, dur, type = 'sine', vol = 0.3, delay = 0, slideTo = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
}

function noise(dur, filterFreq, vol = 0.3, type = 'lowpass', sweepTo = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource(); src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(filterFreq, t);
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f); f.connect(g); g.connect(master);
  src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.02);
}

export const sfx = {
  slide(steps) { noise(Math.min(0.5, 0.08 + steps * 0.05), 3200, 0.12, 'bandpass', 900); },
  thud() { tone(140, 0.14, 'triangle', 0.35, 0, 70); noise(0.08, 600, 0.2); },
  snow() { noise(0.15, 1800, 0.18, 'lowpass', 300); },
  bump() { tone(110, 0.08, 'square', 0.08); },
  goal(perfect) {
    const notes = perfect ? [659, 784, 988, 1319] : [587, 740, 880];
    notes.forEach((f, i) => tone(f, 0.25, 'triangle', 0.22, i * 0.07));
    if (perfect) tone(2637, 0.4, 'sine', 0.08, 0.3);
  },
  splash() { noise(0.6, 2500, 0.4, 'lowpass', 200); tone(300, 0.3, 'sine', 0.15, 0, 90); },
  tick() { tone(1200, 0.05, 'square', 0.06); },
  over() { [523, 440, 349, 262].forEach((f, i) => tone(f, 0.35, 'triangle', 0.2, i * 0.15)); },
  click() { tone(880, 0.05, 'sine', 0.1); },
};
