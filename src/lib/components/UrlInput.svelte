<script>
  let { status = 'idle', errorMessage = '', onconvert } = $props()

  let url = $state('')

  function handleSubmit() {
    if (!url.trim()) return
    onconvert?.(url.trim())
  }

  function handleKeydown(e) {
    if (e.key === 'Enter') handleSubmit()
  }

  const isLoading = $derived(status === 'downloading')
</script>

<div class="section">
  <div class="section-label">♥ paste youtube url</div>
  <div class="url-row">
    <input
      class="url-input"
      type="text"
      placeholder="https://youtube.com/watch?v=..."
      bind:value={url}
      onkeydown={handleKeydown}
      disabled={isLoading}
    />
    <button
      class="btn-primary"
      onclick={handleSubmit}
      disabled={isLoading || !url.trim()}
    >
      {isLoading ? '🐱 Loading...' : '🐱 Synth-ify'}
    </button>
  </div>
</div>

{#if status === 'downloading'}
  <div class="section">
    <div class="section-label">♪ status</div>
    <div class="progress-label">Downloading audio... please wait ♡</div>
    <div class="progress-bar">
      <div class="progress-fill animated"></div>
    </div>
  </div>
{/if}

{#if status === 'error' && errorMessage}
  <div class="section">
    <div class="section-label">⚠ error</div>
    <div class="progress-label error">{errorMessage}</div>
  </div>
{/if}
