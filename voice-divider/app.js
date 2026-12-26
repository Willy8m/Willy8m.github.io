import { PRESETS, channelSimilarity, runJob } from './dsp.js';

const $ = (id) => document.getElementById(id);
const els = {
  drop: $('drop'), file: $('file'), dropText: $('drop-text'), info: $('file-info'), warn: $('warn'),
  focus: $('focus'), low: $('low'), high: $('high'),
  focusOut: $('focus-out'), lowOut: $('low-out'), highOut: $('high-out'),
  split: $('split'), progress: $('progress'), bar: $('bar'), pct: $('pct'),
  empty: $('empty'),
};

let audio = null;      // decoded AudioBuffer
let baseName = 'track';
let busy = false;
let urls = [];

const fmtHz = (v) => (v >= 1000 ? `${(v / 1000).toFixed(v % 1000 ? 2 : 0).replace(/\.?0+$/, '')} kHz` : `${v} Hz`);
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

function applyPreset(name) {
  const p = PRESETS[name] || PRESETS.balanced;
  els.focus.value = p.focus; els.low.value = p.low; els.high.value = p.high;
  updateOutputs();
}
function updateOutputs() {
  els.focusOut.textContent = els.focus.value;
  els.lowOut.textContent = fmtHz(+els.low.value);
  els.highOut.textContent = fmtHz(+els.high.value);
}
document.querySelectorAll('input[name=preset]').forEach((r) => r.addEventListener('change', () => applyPreset(r.value)));
[els.focus, els.low, els.high].forEach((s) => s.addEventListener('input', () => {
  updateOutputs();
  document.querySelectorAll('input[name=preset]').forEach((r) => { r.checked = false; });
}));
applyPreset('balanced');

function showWarn(msg) { els.warn.hidden = !msg; els.warn.textContent = msg || ''; }

async function loadFile(file) {
  if (!file || busy) return;
  showWarn('');
  els.split.disabled = true;
  baseName = file.name.replace(/\.[^.]+$/, '') || 'track';
  els.info.hidden = false;
  els.info.textContent = `Decoding ${file.name}…`;
  try {
    const data = await file.arrayBuffer();
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx();
    audio = await new Promise((res, rej) => {
      const p = ctx.decodeAudioData(data, res, rej);
      if (p && p.catch) p.catch(rej);
    });
    ctx.close && ctx.close();
  } catch (err) {
    audio = null;
    els.info.hidden = true;
    showWarn(`Could not read “${file.name}”. Try an MP3, WAV, M4A, OGG or FLAC file.`);
    return;
  }
  const ch = audio.numberOfChannels;
  els.info.innerHTML = '';
  els.info.append(file.name, ' ');
  const meta = document.createElement('span');
  meta.textContent = `· ${fmtTime(audio.duration)} · ${ch === 1 ? 'mono' : 'stereo'} · ${(audio.sampleRate / 1000).toFixed(1)} kHz`;
  els.info.append(meta);
  els.dropText.innerHTML = '<strong>Choose another file</strong> or drop it here';
  const sim = ch > 1 ? channelSimilarity(audio.getChannelData(0), audio.getChannelData(1)) : 1;
  if (ch === 1 || sim > 0.995) {
    showWarn('This file is mono, so the voice can’t be found by its position in the mix. Only a rough split by frequency range is possible.');
  } else if (audio.duration > 15 * 60) {
    showWarn('Long file: splitting may take a minute and use a lot of memory.');
  }
  els.split.disabled = false;
  els.split.focus();
}

