// Tiny Web Audio synth for Railbloom. All sounds are generated, no files.
const KEY = 'railbloom.mute';
let ctx = null;
let master = null;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch (e) { /* storage blocked */ }

const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];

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

function tone(freq, dur, type = 'sine', vol = 0.3, delay = 0, slideTo = 0) {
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
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}

function noise(dur, vol = 0.2, freq = 1200) {
  if (!ctx || muted) return;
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
  src.start();
}

const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

export const sfx = {
  flip() { noise(0.05, 0.35, 2600); tone(midi(79), 0.05, 'square', 0.06); },
  pass() { noise(0.025, 0.08, 900); },
  spawn() { tone(midi(62), 0.12, 'triangle', 0.08, 0, midi(67)); },
  deliver(streak) {
    const n = 72 + PENTA[Math.min(PENTA.length - 1, streak % 10)];
    tone(midi(n), 0.35, 'sine', 0.22);
    tone(midi(n + 12), 0.25, 'triangle', 0.06, 0.04);
  },
  wrong() { tone(150, 0.35, 'sawtooth', 0.16, 0, 70); noise(0.2, 0.25, 300); },
  level() { [0, 4, 7, 12, 16].forEach((s, i) => tone(midi(67 + s), 0.3, 'triangle', 0.14, i * 0.08)); },
  over() { [7, 4, 0, -5].forEach((s, i) => tone(midi(60 + s), 0.45, 'sine', 0.18, i * 0.16)); },
  click() { tone(midi(84), 0.04, 'square', 0.04); },
};
