import { describe, expect, it } from 'vitest'
import { analyse, masking } from '../lib/analysis'

const SR = 44100
const tone = (hz: number, seconds = 4, gain = 0.5, phase = 0) => Float32Array.from({ length: SR * seconds }, (_, i) => gain * Math.sin((2 * Math.PI * hz * i) / SR + phase))

describe('analysis', () => {
  it('reads a sine: pitch, band, level', () => {
    const a = analyse([tone(110), tone(110)], SR)
    expect(a.fundamentalHz).toBeCloseTo(110, 0)
    expect(a.correlation).toBeCloseTo(1, 5)
    expect(a.spectrum['80-160Hz']).toBeCloseTo(-9, 0) // 0.5 peak
    expect(a.spectrum['1.25k-2.5kHz']).toBeLessThan(-60)
  })
  it('finds peaks between samples', () => {
    const a = analyse([tone(SR / 4, 1, 1, Math.PI / 4)], SR)
    expect(a.peakDb).toBeCloseTo(-3, 1)
    expect(a.truePeakDb).toBeGreaterThan(-0.4)
    expect(a.truePeakDb).toBeLessThan(0.4)
  })
  it('notices channels that cancel out', () => {
    const l = tone(200)
    const a = analyse([l, l.map((v) => -v)], SR)
    expect(a.correlation).toBeCloseTo(-1, 5)
    expect(a.monoLossDb).toBeLessThan(-30)
  })
  it('counts hits', () => {
    const x = new Float32Array(SR * 4)
    for (let h = 0; h < 8; h++) for (let i = 0; i < 4000; i++) x[h * SR / 2 + i] = Math.sin(i * 0.02) * Math.exp(-i / 800)
    expect(analyse([x], SR).hitsPerSecond).toBeCloseTo(2, 1)
  })
  it('has no pitch for noise', () => {
    let seed = 1
    const x = Float32Array.from({ length: SR * 2 }, () => ((seed = (seed * 1664525 + 1013904223) | 0) / 2 ** 31) * 0.3)
    expect(analyse([x], SR).fundamentalHz).toBeNull()
  })
  it('points at the band where two tracks fight', () => {
    const b = (i: number, v: number) => Array.from({ length: 10 }, (_, k) => (k === i ? v : 1e-9))
    expect(masking([{ name: 'Kick', bands: b(1, 0.1) }, { name: 'Bass', bands: b(1, 0.08) }, { name: 'Hat', bands: b(8, 0.05) }])).toEqual([{ tracks: ['Kick', 'Bass'], band: '40-80Hz', difference_db: 1 }])
  })
})
