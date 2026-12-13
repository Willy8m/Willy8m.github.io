// Tiny Web Audio sound kit with a remembered mute toggle.
const KEY = 'tally-tide:muted';
let ctx = null;
let master = null;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch (e) { /* ignore */ }

const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28];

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
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}

const note = (n) => 392 * Math.pow(2, SCALE[Math.min(n, SCALE.length - 1)] / 12);

export const sfx = {
  step(n) { tone(note(n), 0.12, 'triangle', 0.18); },
  undo() { tone(330, 0.08, 'sine', 0.1, 0, 250); },
  tick() { tone(180, 0.05, 'square', 0.04); },
  clear(len, combo) {
    const base = Math.min(combo, 4);
    for (let k = 0; k < Math.min(len, 6); k++) tone(note(base + k * 2), 0.22, 'sine', 0.16, k * 0.045);
    tone(90, 0.25, 'sine', 0.2, 0, 50);
  },
  fail() { tone(200, 0.18, 'sawtooth', 0.08, 0, 110); },
  level() { [0, 2, 4, 5, 7].forEach((n, k) => tone(note(n + 3), 0.25, 'triangle', 0.16, k * 0.08)); },
  over() { [7, 4, 2, 0].forEach((n, k) => tone(note(n), 0.4, 'sine', 0.16, k * 0.16)); tone(120, 1.2, 'sine', 0.15, 0, 40); },
  warn() { tone(520, 0.1, 'sine', 0.05); },
};