els.file.addEventListener('change', () => loadFile(els.file.files[0]));
['dragenter', 'dragover'].forEach((t) => els.drop.addEventListener(t, (e) => { e.preventDefault(); els.drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((t) => els.drop.addEventListener(t, () => els.drop.classList.remove('over')));
els.drop.addEventListener('drop', (e) => { e.preventDefault(); loadFile(e.dataTransfer.files[0]); });
// allow dropping anywhere on the page
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => { e.preventDefault(); if (e.target !== els.drop && !els.drop.contains(e.target)) loadFile(e.dataTransfer.files[0]); });

function setProgress(p) {
  const v = Math.round(p * 100);
  els.bar.style.width = `${v}%`;
  els.pct.textContent = `${v}%`;
}

function runInWorker(job) {
  return new Promise((resolve, reject) => {
    let worker;
    try { worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); }
    catch (e) { reject(e); return; }
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'progress') setProgress(m.value);
      else if (m.type === 'done') { worker.terminate(); resolve(m.result); }
      else if (m.type === 'error') { worker.terminate(); reject(new Error(m.message)); }
    };
    worker.onerror = (e) => { e.preventDefault(); worker.terminate(); reject(new Error('worker failed')); };
    const transfer = [job.left.buffer];
    if (job.right) transfer.push(job.right.buffer);
    worker.postMessage(job, transfer);
  });
}

function makeJob() {
  const stereo = audio.numberOfChannels > 1;
  return {
    left: audio.getChannelData(0).slice(),
    right: stereo ? audio.getChannelData(1).slice() : null,
    sampleRate: audio.sampleRate,
    opts: { focus: +els.focus.value, low: +els.low.value, high: +els.high.value },
  };
}

els.split.addEventListener('click', async () => {
  if (!audio || busy) return;
  busy = true;
  els.split.disabled = true;
  els.split.textContent = 'Splitting…';
  els.progress.hidden = false;
  setProgress(0);
  let result;
  try {
    result = await runInWorker(makeJob());
  } catch (err) {
    // Fallback: run on the main thread (blocks the page briefly).
    try {
      await new Promise((r) => setTimeout(r, 30));
      result = runJob(makeJob());
    } catch (e2) {
      showWarn('Something went wrong while splitting. The file may be too long for this device.');
    }
  }
  busy = false;
  els.split.disabled = false;
  els.split.textContent = 'Split again';
  els.progress.hidden = true;
  if (result) showResult(result);
});

function showResult(r) {
  urls.forEach((u) => URL.revokeObjectURL(u));
  urls = [];
  const stereo = audio.numberOfChannels > 1;
  els.empty.hidden = true;
  setTrack('voice', r.voiceWav, r.voicePeaks, `${baseName} (voice).wav`);
  setTrack('base', r.backWav, r.backPeaks, `${baseName} (base).wav`);
  $('base-tag').textContent = `${stereo ? 'stereo' : 'mono'} · WAV`;
  $('voice-card').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function setTrack(kind, wav, pk, name) {
  const url = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
  urls.push(url);
  $(`${kind}-card`).hidden = false;
  $(`${kind}-audio`).src = url;
  const dl = $(`${kind}-dl`);
  dl.href = url;
  dl.download = name;
  dl.textContent = `Download ${kind} · ${(wav.byteLength / 1048576).toFixed(1)} MB`;
  const canvas = $(`${kind}-wave`);
  canvas._peaks = pk;
  drawWave(canvas);
}

function drawWave(canvas) {
  const pk = canvas._peaks;
  if (!pk) return;
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w) return;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  const g = canvas.getContext('2d');
  g.scale(dpr, dpr);
  g.clearRect(0, 0, w, h);
  g.fillStyle = getComputedStyle(canvas.closest('.track')).getPropertyValue(canvas.id.startsWith('voice') ? '--voice' : '--base');
  const bars = Math.max(20, Math.floor(w / 3));
  let max = 0.0001;
  for (const v of pk) if (v > max) max = v;
  for (let i = 0; i < bars; i++) {
    const a = Math.floor((i / bars) * pk.length), b = Math.max(a + 1, Math.floor(((i + 1) / bars) * pk.length));
    let m = 0;
    for (let j = a; j < b; j++) if (pk[j] > m) m = pk[j];
    const bh = Math.max(1, (m / max) * (h - 8));
    g.fillRect(i * 3, (h - bh) / 2, 2, bh);
  }
}

let rt;
window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => ['voice-wave', 'base-wave'].forEach((id) => drawWave($(id))), 120); });
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => ['voice-wave', 'base-wave'].forEach((id) => drawWave($(id))));
