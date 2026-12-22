import { describe, expect, it } from 'vitest'
import { measure } from '../lib/loudness'

const FS = 44100
const sine = (hz: number, db: number, seconds = 5) =>
  Float32Array.from({ length: FS * seconds }, (_, i) => Math.pow(10, db / 20) * Math.sin((2 * Math.PI * hz * i) / FS))

describe('loudness', () => {
  it('matches the BS.1770 reference: 997 Hz in both channels reads its own level', () => {
    const tone = sine(997, -23)
    const m = measure([tone, tone], FS)
    expect(m.lufs).toBeCloseTo(-23, 0)
    expect(m.peakDb).toBeCloseTo(-23, 1)
    expect(m.crestDb).toBeCloseTo(3, 1)
  })
  it('ignores silence around the music', () => {
    const tone = sine(997, -20, 15)
    const padded = new Float32Array(tone.length * 3)
    padded.set(tone, tone.length)
    expect(measure([padded, padded], FS).lufs).toBeCloseTo(-20, 0)
  })
  it('tells low from high', () => {
    expect(measure([sine(50, -10)], FS).low).toBeGreaterThan(90)
    expect(measure([sine(9000, -10)], FS).high).toBeGreaterThan(90)
  })
  it('reads silence as silence', () => expect(measure([new Float32Array(FS)], FS)).toMatchObject({ lufs: -70, low: 0 }))
})
