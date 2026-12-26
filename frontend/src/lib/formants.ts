import { fft } from './fft'

const SIZE = 2048
const HOP = SIZE / 4
/** Below this many samples the cepstrum holds the shape of the mouth; above it, the pitch. */
const LIFTER = 50

/** Move what makes a voice big or small, without moving its pitch. */
export function shiftFormants(x: Float32Array, semitones: number): Float32Array {
  if (!semitones) return x.slice()
  const ratio = Math.pow(2, semitones / 12)
  const window = Float64Array.from({ length: SIZE }, (_, i) => Math.sqrt(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE)))
  const out = new Float32Array(x.length)
  const [re, im, a, b] = Array.from({ length: 4 }, () => new Float64Array(SIZE))
  for (let at = -SIZE + HOP; at < x.length; at += HOP) {
    let energy = 0
    for (let i = 0; i < SIZE; i++) {
      re[i] = (x[at + i] ?? 0) * window[i]
      im[i] = 0
      energy += re[i] * re[i]
    }
    if (energy < 1e-9) continue
    fft(re, im)
    // Smooth log spectrum: the cepstrum with its fast ripples cut off.
    for (let k = 0; k < SIZE; k++) {
      a[k] = Math.log(Math.hypot(re[k], im[k]) + 1e-6)
      b[k] = 0
    }
    fft(a, b)
    for (let q = 0; q < SIZE; q++) {
      const far = Math.min(q, SIZE - q)
      const keep = far >= LIFTER ? 0 : (0.5 + 0.5 * Math.cos((Math.PI * far) / LIFTER)) / SIZE
      a[q] *= keep
      b[q] *= keep
    }
    fft(a, b)
    for (let k = 0; k <= SIZE / 2; k++) {
      const from = Math.min(SIZE / 2, k / ratio)
      const lo = Math.floor(from)
      const envelope = a[lo] + (a[Math.min(SIZE / 2, lo + 1)] - a[lo]) * (from - lo)
      const gain = Math.exp(Math.max(-5, Math.min(3, envelope - a[k])))
      re[k] *= gain
      im[k] *= gain
      if (k && k < SIZE / 2) {
        re[SIZE - k] = re[k]
        im[SIZE - k] = -im[k]
      }
    }
    // The inverse transform is the forward one of the conjugate.
    for (let k = 0; k < SIZE; k++) im[k] = -im[k]
    fft(re, im)
    for (let i = Math.max(0, -at); i < SIZE && at + i < x.length; i++) out[at + i] += (re[i] / SIZE) * window[i] * 0.5
  }
  return out
}
