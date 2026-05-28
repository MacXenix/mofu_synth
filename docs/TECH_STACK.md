# Tech Stack

> Why each technology was chosen, not just what it is.

**Last updated:** 2026-05-29

---

## Core Stack

### Desktop Shell

| | |
|--|--|
| **Framework** | Tauri 2 |
| **Why** | Rust backend + native webview frontend. Real desktop app without Electron's memory overhead. Fast, type-safe IPC. |
| **Alternatives considered** | Electron (too heavy); native Rust GUI (no Web Audio API) |

### Frontend

| | |
|--|--|
| **Framework** | SvelteKit (SPA mode, `ssr = false`) + Svelte 5 (runes) |
| **Language** | JavaScript (no TypeScript) |
| **Why** | The Tauri Svelte template ships SvelteKit with `adapter-static`. Svelte 5 runes (`$state`, `$derived`, `$effect`, `$props`, `$bindable`) are used throughout. Lightweight, compiles away, no virtual DOM. |
| **Note** | SvelteKit, NOT plain Svelte — components live in `src/lib/`, the app entry is `src/routes/+page.svelte`. |

---

## Audio

| Technology | Purpose | Why |
|-----------|---------|-----|
| Web Audio API (native) | Playback, DSP effects chain, offline rendering | Built into the webview, zero extra deps. `WaveShaper`, `BiquadFilterNode`, `AudioWorkletNode`, `OfflineAudioContext`, `OscillatorNode`. |
| AudioWorklet | Live sample-rate reduction (DSP mode) | Modern replacement for deprecated `ScriptProcessorNode`; accepts dynamic updates via `port.postMessage`. |
| `@spotify/basic-pitch` | Audio → MIDI note transcription (True Chiptune mode) | Open-source ML model that runs in-browser. Converts polyphonic audio to note events (pitch/start/duration/amplitude). |
| `@tensorflow/tfjs` | Runs the basic-pitch model | basic-pitch peer dependency. Uses WebGL backend in the webview for speed. |

---

## External Tools

| Tool | Purpose | Why |
|------|---------|-----|
| `yt-dlp` | Download YouTube audio | Best-maintained downloader. Rust shells out to it; must be on PATH. |

---

## Model Assets

The basic-pitch model (`model.json` + `group1-shard1of1.bin`, ~900 KB) is copied from
`node_modules/@spotify/basic-pitch/model/` into `static/model/` so SvelteKit serves it at
`/model/model.json`. No network access needed at runtime.

---

## Styling

Plain CSS with custom properties (`src/app.css`), imported via `src/routes/+layout.svelte`.
Gold/cream/blue Mofusand palette. Component-specific styles use Svelte scoped `<style>` blocks.

---

## No Database, No Auth

Local desktop app. No server, no accounts, no persistent storage beyond the OS temp dir used during download.
