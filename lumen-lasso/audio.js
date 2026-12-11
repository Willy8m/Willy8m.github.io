// Tiny Web Audio synth for Lumen Lasso. Everything is generated; no audio files.
const KEY = 'lumen-lasso:mute';
let ctx = null, master = null, noiseBuf = null;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch { /* storage unavailable */ }

// pentatonic scale (Hz) for captures
const SCALE = [392, 440, 523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5, 1568];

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
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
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
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}

function noise(dur, vol = 0.3, freq = 1200, delay = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.8;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(master);
  s.start(t); s.stop(t + dur + 0.02);
}

export const sfx = {
  mote(i) { const f = SCALE[Math.min(SCALE.length - 1, i)]; tone(f, 0.28, 'triangle', 0.22, 0, i * 0.045); tone(f * 2, 0.18, 'sine', 0.06, 0, i * 0.045); },
  loop(n) { if (n === 0) tone(260, 0.12, 'sine', 0.08, 200); else tone(196, 0.5, 'sine', 0.18, 0); },
  sun() { tone(523.25, 0.5, 'triangle', 0.2); tone(659.25, 0.5, 'triangle', 0.16, 0, 0.06); tone(783.99, 0.7, 'triangle', 0.16, 0, 0.12); },
  pop() { noise(0.18, 0.3, 2400); tone(880, 0.15, 'square', 0.06, 1760); },
  cut() { tone(520, 0.25, 'sawtooth', 0.09, 140); noise(0.12, 0.15, 3000); },
  hurt() { noise(0.35, 0.45, 500); tone(160, 0.4, 'square', 0.14, 60); },
  warn() { tone(1200, 0.06, 'sine', 0.05); },
  over() { tone(440, 0.4, 'triangle', 0.18, 330); tone(330, 0.5, 'triangle', 0.16, 220, 0.3); tone(220, 0.9, 'triangle', 0.16, 110, 0.6); },
  start() { tone(392, 0.15, 'triangle', 0.15); tone(587.33, 0.25, 'triangle', 0.15, 0, 0.08); },
  click() { tone(700, 0.05, 'sine', 0.07); },
};
