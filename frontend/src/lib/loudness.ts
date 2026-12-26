/** Measurements for judging a mix without hearing it. */
export interface Loudness {
  /** Integrated loudness, BS.1770 with gating. −70 means silence. */
  lufs: number
  peakDb: number
  /** Peak minus RMS: how punchy (high) or squashed (low) it is. */
  crestDb: number
  /** Share of the energy in percent, below 150 Hz, up to 2.5 kHz, and above. */
  low: number
  mid: number
  high: number
}

type Biquad = [b0: number, b1: number, b2: number, a1: number, a2: number]

function highPass(fs: number, f: number, q: number): Biquad {
  const w = (2 * Math.PI * f) / fs
  const alpha = Math.sin(w) / (2 * q)
  const c = Math.cos(w)
  const a0 = 1 + alpha
  return [(1 + c) / 2 / a0, -(1 + c) / a0, (1 + c) / 2 / a0, (-2 * c) / a0, (1 - alpha) / a0]
}
function lowPass(fs: number, f: number): Biquad {
  const w = (2 * Math.PI * f) / fs
  const alpha = Math.sin(w) / Math.SQRT2
  const c = Math.cos(w)
  const a0 = 1 + alpha
  return [(1 - c) / 2 / a0, (1 - c) / a0, (1 - c) / 2 / a0, (-2 * c) / a0, (1 - alpha) / a0]
}
function highShelf(fs: number, f: number, gainDb: number, q: number): Biquad {
  const A = Math.pow(10, gainDb / 40)
  const w = (2 * Math.PI * f) / fs
  const c = Math.cos(w)
  const k = (2 * Math.sqrt(A) * Math.sin(w)) / (2 * q)
  const a0 = A + 1 - (A - 1) * c + k
  return [
    (A * (A + 1 + (A - 1) * c + k)) / a0, (-2 * A * (A - 1 + (A + 1) * c)) / a0, (A * (A + 1 + (A - 1) * c - k)) / a0,
    (2 * (A - 1 - (A + 1) * c)) / a0, (A + 1 - (A - 1) * c - k) / a0,
  ]
}
function run(x: Float32Array, [b0, b1, b2, a1, a2]: Biquad): Float32Array {
  const out = new Float32Array(x.length)
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  for (let i = 0; i < x.length; i++) {
    const y = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
    x2 = x1
    x1 = x[i]
    y2 = y1
    y1 = y
    out[i] = y
  }
  return out
}
const energy = (x: Float32Array): number => x.reduce((sum, v) => sum + v * v, 0)
const db = (power: number): number => (power > 1e-12 ? 10 * Math.log10(power) : -120)

/** Filtered the way ears weigh loudness (BS.1770). */
export const kWeighted = (x: Float32Array, fs: number): Float32Array => run(run(x, highShelf(fs, 1681.97, 4, 0.7072)), highPass(fs, 38.1355, 0.5003))

export function measure(channels: Float32Array[], fs: number): Loudness {
  const block = Math.round(fs * 0.4)
  const hop = Math.round(fs * 0.1)
  const n = channels[0].length
  const blocks = new Float64Array(Math.max(1, Math.floor((n - block) / hop) + 1))
  let peak = 0
  let total = 0
  let low = 0
  let high = 0
  for (const x of channels) {
    for (const v of x) peak = Math.max(peak, Math.abs(v))
    total += energy(x)
    low += energy(run(x, lowPass(fs, 150)))
    high += energy(run(x, highPass(fs, 2500, Math.SQRT1_2)))
    const weighted = kWeighted(x, fs)
    for (let b = 0; b < blocks.length; b++) {
      blocks[b] += energy(weighted.subarray(b * hop, b * hop + block)) / block
    }
  }
  const mean = (powers: Float64Array) => (powers.length ? powers.reduce((a, v) => a + v, 0) / powers.length : 0)
  const loud = (power: number) => -0.691 + db(power)
  const audible = blocks.filter((p) => loud(p) > -70)
  const gate = loud(mean(audible)) - 10
  const peakDb = peak > 1e-6 ? 20 * Math.log10(peak) : -120
  const share = (e: number) => (total > 0 ? Math.round(Math.min(1, e / total) * 100) : 0)
  return {
    lufs: Math.max(-70, loud(mean(audible.filter((p) => loud(p) > gate)))),
    peakDb,
    crestDb: peakDb - db(total / (n * channels.length)),
    low: share(low),
    mid: Math.max(0, 100 - share(low) - share(high)),
    high: share(high),
  }
}
