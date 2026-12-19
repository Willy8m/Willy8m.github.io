// Tiny Web Audio synth for Sonar Sweep. Every sound is generated; nothing is loaded.
export class Sfx {
  constructor(muted = false) {
    this.muted = muted;
    this.ctx = null;
    this.master = null;
    this.noise = null;
    this.delay = null;
  }
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.55;
      this.master.connect(this.ctx.destination);
      // underwater echo: a filtered feedback delay
      this.delay = this.ctx.createDelay(1);
      this.delay.delayTime.value = 0.22;
      const fb = this.ctx.createGain(); fb.gain.value = 0.35;
      const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
      this.delay.connect(lp); lp.connect(fb); fb.connect(this.delay); lp.connect(this.master);
      const len = this.ctx.sampleRate * 0.5;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }
  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.55, this.ctx.currentTime, 0.02);
  }
  _ok() { return this.ctx && !this.muted && this.ctx.state === 'running'; }
  _tone(type, f0, f1, dur, vol, when = 0, echo = false, pan = 0) {
    const c = this.ctx, t = c.currentTime + when;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let out = g;
    if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = pan; g.connect(p); out = p; }
    o.connect(g); out.connect(this.master);
    if (echo) out.connect(this.delay);
    o.start(t); o.stop(t + dur + 0.05);
  }
  _noise(dur, vol, freq, when = 0) {
    const c = this.ctx, t = c.currentTime + when;
    const s = c.createBufferSource(); s.buffer = this.noise;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(80, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master);
    s.start(t); s.stop(t + dur + 0.05);
  }
  start() { if (!this._ok()) return; this._tone('sine', 220, 440, 0.35, 0.2, 0, true); this._noise(0.4, 0.15, 900); }
  ping() { if (!this._ok()) return; this._tone('sine', 1500, 880, 0.55, 0.32, 0, true); this._tone('triangle', 3000, 1760, 0.12, 0.06); }
  echo(dist) { if (!this._ok()) return; this._tone('sine', 1100 - dist * 400, 900 - dist * 400, 0.09, 0.07 * (1.2 - dist), 0, false, (Math.random() - 0.5) * 0.6); }
  dry() { if (!this._ok()) return; this._tone('square', 160, 120, 0.12, 0.06); }
  pearl(n) {
    if (!this._ok()) return;
    const base = 660 * Math.pow(2, (n % 5) / 12);
    this._tone('triangle', base, base, 0.18, 0.18, 0, true);
    this._tone('triangle', base * 1.5, base * 1.5, 0.25, 0.14, 0.07, true);
  }
  hit() { if (!this._ok()) return; this._noise(0.45, 0.6, 1800); this._tone('sawtooth', 140, 45, 0.35, 0.25); }
  dead() { if (!this._ok()) return; this._noise(1.2, 0.7, 1200); this._tone('sine', 400, 50, 1.2, 0.3, 0.05, true); }
}
