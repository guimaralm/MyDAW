import { beforeEach, expect, it, vi } from 'vitest'
import { euclid, readPattern } from '../lib/pattern'
import { GROOVES, applyGroove, grooveOf } from '../lib/groove'
import { automationValueAt, dice } from '../lib/clipOps'
import { LIBRARY, searchLibrary } from '../lib/sampleLibrary'
import { runCommand } from '../remote/commands'
import { useProjectStore } from '../stores/projectStore'

vi.hoisted(() => vi.stubGlobal('window', globalThis))
const store = () => useProjectStore.getState()
beforeEach(() => runCommand('project_file', { action: 'new', discard_current: true }))

it('spreads Euclidean hits', () => {
  expect(euclid(3, 8, 0, 'x')).toBe('x..x..x.')
  const { notes } = readPattern({ kick: 'E(4,16)' })
  expect(notes.map((n) => n.start)).toEqual([0, 1, 2, 3])
})

it('runs rows of different lengths against each other', () => {
  const { notes, lengthBeats } = readPattern({ kick: 'x...', perc: 'x..' }, 0.8, true)
  expect(lengthBeats).toBe(3)
  expect(notes.length).toBe(3 + 4)
})

it('throws the same dice every time, fairly', () => {
  const rolls = Array.from({ length: 2000 }, (_, i) => dice(`n${i}/3`))
  expect(rolls).toEqual(Array.from({ length: 2000 }, (_, i) => dice(`n${i}/3`)))
  expect(rolls.filter((r) => r < 0.3).length / 2000).toBeCloseTo(0.3, 1)
})

it('curves automation, keeping its ends', () => {
  const line = (curve: number) => [0, 1, 2].map((t) => automationValueAt({ id: 'l', trackId: 't', target: 'volume', points: [{ id: 'a', t: 0, v: 0, curve }, { id: 'b', t: 2, v: 10 }] }, t))
  expect(line(0)).toEqual([0, 5, 10])
  const slow = line(0.6)
  expect([slow[0], slow[2]]).toEqual([0, 10])
  expect(slow[1]!).toBeLessThan(4)
})

it('copies the feel of one part onto another', () => {
  const straight = readPattern({ hat: 'xxxxxxxxxxxxxxxx' }).notes
  const swung = applyGroove(straight, GROOVES['mpc swing'])
  expect(swung[1].start).toBeCloseTo(0.29)
  expect(applyGroove(straight, grooveOf(swung)).map((n) => n.start)).toEqual(swung.map((n) => expect.closeTo(n.start, 5)))
})

it('shapes just the notes it is asked to', async () => {
  await runCommand('write_clip', { track: 'Drums', start_bar: 1, drums: { kick: 'x...x...x...x...', hat: 'xxxxxxxxxxxxxxxx' } })
  const { id } = store().clips[0]
  const answer = await runCommand('shape_notes', { clip: id, only: ['hat'], steps: [2, 4], chance: 0.5, locks: { decay: 0.2 }, every_time: { velocity: 0.1, timing_ms: 5 } })
  expect(answer).toMatchObject({ notes_changed: 2 })
  const { notes, vary } = store().clips[0].midi!
  expect(notes.filter((n) => n.chance === 0.5 && n.locks?.decay === 0.2).map((n) => n.start)).toEqual([0.25, 0.75])
  expect(vary).toEqual({ velocity: 0.1, timing: 5 })
  await expect(runCommand('shape_notes', { clip: id, locks: { cutoff: 100 } })).rejects.toThrow('A drum hit')
})

it('checks the locks of written notes', async () => {
  const note = { pitch: 'C2', start: 0, length: 1 }
  await expect(runCommand('write_clip', { track: 'Synth', start_bar: 1, notes: [{ ...note, locks: { nope: 1 } }] })).rejects.toThrow('no parameter')
  await runCommand('write_clip', { track: 'Synth', start_bar: 1, notes: [{ ...note, locks: { cutoff: 900 }, bend: [{ at: 0, semitones: 0 }, { at: 1, semitones: 12 }] }] })
  expect(store().clips[0].midi!.notes[0]).toMatchObject({ locks: { cutoff: 900 }, bend: [{ at: 0, semitones: 0 }, { at: 1, semitones: 12 }] })
})

it('finds library samples by word, category, tempo and key', () => {
  expect(new Set(LIBRARY.map((s) => s.id)).size).toBe(LIBRARY.length)
  expect(searchLibrary({ category: 'kick', character: 'industrial' })[0].character).toContain('industrial')
  expect(searchLibrary({ category: 'break', bpm: 170 }).every((s) => Math.abs(s.bpm! - 170) < 25)).toBe(true)
  expect(searchLibrary({ category: 'bass', key: 'Fm' }).every((s) => s.key === 'F')).toBe(true)
  expect(searchLibrary({ query: 'saxophone' })).toEqual([])
})
