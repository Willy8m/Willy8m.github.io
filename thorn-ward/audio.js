// Tiny Web Audio synth for Thorn Ward. All sounds are generated; nothing is loaded.
const KEY = 'thornward.mute';
let ctx = null, master = null, noiseBuf = null;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch (e) { /* storage blocked */ }

function ensure() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.5;
  master.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.4, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return ctx;
}

export function unlock() {
  const c = ensure();
  if (c && c.state === 'suspended') c.resume();
}
export function isMuted() { return muted; }
export function setMuted(m) {
  muted = m;
  try { localStorage.setItem(KEY, m ? '1' : '0'); } catch (e) { /* ignore */ }
  if (master) master.gain.value = m ? 0 : 0.5;
}

function tone(freq, dur, type = 'sine', vol = 0.2, to = 0, delay = 0) {
  if (muted || !ensure()) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}

function noise(dur, vol = 0.2, freq = 1200, q = 1) {
  if (muted || !ensure()) return;
  const t = ctx.currentTime;
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(master);
  s.start(t); s.stop(t + dur);
}

// rate-limit frequent sounds so big fights don't turn into mush
const last = Object.create(null);
function gate(name, gap) {
  if (!ctx) return true;
  const now = ctx.currentTime;
  if (last[name] && now - last[name] < gap) return false;
  last[name] = now;
  return true;
}

export const sfx = {
  fire(kind) {
    if (kind === 'sun') { if (gate('sun', 0.08)) tone(520, 0.12, 'triangle', 0.08, 880); }
    else if (gate('thorn', 0.05)) tone(900 + Math.random() * 200, 0.05, 'square', 0.035, 500);
  },
  pulse() { if (gate('pulse', 0.1)) { noise(0.25, 0.12, 500, 0.8); tone(180, 0.2, 'sine', 0.1, 90); } },
  hit() { if (gate('hit', 0.04)) noise(0.05, 0.06, 2500, 2); },
  kill(big) {
    if (!gate('kill', 0.03)) return;
    tone(big ? 300 : 620, big ? 0.4 : 0.1, 'triangle', big ? 0.25 : 0.12, big ? 60 : 1240);
    noise(big ? 0.4 : 0.08, big ? 0.25 : 0.08, big ? 400 : 1800, 1);
  },
  boom() { if (gate('boom', 0.06)) { noise(0.3, 0.2, 300, 0.7); tone(140, 0.25, 'sine', 0.15, 50); } },
  build() { tone(330, 0.1, 'triangle', 0.15, 660); tone(660, 0.12, 'sine', 0.1, 990, 0.06); },
  upgrade(level) { const b = 440 + level * 110; tone(b, 0.1, 'triangle', 0.14); tone(b * 1.25, 0.1, 'triangle', 0.14, 0, 0.07); tone(b * 1.5, 0.18, 'triangle', 0.14, 0, 0.14); },
  sell() { tone(700, 0.08, 'square', 0.06); tone(1050, 0.12, 'square', 0.06, 0, 0.06); },
  deny() { tone(160, 0.14, 'sawtooth', 0.08, 120); },
  leak() { tone(220, 0.35, 'sawtooth', 0.15, 70); noise(0.2, 0.15, 200, 0.5); },
  wave() { tone(392, 0.15, 'triangle', 0.15); tone(523, 0.25, 'triangle', 0.15, 0, 0.12); },
  cleared() { tone(523, 0.12, 'sine', 0.15); tone(659, 0.12, 'sine', 0.15, 0, 0.1); tone(784, 0.3, 'sine', 0.15, 0, 0.2); },
  over() { tone(392, 0.3, 'triangle', 0.2, 0, 0); tone(330, 0.3, 'triangle', 0.2, 0, 0.25); tone(262, 0.7, 'triangle', 0.2, 130, 0.5); },
  click() { tone(800, 0.03, 'square', 0.04); },
};
