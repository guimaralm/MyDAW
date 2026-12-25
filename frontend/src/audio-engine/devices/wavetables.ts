import { fft } from '../../lib/fft'

/**
 * The wavetables, computed rather than recorded. Each is a row of single cycles to morph through,
 * kept in several versions with fewer and fewer harmonics so high notes don't alias.
 */
export const TABLES: { name: string; draw: Draw }[] = []
export interface Table {
  data: Float32Array
  frames: number
  mips: number
  harmonics: number
}
/** One cycle at `x` (0..1) for the morph position `t` (0..1), or the harmonics: amplitude of each, from 1. */
type Draw = { wave: (x: number, t: number) => number } | { harmonics: (n: number, t: number) => number }

const TAU = Math.PI * 2
const SIZE = 2048
const FRAMES = 17
const HARMONICS = 1024
const MIPS = 11
const mix = (a: number, b: number, t: number) => a + (b - a) * t
/** Which pair of stops `t` lies between, and how far along. */
const along = (stops: number, t: number): [number, number] => {
  const at = Math.min(stops - 1.000001, t * (stops - 1))
  return [Math.floor(at), at - Math.floor(at)]
}
const odd = (n: number) => n % 2 === 1
const BASIC = [
  (n: number) => (n === 1 ? 1 : 0),
  (n: number) => (odd(n) ? ((n % 4 === 1 ? 1 : -1) * 0.81) / (n * n) : 0),
  (n: number) => (2 / Math.PI / n) * 1,
  (n: number) => (odd(n) ? 4 / Math.PI / n : 0) * 0.8,
]
const VOWELS = [[730, 1090, 2440], [530, 1840, 2480], [390, 1990, 2550], [570, 840, 2410], [300, 870, 2240]]

TABLES.push(
  { name: 'Classic', draw: { harmonics: (n, t) => { const [i, f] = along(4, t); return mix(BASIC[i](n), BASIC[i + 1](n), f) } } },
  { name: 'Pulse', draw: { harmonics: (n, t) => (2 / Math.PI / n) * Math.sin(Math.PI * n * mix(0.5, 0.03, t)) } },
  { name: 'Voice', draw: { harmonics: (n, t) => {
    const [i, f] = along(5, t)
    return [0, 1, 2].reduce((sum, k) => {
      const at = mix(VOWELS[i][k], VOWELS[i + 1][k], f) / 110
      return sum + Math.exp(-(((n - at) / (1.2 + k * 0.6)) ** 2)) * [1, 0.6, 0.35][k]
    }, 0.25 / n)
  } } },
  { name: 'Metal', draw: { harmonics: (n, t) => {
    const partials = [1, 3, 7, 11, 17, 23, 31, 41, 53, 67, 83, 97]
    const i = partials.indexOf(n)
    return i < 0 ? 0 : Math.exp(-(((i / 11 - t * 0.9) * 2.6) ** 2)) * (n === 1 ? 1 : 0.8)
  } } },
  { name: 'FM', draw: { wave: (x, t) => Math.sin(TAU * x + t * 7 * Math.sin(TAU * 2 * x)) } },
  { name: 'FM Harsh', draw: { wave: (x, t) => Math.sin(TAU * x + (0.3 + t * 9) * Math.sin(TAU * 7 * x + t * 3 * Math.sin(TAU * 3 * x))) } },
  { name: 'Growl', draw: { harmonics: (n, t) => (1 / Math.pow(n, 0.75)) * (0.5 + 0.5 * Math.cos(n * mix(0.15, 1.35, t))) ** 2 * (n % 3 === 0 ? 1.4 : 1) } },
  { name: 'Sync', draw: { wave: (x, t) => { const p = (x * mix(1, 6, t)) % 1; return (1 - 2 * p) * Math.min(1, (1 - x) * 24) } } },
  { name: 'Fold', draw: { wave: (x, t) => Math.sin(mix(1.2, 11, t) * Math.sin(TAU * x) + t * 0.6) } },
  { name: 'Organ', draw: { harmonics: (n, t) => { const bars = [1, 0.7 + 0.3 * t, 0.5, t, 0, 0.6 * t, 0, 0.9 * t * t]; return bars[n - 1] ?? (n === 12 || n === 16 ? 0.5 * t * t : 0) } } },
  { name: 'Glass', draw: { harmonics: (n, t) => (n === 1 ? 1 - t * 0.5 : [4, 9, 13, 21, 28, 38].includes(n) ? Math.exp(-n / mix(4, 40, t)) : 0) } },
  { name: 'Reese', draw: { harmonics: (n, t) => (1 / n) * (1 + 0.9 * Math.sin(n * n * 0.021 + t * TAU)) * (0.6 + 0.4 * Math.cos(n * t * 2)) } },
)

const built = new Map<number, Table>()

/** A few milliseconds of work the first time a table is used. */
export function table(index: number): Table {
  const ready = built.get(index)
  if (ready) return ready
  const { draw } = TABLES[index]
  const data = new Float32Array(SIZE * FRAMES * MIPS)
  for (let frame = 0; frame < FRAMES; frame++) {
    const t = frame / (FRAMES - 1)
    const re = new Float64Array(HARMONICS + 1)
    const im = new Float64Array(HARMONICS + 1)
    if ('wave' in draw) {
      const a = Float64Array.from({ length: SIZE * 4 }, (_, i) => draw.wave(i / (SIZE * 4), t))
      const b = new Float64Array(SIZE * 4)
      fft(a, b)
      for (let n = 1; n <= HARMONICS; n++) [re[n], im[n]] = [a[n], b[n]]
    } else for (let n = 1; n <= HARMONICS; n++) im[n] = -draw.harmonics(n, t)
    let scale = 0
    for (let mip = 0; mip < MIPS; mip++) {
      const top = Math.min(HARMONICS - 1, HARMONICS >> mip)
      const a = new Float64Array(SIZE)
      const b = new Float64Array(SIZE)
      for (let n = 1; n <= top; n++) {
        // Ease the last harmonics out instead of cutting them, which would ring.
        const ease = n > top * 0.75 && top > 8 ? Math.cos((((n - top * 0.75) / (top * 0.25)) * Math.PI) / 2) : 1
        a[n] = a[SIZE - n] = re[n] * ease
        b[n] = -im[n] * ease
        b[SIZE - n] = im[n] * ease
      }
      fft(a, b)
      if (mip === 0) {
        let peak = 0
        let sum = 0
        for (const v of a) {
          peak = Math.max(peak, Math.abs(v))
          sum += v * v
        }
        // Even loudness along the table, as far as the peaks allow.
        scale = Math.min(0.5 / Math.sqrt(sum / SIZE || 1), 1.6 / (peak || 1))
      }
      const at = (frame * MIPS + mip) * SIZE
      for (let i = 0; i < SIZE; i++) data[at + i] = a[i] * scale
    }
  }
  const made = { data, frames: FRAMES, mips: MIPS, harmonics: HARMONICS }
  built.set(index, made)
  return made
}
