// Web Audio sound kit for Tilt Bloom, with a mute toggle remembered between visits.
const KEY = 'tilt-bloom:muted';
let ctx = null;
let master = null;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch (e) { /* storage blocked */ }

// Pentatonic so overlapping blooms always sound pleasant.
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28, 31];
const note = (n) => 330 * Math.pow(2, SCALE[Math.max(0, Math.min(n, SCALE.length - 1))] / 12);

export function unlockAudio() {
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.5;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
  } catch (e) { ctx = null; }
}

export function isMuted() { return muted; }
export function setMuted(m) {
  muted = m;
  try { localStorage.setItem(KEY, m ? '1' : '0'); } catch (e) { /* ignore */ }
  if (master) master.gain.value = m ? 0 : 0.5;
}

function tone(freq, dur, type = 'sine', vol = 0.2, when = 0, slideTo = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + when;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}

function noise(dur, vol, when = 0, freq = 900) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + when;
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 1.2;
  const g = ctx.createGain();
  g.gain.value = vol;
  src.connect(f); f.connect(g); g.connect(master);
  src.start(t);
}

export const sfx = {
  slide(n) { noise(0.12, Math.min(0.25, 0.06 + n * 0.012), 0, 500); tone(110, 0.1, 'sine', 0.12, 0.06, 70); },
  bump() { tone(140, 0.09, 'square', 0.05, 0, 90); },
  bloom(size, chain) {
    const base = Math.min(chain * 2, 6);
    const n = Math.min(size, 6);
    for (let k = 0; k < n; k++) tone(note(base + k), 0.25, 'triangle', 0.13, k * 0.035);
    tone(note(base + n + 1), 0.4, 'sine', 0.1, n * 0.035);
  },
  crack() { noise(0.18, 0.35, 0, 1800); tone(90, 0.15, 'square', 0.06, 0, 60); },
  drop() { tone(620, 0.06, 'sine', 0.06, 0, 880); },
  level() { [0, 2, 4, 6, 8].forEach((n, k) => tone(note(n), 0.3, 'triangle', 0.14, k * 0.07)); },
  over() { [6, 4, 2, 0].forEach((n, k) => tone(note(n), 0.45, 'sine', 0.15, k * 0.18)); tone(90, 1.2, 'sine', 0.14, 0, 40); },
  click() { tone(880, 0.04, 'sine', 0.06); },
};
