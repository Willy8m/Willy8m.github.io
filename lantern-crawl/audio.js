// Tiny Web Audio synth for Lantern Crawl. All sounds are generated, no assets.
let ctx = null, master = null, noiseBuf = null, muted = false;

export function setMuted(m) { muted = m; if (master) master.gain.value = m ? 0 : 0.5; }
export function isMuted() { return muted; }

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

function tone(freq, dur, { type = 'square', vol = 0.2, slide = 0, delay = 0 } = {}) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(dur, { vol = 0.25, freq = 1200, q = 1, delay = 0, sweep = 0 } = {}) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = noiseBuf;
  f.type = 'bandpass';
  f.frequency.setValueAtTime(freq, t);
  if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(40, freq + sweep), t + dur);
  f.Q.value = q;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t);
  src.stop(t + dur + 0.02);
}

export const sfx = {
  step() { tone(180 + Math.random() * 40, 0.05, { type: 'triangle', vol: 0.12 }); noise(0.04, { vol: 0.06, freq: 2500 }); },
  blocked() { tone(90, 0.08, { type: 'sine', vol: 0.2 }); },
  hit() { noise(0.08, { vol: 0.3, freq: 900, q: 2 }); tone(260, 0.08, { type: 'square', vol: 0.1, slide: -120 }); },
  kill() { noise(0.22, { vol: 0.3, freq: 1800, sweep: -1500 }); tone(520, 0.18, { type: 'square', vol: 0.12, slide: -380 }); },
  hurt() { tone(120, 0.25, { type: 'sawtooth', vol: 0.25, slide: -60 }); noise(0.18, { vol: 0.25, freq: 300 }); },
  gem() { [660, 880, 1320].forEach((f, i) => tone(f, 0.1, { type: 'triangle', vol: 0.15, delay: i * 0.05 })); },
  heart() { [440, 554, 659].forEach((f, i) => tone(f, 0.14, { type: 'sine', vol: 0.2, delay: i * 0.06 })); },
  flareGet() { tone(300, 0.3, { type: 'triangle', vol: 0.15, slide: 600 }); },
  flare() { noise(0.5, { vol: 0.4, freq: 400, sweep: 3000, q: 0.7 }); tone(80, 0.4, { type: 'sine', vol: 0.3, slide: 200 }); },
  descend() { [392, 494, 587, 784].forEach((f, i) => tone(f, 0.16, { type: 'triangle', vol: 0.16, delay: i * 0.07 })); },
  over() { [330, 262, 196, 131].forEach((f, i) => tone(f, 0.3, { type: 'sawtooth', vol: 0.12, delay: i * 0.14 })); },
  click() { tone(700, 0.04, { type: 'triangle', vol: 0.1 }); },
};
