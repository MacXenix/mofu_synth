<script>
  import { invoke } from '@tauri-apps/api/core'
  import UrlInput from '$lib/components/UrlInput.svelte'
  import Player from '$lib/components/Player.svelte'

  let status = $state('idle')
  let errorMessage = $state('')
  let audioBytes = $state(null)
  let trackName = $state('')

  async function handleConvert(url) {
    status = 'downloading'
    errorMessage = ''
    audioBytes = null
    trackName = ''

    try {
      const { path, title } = await invoke('download_audio', { url })
      const bytes = await invoke('read_audio_file', { path })
      audioBytes = new Uint8Array(bytes)
      trackName = title
      status = 'ready'
    } catch (err) {
      errorMessage = String(err)
      status = 'error'
    }
  }
</script>

<div class="app-card">
  <div class="ornate-border"></div>
  <span class="corner tl">✦</span>
  <span class="corner tr">✦</span>
  <span class="corner bl">✦</span>
  <span class="corner br">✦</span>

  <div class="app-header">
    <h1>mofusand synth</h1>
    <p>chiptune converter ♪</p>
  </div>

  <div class="app-content">
    <UrlInput {status} {errorMessage} onconvert={handleConvert} />

    <div class="ornate-divider">· · ✦ · ·</div>

    <Player {audioBytes} {trackName} />
  </div>
</div>
