// Tiny Web Audio sound kit. Everything is synthesised; nothing is loaded.
const KEY = 'mosslinks.muted';
let ctx = null;
let master = null;
let noiseBuf = null;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch (e) { /* storage blocked */ }

export function isMuted() { return muted; }

export function setMuted(m) {
  muted = m;
  try { localStorage.setItem(KEY, m ? '1' : '0'); } catch (e) { /* ignore */ }
  if (master) master.gain.value = m ? 0 : 0.6;
}

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.6;
    master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.6, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}

function ready() { return ctx && !muted && ctx.state === 'running'; }

function tone(freq, dur, type = 'sine', vol = 0.3, slideTo = 0, delay = 0) {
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

function noise(dur, freq, q = 1, vol = 0.3, type = 'bandpass', delay = 0) {
  const t = ctx.currentTime + delay;
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(master);
  s.start(t);
  s.stop(t + dur + 0.02);
}

export const sfx = {
  putt(power) {
    if (!ready()) return;
    tone(220 + power * 160, 0.09, 'triangle', 0.35 + power * 0.2, 90);
    noise(0.05, 2400, 2, 0.15 + power * 0.2);
  },
  wall(impact) {
    if (!ready()) return;
    const v = Math.min(1, impact / 120);
    tone(480 + v * 300, 0.06, 'square', 0.04 + v * 0.1, 260);
    noise(0.04, 1800, 3, 0.05 + v * 0.15);
  },
  bumper() {
    if (!ready()) return;
    tone(330, 0.22, 'sine', 0.35, 880);
    tone(660, 0.12, 'triangle', 0.12, 1320);
  },
  sand() {
    if (!ready()) return;
    noise(0.25, 700, 0.7, 0.18, 'lowpass');
  },
  splash() {
    if (!ready()) return;
    noise(0.5, 900, 0.6, 0.45, 'lowpass');
    tone(500, 0.3, 'sine', 0.15, 120);
    noise(0.3, 3000, 1, 0.12, 'bandpass', 0.08);
  },
  sink(good) {
    if (!ready()) return;
    tone(180, 0.08, 'triangle', 0.4, 90);
    const notes = good ? [523, 659, 784, 1047] : [440, 523, 659];
    notes.forEach((f, i) => tone(f, 0.25, 'triangle', 0.18, 0, 0.1 + i * 0.08));
  },
  lip() {
    if (!ready()) return;
    tone(900, 0.07, 'sine', 0.12, 600);
  },
  click() {
    if (!ready()) return;
    tone(660, 0.05, 'triangle', 0.12);
  },
  fanfare() {
    if (!ready()) return;
    [392, 523, 659, 784, 1047].forEach((f, i) => tone(f, 0.35, 'triangle', 0.16, 0, i * 0.1));
  },
};
