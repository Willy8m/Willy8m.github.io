// Tiny Web Audio synth for Twin Wake. Lazily created on first user gesture.
const KEY = 'twin-wake-muted';
let ctx = null, master = null, noiseBuf = null;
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
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.4, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}

function tone(freq, dur, type = 'sine', vol = 0.3, when = 0, slideTo = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + when;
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

function noise(dur, vol, freq) {
  if (!ctx || muted) return;
  const t = ctx.currentTime;
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf;
  f.type = 'lowpass'; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(120, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(master);
  s.start(t); s.stop(t + dur);
}

const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
export function sfxCatch(streak, warm) {
  const n = PENTA[Math.min(PENTA.length - 1, streak % PENTA.length)];
  const base = warm ? 392 : 523.25;
  const f = base * Math.pow(2, n / 12);
  tone(f, 0.16, 'triangle', 0.28);
  tone(f * 2, 0.08, 'sine', 0.08, 0.02);
}
export function sfxWrong() { tone(220, 0.25, 'square', 0.12, 0, 110); tone(233, 0.25, 'sawtooth', 0.06, 0, 116); }
export function sfxHit() { noise(0.3, 0.6, 1800); tone(120, 0.3, 'sine', 0.35, 0, 45); }
export function sfxHeart() { tone(659, 0.12, 'sine', 0.25); tone(880, 0.12, 'sine', 0.25, 0.08); tone(1319, 0.2, 'sine', 0.2, 0.16); }
export function sfxLevel() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.14, 'triangle', 0.18, i * 0.07)); }
export function sfxStreak(m) { tone(784 * (1 + m * 0.1), 0.22, 'sine', 0.2, 0, 1568 * (1 + m * 0.1)); }
export function sfxMiss() { tone(300, 0.12, 'sine', 0.1, 0, 200); }
export function sfxOver() { [440, 349, 294, 220].forEach((f, i) => tone(f, 0.3, 'triangle', 0.22, i * 0.14)); }
export function sfxClick() { tone(660, 0.05, 'sine', 0.12); }
