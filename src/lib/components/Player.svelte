<script>
  import { onDestroy } from 'svelte'
  import { invoke } from '@tauri-apps/api/core'
  import { makeBitCrushCurve, encodeWav } from '$lib/audio.js'
  import { transcribe } from '$lib/transcribe.js'
  import { renderChiptune } from '$lib/chiptune.js'
  import downsamplerUrl from '$lib/worklet/downsampler.js?url'
  import ChiptuneControls from './ChiptuneControls.svelte'

  let { audioBytes = null, trackName = '' } = $props()

  // ── Mode ──────────────────────────────────────────────────────
  let mode = $state('dsp') // 'dsp' | 'chiptune'

  // ── DSP params ────────────────────────────────────────────────
  let bitDepth   = $state(4)
  let sampleRate = $state(6000)
  let waveCrush  = $state(0.9)
  let vocalRemoval = $state(false)

  // ── Chiptune params ───────────────────────────────────────────
  let waveform = $state('square') // 'square' | 'triangle' | 'pulse' | 'sawtooth'
  let maxVoices = $state(3)        // polyphony cap (1 = melody only)
  let focus = $state('melody')     // 'melody' | 'loudest' | 'bass'
  let notes = null
  let transcribing = $state(false)
  let transcribeProgress = $state(0)
  let rendering = $state(false)
  let chiptuneError = $state('')

  // ── Buffers ───────────────────────────────────────────────────
  let originalBuffer = $state(null)
  let chiptuneBuffer = $state(null)
  let rawBytes = null

  // ── Audio graph ───────────────────────────────────────────────
  let audioCtx    = null
  let chainEntry  = null
  let preGain     = null
  let waveShaper  = null
  let lowpass     = null
  let downsampler = null
  let cleanGain   = null
  let source      = null
  let analyser    = null

  // Oscilloscope
  let canvasEl    = $state(null)
  let drawRaf     = null

  // ── Playback ──────────────────────────────────────────────────
  let isPlaying   = $state(false)
  let startedAt   = 0
  let pausedAt    = 0
  let duration    = $state(0)
  let currentTime = $state(0)
  let rafId       = null

  const activeBuffer = $derived(mode === 'chiptune' ? chiptuneBuffer : originalBuffer)
  const isStereo     = $derived((originalBuffer?.numberOfChannels ?? 0) >= 2)
  const busy         = $derived(transcribing || rendering)

  // ── Decode incoming audio ─────────────────────────────────────
  $effect(() => {
    if (audioBytes) {
      rawBytes = audioBytes
      loadAudio(audioBytes)
    }
  })

  async function loadAudio(bytes) {
    // Reset everything for a new track
    notes = null
    chiptuneBuffer = null
    chiptuneError = ''
    mode = 'dsp'

    await initContext()
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    originalBuffer = await audioCtx.decodeAudioData(ab.slice(0))
    duration = originalBuffer.duration
    buildGraph()
    resetPlayback()
  }

  // ── Audio context + worklet ───────────────────────────────────
  async function initContext() {
    if (audioCtx) try { await audioCtx.close() } catch {}
    audioCtx = new AudioContext()
    await audioCtx.audioWorklet.addModule(downsamplerUrl)
  }

  // Build the playback graph for the current mode.
  function buildGraph() {
    if (!audioCtx) return

    // Analyser taps the output for the live oscilloscope (doesn't alter audio)
    analyser = audioCtx.createAnalyser()
    analyser.fftSize = 1024

    if (mode === 'chiptune') {
      // Clean playback — the buffer is already 8-bit by synthesis
      cleanGain = audioCtx.createGain()
      cleanGain.gain.value = 1
      cleanGain.connect(audioCtx.destination)
      cleanGain.connect(analyser)
      chainEntry = cleanGain
      return
    }

    // DSP mode — full crush chain
    preGain     = audioCtx.createGain()
    waveShaper  = audioCtx.createWaveShaper()
    lowpass     = audioCtx.createBiquadFilter()
    lowpass.type = 'lowpass'
    downsampler = new AudioWorkletNode(audioCtx, 'downsampler', {
      processorOptions: { targetRate: sampleRate },
    })

    if (vocalRemoval && originalBuffer?.numberOfChannels >= 2) {
      const splitter = audioCtx.createChannelSplitter(2)
      const inv = audioCtx.createGain(); inv.gain.value = -1
      const merger = audioCtx.createChannelMerger(1)
      splitter.connect(merger, 0, 0)
      splitter.connect(inv, 1)
      inv.connect(merger, 0, 0)
      merger.connect(preGain)
      chainEntry = splitter
    } else {
      chainEntry = preGain
    }

    preGain.connect(waveShaper)
    waveShaper.connect(lowpass)
    lowpass.connect(downsampler)
    downsampler.connect(audioCtx.destination)
    downsampler.connect(analyser)
    applyEffects()
  }

  function applyEffects() {
    if (mode !== 'dsp' || !waveShaper) return
    waveShaper.curve = makeBitCrushCurve(bitDepth)
    waveShaper.oversample = 'none'
    preGain.gain.value = 0.8 + waveCrush * 5.0
    lowpass.frequency.value = Math.min(sampleRate / 2, audioCtx.sampleRate / 2)
    downsampler.port.postMessage({ targetRate: sampleRate })
  }

  $effect(() => {
    bitDepth; sampleRate; waveCrush
    applyEffects()
  })

  // ── Mode switching ────────────────────────────────────────────
  async function switchMode(next) {
    if (next === mode || busy) return
    stop()

    if (next === 'chiptune') {
      mode = 'chiptune'
      await ensureChiptune()
    } else {
      mode = 'dsp'
      buildGraph()
      duration = originalBuffer?.duration ?? 0
    }
    resetPlayback()
  }

  async function ensureChiptune() {
    chiptuneError = ''
    try {
      if (!notes) {
        transcribing = true
        transcribeProgress = 0
        notes = await transcribe(originalBuffer, (p) => (transcribeProgress = p))
        transcribing = false
      }
      await renderChiptuneBuffer()
      buildGraph()
    } catch (e) {
      transcribing = false
      rendering = false
      chiptuneError = String(e?.message ?? e)
      mode = 'dsp'
      buildGraph()
    }
  }

  async function renderChiptuneBuffer() {
    rendering = true
    try {
      chiptuneBuffer = await renderChiptune(notes, originalBuffer.duration, {
        waveform,
        sampleRate: 44100,
        maxVoices,
        focus,
      })
      duration = chiptuneBuffer.duration
    } finally {
      rendering = false
    }
  }

  // Re-render when the waveform changes (notes are cached)
  async function changeWaveform(w) {
    if (w === waveform || busy || mode !== 'chiptune' || !notes) { waveform = w; return }
    waveform = w
    await rerenderChiptune()
  }

  // Re-render when the polyphony cap changes (bind:value already set maxVoices)
  async function changeVoices() {
    if (busy || mode !== 'chiptune' || !notes) return
    await rerenderChiptune()
  }

  async function changeFocus(f) {
    if (f === focus || busy || mode !== 'chiptune' || !notes) { focus = f; return }
    focus = f
    await rerenderChiptune()
  }

  async function rerenderChiptune() {
    const wasPlaying = isPlaying
    stop()
    await renderChiptuneBuffer()
    resetPlayback()
    if (wasPlaying) play()
  }

  // Rebuild DSP graph when vocal removal toggles
  function toggleVocalRemoval() {
    if (mode !== 'dsp') return
    const wasPlaying = isPlaying
    stop()
    vocalRemoval = !vocalRemoval
    buildGraph()
    resetPlayback()
    if (wasPlaying) play()
  }

  // ── Playback ─────────────────────────────────────────────────
  function resetPlayback() {
    pausedAt = 0
    currentTime = 0
    isPlaying = false
  }

  function play() {
    if (!activeBuffer || !audioCtx || !chainEntry) return
    source = audioCtx.createBufferSource()
    source.buffer = activeBuffer
    source.connect(chainEntry)
    source.onended = () => {
      if (isPlaying) { isPlaying = false; pausedAt = 0; currentTime = 0 }
      cancelAnimationFrame(rafId)
    }
    source.start(0, pausedAt)
    startedAt = audioCtx.currentTime - pausedAt
    isPlaying = true
    tick()
  }

  function pause() {
    if (!source) return
    source.onended = null
    try { source.stop() } catch {}
    source = null
    pausedAt = audioCtx.currentTime - startedAt
    isPlaying = false
    cancelAnimationFrame(rafId)
  }

  function stop() {
    if (source) { source.onended = null; try { source.stop() } catch {} source = null }
    isPlaying = false; pausedAt = 0; currentTime = 0
    cancelAnimationFrame(rafId)
  }

  function togglePlay() { isPlaying ? pause() : play() }
  function restart() { stop(); play() }

  function seek(e) {
    const rect  = e.currentTarget.getBoundingClientRect()
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    const wasPlaying = isPlaying
    if (isPlaying) pause()
    pausedAt = ratio * duration
    currentTime = pausedAt
    if (wasPlaying) play()
  }

  function tick() {
    if (!isPlaying || !audioCtx) return
    currentTime = audioCtx.currentTime - startedAt
    if (currentTime >= duration) { currentTime = duration; isPlaying = false; pausedAt = 0; return }
    rafId = requestAnimationFrame(tick)
  }

  function fmt(s) {
    const m = Math.floor(s / 60)
    return `${m}:${Math.floor(s % 60).toString().padStart(2, '0')}`
  }

  // ── Oscilloscope ─────────────────────────────────────────────
  function drawWave() {
    if (!canvasEl) return
    const ctx = canvasEl.getContext('2d')
    const W = canvasEl.width
    const H = canvasEl.height

    ctx.fillStyle = '#fdf6e3'        // cream
    ctx.fillRect(0, 0, W, H)
    ctx.strokeStyle = '#f0e6c8'      // midline
    ctx.lineWidth = 1
    ctx.beginPath(); ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2); ctx.stroke()

    if (!analyser) return
    let buf
    try {
      buf = new Uint8Array(analyser.fftSize)
      analyser.getByteTimeDomainData(buf)
    } catch { return } // analyser may briefly belong to a closed context

    ctx.strokeStyle = '#c9a84c'      // gold
    ctx.lineWidth = 2
    ctx.beginPath()
    const slice = W / buf.length
    for (let i = 0; i < buf.length; i++) {
      const v = buf[i] / 128 - 1
      const y = H / 2 + v * (H / 2) * 0.85
      const x = i * slice
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)
    }
    ctx.stroke()
  }

  $effect(() => {
    if (!canvasEl) return
    const loop = () => { drawWave(); drawRaf = requestAnimationFrame(loop) }
    loop()
    return () => cancelAnimationFrame(drawRaf)
  })

  // ── Download ─────────────────────────────────────────────────
  let downloading = $state(false)

  async function handleDownload() {
    if (!activeBuffer || downloading || busy) return
    downloading = true
    try {
      let wav
      if (mode === 'chiptune') {
        // Already rendered — just encode
        wav = encodeWav(chiptuneBuffer.getChannelData(0), chiptuneBuffer.sampleRate)
      } else {
        wav = await renderDspWav()
      }
      const bytes = Array.from(new Uint8Array(wav))
      const suffix = mode === 'chiptune' ? '-chiptune' : '-crushed'
      await invoke('save_audio_file', { bytes, filename: (trackName || 'mofusand-synth') + suffix + '.wav' })
    } finally {
      downloading = false
    }
  }

  async function renderDspWav() {
    const offlineCtx = new OfflineAudioContext(
      1,
      Math.ceil(originalBuffer.duration * sampleRate),
      sampleRate
    )
    const og = offlineCtx.createGain()
    const os = offlineCtx.createWaveShaper()
    const ol = offlineCtx.createBiquadFilter()
    og.gain.value = 0.8 + waveCrush * 5.0
    os.curve = makeBitCrushCurve(bitDepth)
    os.oversample = 'none'
    ol.type = 'lowpass'
    ol.frequency.value = Math.min(sampleRate / 2, offlineCtx.sampleRate / 2)

    let entry = og
    if (vocalRemoval && originalBuffer.numberOfChannels >= 2) {
      const sp = offlineCtx.createChannelSplitter(2)
      const inv = offlineCtx.createGain(); inv.gain.value = -1
      const mg = offlineCtx.createChannelMerger(1)
      sp.connect(mg, 0, 0); sp.connect(inv, 1); inv.connect(mg, 0, 0)
      mg.connect(og); entry = sp
    }
    og.connect(os); os.connect(ol); ol.connect(offlineCtx.destination)

    const src = offlineCtx.createBufferSource()
    src.buffer = originalBuffer
    src.connect(entry)
    src.start(0)
    const rendered = await offlineCtx.startRendering()
    return encodeWav(rendered.getChannelData(0), sampleRate)
  }

  onDestroy(() => {
    cancelAnimationFrame(rafId)
    cancelAnimationFrame(drawRaf)
    if (source) try { source.stop() } catch {}
    if (audioCtx) try { audioCtx.close() } catch {}
  })

  const progressPct = $derived(duration > 0 ? (currentTime / duration) * 100 : 0)
  const WAVEFORMS = ['square', 'triangle', 'pulse', 'sawtooth']
  const FOCUSES = [
    { id: 'melody', label: '🎵 Melody' },
    { id: 'loudest', label: '🔊 Loudest' },
    { id: 'bass', label: '🎸 Bass' },
  ]
