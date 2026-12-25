// Web Audio synth for Crater Crest. Mute preference persists in localStorage.
const KEY = 'crater-crest:muted';
let ctx = null, master = null, noiseBuf = null;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch { /* storage blocked */ }

export function isMuted() { return muted; }
export function setMuted(v) {
  muted = v;
  try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* ignore */ }
  if (master) master.gain.value = v ? 0 : 0.5;
}

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 1.2, ctx.sampleRate);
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
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}

function noise(dur, vol, freq, q = 1, type = 'bandpass', slideTo = 0, delay = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf;
  f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (slideTo) f.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(master);
  s.start(t); s.stop(t + dur + 0.02);
}

export const sfx = {
  tick() { tone(880, 0.03, 'square', 0.04); },
  launch(power) {
    noise(0.35, 0.35, 300 + power * 400, 1.5, 'bandpass', 2400);
    tone(90 + power * 60, 0.25, 'triangle', 0.35, 40);
  },
  split() { tone(1200, 0.08, 'square', 0.08, 1800); tone(900, 0.1, 'triangle', 0.1, 1400, 0.03); },
  boom(big) {
    noise(big ? 0.9 : 0.5, big ? 0.8 : 0.5, big ? 900 : 1200, 0.7, 'lowpass', 80);
    tone(big ? 70 : 110, big ? 0.6 : 0.35, 'sine', big ? 0.6 : 0.35, 30);
  },
  hit() { tone(520, 0.12, 'square', 0.12, 260); tone(300, 0.2, 'sawtooth', 0.08, 120, 0.05); },
  thud() { noise(0.2, 0.3, 200, 1, 'lowpass'); },
  switch() { tone(660, 0.05, 'triangle', 0.12); tone(990, 0.06, 'triangle', 0.1, 0, 0.05); },
  win() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.25, 'triangle', 0.2, 0, i * 0.11)); },
  lose() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.3, 'triangle', 0.18, 0, i * 0.14)); },
  ui() { tone(520, 0.06, 'triangle', 0.12); },
};
