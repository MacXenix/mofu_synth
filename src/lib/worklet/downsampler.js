class DownsamplerProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super()
    const target = options?.processorOptions?.targetRate ?? 6000
    this.step = Math.max(1, Math.round(sampleRate / target))
    this.index = 0
    this.held = 0

    // Accept dynamic sample rate updates from main thread
    this.port.onmessage = (e) => {
      if (e.data?.targetRate) {
        this.step = Math.max(1, Math.round(sampleRate / e.data.targetRate))
        this.index = 0
        this.held = 0
      }
    }
  }

  process(inputs, outputs) {
    const input = inputs[0]
    const output = outputs[0]

    for (let c = 0; c < output.length; c++) {
      const inp = input[c]
      const out = output[c]
      for (let i = 0; i < out.length; i++) {
        if (this.index % this.step === 0 && inp) {
          this.held = inp[i]
        }
        out[i] = this.held
        this.index++
        if (this.index >= this.step * 128) this.index = 0
      }
    }

    return true
  }
}

registerProcessor('downsampler', DownsamplerProcessor)