</script>

{#if originalBuffer}
  <!-- Mode toggle -->
  <div class="section">
    <div class="section-label">★ conversion mode</div>
    <div class="mode-row">
      <button
        class="mode-btn {mode === 'dsp' ? 'active' : ''}"
        disabled={busy}
        onclick={() => switchMode('dsp')}
      >🎛 DSP Crush</button>
      <button
        class="mode-btn {mode === 'chiptune' ? 'active' : ''}"
        disabled={busy}
        onclick={() => switchMode('chiptune')}
      >🎮 True Chiptune</button>
    </div>
    {#if mode === 'chiptune'}
      <p class="mode-hint">Detects the notes in the song and replays them on 8-bit oscillators.</p>
    {/if}
  </div>

  <!-- Transcription / render progress -->
  {#if busy}
    <div class="section">
      <div class="section-label">♪ {transcribing ? 'listening to the song...' : 'rendering chiptune...'}</div>
      <div class="progress-bar">
        <div
          class="progress-fill {rendering ? 'animated' : ''}"
          style="width: {transcribing ? Math.round(transcribeProgress * 100) : 100}%"
        ></div>
      </div>
    </div>
  {/if}

  {#if chiptuneError}
    <div class="section">
      <div class="section-label">⚠ chiptune error</div>
      <div class="progress-label error">{chiptuneError}</div>
    </div>
  {/if}

  <!-- Player -->
  {#if activeBuffer && !busy}
    <div class="section">
      <div class="section-label">🎀 now playing</div>
      <div class="track-name">{trackName || 'Unknown track'}</div>
      <div class="player-row">
        <button class="btn-icon" onclick={restart}>⏮</button>
        <button class="btn-play" onclick={togglePlay}>{isPlaying ? '⏸' : '▶'}</button>
        <button class="btn-icon" onclick={stop}>⏹</button>
        <div
          class="seek-bar"
          onclick={seek}
          role="slider"
          aria-valuenow={currentTime}
          aria-valuemin={0}
          aria-valuemax={duration}
          tabindex="0"
        >
          <div class="seek-fill" style="width: {progressPct}%"></div>
        </div>
        <span class="time">{fmt(currentTime)} / {fmt(duration)}</span>
      </div>
    </div>

    <!-- Live oscilloscope -->
    <div class="section">
      <div class="section-label">🌊 live waveform</div>
      <canvas bind:this={canvasEl} class="scope" width="520" height="90"></canvas>
    </div>

    {#if mode === 'dsp'}
      <!-- Vocal removal -->
      <div class="section">
        <div class="section-label">🎤 vocal removal</div>
        <div style="display:flex;align-items:center;gap:12px;">
          <button
            class="btn-primary"
            style={vocalRemoval ? 'background: linear-gradient(135deg,#a07840,#7a5c2e);' : ''}
            disabled={!isStereo}
            onclick={toggleVocalRemoval}
          >{vocalRemoval ? '✓ Vocals Removed' : '🎤 Remove Vocals'}</button>
          {#if !isStereo}
            <span style="font-size:10px;color:var(--text-muted);">Mono audio — unavailable</span>
          {/if}
        </div>
      </div>

      <ChiptuneControls bind:bitDepth bind:sampleRate bind:waveCrush />
    {:else}
      <!-- Chiptune waveform selector -->
      <div class="section">
        <div class="section-label">🎹 oscillator waveform</div>
        <div class="wave-row">
          {#each WAVEFORMS as w}
            <button
              class="wave-btn {waveform === w ? 'active' : ''}"
              disabled={busy}
              onclick={() => changeWaveform(w)}
            >{w}</button>
          {/each}
        </div>

        <div style="margin-top:16px;">
          <div class="slider-header" style="margin-bottom:6px;">
            <span class="slider-name">Keep which notes?</span>
          </div>
          <div class="wave-row">
            {#each FOCUSES as f}
              <button
                class="wave-btn {focus === f.id ? 'active' : ''}"
                disabled={busy}
                onclick={() => changeFocus(f.id)}
              >{f.label}</button>
            {/each}
          </div>
        </div>

        <div style="margin-top:16px;">
          <div class="slider-header">
            <span class="slider-name">Voices (polyphony)</span>
            <span class="slider-val">{maxVoices === 1 ? 'solo' : maxVoices}</span>
          </div>
          <input
            type="range"
            min="1"
            max="8"
            step="1"
            bind:value={maxVoices}
            onchange={changeVoices}
            disabled={busy}
          />
          <div class="slider-range">
            <span>1 · clean melody</span>
            <span>8 · full</span>
          </div>
        </div>
      </div>
    {/if}

    <div class="ornate-divider">· · ✦ · ·</div>

    <div class="section">
      <button class="btn-download" disabled={downloading || busy} onclick={handleDownload}>
        {downloading ? '♡ Rendering...' : '♡ Download as WAV ♡'}
      </button>
    </div>
  {/if}
{/if}

<style>
  .mode-row, .wave-row { display: flex; gap: 8px; }
  .mode-btn, .wave-btn {
    flex: 1;
    padding: 9px;
    border-radius: 50px;
    border: 1px solid var(--gold-light);
    background: var(--cream);
    color: var(--gold-dark);
    font-family: Georgia, serif;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
    transition: all 0.15s;
  }
  .wave-btn { text-transform: capitalize; font-size: 11px; }
  .mode-btn:hover:not(:disabled), .wave-btn:hover:not(:disabled) { background: var(--progress-bg); }
  .mode-btn.active, .wave-btn.active {
    background: linear-gradient(135deg, var(--gold), var(--gold-dark));
    color: var(--cream);
    border-color: var(--gold-dark);
  }
  .mode-btn:disabled, .wave-btn:disabled { opacity: 0.5; cursor: not-allowed; }
  .mode-hint {
    font-size: 10px;
    color: var(--text-muted);
    margin-top: 8px;
    font-style: italic;
  }
  .scope {
    display: block;
    width: 100%;
    height: 90px;
    border-radius: 8px;
    border: 1px solid var(--gold-light);
    background: var(--cream);
  }
</style>
