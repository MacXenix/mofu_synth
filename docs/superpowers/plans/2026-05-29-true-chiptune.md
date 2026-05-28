# True Chiptune Mode — Implementation Plan

> Reflects what was built on 2026-05-29 (Approach C, basic-pitch resynthesis).
> The original 2026-05-28 plan covered only DSP Crush (Approach B) for plain Svelte;
> the project is actually SvelteKit, and this plan documents the chiptune addition.

**Goal:** Add a "True Chiptune" mode that transcribes a song to notes and replays them on 8-bit oscillators.

**Architecture:** AudioBuffer → resample mono 22050 Hz → basic-pitch → note events → render oscillators offline → AudioBuffer played through the existing engine.

**Tech:** `@spotify/basic-pitch`, `@tensorflow/tfjs`, Web Audio `OscillatorNode` / `OfflineAudioContext`.

---

## Task 1: Dependencies + model — DONE

- [x] `npm install @spotify/basic-pitch @tensorflow/tfjs`
- [x] Copy `node_modules/@spotify/basic-pitch/model/{model.json,group1-shard1of1.bin}` → `static/model/`
- [x] Confirm exports: `BasicPitch`, `addPitchBendsToNoteEvents`, `noteFramesToTime`, `outputToNotesPoly`
- [x] Confirm note fields: `pitchMidi`, `startTimeSeconds`, `durationSeconds`, `amplitude`

## Task 2: `transcribe.js` — DONE

- [x] `resampleToMono22050(buffer)` via OfflineAudioContext
- [x] `transcribe(buffer, onProgress, opts)`:
  - construct `new BasicPitch('/model/model.json')` (cached)
  - `evaluateModel(mono, collect frames/onsets/contours, onProgress)`
  - `noteFramesToTime(addPitchBendsToNoteEvents(contours, outputToNotesPoly(frames, onsets, 0.25, 0.25, 5)))`

## Task 3: `chiptune.js` — DONE

- [x] `midiToFreq(midi)`
- [x] `makePulseWave(ctx, duty)` via `createPeriodicWave` (NES-style pulse)
- [x] `renderChiptune(notes, duration, {waveform, sampleRate, duty, masterGain})`:
  - OfflineAudioContext, master gain
  - per note: oscillator (square/triangle/sawtooth/pulse) + gain envelope (fast attack, sustain, quick release)
  - `startRendering()` → AudioBuffer

## Task 4: `Player.svelte` integration — DONE

- [x] `mode` state ('dsp' | 'chiptune')
- [x] `originalBuffer` + `chiptuneBuffer`; `activeBuffer = $derived`
- [x] `switchMode()` → on chiptune: `ensureChiptune()` (transcribe if needed → render → buildGraph)
- [x] `buildGraph()` mode-aware: DSP chain vs clean gain
- [x] Transcription progress bar + render state (`busy`)
- [x] Waveform selector (re-renders from cached notes)
- [x] Download: chiptune encodes the rendered buffer; DSP re-renders offline
- [x] Error fallback to DSP mode on transcription failure

## Task 5: Verify — IN PROGRESS

- [~] End-to-end: load song → True Chiptune → play → switch waveforms → download
- [ ] Restart dev server so Vite pre-bundles tfjs

---

## Follow-ups (Phase 4)

- Tune `outputToNotesPoly` thresholds (onset/frame/minNoteLength) for cleaner results
- "Lead melody only" monophonic mode for busy songs
- Octave shift / note-density controls
- Optional light DSP crush over the chiptune output
- Explicit model-loading state on first run
