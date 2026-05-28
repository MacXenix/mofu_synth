# Mofusand Synth — Design Spec
_Created 2026-05-28 · Updated 2026-05-29_

## Overview

A Tauri desktop app that takes a YouTube URL, downloads the audio, and converts it into 8-bit chiptune. Two conversion modes are offered, and the result can be played back and exported as a WAV. UI styled after the Mofusand (kawaii Japanese patisserie) aesthetic.

---

## Stack

| Layer | Technology |
|-------|-----------|
| Desktop shell | Tauri 2 (Rust) |
| Frontend | SvelteKit (SPA, ssr=false) + Svelte 5 runes, plain JS |
| Audio | Web Audio API |
| Transcription | `@spotify/basic-pitch` + `@tensorflow/tfjs` |
| YouTube download | `yt-dlp` (external binary on PATH) |

---

## Conversion Modes

### 1. DSP Crush (Approach B)
Degrades the *original recording* in real time:
- **WaveShaper** bitcrusher (Bit Depth slider, quantisation curve)
- **BiquadFilter** lowpass (tied to Sample Rate)
- **AudioWorklet** sample-rate reducer (Sample Rate slider)
- Drive gain (Wave Crush slider)
- Optional **vocal removal** via L−R channel cancellation (stereo only)

Fast and tweakable, but fundamentally crushed real audio — not "true" chiptune.

### 2. True Chiptune (Approach C)
Re-synthesizes the song from scratch:
1. Resample original to mono 22050 Hz
2. `basic-pitch` ML model → note events (`pitchMidi`, `startTimeSeconds`, `durationSeconds`, `amplitude`)
3. `renderChiptune()` schedules an oscillator per note (square / triangle / pulse / sawtooth) with a fast chiptune envelope into an `OfflineAudioContext`
4. The rendered `AudioBuffer` is played through the shared engine

Genuinely sounds like an 8-bit cover. Best on melodic content; dense mixes get noisy.

---

## Rust Commands

| Command | Signature | Description |
|---------|-----------|-------------|
| `download_audio` | `(url) → Result<{path, title}>` | yt-dlp → temp mp3, returns path + title |
| `read_audio_file` | `(path) → Result<Vec<u8>>` | reads bytes for the frontend |
| `save_audio_file` | `(bytes, filename) → Result<()>` | native save dialog → write WAV |

---

## Frontend Components

- **`+page.svelte`** — root state, Tauri invocations (download → read → hand bytes to Player)
- **`UrlInput.svelte`** — URL field, Synth-ify button, download status / error
- **`Player.svelte`** — mode toggle, playback (play/pause/seek), transcription progress, waveform selector, vocal-removal toggle, WAV export
- **`ChiptuneControls.svelte`** — DSP sliders (Bit Depth / Sample Rate / Wave Crush)

### Library modules
- **`audio.js`** — `makeBitCrushCurve(bits)`, `encodeWav(samples, rate)`
- **`transcribe.js`** — `transcribe(buffer, onProgress)` → notes
- **`chiptune.js`** — `renderChiptune(notes, duration, opts)` → AudioBuffer
- **`worklet/downsampler.js`** — AudioWorklet sample-and-hold downsampler

---

## Shared Playback Engine

Both modes produce an `AudioBuffer` (`originalBuffer` for DSP, `chiptuneBuffer` for chiptune). One `BufferSource`-based engine handles play/pause/seek/time. DSP mode routes through the effects chain; chiptune mode routes through a clean gain node.

---

## Visual Design

Mofusand / patisserie kawaii:
- Powder-blue background with heart pattern
- Cream/ivory card, ornate gold filigree double border + corner ornaments
- Cat-ear silhouettes on the header, Georgia serif headings
- Gold gradient buttons, gold-tinted sliders, `· · ✦ · ·` dividers

---

## Error Handling

| Scenario | Behaviour |
|----------|-----------|
| Invalid/non-YouTube URL | inline error under the input |
| yt-dlp missing | "yt-dlp not found — install and add to PATH" |
| Download fails | yt-dlp stderr surfaced |
| Decode fails | error message, stays in idle |
| Transcription fails | chiptune error shown, falls back to DSP mode |
| Mono source + vocal removal | toggle disabled with a note |

---

## Out of Scope

- Spotify / SoundCloud
- Playlists
- Mobile / web build
- Preset saving (backlog)
