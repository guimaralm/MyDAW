const HOP = 256

/**
 * Tempo and position of the first beat of a recording. Builds an onset curve (how much louder
 * each instant is than the last), finds its strongest repetition, then refines tempo and phase
 * by sliding a comb of beats over the whole song. Assumes a steady tempo, which machine-made
 * music has.
 */
export function detectTempo(mono: Float32Array, sampleRate: number): { bpm: number; firstBeat: number } | null {
  const frames = Math.floor(mono.length / HOP)
  const fps = sampleRate / HOP
  if (frames < fps * 2) return null

  const onset = new Float32Array(frames)
  let low = 0
  let prevLow = 0
  let prevAll = 0
  const k = 1 - Math.exp((-2 * Math.PI * 150) / sampleRate)
  for (let f = 0; f < frames; f++) {
    let eLow = 0
    let eAll = 0
    for (let i = f * HOP; i < (f + 1) * HOP; i++) {
      low += k * (mono[i] - low)
      eLow += low * low
      eAll += mono[i] * mono[i]
    }
    const lLow = Math.log(1 + 300 * Math.sqrt(eLow / HOP))
    const lAll = Math.log(1 + 300 * Math.sqrt(eAll / HOP))
    onset[f] = Math.max(0, lLow - prevLow) * 1.5 + Math.max(0, lAll - prevAll)
    prevLow = lLow
    prevAll = lAll
  }
  let mean = 0
  for (const v of onset) mean += v / frames
  if (mean < 1e-4) return null
  for (let f = 0; f < frames; f++) onset[f] -= mean

  const span = Math.min(frames, Math.floor(fps * 90)) // a minute and a half says enough
  const corr = (lag: number) => {
    const n = Math.floor(lag)
    const frac = lag - n
    let s = 0
    for (let f = 0; f + n + 1 < span; f++) s += onset[f] * (onset[f + n] * (1 - frac) + onset[f + n + 1] * frac)
    return s / (span - n)
  }
  let bpm = 120
  let best = -Infinity
  for (let b = 70; b <= 180; b += 0.5) {
    const lag = (60 * fps) / b
    // A real beat also repeats at 2 and 4 beats; the gentle prior settles half/double ties.
    const prior = Math.exp(-0.5 * (Math.log2(b / 125) / 0.7) ** 2)
    const score = (corr(lag) + 0.7 * corr(lag * 2) + 0.7 * corr(lag * 4)) * prior
    if (score > best) {
      best = score
      bpm = b
    }
  }

  const comb = (b: number, phase: number) => {
    const step = (60 * fps) / b
    let s = 0
    let n = 0
    for (let x = phase; x < frames - 1; x += step, n++) {
      const i = Math.floor(x)
      s += onset[i] * (1 - (x - i)) + onset[i + 1] * (x - i)
    }
    return n ? s / n : 0
  }
  let refined = bpm
  let phase = 0
  best = -Infinity
  const search = (from: number, to: number, bStep: number) => {
    for (let b = from; b <= to; b += bStep) {
      const step = (60 * fps) / b
      for (let p = 0; p < step; p += 1) {
        const s = comb(b, p)
        if (s > best) {
          best = s
          refined = b
          phase = p
        }
      }
    }
  }
  search(bpm - 1, bpm + 1, 0.05)
  search(refined - 0.05, refined + 0.05, 0.005)
  // Generated songs almost always sit on a whole number; don't report 127.99.
  const whole = Math.round(refined)
  if (Math.abs(refined - whole) < 0.06) refined = whole
  return { bpm: Math.round(refined * 100) / 100, firstBeat: phase / fps }
}
