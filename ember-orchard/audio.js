// Tiny Web Audio sound kit: every effect is synthesised, nothing is downloaded.
const KEY = 'ember-orchard:muted';
let ctx = null, master = null, noiseBuf = null;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch { /* storage unavailable */ }
const last = {};

export function isMuted() { return muted; }
export function setMuted(m) {
  muted = m;
  try { localStorage.setItem(KEY, m ? '1' : '0'); } catch { /* ignore */ }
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
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}

function ok(name, gap) {
  if (!ctx || muted) return false;
  const t = ctx.currentTime;
  if (last[name] && t - last[name] < gap) return false;
  last[name] = t;
  return true;
}

function tone(type, f0, f1, dur, vol, delay = 0) {
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}

function noise(dur, vol, freq, q = 1) {
  const t = ctx.currentTime;
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf;
  f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(master);
  s.start(t); s.stop(t + dur);
}

let pickStreak = 0, pickAt = 0;
export const sfx = {
  shoot() { if (ok('shoot', 0.07)) tone('triangle', 900 + Math.random() * 120, 420, 0.07, 0.05); },
  hit() { if (ok('hit', 0.04)) noise(0.05, 0.12, 2400, 2); },
  kill(type) {
    if (!ok('kill', 0.03)) return;
    noise(0.16, 0.22, type === 2 ? 500 : 1400, 1.2);
    tone('square', type === 2 ? 220 : 520, 90, 0.12, 0.05);
  },
  pick() {
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    pickStreak = t - pickAt < 0.4 ? Math.min(pickStreak + 1, 14) : 0;
    pickAt = t;
    if (!ok('pick', 0.035)) return;
    const f = 660 * Math.pow(2, pickStreak / 12);
    tone('sine', f, f * 1.5, 0.09, 0.08);
  },
  hurt() { if (ok('hurt', 0.1)) { tone('sawtooth', 220, 55, 0.35, 0.16); noise(0.25, 0.25, 300, 0.8); } },
  level() {
    if (!ok('level', 0.2)) return;
    [523, 659, 784, 1047].forEach((f, i) => tone('triangle', f, f * 1.01, 0.18, 0.12, i * 0.07));
  },
  nova() { if (ok('nova', 0.2)) { noise(0.4, 0.2, 700, 0.6); tone('sine', 160, 60, 0.35, 0.18); } },
  split() { if (ok('split', 0.06)) tone('square', 300, 600, 0.08, 0.04); },
  choose() { if (ok('choose', 0.05)) tone('triangle', 784, 1568, 0.15, 0.1); },
  over() {
    if (!ok('over', 0.5)) return;
    [392, 330, 262, 196].forEach((f, i) => tone('triangle', f, f * 0.98, 0.35, 0.13, i * 0.16));
  },
  click() { if (ok('click', 0.03)) tone('sine', 600, 900, 0.05, 0.06); },
};
