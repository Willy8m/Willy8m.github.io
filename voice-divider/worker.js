// Module worker: runs the separation off the main thread.
import { runJob } from './dsp.js';

self.onmessage = (e) => {
  try {
    let last = 0;
    const result = runJob(e.data, (p) => {
      if (p - last >= 0.01 || p === 1) { last = p; self.postMessage({ type: 'progress', value: p }); }
    });
    self.postMessage({ type: 'done', result }, [result.voiceWav, result.backWav]);
  } catch (err) {
    self.postMessage({ type: 'error', message: String(err && err.message || err) });
  }
};
