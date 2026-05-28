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

// Keep at most `maxVoices` notes sounding at any instant. `focus` decides which
// notes win when there are too many: the melody usually rides on top (highest
// pitch), so that's the default — picking by loudness tends to grab the bass.
function capPolyphony(notes, maxVoices, durationSeconds, focus = 'melody') {
  if (!maxVoices || maxVoices >= 16) return notes

  const RES = 100 // time buckets per second (10 ms)
  const buckets = new Uint16Array(Math.ceil(durationSeconds * RES) + 2)

  // Higher score = higher priority to survive the cap.
  const score = (n) =>
    focus === 'loudest' ? n.amplitude :
    focus === 'bass'    ? -n.pitchMidi :
    /* melody */          n.pitchMidi + n.amplitude // pitch dominates; loudness breaks ties

  const ranked = [...notes].sort((a, b) => score(b) - score(a))
  const kept = []

  for (const n of ranked) {
    const s = Math.max(0, Math.floor(n.startTimeSeconds * RES))
    const e = Math.min(buckets.length, Math.ceil((n.startTimeSeconds + n.durationSeconds) * RES))

    let fits = true
    for (let i = s; i < e; i++) {
      if (buckets[i] >= maxVoices) { fits = false; break }
    }
    if (!fits) continue

    for (let i = s; i < e; i++) buckets[i]++
    kept.push(n)
  }

  // Restore chronological order for synthesis.
  kept.sort((a, b) => a.startTimeSeconds - b.startTimeSeconds)
  return kept
}

// PolyBLEP: a small correction applied at a waveform's discontinuities to
// band-limit it, removing most aliasing. `t` is phase [0,1), `dt` is the
// per-sample phase increment (frequency / sampleRate).
function polyBlep(t, dt) {
  if (t < dt) {
    t /= dt
    return t + t - t * t - 1
  }
  if (t > 1 - dt) {
    t = (t - 1) / dt
    return t * t + t + t + 1
  }
  return 0
}

// One band-limited sample of a waveform for a phase in [0, 1).
function waveSample(type, phase, dt, duty) {
  switch (type) {
    case 'sawtooth': {
      let v = 2 * phase - 1
      v -= polyBlep(phase, dt)
      return v
    }
    case 'pulse': {
      let v = phase < duty ? 1 : -1
      v += polyBlep(phase, dt)
      v -= polyBlep((phase - duty + 1) % 1, dt)
      return v
    }
    case 'triangle':
      // Triangle has no jump discontinuity, so it barely aliases — leave naive.
      return phase < 0.5 ? 4 * phase - 1 : 3 - 4 * phase
    case 'square':
    default: {
      let v = phase < 0.5 ? 1 : -1
      v += polyBlep(phase, dt)
      v -= polyBlep((phase + 0.5) % 1, dt)
      return v
    }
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
    maxVoices = 4,
    focus = 'melody',
  } = opts

  const playNotes = capPolyphony(notes, maxVoices, durationSeconds, focus)

  const length = Math.max(1, Math.ceil((durationSeconds + 0.2) * sampleRate))
  const out = new Float32Array(length)

  const attack = Math.max(1, Math.floor(0.005 * sampleRate)) // 5 ms
  const release = Math.max(1, Math.floor(0.03 * sampleRate)) // 30 ms
  const minLen = Math.floor(0.05 * sampleRate)

  // Let the "rendering..." UI paint before the (fast, blocking) synthesis loop.
  await new Promise((r) => setTimeout(r, 0))

  for (const note of playNotes) {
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

      out[start + i] += waveSample(waveform, phase, phaseInc, duty) * amp * env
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
