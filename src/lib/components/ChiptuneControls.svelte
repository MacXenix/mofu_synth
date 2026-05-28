<script>
  let {
    bitDepth = $bindable(4),
    sampleRate = $bindable(6000),
    waveCrush = $bindable(0.9),
  } = $props()

  const sampleRateLabel = $derived(
    sampleRate >= 1000
      ? `${(sampleRate / 1000).toFixed(sampleRate % 1000 === 0 ? 0 : 1)}kHz`
      : `${sampleRate}Hz`
  )
</script>

<div class="section">
  <div class="section-label">✿ chiptune controls</div>
  <div class="sliders-row">

    <div class="slider-item">
      <div class="slider-header">
        <span class="slider-name">Bit Depth</span>
        <span class="slider-val">{bitDepth}</span>
      </div>
      <input type="range" min="1" max="16" step="1" bind:value={bitDepth} />
      <div class="slider-range">
        <span>1-bit</span><span>16-bit</span>
      </div>
    </div>

    <div class="slider-item">
      <div class="slider-header">
        <span class="slider-name">Sample Rate</span>
        <span class="slider-val">{sampleRateLabel}</span>
      </div>
      <input type="range" min="4000" max="44100" step="500" bind:value={sampleRate} />
      <div class="slider-range">
        <span>4kHz</span><span>44kHz</span>
      </div>
    </div>

    <div class="slider-item">
      <div class="slider-header">
        <span class="slider-name">Wave Crush</span>
        <span class="slider-val">{Math.round(waveCrush * 100)}%</span>
      </div>
      <input type="range" min="0" max="1" step="0.01" bind:value={waveCrush} />
      <div class="slider-range">
        <span>off</span><span>max</span>
      </div>
    </div>

  </div>
</div>
