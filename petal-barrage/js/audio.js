// Tiny Web Audio synth with a remembered mute toggle.
const KEY = 'petal-barrage-muted';
let ctx = null, master = null;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch { /* storage unavailable */ }

export function isMuted() { return muted; }
export function setMuted(m) {
  muted = m;
  try { localStorage.setItem(KEY, m ? '1' : '0'); } catch { /* ignore */ }
  if (master) master.gain.value = m ? 0 : 0.55;
}

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.55;
    master.connect(ctx.destination);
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

function noise(dur, vol = 0.3, freq = 800) {
  if (!ctx || muted) return;
  const t = ctx.currentTime;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource(); src.buffer = buf;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq;
  const g = ctx.createGain(); g.gain.value = vol;
  src.connect(f); f.connect(g); g.connect(master);
  src.start(t);
}

const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
export const sfx = {
  plant() { tone(330, 0.18, 'triangle', 0.22, 520); },
  pop(chain) {
    const st = SCALE[Math.min(SCALE.length - 1, chain - 1)];
    const f = 440 * Math.pow(2, st / 12);
    tone(f, 0.16, 'sine', 0.25, f * 1.5);
    tone(f * 2, 0.08, 'triangle', 0.08);
  },
  hit() { noise(0.25, 0.5, 600); tone(140, 0.3, 'sawtooth', 0.15, 60); },
  wither() { tone(220, 0.6, 'square', 0.1, 70); },
  ground() { noise(0.08, 0.12, 400); },
  split() { tone(700, 0.12, 'square', 0.07, 300); },
  nosap() { tone(120, 0.1, 'square', 0.1); },
  nectar() { [0, 4, 7, 12].forEach((s, i) => tone(660 * Math.pow(2, s / 12), 0.2, 'triangle', 0.15, 0, i * 0.06)); },
  wave() { [0, 7, 12].forEach((s, i) => tone(392 * Math.pow(2, s / 12), 0.25, 'sine', 0.16, 0, i * 0.09)); },
  heal() { tone(520, 0.3, 'sine', 0.12, 780); },
  start() { tone(260, 0.3, 'triangle', 0.15, 520); },
  over() { [12, 7, 3, 0].forEach((s, i) => tone(330 * Math.pow(2, s / 12), 0.35, 'triangle', 0.15, 0, i * 0.16)); },
};
