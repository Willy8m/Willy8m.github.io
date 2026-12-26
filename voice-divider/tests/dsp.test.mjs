// Run with: node tests/dsp.test.mjs
import assert from 'node:assert/strict';
import { makeFFT, separate, encodeWav, bandWeight, centreMask, channelSimilarity, peaks, runJob } from '../dsp.js';

// FFT round trip
{
  const n = 64, fft = makeFFT(n);
  const re = Float64Array.from({ length: n }, (_, i) => Math.sin(i * 0.3) + (i % 5) * 0.1);
  const im = new Float64Array(n);
  const orig = re.slice();
  fft(re, im); fft(re, im, true);
  for (let i = 0; i < n; i++) assert.ok(Math.abs(re[i] - orig[i]) < 1e-9);
  // single tone lands in one bin
  const r2 = Float64Array.from({ length: n }, (_, i) => Math.cos((2 * Math.PI * 4 * i) / n));
  const i2 = new Float64Array(n);
  fft(r2, i2);
  assert.ok(Math.abs(r2[4] - n / 2) < 1e-9);
}

assert.equal(bandWeight(1000, 200, 8000), 1);
assert.equal(bandWeight(50, 200, 8000), 0);
assert.ok(bandWeight(170, 200, 8000) > 0 && bandWeight(170, 200, 8000) < 1);
assert.ok(Math.abs(centreMask(1, 0, 1, 0, 4) - 1) < 1e-12);
assert.equal(centreMask(1, 0, -1, 0, 4), 0);
assert.equal(centreMask(1, 0, 0, 0, 1), 0);

// Synthetic mix: centred 440 Hz "voice" + hard-left 660 Hz and hard-right 990 Hz "instruments"
const sr = 22050, len = sr * 2;
const v = new Float32Array(len), L = new Float32Array(len), R = new Float32Array(len);
for (let i = 0; i < len; i++) {
  v[i] = 0.4 * Math.sin((2 * Math.PI * 440 * i) / sr);
  L[i] = v[i] + 0.3 * Math.sin((2 * Math.PI * 660 * i) / sr);
  R[i] = v[i] + 0.3 * Math.sin((2 * Math.PI * 990 * i) / sr);
}
let lastP = 0;
const out = separate(L, R, sr, { focus: 6, low: 100, high: 8000, fftSize: 2048 }, (p) => { assert.ok(p >= lastP); lastP = p; });
assert.equal(lastP, 1);
// complementarity is exact
for (let i = 0; i < len; i += 97) {
  assert.ok(Math.abs(out.voice[i] + out.backL[i] - L[i]) < 1e-5);
  assert.ok(Math.abs(out.voice[i] + out.backR[i] - R[i]) < 1e-5);
}
// voice estimate close to true voice in the steady middle part
let err = 0, ref = 0;
for (let i = sr / 2; i < len - sr / 2; i++) { err += (out.voice[i] - v[i]) ** 2; ref += v[i] ** 2; }
const snr = 10 * Math.log10(ref / err);
console.log('voice SNR dB:', snr.toFixed(1));
assert.ok(snr > 15, 'voice should be well separated');

assert.ok(channelSimilarity(L, L) === 1);
assert.ok(channelSimilarity(L, R) < 0.9);
assert.ok(Math.abs(peaks([new Float32Array([0, -0.5, 0.2, 0.9])], 2)[1] - 0.9) < 1e-6);

const wav = encodeWav([new Float32Array([0, 1, -1, 2])], 8000);
const dv = new DataView(wav);
assert.equal(wav.byteLength, 44 + 8);
assert.equal(dv.getInt16(46, true), 32767);
assert.equal(dv.getInt16(48, true), -32768);
assert.equal(dv.getInt16(50, true), 32767);

const job = runJob({ left: L.subarray(0, 5000), right: null, sampleRate: sr, opts: {} });
assert.equal(job.voiceWav.byteLength, 44 + 10000);
assert.equal(job.backWav.byteLength, 44 + 10000);
console.log('all dsp tests passed');
