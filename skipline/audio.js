// Tiny Web Audio synth for Skipline's sound effects.
const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];

export class Sound {
  constructor() { this.ctx = null; this.muted = false; this.noiseBuf = null; }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain(); this.master.gain.value = 0.5; this.master.connect(this.ctx.destination);
      const n = this.ctx.sampleRate * 0.4;
      this.noiseBuf = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  ok() { return this.ctx && !this.muted && this.ctx.state === 'running'; }

  tone(freq, dur, type = 'sine', vol = 0.3, slideTo = 0, delay = 0) {
    if (!this.ok()) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  }

  noise(dur, vol, freq, q = 1, delay = 0) {
    if (!this.ok()) return;
    const t = this.ctx.currentTime + delay;
    const s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    s.buffer = this.noiseBuf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t); s.stop(t + dur + 0.02);
  }

  tick() { this.noise(0.06, 0.25, 2400, 4); }
  jump() { this.tone(330, 0.12, 'triangle', 0.18, 520); }
  clear() { this.tone(523, 0.1, 'sine', 0.15); }
  perfect(combo) {
    const n = PENTA[Math.min(PENTA.length - 1, combo)];
    const f = 523.25 * Math.pow(2, n / 12);
    this.tone(f, 0.18, 'triangle', 0.22); this.tone(f * 2, 0.12, 'sine', 0.07, 0, 0.03);
  }
  trip() { this.noise(0.25, 0.5, 300, 0.8); this.tone(220, 0.35, 'sawtooth', 0.12, 80); }
  fly() { [0, 4, 7, 12].forEach((s, i) => this.tone(880 * Math.pow(2, s / 12), 0.12, 'sine', 0.12, 0, i * 0.05)); }
  round() { [0, 7, 12].forEach((s, i) => this.tone(392 * Math.pow(2, s / 12), 0.16, 'square', 0.07, 0, i * 0.09)); }
  over() { [7, 4, 0, -5].forEach((s, i) => this.tone(392 * Math.pow(2, s / 12), 0.22, 'triangle', 0.15, 0, i * 0.12)); }
}
