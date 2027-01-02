// Tiny Web Audio sound kit for Clatter Trail.
const KEY = 'clatter-trail:muted';

export function createAudio() {
  let ctx = null, master = null, noise = null;
  let muted = false;
  try { muted = localStorage.getItem(KEY) === '1'; } catch { /* ignore */ }

  function ensure() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.6;
    master.connect(ctx.destination);
    const len = Math.floor(ctx.sampleRate * 0.2);
    noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    return true;
  }

  function clack(freq, vol, dur) {
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = freq; bp.Q.value = 6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(bp); bp.connect(g); g.connect(master);
    src.start(t); src.stop(t + dur + 0.02);
  }

  function tone(type, f0, f1, vol, dur, delay = 0) {
    if (!ctx || muted) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
  return {
    ensure,
    get muted() { return muted; },
    setMuted(m) {
      muted = m;
      try { localStorage.setItem(KEY, m ? '1' : '0'); } catch { /* ignore */ }
      if (master) master.gain.value = m ? 0 : 0.6;
    },
    place(perfect, combo) {
      clack(2600, 0.5, 0.05);
      if (perfect) {
        const n = SCALE[Math.min(combo, SCALE.length - 1)];
        tone('triangle', 440 * Math.pow(2, n / 12), 440 * Math.pow(2, n / 12), 0.18, 0.16);
      } else tone('sine', 330, 300, 0.1, 0.08);
    },
    topple(i) { clack(1100 + (i % 5) * 160, 0.32, 0.04); },
    miss() { tone('sawtooth', 160, 60, 0.2, 0.3); clack(500, 0.5, 0.12); },
    gem() { tone('sine', 988, 988, 0.15, 0.12); tone('sine', 1319, 1319, 0.15, 0.18, 0.07); },
    life() { [523, 659, 784].forEach((f, i) => tone('triangle', f, f, 0.14, 0.15, i * 0.07)); },
    over() { [392, 330, 262, 196].forEach((f, i) => tone('triangle', f, f * 0.98, 0.16, 0.22, i * 0.11)); },
    warn() { tone('sine', 90, 70, 0.18, 0.12); },
  };
}
