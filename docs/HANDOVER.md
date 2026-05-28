# Handover

> Snapshot of project state for a new session or developer.

**Last updated:** 2026-05-29
**Updated by:** Claude

---

## Current State

**Phase:** Active development — True Chiptune mode just implemented, awaiting test
**Milestone:** Both conversion modes working end-to-end

### What works

- YouTube download via yt-dlp (Rust) → playback in the app
- **DSP Crush mode**: bitcrusher + lowpass + sample-rate reduction, live sliders, vocal removal, WAV export
- Mofusand-themed UI (powder-blue hearts, cream card, gold filigree, cat ears)
- Git initialized, initial commit `08e426b`

### In progress / just added

- **True Chiptune mode** (basic-pitch): transcribes the song → replays notes on 8-bit oscillators with a waveform selector. Code complete; needs user verification that it sounds right and performs acceptably.

### Known considerations

- basic-pitch transcription quality depends on the song — melodic/sparse content transcribes cleanly; dense full-band mixes can sound noisy. Thresholds in `transcribe.js` are tunable.
- First True Chiptune run loads the TF.js model (~10–30s depending on song + WebGL availability).

---

## Decisions Made

- **Two modes** instead of replacing DSP: DSP Crush (fast, degrades original) + True Chiptune (basic-pitch resynthesis).
- **Render-to-buffer** strategy: chiptune notes are rendered to an `AudioBuffer` once via `OfflineAudioContext`, then played through the same engine as DSP mode (reuses play/pause/seek/export).
- **SvelteKit + Svelte 5 runes** (the Tauri template default), not plain Svelte.
- **YouTube only**, JavaScript (no TS), no DB/auth.

---

## Prerequisites

```bash
# Rust            https://rustup.rs
cargo install tauri-cli
# Node 18+        https://nodejs.org
winget install yt-dlp.yt-dlp   # Windows
```

Dependencies already installed: `@spotify/basic-pitch`, `@tensorflow/tfjs`.

---

## Run

```bash
npm run tauri dev
```

If TF.js was just added and Vite errors, restart the dev server so it pre-bundles the dep.

---

## What to do next

1. Verify True Chiptune mode end-to-end (load song → 🎮 True Chiptune → play → try waveforms).
2. Tune basic-pitch thresholds in `src/lib/transcribe.js` if output is too noisy/sparse.
3. Consider a "lead melody only" monophonic option for cleaner results on busy songs.

---

## Context for AI

- Local desktop app — no server, no DB, no auth.
- User prefers to **paste/run code themselves**, but authorized autonomous building for the current session.
- Audio processing is entirely frontend (Web Audio API + tfjs). Rust only does download + file I/O.
- Model files live in `static/model/` and load from `/model/model.json`.
- See `docs/ARCHITECTURE.md` for the full file map and data flow.
