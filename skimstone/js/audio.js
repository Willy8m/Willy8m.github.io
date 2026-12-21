// Tiny Web Audio sound kit. Everything is synthesised; nothing is loaded.
const KEY = 'skimstone.muted';

export function createAudio() {
  let ctx = null;
  let master = null;
  let noiseBuf = null;
  let muted = false;
  try { muted = localStorage.getItem(KEY) === '1'; } catch (e) { /* ignore */ }

  function ensure() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return true;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.55;
    master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.6, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return true;
  }

  function tone(freq, dur, type, vol, slideTo, delay) {
    if (!ctx || muted) return;
    const t = ctx.currentTime + (delay || 0);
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

  function noise(dur, freq, q, vol, type, slideTo) {
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = type || 'bandpass';
    f.frequency.setValueAtTime(freq, t);
    if (slideTo) f.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(master);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  return {
    unlock: ensure,
    get muted() { return muted; },
    toggle() {
      muted = !muted;
      try { localStorage.setItem(KEY, muted ? '1' : '0'); } catch (e) { /* ignore */ }
      if (master) master.gain.value = muted ? 0 : 0.55;
      return muted;
    },
    throw() { noise(0.35, 600, 0.8, 0.35, 'bandpass', 2400); },
    skip(grade, combo) {
      const base = grade === 2 ? 660 : grade === 1 ? 520 : 380;
      const f = base * Math.pow(1.06, Math.min(combo, 12));
      tone(f, 0.12, 'sine', 0.35, f * 1.5);
      noise(0.09, 1800, 1.5, 0.18);
      if (grade === 2) tone(f * 2, 0.22, 'triangle', 0.12, 0, 0.04);
    },
    log() { tone(180, 0.18, 'square', 0.12, 120); tone(440, 0.2, 'sine', 0.2, 880, 0.03); },
    fly(n) { const f = 1200 + n * 80; tone(f, 0.16, 'sine', 0.15, f * 1.3); tone(f * 1.5, 0.12, 'sine', 0.08, 0, 0.06); },
    splash() { noise(0.55, 900, 0.6, 0.5, 'lowpass', 200); tone(220, 0.25, 'sine', 0.2, 70); },
    clack() { noise(0.12, 2600, 4, 0.5); tone(140, 0.16, 'square', 0.15, 60); },
    thud() { noise(0.25, 400, 1, 0.4, 'lowpass', 150); },
    charge(p) { tone(200 + p * 500, 0.05, 'triangle', 0.04); },
    fanfare() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.3, 'triangle', 0.18, 0, i * 0.1)); },
  };
}
