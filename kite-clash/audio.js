// Tiny Web Audio synth for Kite Clash. Mute preference lives in localStorage.
const KEY = 'kite-clash:muted';
let ctx = null, master = null, noiseBuf = null;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch { /* storage blocked */ }

export function isMuted() { return muted; }
export function setMuted(v) {
  muted = v;
  try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* ignore */ }
  if (master) master.gain.value = v ? 0 : 0.45;
}

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.45;
    master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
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
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}

function noise(dur, vol, freq, q = 1, delay = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf;
  f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(master);
  s.start(t); s.stop(t + dur + 0.02);
}

export const sfx = {
  tick(last) { tone(last ? 880 : 520, last ? 0.25 : 0.1, 'triangle', 0.22); },
  bounce() { tone(300, 0.08, 'sine', 0.12, 200); },
  taut() { noise(0.06, 0.05, 2400, 4); },
  orb() { tone(660, 0.12, 'triangle', 0.2, 990); tone(990, 0.18, 'sine', 0.15, 1320, 0.07); noise(0.3, 0.12, 3000, 1.5); },
  cut() { noise(0.25, 0.5, 4200, 0.7); tone(1400, 0.3, 'sawtooth', 0.12, 300); tone(90, 0.3, 'sine', 0.4, 40); },
  clash() { tone(1200, 0.15, 'square', 0.12, 1800); tone(1500, 0.2, 'triangle', 0.15); noise(0.1, 0.3, 5000, 2); },
  crash() { noise(0.35, 0.45, 400, 0.7); tone(120, 0.35, 'sine', 0.35, 40); },
  win() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.22, 'triangle', 0.2, 0, i * 0.09)); },
  lose() { [392, 330, 262].forEach((f, i) => tone(f, 0.28, 'triangle', 0.18, 0, i * 0.12)); },
  click() { tone(700, 0.05, 'square', 0.08); },
};
