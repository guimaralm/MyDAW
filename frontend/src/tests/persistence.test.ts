import 'fake-indexeddb/auto'
import { beforeEach, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>
  g.window = globalThis
  g.AudioBuffer = class {
    data: Float32Array[]
    sampleRate: number
    length: number
    numberOfChannels: number
    constructor(o: { length: number; sampleRate: number; numberOfChannels: number }) {
      this.sampleRate = o.sampleRate
      this.length = o.length
      this.numberOfChannels = o.numberOfChannels
      this.data = Array.from({ length: o.numberOfChannels }, () => new Float32Array(o.length))
    }
    getChannelData(c: number) { return this.data[c] }
    copyToChannel(x: Float32Array, c: number) { this.data[c].set(x) }
  }
})

import { newProject, open, restoreLast, save, saveNow, versions } from '../actions'
import { bufferCache } from '../audio-engine/bufferCache'
import { deviceDef } from '../audio-engine/devices/params'
import { RECORDED, RECORDED_KITS } from '../audio-engine/devices/recorded'
import { runCommand } from '../remote/commands'
import { listProjects } from '../services/persistence'
import { emptyProject, upgradeProject } from '../lib/project'
import { projectData, useProjectStore } from '../stores/projectStore'
import { setUi, useUiStore } from '../stores/uiStore'
import { useMasteringStore } from '../stores/masteringStore'
import published from './fixtures/recorded-order.json'

const song = () => projectData(useProjectStore.getState())
const store = useProjectStore.getState
/** What a reload does: memory is gone, the database stays. */
async function reload() {
  setUi({ project: null, songId: 'x' })
  useProjectStore.setState(emptyProject())
  await restoreLast()
}
async function everything() {
  await runCommand('add_track', { name: 'Lead', instrument: 'recorded', preset: 'Violin', params: { tone: 4000, r: 2 }, sends_db: { 'A Reverb': -12 } })
  await runCommand('add_track', { name: 'Kit', instrument: 'drums', preset: 'Jazz' })
  await runCommand('add_track', { name: 'Chop', instrument: 'synth' })
  bufferCache.set('take', new AudioBuffer({ length: 4, sampleRate: 44100, numberOfChannels: 1 }))
  const chop = store().tracks.find((t) => t.name === 'Chop')!
  store().updateTrack(chop.id, { instrument: { id: 's', type: 'sampler', on: true, params: { root: 48 }, bufferId: 'take', sampleName: 'Take' } })
  const kit = store().tracks.find((t) => t.name === 'Kit')!
  store().updateDevice(kit.id, kit.instrument!.id, { pads: { 38: { bufferId: 'take', name: 'Take' } } })
  await runCommand('add_effect', { track: 'Lead', type: 'delay', params: { mix: 0.7 } })
  await runCommand('write_clip', { track: 'Lead', start_bar: 1, pattern: 'C3:4' })
  await runCommand('automate', { track: 'Lead', target: 'recorded:tone', points: [{ bar: 1, value: 400 }, { bar: 3, value: 9000 }] })
}

beforeEach(async () => {
  newProject()
  await saveNow()
})

it('brings back every instrument, sample, effect and automation line, exactly', async () => {
  await everything()
  useMasteringStore.getState().setEqLowDb(3)
  await save('All of it')
  const before = structuredClone(song())
  newProject()
  await saveNow()
  const saved = (await listProjects()).find((p) => p.name === 'All of it')!
  expect(await open(saved.id)).toBe(true)
  expect(song()).toEqual(before)
  expect(useMasteringStore.getState().eqLowDb).toBe(3)
})

it('keeps a project up to date after a change and a reload, instead of going back to the old sounds', async () => {
  await save('Song')
  const id = useUiStore.getState().songId
  await runCommand('update_track', { track: 'Synth', instrument: 'recorded', preset: 'Grand Piano' })
  await saveNow()
  await reload()
  expect(useUiStore.getState().project).toEqual({ id, name: 'Song' })
  expect(store().tracks.find((t) => t.name === 'Synth')!.instrument!.type).toBe('recorded')
  newProject()
  await saveNow()
  await open(id)
  expect(store().tracks.find((t) => t.name === 'Synth')!.instrument!.type).toBe('recorded')
})

it('puts aside the version it found before changing a project', async () => {
  await save('Versioned')
  const id = useUiStore.getState().songId
  newProject()
  await saveNow()
  await open(id)
  await saveNow()
  const count = (await versions()).length
  await runCommand('set_song', { bpm: 150 })
  await saveNow()
  const kept = await versions()
  expect(kept.length).toBe(count + 1)
  await open(kept[0].id)
  expect(store().bpm).toBe(120)
  expect(useUiStore.getState().project).toBeNull()
  await open(id)
  expect(store().bpm).toBe(150)
})

it('puts an unsaved song aside when another one opens', async () => {
  await runCommand('write_clip', { track: 'Synth', start_bar: 1, pattern: 'C3:4' })
  const id = useUiStore.getState().songId
  newProject()
  await saveNow()
  expect((await versions()).some((v) => v.of?.id === id)).toBe(true)
})

it('refuses a project with a device it does not know, rather than swapping it', () => {
  const data = emptyProject()
  data.tracks[0].devices = [{ id: 'a', type: 'theremin' as 'eq', on: true, params: {} }]
  expect(() => upgradeProject(data)).toThrow('theremin')
})

it('never reorders sounds: projects store their number', () => {
  expect(RECORDED.slice(0, published.instruments.length).map((r) => r.file)).toEqual(published.instruments)
  expect(RECORDED_KITS.slice(0, published.kits.length).map((r) => r.file)).toEqual(published.kits)
  const kits = deviceDef('drums').params.find((p) => p.id === 'kit')!.options!
  expect(kits.slice(0, 5)).toEqual(['Nave', '808', '909', 'Hard', 'Acoustic'])
})
