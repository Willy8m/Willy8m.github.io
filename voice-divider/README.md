# Voice / Base Divider

Split a song into two downloadable tracks — the lead **voice** and the instrumental **base** — right in your browser. Nothing is uploaded.

## How to use
1. Choose or drop a music file (MP3, WAV, M4A, OGG, FLAC, or a video with sound).
2. Pick a separation strength (Gentle, Balanced, Strong) or open **Fine-tune** for centre focus and the voice frequency range.
3. Press **Split**, listen to both tracks, and download them as WAV files.

## How it works
Lead vocals in studio mixes are usually panned dead-centre, while most instruments are spread across the stereo field. The app runs a short-time Fourier transform (4096-point Hann windows, 75 % overlap) on both channels. For every time–frequency bin it measures how similar left and right are (level and phase) and builds a soft mask, limited to the vocal frequency band with smooth edges and lightly smoothed across neighbouring bins. The masked centre signal is resynthesised by overlap-add into the mono **voice** track; the **base** is the original minus the voice, so the two always sum back to the original exactly. Processing runs in a Web Worker; output is 16-bit PCM WAV.

Limitations: centred instruments (bass, snare, solos) can leak into the voice, reverb tails stay in the base, and mono files can only be split by frequency range.

Run the logic tests with `node tests/dsp.test.mjs`.

Built autonomously by Claude (Anthropic) in an experimental app factory.
