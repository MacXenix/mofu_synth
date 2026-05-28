// Chiptune synthesizer — manual sample synthesis.
//
// We know every note up front and only need the final offline buffer, so we
// write samples directly into a Float32Array instead of spinning up thousands
// of OscillatorNodes in a Web Audio graph. For dense songs this is far faster,
// and it produces the same intentionally lo-fi (aliased) waveforms.

const MIDI_A4 = 69
const FREQ_A4 = 440

function midiToFreq(midi) {
  return FREQ_A4 * Math.pow(2, (midi - MIDI_A4) / 12)
}

// One sample of a waveform for a phase in [0, 1).
function waveSample(type, phase, duty) {
  switch (type) {
    case 'pulse':
      return phase < duty ? 1 : -1
    case 'sawtooth':
      return 2 * phase - 1
    case 'triangle':
      return phase < 0.5 ? 4 * phase - 1 : 3 - 4 * phase
    case 'square':
    default:
      return phase < 0.5 ? 1 : -1
  }
}

/**
 * Render note events into a mono chiptune AudioBuffer via direct synthesis.
 *
 * @param {Array<{startTimeSeconds:number,durationSeconds:number,pitchMidi:number,amplitude:number}>} notes
 * @param {number} durationSeconds
 * @param {object} opts
 * @param {'square'|'triangle'|'sawtooth'|'pulse'} [opts.waveform='square']
 * @param {number} [opts.sampleRate=44100]
 * @param {number} [opts.duty=0.5]
 * @param {number} [opts.masterGain=0.3]
 * @returns {Promise<AudioBuffer>}
 */
export async function renderChiptune(notes, durationSeconds, opts = {}) {
  const {
    waveform = 'square',
    sampleRate = 44100,
    duty = 0.5,
    masterGain = 0.3,
  } = opts

  const length = Math.max(1, Math.ceil((durationSeconds + 0.2) * sampleRate))
  const out = new Float32Array(length)

  const attack = Math.max(1, Math.floor(0.005 * sampleRate)) // 5 ms
  const release = Math.max(1, Math.floor(0.03 * sampleRate)) // 30 ms
  const minLen = Math.floor(0.05 * sampleRate)

  // Let the "rendering..." UI paint before the (fast, blocking) synthesis loop.
  await new Promise((r) => setTimeout(r, 0))

  for (const note of notes) {
    const start = Math.floor(note.startTimeSeconds * sampleRate)
    if (start >= length) continue

    const len = Math.max(minLen, Math.floor(note.durationSeconds * sampleRate))
    const end = Math.min(length, start + len)
    const n = end - start
    const phaseInc = midiToFreq(note.pitchMidi) / sampleRate
    const amp = Math.min(1, Math.max(0.15, note.amplitude)) * masterGain

    let phase = 0
    for (let i = 0; i < n; i++) {
      // Fast attack, quick release; min() handles notes shorter than the ramps.
      let env = 1
      if (i < attack) env = i / attack
      const rel = n - i
      if (rel < release) env = Math.min(env, rel / release)

      out[start + i] += waveSample(waveform, phase, duty) * amp * env
      phase += phaseInc
      if (phase >= 1) phase -= 1
    }
  }

  // Hard-clip summed overlaps — also authentically lo-fi.
  for (let i = 0; i < length; i++) {
    if (out[i] > 1) out[i] = 1
    else if (out[i] < -1) out[i] = -1
  }

  const buffer = new AudioBuffer({ length, sampleRate, numberOfChannels: 1 })
  buffer.copyToChannel(out, 0)
  return buffer
}
