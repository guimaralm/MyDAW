import { frames } from './fft'
import { kWeighted, measure, type Loudness } from './loudness'

/** A closer look at a piece of audio, for judging sound design and mixes by the numbers. */
export interface Analysis extends Loudness {
  /** Highest peak between the samples too: what a converter or an MP3 will reach. */
  truePeakDb: number
  /** Loudest 3 seconds. */
  shortTermLufs: number
  /** Difference between the loud and the quiet moments, in LU. */
  rangeLu: number
  /** 1 is mono, 0 is wide, below 0 parts cancel out in mono. */
  correlation: number
  /** What is lost when both channels are added together. */
  monoLossDb: number
  /** Level per band in dB, from sub to air. */
  spectrum: Record<string, number>
  /** Clear attacks per second, and how far they rise over what came just before, in dB. */
  hitsPerSecond: number
  attackDb: number
  /** Strongest steady pitch, where there is one. */
  fundamentalHz: number | null
}

const EDGES = [20, 40, 80, 160, 315, 630, 1250, 2500, 5000, 10000, 20000]
export const BANDS = EDGES.slice(0, -1).map((f, i) => {
  const say = (v: number) => (v >= 1000 ? `${v / 1000}k` : `${v}`)
  return `${say(f)}-${say(EDGES[i + 1])}Hz`
})
const toDb = (p: number) => (p > 1e-12 ? 10 * Math.log10(p) : -120)
const SIZE = 4096

/** Average power per band. */
export function bandPowers(x: Float32Array, fs: number): number[] {
  const total = new Float64Array(BANDS.length)
  let count = 0
  for (const p of frames(x, SIZE, SIZE / 2)) {
    count++
    for (let k = 1; k < p.length; k++) {
      const f = (k * fs) / SIZE
      const band = EDGES.findIndex((e, i) => i < BANDS.length && f >= e && f < EDGES[i + 1])
      // 1.5 is the window's noise bandwidth; a sine then counts as its own power.
      if (band >= 0) total[band] += p[k] / 2 / 1.5
    }
  }
  return Array.from(total, (v) => v / Math.max(1, count))
}

// 4x oversampling with a windowed sinc, one short filter per position between the samples.
const TAPS = 12
const PHASES = [0.25, 0.5, 0.75].map((frac) =>
  Array.from({ length: TAPS }, (_, i) => {
    const t = i - TAPS / 2 + 1 - frac
    return (Math.sin(Math.PI * t) / (Math.PI * t)) * (0.5 + 0.5 * Math.cos((Math.PI * t) / (TAPS / 2 + 0.5)))
  }),
)
export function truePeak(channels: Float32Array[]): number {
  let peak = 0
  for (const x of channels) for (const v of x) peak = Math.max(peak, Math.abs(v))
  const near = peak * 0.5
  for (const x of channels) {
    for (let i = 0; i < x.length; i++) {
      if (Math.abs(x[i]) < near) continue
      for (const h of PHASES) {
        let y = 0
        for (let k = 0; k < TAPS; k++) y += h[k] * (x[i + k - TAPS / 2 + 1] ?? 0)
        peak = Math.max(peak, Math.abs(y))
      }
    }
  }
  return toDb(peak * peak)
}

export function fundamental(x: Float32Array, fs: number): number | null {
  // Autocorrelation over the loudest stretch, at a lower rate: pitch lives below 2 kHz.
  const step = Math.max(1, Math.round(fs / 11025))
  const rate = fs / step
  const low = new Float32Array(Math.floor(x.length / step))
  for (let i = 0; i < low.length; i++) for (let k = 0; k < step; k++) low[i] += x[i * step + k] / step
  const n = Math.min(low.length >> 1, 2048)
  if (n < 512) return null
  let at = 0
  let best = 0
  for (let i = 0; i + 2 * n <= low.length; i += n) {
    let e = 0
    for (let k = 0; k < n; k++) e += low[i + k] ** 2
    if (e > best) [best, at] = [e, i]
  }
  if (best / n < 1e-7) return null
  const r = new Float64Array(n)
  for (let lag = 0; lag < n; lag++) {
    let sum = 0
    let a = 0
    let b = 0
    for (let k = 0; k < n; k++) {
      sum += low[at + k] * low[at + k + lag]
      a += low[at + k] ** 2
      b += low[at + k + lag] ** 2
    }
    r[lag] = sum / Math.sqrt(a * b || 1)
  }
  let lag = 1
  while (lag < n - 1 && r[lag] > 0.3) lag++
  let top = lag
  for (let k = Math.max(lag, Math.floor(rate / 2000)); k < n - 1; k++) if (r[k] > r[top]) top = k
  // The first peak nearly as high is the period; later ones are multiples of it.
  for (let k = Math.max(lag, 2); k < top; k++) if (r[k] > r[top] * 0.92 && r[k] >= r[k - 1] && r[k] >= r[k + 1]) { top = k; break }
  if (r[top] < 0.85 || top < 2 || top >= n - 1) return null
  const [a, b, c] = [r[top - 1], r[top], r[top + 1]]
  return rate / (top + (a - c) / (2 * (a - 2 * b + c) || 1))
}

