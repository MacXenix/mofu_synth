# Task List

> Implementation tasks. Update status as work progresses.

**Project:** Mofusand Synth
**Last updated:** 2026-05-29

---

## Status Key

| Symbol | Meaning |
|--------|---------|
| `[ ]` | Not started |
| `[~]` | In progress |
| `[x]` | Done |
| `[!]` | Blocked |
| `[-]` | Skipped / cancelled |

---

## Phase 0: Setup

- [x] Install prerequisites (Rust, Node, Tauri CLI, yt-dlp)
- [x] Scaffold Tauri 2 + SvelteKit (JavaScript)
- [x] Configure `tauri.conf.json` (620×800 window, csp: null)
- [x] Add `dialog:allow-save` capability
- [x] Git init + `.gitignore` / `.gitattributes`

## Phase 1: Rust Backend

- [x] `download_audio(url)` → `{ path, title }` via yt-dlp
- [x] `read_audio_file(path)` → bytes
- [x] `save_audio_file(bytes, filename)` → native save dialog
- [x] Unit tests (download error, file read ok/missing)

## Phase 2: Frontend Shell + DSP Crush mode

- [x] Mofusand CSS theme (`app.css`)
- [x] `UrlInput.svelte` (URL + status + error)
- [x] `ChiptuneControls.svelte` (Bit Depth / Sample Rate / Wave Crush)
- [x] `audio.js` (makeBitCrushCurve, encodeWav)
- [x] `downsampler.js` AudioWorklet (with dynamic rate updates)
- [x] `Player.svelte` DSP effects chain + playback + WAV export
- [x] `+page.svelte` wires download → playback
- [x] Vocal removal (L−R cancellation)

## Phase 3: True Chiptune mode (basic-pitch)

- [x] Install `@spotify/basic-pitch` + `@tensorflow/tfjs`
- [x] Copy model to `static/model/`
- [x] `transcribe.js` — resample + basic-pitch → note events
- [x] `chiptune.js` — notes → rendered chiptune AudioBuffer (square/triangle/pulse/sawtooth)
- [x] `Player.svelte` mode toggle + transcription progress + waveform selector
- [~] **End-to-end test of True Chiptune mode** (awaiting user verification)

## Phase 4: Polish (next)

- [ ] Tune basic-pitch thresholds (onset/frame/minNoteLength) for cleaner output
- [ ] Consider monophonic "lead only" option (pick loudest note per frame)
- [ ] Adjustable note density / octave shift for the chiptune synth
- [ ] Optionally run chiptune output through a light DSP crush for extra texture
- [ ] Loading state while the ML model first loads
- [ ] Verify all error paths (yt-dlp missing, transcription failure, decode failure)

---

## Backlog (Unscheduled)

- [ ] Waveform visualiser in the player
- [ ] Drums/percussion track from onset detection
- [ ] Preset slots for synth settings
- [ ] Playlist / queue support
- [ ] SoundCloud support

---

## Completed Phases

- ✅ Phase 0: Setup
- ✅ Phase 1: Rust Backend
- ✅ Phase 2: DSP Crush mode
- ✅ Phase 3: True Chiptune mode (pending final verification)
