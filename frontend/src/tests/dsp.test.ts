import { shiftFormants } from '../lib/formants'
import { describe, expect, it } from 'vitest'
import { stretchChannels } from '../lib/stretch'
import { detectTempo } from '../lib/tempo'

const SR = 44100
const sine = (hz: number, seconds: number) => Float32Array.from({ length: SR * seconds }, (_, i) => Math.sin((2 * Math.PI * hz * i) / SR) * 0.5)
/** Frequency from zero crossings, away from the edges. */
const pitchOf = (x: Float32Array) => {
  let crossings = 0
  const from = Math.floor(x.length * 0.2)
  const to = Math.floor(x.length * 0.8)
  for (let i = from + 1; i < to; i++) if (x[i - 1] < 0 && x[i] >= 0) crossings++
  return (crossings * SR) / (to - from)
}

describe('time stretch', () => {
  it.each([[1.25, 0], [0.8, 0], [1, 12], [1, -5]])('stretch %f, %f semitones', (stretch, semitones) => {
    const [out] = stretchChannels([sine(220, 2)], stretch, semitones)
    expect(out.length / SR).toBeCloseTo(2 * stretch, 1)
    const expected = 220 * Math.pow(2, semitones / 12)
    expect(Math.abs(pitchOf(out) / expected - 1)).toBeLessThan(0.03)
    expect(out.every(Number.isFinite)).toBe(true)
  })
})

describe('tempo detection', () => {
  const beat = (bpm: number, offset: number) => {
    const out = new Float32Array(SR * 30)
    for (let t = offset, i = 0; t < 29.8; t = offset + (++i * 60) / bpm) {
      const at = Math.floor(t * SR)
      for (let k = 0; k < 4000; k++) out[at + k] += 0.8 * Math.sin((2 * Math.PI * 60 * k) / SR) * Math.exp(-k / 1200)
    }
    return out
  }
  it.each([[92, 0.1], [126, 0.31], [140, 0]])('finds %d BPM starting at %f s', (bpm, offset) => {
    const found = detectTempo(beat(bpm, offset), SR)!
    expect(Math.abs(found.bpm - bpm)).toBeLessThan(0.5)
    const period = 60 / bpm
    const error = Math.abs((((found.firstBeat - offset) % period) + period * 1.5) % period - period / 2)
    expect(error).toBeLessThan(0.03)
  })
  it('gives up on silence', () => expect(detectTempo(new Float32Array(SR * 20), SR)).toBeNull())
})

it('moves formants and leaves the pitch', () => {
  const sr = 44100
  // A 150 Hz buzz through one resonance at 1 kHz.
  const x = Float32Array.from({ length: sr }, (_, i) => {
    let v = 0
    for (let h = 1; h < 60; h++) v += Math.sin((2 * Math.PI * 150 * h * i) / sr) * Math.exp(-(((150 * h - 1000) / 400) ** 2)) * 0.2
    return v
  })
  const level = (y: Float32Array, hz: number) => {
    let [c, s] = [0, 0]
    for (let i = 8000; i < 36000; i++) {
      c += y[i] * Math.cos((2 * Math.PI * hz * i) / sr)
      s += y[i] * Math.sin((2 * Math.PI * hz * i) / sr)
    }
    return Math.hypot(c, s)
  }
  const loudest = (y: Float32Array) => Array.from({ length: 40 }, (_, h) => 150 * (h + 1)).reduce((a, f) => (level(y, f) > level(y, a) ? f : a))
  expect(loudest(x)).toBe(1050)
  const up = shiftFormants(x, 7)
  expect(loudest(up)).toBeGreaterThanOrEqual(1350)
  expect(level(up, 1575)).toBeLessThan(level(up, 1500) / 10)
  expect(shiftFormants(x, 0)).toEqual(x)
})
