// Chiptune synthesizer — turns basic-pitch note events into a rendered
// AudioBuffer of square/triangle/pulse oscillators with fast envelopes.

const MIDI_A4 = 69
const FREQ_A4 = 440

function midiToFreq(midi) {
  return FREQ_A4 * Math.pow(2, (midi - MIDI_A4) / 12)
}

// A real NES-style pulse wave at a given duty cycle (0–1), built as a
// PeriodicWave from its Fourier series. 0.5 == square.
function makePulseWave(ctx, duty = 0.5, harmonics = 32) {
  const real = new Float32Array(harmonics + 1)
  const imag = new Float32Array(harmonics + 1)
  for (let n = 1; n <= harmonics; n++) {
    // Fourier coefficients of a pulse wave
    imag[n] = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * duty)
  }
  return ctx.createPeriodicWave(real, imag, { disableNormalization: false })
}

/**
 * Render note events into a mono chiptune AudioBuffer.
 *
 * @param {Array<{startTimeSeconds:number,durationSeconds:number,pitchMidi:number,amplitude:number}>} notes
 * @param {number} durationSeconds - total length of the rendered buffer
 * @param {object} opts
 * @param {'square'|'triangle'|'sawtooth'|'pulse'} [opts.waveform='square']
 * @param {number} [opts.sampleRate=44100]
 * @param {number} [opts.duty=0.5] - pulse duty cycle when waveform==='pulse'
 * @param {number} [opts.masterGain=0.25]
 * @returns {Promise<AudioBuffer>}
 */
export async function renderChiptune(notes, durationSeconds, opts = {}) {
  const {
    waveform = 'square',
    sampleRate = 44100,
    duty = 0.5,
    masterGain = 0.25,
  } = opts

  const length = Math.max(1, Math.ceil((durationSeconds + 0.2) * sampleRate))
  const ctx = new OfflineAudioContext(1, length, sampleRate)

  const master = ctx.createGain()
  master.gain.value = masterGain
  master.connect(ctx.destination)

  const pulseWave = waveform === 'pulse' ? makePulseWave(ctx, duty) : null

  for (const note of notes) {
    const start = Math.max(0, note.startTimeSeconds)
    const dur = Math.max(0.05, note.durationSeconds)
    const freq = midiToFreq(note.pitchMidi)

    const osc = ctx.createOscillator()
    if (pulseWave) {
      osc.setPeriodicWave(pulseWave)
    } else {
      osc.type = waveform
    }
    osc.frequency.value = freq

    const env = ctx.createGain()
    const amp = Math.min(1, Math.max(0.15, note.amplitude))
    // Chiptune envelope: near-instant attack, sustain, quick release
    env.gain.setValueAtTime(0, start)
    env.gain.linearRampToValueAtTime(amp, start + 0.005)
    env.gain.setValueAtTime(amp, Math.max(start + 0.006, start + dur - 0.03))
    env.gain.linearRampToValueAtTime(0, start + dur)

    osc.connect(env)
    env.connect(master)
    osc.start(start)
    osc.stop(start + dur + 0.03)
  }

  return await ctx.startRendering()
}
