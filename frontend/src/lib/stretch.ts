/**
 * Time-stretch by WSOLA: overlap-add windows of the source, nudging each one to the offset where
 * it lines up best with what was just written, so pitch is untouched and phase cancellation is
 * avoided. Pitch shifting is the same thing followed by a resample.
 */
const FRAME = 2048
const HOP = FRAME / 2
const SEARCH = 512
/** The search runs on every 4th sample; plenty for alignment, 16x cheaper. */
const DECIMATE = 4

export function stretchChannels(channels: Float32Array[], stretch: number, semitones: number): Float32Array<ArrayBuffer>[] {
  const inLen = channels[0].length
  const outLen = Math.max(1, Math.round(inLen * stretch))
  const pitch = Math.pow(2, semitones / 12)
  const stretched = Math.abs(stretch * pitch - 1) < 1e-6 ? channels : wsola(channels, stretch * pitch)
  return stretched.map((c) => resample(c, pitch, outLen))
}

function resample(src: Float32Array, rate: number, outLen: number): Float32Array<ArrayBuffer> {
  const out = new Float32Array(outLen)
  if (rate === 1) {
    out.set(src.subarray(0, outLen))
    return out
  }
  const at = (i: number) => (i < 0 || i >= src.length ? 0 : src[i])
  for (let i = 0; i < outLen; i++) {
    const x = i * rate
    const n = Math.floor(x)
    const f = x - n
    const a = at(n - 1), b = at(n), c = at(n + 1), d = at(n + 2)
    // Catmull-Rom: linear interpolation audibly dulls the top end.
    out[i] = b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))
  }
  return out
}

function wsola(channels: Float32Array[], factor: number): Float32Array[] {
  const inLen = channels[0].length
  const outLen = Math.round(inLen * factor)
  const out = channels.map(() => new Float32Array(outLen + FRAME))
  const window = new Float32Array(FRAME)
  for (let i = 0; i < FRAME; i++) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FRAME)

  const small = new Float32Array(Math.ceil(inLen / DECIMATE) + 1)
  for (let i = 0; i < small.length; i++) {
    let s = 0
    for (const c of channels) for (let k = 0; k < DECIMATE; k++) s += c[i * DECIMATE + k] || 0
    small[i] = s
  }
  const len = HOP / DECIMATE
  const range = SEARCH / DECIMATE

  let prev = 0
  for (let k = 0; k * HOP < outLen; k++) {
    const ideal = Math.round((k * HOP) / factor)
    let pos = ideal
    if (k > 0) {
      const target = Math.round((prev + HOP) / DECIMATE)
      const base = Math.round(ideal / DECIMATE)
      let best = -Infinity
      for (let d = -range; d <= range; d++) {
        const start = base + d
        if (start < 0 || start + len > small.length || target + len > small.length) continue
        let corr = 0
        let energy = 1e-9
        for (let i = 0; i < len; i += 2) {
          const v = small[start + i]
          corr += v * small[target + i]
          energy += v * v
        }
        const score = corr / Math.sqrt(energy)
        if (score > best) {
          best = score
          pos = start * DECIMATE
        }
      }
    }
    for (let ch = 0; ch < channels.length; ch++) {
      const src = channels[ch]
      const dst = out[ch]
      const at = k * HOP
      for (let i = 0; i < FRAME; i++) {
        // The first half-window has nothing to overlap with; leave it at full level.
        const w = k === 0 && i < HOP ? 1 : window[i]
        dst[at + i] += (src[pos + i] || 0) * w
      }
    }
    prev = pos
  }
  return out.map((c) => c.subarray(0, outLen))
}
