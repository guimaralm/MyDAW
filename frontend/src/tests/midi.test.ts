import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseMidi, readZip, writeMidi } from '../lib/midiFile'

const fixture = (name: string): ArrayBuffer => {
  const b = readFileSync(new URL(`./fixtures/${name}`, import.meta.url))
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
}

describe('MIDI files exported by Pajarracum', () => {
  it('reads tempo, signature and drum notes', () => {
    const midi = parseMidi(fixture('bateria.mid'))
    expect(midi.bpm).toBeCloseTo(134, 1)
    expect(midi.beatsPerBar).toBe(4)
    expect(midi.lengthBeats).toBe(4)
    const notes = midi.tracks[0].notes
    expect(notes.filter((n) => n.pitch === 36).map((n) => n.start)).toEqual([0, 1, 2, 3])
    expect(notes.filter((n) => n.pitch === 42)).toHaveLength(16)
  })
  it('keeps the 7-step percussion loop 7 steps long', () => {
    expect(parseMidi(fixture('percusion.mid')).lengthBeats).toBe(1.75)
  })
  it('reads every part of the full song', () => {
    const midi = parseMidi(fixture('tema-completo.mid'))
    expect(midi.tracks.map((t) => t.name)).toEqual(['bombo', 'hat-cerrado', 'percusion', 'bajo', 'stab'])
    expect(midi.lengthBeats).toBe(64)
  })
})

describe('writing MIDI', () => {
  it('survives a round trip', () => {
    const notes = [
      { pitch: 60, start: 0, length: 0.5, velocity: 0.8 },
      { pitch: 60, start: 0.5, length: 0.5, velocity: 0.4 },
      { pitch: 67, start: 1.25, length: 2, velocity: 1 },
    ]
    const back = parseMidi(writeMidi([{ name: 'Lead', isDrums: false, notes }], 127.5, 3, 6).buffer as ArrayBuffer)
    expect(back.bpm).toBeCloseTo(127.5, 2)
    expect(back.beatsPerBar).toBe(3)
    expect(back.lengthBeats).toBe(6)
    back.tracks[0].notes.forEach((n, i) => {
      expect(n.pitch).toBe(notes[i].pitch)
      expect(n.start).toBeCloseTo(notes[i].start, 2)
      expect(n.length).toBeCloseTo(notes[i].length, 2)
      expect(n.velocity).toBeCloseTo(notes[i].velocity, 1)
    })
  })
})

it('rejects files that are not MIDI or zip', async () => {
  const junk = new TextEncoder().encode('definitely not a midi file').buffer as ArrayBuffer
  expect(() => parseMidi(junk)).toThrow()
  await expect(readZip(junk)).rejects.toThrow()
})