export function analyse(channels: Float32Array[], fs: number): Analysis {
  const [l, r = channels[0]] = channels
  const n = l.length
  let ll = 0, rr = 0, lr = 0
  const mono = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    ll += l[i] * l[i]
    rr += r[i] * r[i]
    lr += l[i] * r[i]
    mono[i] = (l[i] + r[i]) / 2
  }
  // Loudness of 3-second windows, four a second.
  const weighted = channels.map((x) => kWeighted(x, fs))
  const hop = Math.round(fs / 4)
  const steps = Array.from({ length: Math.max(1, Math.floor(n / hop)) }, (_, s) => {
    let e = 0
    for (const x of weighted) for (let i = s * hop; i < Math.min(n, (s + 1) * hop); i++) e += x[i] * x[i]
    return e / hop
  })
  const windows = Array.from({ length: Math.max(1, steps.length - 11) }, (_, s) => {
    const w = steps.slice(s, s + 12)
    return -0.691 + toDb(w.reduce((a, v) => a + v, 0) / w.length)
  })
  const shortTermLufs = Math.max(-70, ...windows)
  const heard = windows.filter((v) => v > shortTermLufs - 20).sort((a, b) => a - b)
  const at = (q: number) => heard[Math.min(heard.length - 1, Math.floor(q * heard.length))] ?? 0

  // Attacks: a 10 ms step well over the 60 ms before it.
  const block = Math.round(fs / 100)
  const inBlocks = (value: (i: number) => number) => Array.from({ length: Math.floor(n / block) }, (_, b) => {
    let e = 0
    for (let i = b * block; i < (b + 1) * block; i++) e += value(i) ** 2
    return toDb(e / block)
  })
  // Differences between samples bring out the click of a kick over the rumble it lands in.
  const [levels, clicks] = [inBlocks((i) => mono[i]), inBlocks((i) => (i ? mono[i] - mono[i - 1] : 0))]
  const riseOf = (x: number[], b: number, top: number) => {
    const before = b ? x.slice(Math.max(0, b - 6), b).reduce((a, v) => a + v, 0) / Math.min(6, b) : -60
    return x[b] > top - 24 ? x[b] - Math.max(before, top - 40) : 0
  }
  const [top, topClick] = [Math.max(-100, ...levels), Math.max(-100, ...clicks)]
  const rises: number[] = []
  for (let b = 0, last = -10; b < levels.length; b++) {
    const rise = Math.max(riseOf(levels, b, top), levels[b] > top - 24 ? riseOf(clicks, b, topClick) : 0)
    if (rise > 6 && b - last > 5) {
      rises.push(rise)
      last = b
    }
  }
  const bands = bandPowers(mono, fs)
  const side = channels.length > 1 ? 10 * Math.log10((ll + rr + 2 * lr + 1e-12) / (2 * (ll + rr) + 1e-12)) : 0
  return {
    ...measure(channels, fs),
    truePeakDb: truePeak(channels),
    shortTermLufs,
    rangeLu: at(0.95) - at(0.1),
    correlation: ll * rr > 0 ? lr / Math.sqrt(ll * rr) : 1,
    monoLossDb: Math.min(0, side),
    spectrum: Object.fromEntries(BANDS.map((b, i) => [b, toDb(bands[i])])),
    hitsPerSecond: rises.length / (n / fs),
    attackDb: rises.length ? rises.reduce((a, v) => a + v, 0) / rises.length : 0,
    fundamentalHz: fundamental(mono, fs),
  }
}

/** Where two tracks fight: bands in which both are strong, and nearly as loud as each other. */
export function masking(tracks: { name: string; bands: number[] }[]): { tracks: [string, string]; band: string; difference_db: number }[] {
  const out: { tracks: [string, string]; band: string; difference_db: number; level: number }[] = []
  const loudest = Math.max(1e-12, ...tracks.flatMap((t) => t.bands))
  for (let i = 0; i < tracks.length; i++) {
    for (let j = i + 1; j < tracks.length; j++) {
      const [a, b] = [tracks[i], tracks[j]]
      BANDS.forEach((band, k) => {
        const low = Math.min(a.bands[k], b.bands[k])
        const difference = Math.abs(toDb(a.bands[k]) - toDb(b.bands[k]))
        const matters = (t: typeof a) => t.bands[k] > Math.max(...t.bands) / 16
        if (low > loudest / 1000 && difference < 6 && matters(a) && matters(b)) out.push({ tracks: [a.name, b.name], band, difference_db: Math.round(difference * 10) / 10, level: low })
      })
    }
  }
  return out.sort((a, b) => b.level - a.level).slice(0, 8).map(({ tracks, band, difference_db }) => ({ tracks, band, difference_db }))
}
