export interface Peaks {
  min: Float32Array
  max: Float32Array
  /** Largest absolute excursion in the analysed range — used to normalize the drawing. */
  peak: number
}

interface CompositeClip {
  bufferId: string
  timelineStart: number
  bufferOffset: number
  duration: number
  muted: boolean
  stretch?: number
}

/**
 * Below this peak we treat the material as silence and stop normalizing, so room tone and
 * dither noise aren't blown up into a solid wall of "audio" that isn't there.
 */
const SILENCE_FLOOR = 0.02
/** Never magnify more than this, so a near-silent clip stays visibly quiet. */
const MAX_GAIN = 12

/**
 * Display gain for a waveform with the given peak. Separated stems are far quieter than a
 * full mix (a vocal stem often peaks near 0.05), so drawing raw amplitude renders them as a
 * flat line. Normalizing per clip is what makes the audio actually readable.
 */
export function normalizationScale(peak: number): number {
  if (peak <= SILENCE_FLOOR) return 1
  return Math.min(MAX_GAIN, 1 / peak)
}

/**
 * Build a single "whole song" silhouette over [0, duration] by compositing every clip's peaks
 * into shared column arrays (taking the widest excursion per column). Used for the crop
 * overview, where the song is shown as one waveform rather than broken into stems.
 */
export function computeCompositePeaks(
  clips: CompositeClip[],
  duration: number,
  numColumns: number,
  getBuffer: (bufferId: string) => AudioBuffer | undefined,
): Peaks {
  const min = new Float32Array(numColumns)
  const max = new Float32Array(numColumns)
  if (numColumns <= 0 || duration <= 0) return { min, max, peak: 0 }
  const colsPerSec = numColumns / duration
  let peak = 0

  for (const clip of clips) {
    if (clip.muted) continue
    const buffer = getBuffer(clip.bufferId)
    if (!buffer) continue
    const startCol = Math.max(0, Math.floor(clip.timelineStart * colsPerSec))
    const endCol = Math.min(numColumns, Math.ceil((clip.timelineStart + clip.duration) * colsPerSec))
    const span = endCol - startCol
    if (span <= 0) continue
    const clipPeaks = computePeaks(buffer, clip.bufferOffset / (clip.stretch ?? 1), clip.duration / (clip.stretch ?? 1), span)
    for (let i = 0; i < span; i++) {
      const col = startCol + i
      if (clipPeaks.min[i] < min[col]) min[col] = clipPeaks.min[i]
      if (clipPeaks.max[i] > max[col]) max[col] = clipPeaks.max[i]
    }
    if (clipPeaks.peak > peak) peak = clipPeaks.peak
  }
  return { min, max, peak }
}

const BLOCK = 128
interface Overview {
  min: Float32Array
  max: Float32Array
}
const overviews = new WeakMap<AudioBuffer, Overview>()

/**
 * Min/max of every 128-sample block, computed once per buffer. Drawing reads this instead of the
 * samples, so scrolling and zooming a whole song costs nothing noticeable.
 */
function overviewOf(buffer: AudioBuffer): Overview {
  let overview = overviews.get(buffer)
  if (overview) return overview
  const blocks = Math.ceil(buffer.length / BLOCK)
  overview = { min: new Float32Array(blocks), max: new Float32Array(blocks) }
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, ch) => buffer.getChannelData(ch))
  for (let b = 0; b < blocks; b++) {
    const range = scan(channels, b * BLOCK, Math.min(buffer.length, (b + 1) * BLOCK))
    overview.min[b] = range[0]
    overview.max[b] = range[1]
  }
  overviews.set(buffer, overview)
  return overview
}

function scan(channels: Float32Array[], from: number, to: number): [number, number] {
  let lo = 0
  let hi = 0
  for (let i = from; i < to; i++) {
    let sum = 0
    for (let ch = 0; ch < channels.length; ch++) sum += channels[ch][i]
    const v = sum / channels.length
    if (v < lo) lo = v
    if (v > hi) hi = v
  }
  return [lo, hi]
}

/**
 * Per-column min/max peaks for a slice of an AudioBuffer, mixing all channels to mono. Used to
 * draw a waveform on a canvas at a given pixel width.
 */
export function computePeaks(buffer: AudioBuffer, startSec: number, durationSec: number, numColumns: number): Peaks {
  const min = new Float32Array(Math.max(0, numColumns))
  const max = new Float32Array(Math.max(0, numColumns))
  let peak = 0
  const first = startSec * buffer.sampleRate
  const perColumn = (durationSec * buffer.sampleRate) / numColumns
  const coarse = perColumn >= BLOCK * 2
  const overview = coarse ? overviewOf(buffer) : null
  const channels = coarse ? [] : Array.from({ length: buffer.numberOfChannels }, (_, ch) => buffer.getChannelData(ch))

  for (let col = 0; col < numColumns; col++) {
    const from = Math.max(0, Math.floor(first + col * perColumn))
    const to = Math.min(buffer.length, Math.max(from + 1, Math.floor(first + (col + 1) * perColumn)))
    let lo = 0
    let hi = 0
    if (overview) {
      for (let b = Math.floor(from / BLOCK); b < Math.ceil(to / BLOCK); b++) {
        if (overview.min[b] < lo) lo = overview.min[b]
        if (overview.max[b] > hi) hi = overview.max[b]
      }
    } else [lo, hi] = scan(channels, from, to)
    min[col] = lo
    max[col] = hi
    peak = Math.max(peak, -lo, hi)
  }
  return { min, max, peak }
}
