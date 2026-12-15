// Tiny Web Audio sound kit. All sounds synthesized; mute remembered.
const KEY = 'flock-fold:muted';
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
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}

function ok() { return ctx && !muted && ctx.state === 'running'; }

function tone(type, f0, f1, dur, vol, delay = 0) {
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.02);
  return o;
}

function noise(dur, freq, q, vol, delay = 0) {
  const t = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f); f.connect(g); g.connect(master);
  src.start(t); src.stop(t + dur + 0.02);
}

export const sfx = {
  bark() {
    if (!ok()) return;
    noise(0.12, 900, 1.2, 0.5);
    tone('square', 420, 180, 0.12, 0.18);
    noise(0.1, 800, 1.2, 0.35, 0.13);
    tone('square', 380, 170, 0.1, 0.14, 0.13);
  },
  baa(pitch = 1) {
    if (!ok()) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    const lfo = ctx.createOscillator(), lg = ctx.createGain();
    o.type = 'sawtooth'; o.frequency.value = 330 * pitch;
    lfo.frequency.value = 22; lg.gain.value = 18 * pitch;
    lfo.connect(lg); lg.connect(o.frequency);
    f.type = 'bandpass'; f.frequency.value = 1100; f.Q.value = 2.5;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
    o.connect(f); f.connect(g); g.connect(master);
    o.start(t); lfo.start(t); o.stop(t + 0.4); lfo.stop(t + 0.4);
  },
  pen(combo = 1) {
    if (!ok()) return;
    const base = 520 * Math.pow(1.122, combo - 1);
    tone('triangle', base, 0, 0.16, 0.22);
    tone('sine', base * 1.5, 0, 0.22, 0.14, 0.06);
  },
  reject() {
    if (!ok()) return;
    tone('square', 160, 110, 0.14, 0.12);
  },
  wolf() {
    if (!ok()) return;
    const o = tone('sawtooth', 260, 0, 0.9, 0.08);
    o.frequency.linearRampToValueAtTime(420, ctx.currentTime + 0.4);
    o.frequency.linearRampToValueAtTime(300, ctx.currentTime + 0.9);
  },
  scared() {
    if (!ok()) return;
    tone('sawtooth', 500, 220, 0.25, 0.08);
  },
  lost() {
    if (!ok()) return;
    noise(0.25, 300, 0.8, 0.5);
    tone('sine', 300, 90, 0.4, 0.2);
  },
  cleared() {
    if (!ok()) return;
    [523, 659, 784, 1047].forEach((f, i) => tone('triangle', f, 0, 0.25, 0.2, i * 0.09));
  },
  over() {
    if (!ok()) return;
    [392, 330, 262, 196].forEach((f, i) => tone('triangle', f, 0, 0.3, 0.2, i * 0.14));
  },
  click() {
    if (!ok()) return;
    tone('sine', 700, 500, 0.06, 0.1);
  },
};
