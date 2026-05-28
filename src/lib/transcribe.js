// Wraps Spotify's basic-pitch model: AudioBuffer -> note events.
// The model expects mono audio at 22050 Hz, so we resample first.

import {
  BasicPitch,
  addPitchBendsToNoteEvents,
  noteFramesToTime,
  outputToNotesPoly,
} from '@spotify/basic-pitch'

const MODEL_URL = '/model/model.json'
const TARGET_RATE = 22050

let _basicPitch = null

function getModel() {
  if (!_basicPitch) _basicPitch = new BasicPitch(MODEL_URL)
  return _basicPitch
}

async function resampleToMono22050(audioBuffer) {
  const offline = new OfflineAudioContext(
    1,
    Math.ceil(audioBuffer.duration * TARGET_RATE),
    TARGET_RATE
  )
  const src = offline.createBufferSource()
  src.buffer = audioBuffer
  src.connect(offline.destination)
  src.start(0)
  return await offline.startRendering()
}

/**
 * Transcribe an AudioBuffer into note events ready for chiptune synthesis.
 *
 * @param {AudioBuffer} audioBuffer
 * @param {(percent:number)=>void} [onProgress] - 0..1 during model inference
 * @param {object} [opts]
 * @param {number} [opts.onsetThreshold=0.25] - higher = fewer note onsets
 * @param {number} [opts.frameThreshold=0.25] - higher = fewer sustained notes
 * @param {number} [opts.minNoteLength=5] - min note length in frames
 * @returns {Promise<Array<{startTimeSeconds:number,durationSeconds:number,pitchMidi:number,amplitude:number}>>}
 */
export async function transcribe(audioBuffer, onProgress, opts = {}) {
  const {
    onsetThreshold = 0.25,
    frameThreshold = 0.25,
    minNoteLength = 5,
  } = opts

  const mono = await resampleToMono22050(audioBuffer)
  const basicPitch = getModel()

  const frames = []
  const onsets = []
  const contours = []

  await basicPitch.evaluateModel(
    mono,
    (f, o, c) => {
      frames.push(...f)
      onsets.push(...o)
      contours.push(...c)
    },
    (p) => onProgress?.(p)
  )

  return noteFramesToTime(
    addPitchBendsToNoteEvents(
      contours,
      outputToNotesPoly(frames, onsets, onsetThreshold, frameThreshold, minNoteLength)
    )
  )
}
