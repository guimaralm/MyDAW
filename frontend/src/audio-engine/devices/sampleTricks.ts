/** Versions of a sample worked out once and kept as long as the sample is. */
const kept = new WeakMap<AudioBuffer, Map<string, unknown>>()
function remember<T>(buffer: AudioBuffer, key: string, make: () => T): T {
  const own = kept.get(buffer) ?? new Map<string, unknown>()
  kept.set(buffer, own)
  if (!own.has(key)) own.set(key, make())
  return own.get(key) as T
}
type Maker = Pick<BaseAudioContext, 'createBuffer'>

export const reversed = (ctx: Maker, buffer: AudioBuffer): AudioBuffer =>
  remember(buffer, 'reversed', () => {
    const out = ctx.createBuffer(buffer.numberOfChannels, buffer.length, buffer.sampleRate)
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) out.getChannelData(ch).set(buffer.getChannelData(ch).slice().reverse())
    return out
  })

/** A loop whose end melts into its start. It gets shorter by what is folded in. */
export const loopFaded = (ctx: Maker, buffer: AudioBuffer, start: number, end: number, amount: number): { buffer: AudioBuffer; end: number } =>
  remember(buffer, `loop|${start}|${end}|${amount}`, () => {
    const rate = buffer.sampleRate
    const a = Math.floor(start * rate)
    const b = Math.floor(end * rate)
    const n = Math.floor((b - a) * 0.5 * amount)
    const out = ctx.createBuffer(buffer.numberOfChannels, buffer.length, rate)
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const from = buffer.getChannelData(ch)
      const to = out.getChannelData(ch)
      to.set(from)
      // The end of the loop, from b-n, fades out over its beginning.
      for (let i = 0; i < n; i++) {
        const t = ((i / n) * Math.PI) / 2
        to[b - n - n + i] = from[b - n - n + i] * Math.cos(t) + (from[a - n + i] ?? 0) * Math.sin(t)
      }
    }
    return { buffer: out, end: (b - n) / rate }
  })

/** Where the hits are, in seconds, strongest first in time order; at most `most`. */
export const hitsIn = (buffer: AudioBuffer, most: number): number[] =>
  remember(buffer, `hits|${most}`, () => {
    const hop = Math.round(buffer.sampleRate * 0.005)
    const x = buffer.getChannelData(0)
    const levels = Array.from({ length: Math.floor(x.length / hop) }, (_, b) => {
      let e = 0
      // Differences between neighbours favour the snap of a hit over the boom of the last one.
      for (let i = Math.max(1, b * hop); i < (b + 1) * hop; i++) e += (x[i] - x[i - 1]) ** 2
      return Math.log10(e / hop + 1e-9)
    })
    const rises = levels.map((v, b) => v - Math.max(...levels.slice(Math.max(0, b - 5), b), -9))
    const found: { b: number; rise: number }[] = []
    rises.forEach((rise, b) => {
      if (rise < 0.5 || rise < Math.max(...rises.slice(Math.max(0, b - 8), b + 9))) return
      found.push({ b, rise })
    })
    return found.sort((p, q) => q.rise - p.rise).slice(0, most).map((f) => (f.b * hop) / buffer.sampleRate).sort((p, q) => p - q)
  })

/** Start and end of slice `index`, in seconds, or null past the last one. */
export function sliceAt(buffer: AudioBuffer, start: number, end: number, count: number, byHits: boolean, index: number): [number, number] | null {
  const inside = byHits ? hitsIn(buffer, 64).filter((t) => t > start + 0.03 && t < end - 0.01).slice(0, count - 1) : []
  const cuts = byHits ? [start, ...inside, end] : Array.from({ length: count + 1 }, (_, i) => start + ((end - start) * i) / count)
  return index >= 0 && index < cuts.length - 1 ? [cuts[index], cuts[index + 1]] : null
}
