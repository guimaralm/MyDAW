import { readFileSync, readdirSync } from 'node:fs'
import { expect, it } from 'vitest'
import { gmToPad, padToGm, PADS } from '../audio-engine/devices/drumKits'
import { RECORDED, RECORDED_GROUPS, RECORDED_KITS, parseBank, regionsFor } from '../audio-engine/devices/recorded'
import { makeDevice } from '../audio-engine/devices/presets'
import { uid } from '../lib/clipOps'
import { instrumentFor } from '../lib/midiInstruments'
import { STYLES, balance, busiest, dressProject, planParts, roleOf } from '../lib/polish'
import { emptyProject, makeMidiClip, makeTrack } from '../lib/project'
import type { Note, ProjectData } from '../types/project'

const n = (pitch: number, start: number, length = 0.5, velocity = 0.8): Note => ({ id: uid(), pitch, start, length, velocity })
const four = [0, 1, 2, 3]
const PARTS: Record<string, { drums?: boolean; notes: Note[] }> = {
  Bombo: { drums: true, notes: four.map((b) => n(60, b)) },
  Percusion: { drums: true, notes: four.flatMap((b) => [n(42, b), n(39, b + 0.5)]) },
  Bajo: { notes: four.map((b) => n(33, b)) },
  Medios: { notes: four.flatMap((b) => [n(57, b), n(60, b), n(64, b)]) },
  Melodia: { notes: [n(76, 0), n(76, 0.01), n(79, 1), n(81, 2), n(83, 3, 0.02)] },
}
function song(): ProjectData {
  const p = emptyProject()
  const made = Object.entries(PARTS).map(([name, { drums, notes }]) => {
    const track = makeTrack('midi', name, { instrument: makeDevice(drums ? 'drums' : 'synth') })
    const clip = makeMidiClip(track.id, 0, 16, p.bpm)
    return { track, clip: { ...clip, midi: { notes, lengthBeats: 4, offsetBeats: 0 } } }
  })
  return { ...p, tracks: [...made.map((m) => m.track), ...p.tracks], clips: made.map((m) => m.clip) }
}
const style = (id: string) => STYLES.find((s) => s.id === id)!
const track = (p: ProjectData, name: string) => p.tracks.find((t) => t.name === name)!
const clipOf = (p: ProjectData, name: string) => p.clips.find((c) => c.trackId === track(p, name).id)!

it('knows what each part does', () => {
  const p = song()
  expect(p.tracks.slice(0, 5).map((t) => roleOf(t, p))).toEqual(['kick', 'drums', 'bass', 'chords', 'lead'])
})

it.each(STYLES)('$name can dress every part with sounds that exist', (s) => {
  const p = song()
  const parts = planParts(p, s)
  const { project } = dressProject(p, parts, s)
  expect(parts).toHaveLength(5)
  for (const t of project.tracks.slice(0, 5)) {
    if (s.id === 'keep') expect(t.instrument).toBe(track(p, t.name).instrument)
    else expect(t.instrument!.params).toBeTruthy()
    if (t.instrument!.type === 'recorded') expect(RECORDED[t.instrument!.params.inst]).toBeTruthy()
  }
})

it('cleans notes without losing any that matter', () => {
  const p = song()
  const { project, tidied } = dressProject(p, planParts(p, style('band')), style('band'))
  expect(tidied.removed).toBe(2)
  expect(clipOf(project, 'Melodia').midi!.notes.map((x) => x.pitch)).toEqual([76, 79, 81])
  expect(clipOf(project, 'Bombo').midi!.notes.every((x) => x.pitch === 36)).toBe(true)
  expect(clipOf(project, 'Percusion').midi!.notes).toHaveLength(8)
  for (const c of project.clips) for (const x of c.midi!.notes) expect(x.start >= 0 && x.start < 4 && x.velocity <= 1).toBe(true)
})

