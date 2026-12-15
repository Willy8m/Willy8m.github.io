// Echo Totem — Web Audio sound engine. All sounds are synthesized.

const MUTE_KEY = 'echo-totem:muted';

export class Sound {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noise = null;
    this.muted = false;
    try { this.muted = localStorage.getItem(MUTE_KEY) === '1'; } catch (e) { /* ignore */ }
  }

  /** Must be called from a user gesture. */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC({ latencyHint: 'interactive' });
      } catch (e) { return; }
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.8;
      const comp = this.ctx.createDynamicsCompressor();
      this.master.connect(comp);
      comp.connect(this.ctx.destination);
      const len = Math.floor(this.ctx.sampleRate * 0.5);
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  /** Clock in seconds; audio clock when available. */
  now() {
    return this.ctx ? this.ctx.currentTime : performance.now() / 1000;
  }

  /** Delay between scheduling a sound and hearing it. */
  latency() {
    if (!this.ctx) return 0;
    return Math.min(0.08, (this.ctx.outputLatency || 0) + (this.ctx.baseLatency || 0) * 0.5);
  }

  setMuted(m) {
    this.muted = m;
    try { localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch (e) { /* ignore */ }
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.02);
  }

  /** A disposable bus so a whole round of scheduled sounds can be cancelled. */
  bus() {
    if (!this.ctx) return null;
    const g = this.ctx.createGain();
    g.connect(this.master);
    return g;
  }

  killBus(g) {
    if (!g) return;
    try { g.gain.cancelScheduledValues(0); g.gain.value = 0; g.disconnect(); } catch (e) { /* ignore */ }
  }

  _env(dest, t, peak, attack, decay) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    g.connect(dest);
    return g;
  }

  /** Low totem drum (pad 0) or high wood drum (pad 1). */
  drum(pad, t, dest, vel = 1) {
    if (!this.ctx) return;
    const out = dest || this.master;
    t = Math.max(t, this.ctx.currentTime);
    if (pad === 0) {
      const o = this.ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(150, t);
      o.frequency.exponentialRampToValueAtTime(58, t + 0.18);
      const g = this._env(out, t, 0.9 * vel, 0.004, 0.32);
      o.connect(g); o.start(t); o.stop(t + 0.4);
      const n = this.ctx.createBufferSource();
      n.buffer = this.noise;
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = 900;
      const ng = this._env(out, t, 0.25 * vel, 0.002, 0.05);
      n.connect(f); f.connect(ng); n.start(t); n.stop(t + 0.08);
    } else {
      const o = this.ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(620, t);
      o.frequency.exponentialRampToValueAtTime(430, t + 0.08);
      const g = this._env(out, t, 0.55 * vel, 0.002, 0.14);
      o.connect(g); o.start(t); o.stop(t + 0.2);
      const n = this.ctx.createBufferSource();
      n.buffer = this.noise;
      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass'; f.frequency.value = 2600; f.Q.value = 2;
      const ng = this._env(out, t, 0.35 * vel, 0.001, 0.04);
      n.connect(f); f.connect(ng); n.start(t); n.stop(t + 0.06);
    }
  }

  click(t, accent, dest) {
    if (!this.ctx) return;
    const o = this.ctx.createOscillator();
    o.type = 'square';
    o.frequency.value = accent ? 1760 : 1320;
    const f = this.ctx.createBiquadFilter();
    f.type = 'highpass'; f.frequency.value = 900;
    const g = this._env(dest || this.master, t, accent ? 0.09 : 0.05, 0.001, 0.03);
    o.connect(f); f.connect(g); o.start(t); o.stop(t + 0.05);
  }

  chime(kind) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + 0.01;
    const notes = kind === 'clean' ? [784, 988, 1175] : kind === 'heal' ? [659, 880, 1319, 1760] : kind === 'start' ? [523, 659, 784] : [392, 311, 247];
    const type = kind === 'lose' ? 'sawtooth' : 'sine';
    notes.forEach((fr, i) => {
      const o = this.ctx.createOscillator();
      o.type = type;
      o.frequency.value = fr;
      const g = this._env(this.master, t + i * 0.07, kind === 'lose' ? 0.08 : 0.16, 0.005, 0.25);
      o.connect(g); o.start(t + i * 0.07); o.stop(t + i * 0.07 + 0.35);
    });
  }

  miss() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.setValueAtTime(600, t); f.frequency.exponentialRampToValueAtTime(120, t + 0.2);
    const g = this._env(this.master, t, 0.4, 0.005, 0.22);
    n.connect(f); f.connect(g); n.start(t); n.stop(t + 0.3);
  }
}
