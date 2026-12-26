import type { Device } from '../../types/project'
import { bufferCache } from '../bufferCache'

/** Spaces for the convolution reverb, modelled reflection by reflection. Any recording can take their place. */
interface Space {
  name: string
  seconds: number
  build: (c: Canvas) => void
}
interface Canvas {
  left: Float32Array
  right: Float32Array
  rate: number
  noise: () => number
}

export function seeded(seed: number): () => number {
  let s = seed | 0
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return (s | 0) / 2147483648
  }
}

/** A noise tail in bands, each fading at its own speed: what makes a room sound like its materials. */
function tail(c: Canvas, bands: [hz: number, seconds: number, level: number][], from = 0.02, build = 0.01): void {
  for (const x of [c.left, c.right]) {
    let last = 0
    for (const [hz, seconds, level] of bands) {
      let low = 0
      let lower = 0
      const a = 1 - Math.exp((-2 * Math.PI * hz) / c.rate)
      const b = 1 - Math.exp((-2 * Math.PI * last) / c.rate)
      for (let i = Math.floor(from * c.rate); i < x.length; i++) {
        const t = i / c.rate - from
        low += a * (c.noise() - low)
        lower += b * (low - lower)
        x[i] += (low - (last ? lower : 0)) * level * Math.exp((-6.9 * t) / seconds) * Math.min(1, t / build)
      }
      last = hz
    }
  }
}
/** Separate echoes off the walls. */
function walls(c: Canvas, count: number, first: number, spread: number, level: number): void {
  for (let i = 0; i < count; i++) {
    const t = first + spread * ((i + 0.5 * Math.abs(c.noise())) / count) ** 1.4
    const gain = level * Math.exp(-2.2 * (i / count)) * (i % 2 ? -1 : 1)
    const pan = c.noise() * 0.8
    const at = Math.floor(t * c.rate)
    for (let k = 0; k < 24; k++) {
      const v = gain * Math.exp(-k / 5) * (k === 0 ? 1 : 0.35 * c.noise())
      if (at + k < c.left.length) {
        c.left[at + k] += v * (1 - pan)
        c.right[at + k] += v * (1 + pan)
      }
    }
  }
}
/** Ringing at set frequencies, as metal does. */
function modes(c: Canvas, list: number[], seconds: number, level: number): void {
  for (const hz of list) {
    const phase = c.noise() * Math.PI
    const wide = c.noise() * 0.7
    const own = seconds * (0.5 + 0.5 * Math.sqrt(300 / Math.max(300, hz)))
    for (let i = 0; i < c.left.length; i++) {
      const t = i / c.rate
      const v = Math.sin(2 * Math.PI * hz * t + phase) * Math.exp((-6.9 * t) / own) * level * Math.min(1, t / 0.002)
      c.left[i] += v * (1 - wide)
      c.right[i] += v * (1 + wide)
    }
  }
}

export const SPACES: Space[] = [
  { name: 'Studio Room', seconds: 0.7, build: (c) => { walls(c, 18, 0.004, 0.05, 0.8); tail(c, [[400, 0.45, 0.5], [3000, 0.5, 0.6], [12000, 0.3, 0.35]], 0.012) } },
  { name: 'Concert Hall', seconds: 3.4, build: (c) => { walls(c, 26, 0.018, 0.12, 0.5); tail(c, [[250, 3.2, 0.6], [2000, 2.8, 0.6], [6000, 1.7, 0.4], [14000, 0.8, 0.25]], 0.04, 0.06) } },
  { name: 'Cathedral', seconds: 7, build: (c) => { walls(c, 20, 0.03, 0.25, 0.3); tail(c, [[300, 7, 0.7], [1800, 6, 0.6], [5000, 3, 0.35], [12000, 1.2, 0.15]], 0.06, 0.18) } },
  { name: 'Plate', seconds: 2.4, build: (c) => tail(c, [[300, 1.6, 0.25], [2500, 2.4, 0.6], [9000, 2, 0.6], [16000, 1.3, 0.4]], 0.001, 0.003) },
  { name: 'Warehouse', seconds: 4.2, build: (c) => { walls(c, 30, 0.02, 0.32, 0.8); tail(c, [[180, 4.2, 1], [1200, 3.3, 0.6], [5000, 1.6, 0.35], [11000, 0.7, 0.2]], 0.05, 0.1); modes(c, [48, 63, 91, 127], 2.2, 0.03) } },
  { name: 'Tunnel', seconds: 5, build: (c) => { for (let n = 1; n < 14; n++) walls(c, 3, n * 0.093, 0.012, 0.9 * 0.72 ** n); tail(c, [[250, 5, 0.7], [1500, 4, 0.7], [4500, 1.6, 0.3]], 0.05, 0.2) } },
  { name: 'Oil Tank', seconds: 5, build: (c) => { modes(c, [71, 113, 164, 238, 307, 421, 566, 749, 1003, 1398, 1911, 2650], 4.6, 0.12); tail(c, [[600, 4, 0.4], [3500, 2.2, 0.35]], 0.01, 0.04) } },
  { name: 'Spring', seconds: 2.6, build: (c) => {
    // Highs travel faster along a spring, so every echo is a falling chirp.
    for (let n = 0; n < 9; n++) {
      const start = 0.03 + n * 0.071
      for (let i = Math.floor(start * c.rate); i < c.left.length; i++) {
        const t = i / c.rate - start
        if (t > 0.13) break
        const v = Math.sin(2 * Math.PI * (4200 * t - 14500 * t * t)) * Math.exp(-t * 16) * 0.55 * 0.66 ** n * (n % 2 ? -1 : 1)
        c.left[i] += v * (n % 2 ? 0.7 : 1)
        c.right[i] += v * (n % 2 ? 1 : 0.7)
      }
    }
    tail(c, [[500, 1.4, 0.15], [3500, 2, 0.25]], 0.03, 0.05)
  } },
  { name: 'Gated', seconds: 0.36, build: (c) => { walls(c, 30, 0.004, 0.08, 0.6); tail(c, [[400, 9, 0.6], [4000, 9, 0.7], [13000, 9, 0.5]], 0.005) } },
  { name: 'Reverse', seconds: 1.6, build: (c) => {
    tail(c, [[400, 1.5, 0.6], [4000, 1.5, 0.7], [12000, 1.1, 0.4]], 0, 0.02)
    c.left.reverse()
    c.right.reverse()
  } },
  { name: 'Resonant Pipe', seconds: 2.2, build: (c) => { for (let n = 1; n < 60; n++) walls(c, 1, n * 0.0091, 0, 0.9 * 0.93 ** n); tail(c, [[900, 1.6, 0.3], [4000, 0.9, 0.2]], 0.01) } },
  { name: 'Frozen Air', seconds: 9, build: (c) => { tail(c, [[700, 9, 0.35], [3000, 9, 0.6], [9000, 7, 0.5], [16000, 5, 0.3]], 0, 1.4); modes(c, [220, 277.2, 329.6, 440, 554.4, 659.3], 9, 0.012) } },
]

