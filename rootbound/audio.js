// Tiny Web Audio sound kit with a remembered mute toggle.
const KEY = 'rootbound.muted';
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
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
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
  f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.8;
  const g = ctx.createGain(); g.gain.value = vol;
  src.connect(f).connect(g).connect(master);
  src.start();
}

const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
const note = (semi) => 392 * Math.pow(2, semi / 12);

export const sfx = {
  turn(ccw) { tone(ccw ? 300 : 340, 0.07, 'triangle', 0.22, 0, ccw ? 240 : 420); noise(0.04, 0.08, 2400); },
  flow(count) { tone(note(PENTA[Math.min(PENTA.length - 1, count % PENTA.length)]) / 2, 0.18, 'sine', 0.12); },
  bloom(i) { const s = PENTA[Math.min(PENTA.length - 1, i)]; tone(note(s), 0.32, 'sine', 0.2); tone(note(s + 12), 0.2, 'triangle', 0.06, 0.03); },
  clear() { [0, 4, 7, 12, 16].forEach((s, i) => tone(note(s), 0.5, 'triangle', 0.18, i * 0.08)); },
  tick() { tone(880, 0.05, 'square', 0.06); },
  start() { tone(note(0), 0.15, 'triangle', 0.2); tone(note(7), 0.25, 'triangle', 0.2, 0.1); },
  over() { tone(330, 0.7, 'sawtooth', 0.12, 0, 90); noise(0.5, 0.15, 400); },
  ui() { tone(520, 0.05, 'sine', 0.12); },
};
