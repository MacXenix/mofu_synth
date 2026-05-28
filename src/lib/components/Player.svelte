<script>
  import { onDestroy } from 'svelte'
  import { invoke } from '@tauri-apps/api/core'
  import { makeBitCrushCurve, encodeWav } from '$lib/audio.js'
  import downsamplerUrl from '$lib/worklet/downsampler.js?url'
  import ChiptuneControls from './ChiptuneControls.svelte'

  let { audioBytes = null, trackName = '' } = $props()

  // Effect params — more aggressive defaults for real 8-bit sound
  let bitDepth   = $state(4)
  let sampleRate = $state(6000)
  let waveCrush  = $state(0.9)
  let vocalRemoval = $state(false)

  // Audio graph
  let audioCtx    = null
  let audioBuffer = $state(null)
  let rawBytes    = null      // kept for chain rebuilds
  let chainEntry  = null      // first node a source connects to
  let preGain     = null
  let waveShaper  = null
  let lowpass     = null
  let downsampler = null
  let source      = null

  // Playback state
  let isPlaying   = $state(false)
  let startedAt   = 0
  let pausedAt    = 0
  let duration    = $state(0)
  let currentTime = $state(0)
  let rafId       = null

  // ── Build the audio context + effects chain ──────────────────
  async function initChain(buffer) {
    if (audioCtx) try { audioCtx.close() } catch {}
    audioCtx = new AudioContext()
    await audioCtx.audioWorklet.addModule(downsamplerUrl)

    preGain     = audioCtx.createGain()
    waveShaper  = audioCtx.createWaveShaper()
    lowpass     = audioCtx.createBiquadFilter()
    lowpass.type = 'lowpass'
    downsampler = new AudioWorkletNode(audioCtx, 'downsampler', {
      processorOptions: { targetRate: sampleRate },
    })

    // Vocal removal — L-R cancellation (requires stereo source)
    if (vocalRemoval && buffer?.numberOfChannels >= 2) {
      const splitter     = audioCtx.createChannelSplitter(2)
      const rightInverter = audioCtx.createGain()
      rightInverter.gain.value = -1
      const merger = audioCtx.createChannelMerger(1)

      splitter.connect(merger, 0, 0)        // Left  → merger
      splitter.connect(rightInverter, 1)     // Right → inverter
      rightInverter.connect(merger, 0, 0)   // -Right → merger  (sum = L - R)
      merger.connect(preGain)

      chainEntry = splitter
    } else {
      chainEntry = preGain
    }

    preGain.connect(waveShaper)
    waveShaper.connect(lowpass)
    lowpass.connect(downsampler)
    downsampler.connect(audioCtx.destination)

    applyEffects()
  }

  function applyEffects() {
    if (!waveShaper || !lowpass || !preGain || !downsampler) return

    // Bitcrusher curve
    waveShaper.curve = makeBitCrushCurve(bitDepth)
    waveShaper.oversample = 'none'

    // Drive gain — higher waveCrush = harder into the quantizer
    preGain.gain.value = 0.8 + waveCrush * 5.0

    // Lowpass at half target sample rate
    lowpass.frequency.value = Math.min(sampleRate / 2, audioCtx.sampleRate / 2)

    // Tell the worklet to update its step
    downsampler.port.postMessage({ targetRate: sampleRate })
  }

  $effect(() => {
    // Re-apply whenever any slider changes
    bitDepth; sampleRate; waveCrush
    applyEffects()
  })

  // ── Decode audio bytes ────────────────────────────────────────
  $effect(() => {
    if (audioBytes) {
      rawBytes = audioBytes
      decodeAudio(audioBytes)
    }
  })

  async function decodeAudio(bytes) {
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    // Clone so decodeAudioData doesn't detach the original ArrayBuffer
    const ab2 = ab.slice(0)
    const tempCtx = new AudioContext()
    const buf = await tempCtx.decodeAudioData(ab2)
    tempCtx.close()

    await initChain(buf)

    // Re-decode into the real context (decodeAudioData detaches the buffer)
    const ab3 = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    audioBuffer = await audioCtx.decodeAudioData(ab3.slice(0))
    duration  = audioBuffer.duration
    pausedAt  = 0
    currentTime = 0
    isPlaying = false
  }

  // Rebuild chain when vocal removal is toggled (after first decode)
  async function rebuildForVocalToggle() {
    if (!rawBytes) return
    const wasPlaying = isPlaying
    stop()
    await decodeAudio(rawBytes)
    if (wasPlaying) play()
  }

  // ── Playback ─────────────────────────────────────────────────
  function play() {
    if (!audioBuffer || !audioCtx || !chainEntry) return
    source = audioCtx.createBufferSource()
    source.buffer = audioBuffer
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
    source.stop()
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
    const newTime = ratio * duration
    const wasPlaying = isPlaying
    if (isPlaying) pause()
    pausedAt = newTime; currentTime = newTime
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

  // ── Download ─────────────────────────────────────────────────
  let downloading = $state(false)

  async function handleDownload() {
    if (!audioBuffer || downloading) return
    downloading = true
    try {
      const offlineCtx = new OfflineAudioContext(
        1,
        Math.ceil(audioBuffer.duration * sampleRate),
        sampleRate
      )

      const og = offlineCtx.createGain()
      const os = offlineCtx.createWaveShaper()
      const ol = offlineCtx.createBiquadFilter()

      og.gain.value   = 0.8 + waveCrush * 5.0
      os.curve        = makeBitCrushCurve(bitDepth)
      os.oversample   = 'none'
      ol.type         = 'lowpass'
      ol.frequency.value = Math.min(sampleRate / 2, offlineCtx.sampleRate / 2)

      let entryNode = og

      if (vocalRemoval && audioBuffer.numberOfChannels >= 2) {
        const sp  = offlineCtx.createChannelSplitter(2)
        const inv = offlineCtx.createGain(); inv.gain.value = -1
        const mg  = offlineCtx.createChannelMerger(1)
        sp.connect(mg, 0, 0); sp.connect(inv, 1); inv.connect(mg, 0, 0)
        mg.connect(og)
        entryNode = sp
      }

      og.connect(os); os.connect(ol); ol.connect(offlineCtx.destination)

      const src = offlineCtx.createBufferSource()
      src.buffer = audioBuffer
      src.connect(entryNode)
      src.start(0)

      const rendered = await offlineCtx.startRendering()
      const wav      = encodeWav(rendered.getChannelData(0), sampleRate)
      const bytes    = Array.from(new Uint8Array(wav))
      await invoke('save_audio_file', { bytes, filename: (trackName || 'mofusand-synth') + '.wav' })
    } finally {
      downloading = false
    }
  }

  onDestroy(() => {
    cancelAnimationFrame(rafId)
    if (source) try { source.stop() } catch {}
    if (audioCtx) try { audioCtx.close() } catch {}
  })

  const progressPct   = $derived(duration > 0 ? (currentTime / duration) * 100 : 0)
  const isStereo      = $derived((audioBuffer?.numberOfChannels ?? 0) >= 2)
</script>

{#if audioBuffer}
  <!-- Player -->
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

  <!-- Vocal removal toggle -->
  <div class="section">
    <div class="section-label">🎤 vocal removal</div>
    <div style="display:flex;align-items:center;gap:12px;">
      <button
        class="btn-primary"
        style={vocalRemoval ? 'background: linear-gradient(135deg,#a07840,#7a5c2e);' : ''}
        disabled={!isStereo}
        onclick={() => { vocalRemoval = !vocalRemoval; rebuildForVocalToggle() }}
      >
        {vocalRemoval ? '✓ Vocals Removed' : '🎤 Remove Vocals'}
      </button>
      {#if !isStereo}
        <span style="font-size:10px;color:var(--text-muted);">Mono audio — vocal removal unavailable</span>
      {/if}
    </div>
  </div>

  <!-- Chiptune controls -->
  <ChiptuneControls bind:bitDepth bind:sampleRate bind:waveCrush />

  <div class="ornate-divider">· · ✦ · ·</div>

  <!-- Download -->
  <div class="section">
    <button class="btn-download" disabled={downloading} onclick={handleDownload}>
      {downloading ? '♡ Rendering...' : '♡ Download as WAV ♡'}
    </button>
  </div>
{/if}