it('replaces its own effects when run twice, and keeps yours', () => {
  const p = song()
  const mine = makeDevice('chorus')
  track(p, 'Bajo').devices.push(mine)
  const once = dressProject(p, planParts(p, style('club')), style('club')).project
  const twice = dressProject(once, planParts(once, style('club')), style('club')).project
  const types = (q: ProjectData) => track(q, 'Bajo').devices.map((d) => d.type)
  expect(types(twice)).toEqual(types(once))
  expect(track(twice, 'Bajo').devices).toContain(mine)
  expect(twice.tracks).toHaveLength(p.tracks.length)
})

it('balances from measurements and never pushes a fader past 0 dB', () => {
  const p = song()
  const parts = planParts(p, style('keep'))
  const out = balance(p, parts, Object.fromEntries(parts.map((x) => [x.trackId, -30])))
  const volumes = out.tracks.slice(0, 5).map((t) => t.volume)
  expect(Math.max(...volumes)).toBeCloseTo(1)
  const boost = (name: string) => track(out, name).devices.findLast((d) => d.type === 'utility')!.params.gain
  expect(boost('Bombo') ?? 20).toBeGreaterThan(boost('Medios'))
})

it('finds the busiest bars', () => {
  const p = song()
  p.clips.push({ ...p.clips[0], id: uid(), timelineStart: 16 }, { ...p.clips[1], id: uid(), timelineStart: 16 }, { ...p.clips[2], id: uid(), timelineStart: 16 })
  p.clips = p.clips.filter((c) => c.timelineStart > 0 || c.trackId === p.tracks[0].id)
  expect(busiest(p, 4)).toEqual({ from: 16, to: 24 })
})

it('ships a recording for every instrument, covering the whole keyboard', () => {
  const files = [...RECORDED.map((r) => r.file), ...RECORDED_KITS.map((k) => k.file)]
  expect(readdirSync('public/instruments').filter((f) => f.endsWith('.bin')).sort()).toEqual(files.map((f) => `${f}.bin`).sort())
  for (const file of files) {
    const b = readFileSync(`public/instruments/${file}.bin`)
    const { regions, samples } = parseBank(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer)
    for (const s of samples) expect(new TextDecoder().decode(s.slice(0, 4))).toBe('OggS')
    const bank = { regions, buffers: [] }
    const keys = RECORDED_KITS.some((k) => k.file === file) ? PADS.map((p) => p.pitch) : Array.from({ length: 73 }, (_, i) => 28 + i)
    for (const k of keys) for (const v of [0.05, 0.5, 0.62, 1]) expect(regionsFor(bank, k, v).length, `${file} ${k} ${v}`).toBeGreaterThan(0)
  }
})

it('reads General MIDI programs and drum keys', () => {
  const part = { name: 'MIDI 1', notes: [], isDrums: false, program: 0 } as unknown as Parameters<typeof instrumentFor>[0]
  const sound = (program: number) => {
    const { device } = instrumentFor({ ...part, program })
    return device.type === 'recorded' ? RECORDED[device.params.inst].name : device.type
  }
  expect([0, 6, 24, 33, 49, 56, 68, 73, 81, 105, 110].map(sound)).toEqual(['Grand Piano', 'Harpsichord', 'Nylon Guitar', 'Electric Bass', 'String Section', 'Trumpet', 'Oboe', 'Flute', 'synth', 'Banjo', 'Violin'])
  const pianos = Array.from({ length: 128 }, (_, i) => i).filter((i) => sound(i) === 'Grand Piano')
  expect(pianos).toEqual([0, 1, 3])
  const kit = (program: number) => RECORDED_KITS[instrumentFor({ ...part, isDrums: true, program }).device.params.kit - 4].name
  expect([0, 1, 8, 25, 27, 33, 40, 48, 60].map(kit)).toEqual(['Acoustic', 'Acoustic', 'Room', 'Sampled 808', 'Electronic', 'Jazz', 'Brushes', 'Orchestra', 'Acoustic'])
  // The browser looks sounds up by name, and shows them by family.
  expect(new Set(RECORDED.map((r) => r.name)).size).toBe(RECORDED.length)
  expect(RECORDED.every((r) => RECORDED_GROUPS.includes(r.group))).toBe(true)
  for (const { pitch } of PADS) expect(gmToPad(padToGm(pitch))).toBe(pitch)
})
