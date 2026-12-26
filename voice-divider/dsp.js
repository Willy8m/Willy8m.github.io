// Pure DSP for Voice / Base Divider: FFT, STFT centre-channel extraction, WAV encoding.
// No DOM access, so it runs in a worker, on the main thread, or in node for tests.

/** Build an in-place radix-2 complex FFT for size n (power of two). */
export function makeFFT(n) {
  if (n < 2 || (n & (n - 1)) !== 0) throw new Error('FFT size must be a power of two');
  const levels = Math.log2(n);
  const rev = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    let r = 0;
    for (let b = 0; b < levels; b++) r |= ((i >> b) & 1) << (levels - 1 - b);
    rev[i] = r;
  }
  const cos = new Float64Array(n / 2);
  const sin = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / n);
    sin[i] = Math.sin((2 * Math.PI * i) / n);
  }
  return function fft(re, im, inverse = false) {
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    const sign = inverse ? 1 : -1;
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1;
      const step = n / size;
      for (let start = 0; start < n; start += size) {
        for (let k = 0; k < half; k++) {
          const wr = cos[k * step];
          const wi = sign * sin[k * step];
          const a = start + k;
          const b = a + half;
          const xr = re[b] * wr - im[b] * wi;
          const xi = re[b] * wi + im[b] * wr;
          re[b] = re[a] - xr; im[b] = im[a] - xi;
          re[a] += xr; im[a] += xi;
        }
      }
    }
    if (inverse) {
      for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
    }
  };
}

/** Periodic Hann window. */
export function hann(n) {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
  return w;
}

/** Smooth 0..1 weight for the vocal band, with half-octave raised-cosine skirts. */
export function bandWeight(freq, low, high) {
  if (freq >= low && freq <= high) return 1;
  const lowEdge = low / Math.SQRT2;
  const highEdge = high * Math.SQRT2;
  if (freq <= lowEdge || freq >= highEdge) return 0;
  const t = freq < low
    ? Math.log(freq / lowEdge) / Math.log(low / lowEdge)
    : Math.log(highEdge / freq) / Math.log(highEdge / high);
  return 0.5 - 0.5 * Math.cos(Math.PI * t);
}

/**
 * Per-bin centre mask: 1 when left and right carry the same signal (same level and phase),
 * falling to 0 as they diverge. focus sharpens the mask.
 */
export function centreMask(lr, li, rr, ri, focus) {
  const p = lr * lr + li * li + rr * rr + ri * ri;
  if (p < 1e-20) return 0;
  const sim = (2 * (lr * rr + li * ri)) / p; // in [-1, 1]
  return sim <= 0 ? 0 : Math.pow(sim, focus);
}

export const PRESETS = {
  gentle: { focus: 2, low: 100, high: 9000 },
  balanced: { focus: 6, low: 140, high: 8000 },
  strong: { focus: 14, low: 180, high: 7000 },
};

/**
 * Split a stereo signal into a centred voice track (mono) and a stereo backing track.
 * backing = original - voice, so the two tracks always sum back to the original.
 * opts: { focus, low, high, fftSize }
 */
