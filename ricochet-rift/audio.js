// Tiny Web Audio sound kit. All sounds are synthesised; nothing is loaded.
const KEY = 'ricochet-rift-muted';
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
  o.connect(g).connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}

function noise(dur, vol, freq) {
  if (!ctx || muted) return;
  const t = ctx.currentTime;
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf;
  f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 1.2;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(master);
  s.start(t); s.stop(t + dur);
}

const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
const note = (i) => 440 * Math.pow(2, (PENTA[Math.min(i, PENTA.length - 1)] - 9) / 12);

export const sfx = {
  fire() { tone(220, 0.12, 'square', 0.12, 660); noise(0.08, 0.15, 2400); },
  bounce(n) { tone(300 + n * 70, 0.07, 'triangle', 0.22, 0); },
  bumper(n) { tone(180 + n * 40, 0.16, 'sine', 0.3, 520); },
  hit(combo) { const f = note(combo + 1) * 2; tone(f, 0.25, 'sine', 0.28); tone(f * 1.5, 0.18, 'triangle', 0.1, 0, 0.03); noise(0.12, 0.2, 5000); },
  spent() { tone(260, 0.25, 'sine', 0.15, 110); },
  clear(sweep) { const base = sweep ? 3 : 0; for (let i = 0; i < 5; i++) tone(note(base + i * 2) * 2, 0.22, 'triangle', 0.18, 0, i * 0.07); },
  over() { tone(330, 0.3, 'sawtooth', 0.12, 160); tone(247, 0.5, 'sawtooth', 0.12, 90, 0.25); },
  click() { tone(660, 0.05, 'square', 0.06); },
};