/** Same loudness whatever the space, so switching compares character. */
function level(buffer: AudioBuffer): AudioBuffer {
  let energy = 0
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) for (const v of buffer.getChannelData(ch)) energy += v * v
  const scale = 1 / Math.sqrt(energy / buffer.numberOfChannels || 1)
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const x = buffer.getChannelData(ch)
    for (let i = 0; i < x.length; i++) x[i] *= scale
  }
  return buffer
}

const made = new Map<string, AudioBuffer>()
function remember(key: string, make: () => AudioBuffer): AudioBuffer {
  const known = made.get(key)
  if (known) return known
  if (made.size > 24) made.delete(made.keys().next().value!)
  const buffer = make()
  made.set(key, buffer)
  return buffer
}

/** The space a convolution reverb is set to: `size` stretches it, `length` fades it out early, `reverse` turns it around. */
export function impulseFor(ctx: BaseAudioContext, device: Device, o: { space: number; size: number; length: number; reverse: boolean }): AudioBuffer | null {
  const own = device.bufferId ? bufferCache.get(device.bufferId) : undefined
  if (device.bufferId && !own) return null
  return remember(`${device.bufferId ?? o.space}|${o.size}|${o.length}|${o.reverse}|${ctx.sampleRate}`, () => {
    let source = own
    if (!source) {
      const space = SPACES[o.space]
      const n = Math.ceil(space.seconds * ctx.sampleRate)
      const buffer = ctx.createBuffer(2, n, ctx.sampleRate)
      space.build({ left: buffer.getChannelData(0), right: buffer.getChannelData(1), rate: ctx.sampleRate, noise: seeded(9001 + o.space) })
      source = buffer
    }
    const seconds = Math.min(14, source.duration * o.size)
    const out = ctx.createBuffer(2, Math.max(16, Math.ceil(seconds * o.length * ctx.sampleRate)), ctx.sampleRate)
    for (let ch = 0; ch < 2; ch++) {
      const from = source.getChannelData(Math.min(ch, source.numberOfChannels - 1))
      const to = out.getChannelData(ch)
      const step = source.sampleRate / ctx.sampleRate / o.size
      const fade = to.length * (o.length < 1 ? 0.25 : 0.02)
      for (let i = 0; i < to.length; i++) {
        const at = i * step
        const k = Math.floor(at)
        const v = (from[k] ?? 0) + ((from[k + 1] ?? 0) - (from[k] ?? 0)) * (at - k)
        to[i] = v * Math.min(1, (to.length - i) / fade)
      }
      if (o.reverse) to.reverse()
    }
    return level(out)
  })
}

/** The dark, dense tail behind a rumble kick. */
export const cleanImpulse = (ctx: BaseAudioContext, seconds: number): AudioBuffer =>
  remember(`rumble|${seconds}|${ctx.sampleRate}`, () => {
    const buffer = ctx.createBuffer(2, Math.ceil(seconds * ctx.sampleRate), ctx.sampleRate)
    tail({ left: buffer.getChannelData(0), right: buffer.getChannelData(1), rate: ctx.sampleRate, noise: seeded(77) }, [[90, seconds, 1], [400, seconds * 0.7, 0.35]], 0.01, 0.05)
    // Bass belongs in the middle.
    buffer.copyToChannel(buffer.getChannelData(0), 1)
    return level(buffer)
  })