export function separate(left, right, sampleRate, opts = {}, onProgress) {
  const focus = opts.focus ?? PRESETS.balanced.focus;
  const low = opts.low ?? PRESETS.balanced.low;
  const high = Math.max(low * 1.5, opts.high ?? PRESETS.balanced.high);
  const N = opts.fftSize ?? (sampleRate > 60000 ? 8192 : 4096);
  const hop = N / 4;
  const len = left.length;
  if (!right) right = left;

  const fft = makeFFT(N);
  const win = hann(N);
  const half = N / 2;
  const weights = new Float64Array(half + 1);
  for (let k = 0; k <= half; k++) weights[k] = bandWeight((k * sampleRate) / N, low, high);

  const voiceAcc = new Float64Array(len);
  const normAcc = new Float64Array(len);
  const Lr = new Float64Array(N), Li = new Float64Array(N);
  const Rr = new Float64Array(N), Ri = new Float64Array(N);
  const Vr = new Float64Array(N), Vi = new Float64Array(N);
  const mask = new Float64Array(half + 1);

  const firstPos = -(N - hop);
  const totalFrames = Math.max(1, Math.ceil((len - firstPos) / hop));
  let frame = 0;

  for (let pos = firstPos; pos < len; pos += hop, frame++) {
    for (let i = 0; i < N; i++) {
      const idx = pos + i;
      const inRange = idx >= 0 && idx < len;
      Lr[i] = inRange ? left[idx] * win[i] : 0;
      Rr[i] = inRange ? right[idx] * win[i] : 0;
      Li[i] = 0; Ri[i] = 0;
    }
    fft(Lr, Li);
    fft(Rr, Ri);

    for (let k = 0; k <= half; k++) {
      mask[k] = weights[k] === 0 ? 0 : weights[k] * centreMask(Lr[k], Li[k], Rr[k], Ri[k], focus);
    }
    for (let k = 0; k <= half; k++) {
      // light smoothing across neighbouring bins reduces "musical noise" artefacts
      const m = k === 0 || k === half
        ? mask[k]
        : 0.25 * mask[k - 1] + 0.5 * mask[k] + 0.25 * mask[k + 1];
      const vr = 0.5 * (Lr[k] + Rr[k]) * m;
      const vi = 0.5 * (Li[k] + Ri[k]) * m;
      Vr[k] = vr; Vi[k] = vi;
      if (k > 0 && k < half) { Vr[N - k] = vr; Vi[N - k] = -vi; }
    }
    Vi[0] = 0; Vi[half] = 0;
    fft(Vr, Vi, true);

    for (let i = 0; i < N; i++) {
      const idx = pos + i;
      if (idx < 0 || idx >= len) continue;
      voiceAcc[idx] += Vr[i] * win[i];
      normAcc[idx] += win[i] * win[i];
    }
    if (onProgress && frame % 64 === 0) onProgress(frame / totalFrames);
  }

  const voice = new Float32Array(len);
  const backL = new Float32Array(len);
  const backR = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const v = normAcc[i] > 1e-6 ? voiceAcc[i] / normAcc[i] : 0;
    voice[i] = v;
    backL[i] = left[i] - v;
    backR[i] = right[i] - v;
  }
  if (onProgress) onProgress(1);
  return { voice, backL, backR };
}

/** How alike two channels are (1 = identical / mono). */
export function channelSimilarity(left, right) {
  if (!right) return 1;
  let diff = 0, sum = 0;
  const step = Math.max(1, Math.floor(left.length / 200000));
  for (let i = 0; i < left.length; i += step) {
    const d = left[i] - right[i];
    diff += d * d;
    sum += left[i] * left[i] + right[i] * right[i];
  }
  if (sum < 1e-12) return 1;
  return 1 - Math.min(1, diff / sum);
}

/** Peak envelope for drawing a waveform: max |x| per bucket. */
export function peaks(channels, buckets = 600) {
  const len = channels[0].length;
  const out = new Float32Array(buckets);
  const size = Math.max(1, Math.ceil(len / buckets));
  for (let b = 0; b < buckets; b++) {
    let m = 0;
    const end = Math.min(len, (b + 1) * size);
    for (let i = b * size; i < end; i++) {
      for (const ch of channels) {
        const a = Math.abs(ch[i]);
        if (a > m) m = a;
      }
    }
    out[b] = m;
  }
  return out;
}

/** Encode Float32 channels as a 16-bit PCM WAV file. */
export function encodeWav(channels, sampleRate) {
  const nch = channels.length;
  const len = channels[0].length;
  const dataSize = len * nch * 2;
  const buf = new ArrayBuffer(44 + dataSize);
  const v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + dataSize, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
  v.setUint16(22, nch, true); v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * nch * 2, true); v.setUint16(32, nch * 2, true);
  v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, dataSize, true);
  let o = 44;
  for (let i = 0; i < len; i++) {
    for (let c = 0; c < nch; c++) {
      let s = channels[c][i];
      s = s > 1 ? 1 : s < -1 ? -1 : s;
      v.setInt16(o, s < 0 ? Math.round(s * 32768) : Math.round(s * 32767), true);
      o += 2;
    }
  }
  return buf;
}

/** Full job used by the worker and the main-thread fallback. */
export function runJob({ left, right, sampleRate, opts }, onProgress) {
  const { voice, backL, backR } = separate(left, right, sampleRate, opts, (p) => onProgress && onProgress(p * 0.9));
  const voiceWav = encodeWav([voice], sampleRate);
  const backWav = right ? encodeWav([backL, backR], sampleRate) : encodeWav([backL], sampleRate);
  if (onProgress) onProgress(1);
  return {
    voiceWav,
    backWav,
    voicePeaks: peaks([voice]),
    backPeaks: peaks(right ? [backL, backR] : [backL]),
  };
}
