// Tiny Web Audio synth: every sound is generated, nothing is downloaded.
const KEY = 'snowbound-roll.muted';
let ctx = null, master = null, noise = null;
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
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}
export function suspend() { if (ctx && ctx.state === 'running') ctx.suspend(); }

function ok() { return ctx && !muted && ctx.state === 'running'; }

function burst(type, freq, q, dur, vol, delay = 0) {
  const t = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.playbackRate.value = 0.7 + Math.random() * 0.6;
  const f = ctx.createBiquadFilter();
  f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f); f.connect(g); g.connect(master);
  src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.02);
}

function tone(type, f0, f1, dur, vol, delay = 0) {
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}

export const sfx = {
  smash(kind, combo) {
    if (!ok()) return;
    burst('bandpass', 900 + kind * 300, 0.8, 0.22, 0.9);
    tone('triangle', 180 - kind * 30, 60, 0.18, 0.35);
    tone('sine', 440 * Math.pow(1.0595, Math.min(combo, 12) * 2), 880, 0.12, 0.12, 0.03);
  },
  crash() {
    if (!ok()) return;
    tone('sine', 140, 38, 0.35, 0.7);
    burst('lowpass', 500, 0.7, 0.3, 0.8);
  },
  snowman(combo) {
    if (!ok()) return;
    const base = 660 * Math.pow(1.0595, Math.min(combo, 12));
    tone('sine', base, base * 1.01, 0.16, 0.25);
    tone('sine', base * 1.5, base * 1.5, 0.22, 0.2, 0.07);
    burst('highpass', 3000, 0.5, 0.12, 0.3);
  },
  drift() { if (ok()) burst('lowpass', 1400, 0.5, 0.35, 0.45); },
  slush() { if (ok()) { burst('bandpass', 2400, 2, 0.4, 0.35); tone('sine', 300, 120, 0.3, 0.12); } },
  start() { if (ok()) { tone('triangle', 392, 392, 0.12, 0.25); tone('triangle', 587, 587, 0.2, 0.25, 0.1); } },
  over() {
    if (!ok()) return;
    tone('triangle', 523, 262, 0.5, 0.3);
    tone('triangle', 392, 196, 0.7, 0.25, 0.18);
    burst('lowpass', 800, 0.5, 0.8, 0.3, 0.1);
  },
  click() { if (ok()) tone('sine', 880, 660, 0.06, 0.15); },
};
