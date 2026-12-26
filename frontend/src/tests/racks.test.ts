import { beforeEach, expect, it, vi } from 'vitest'
import { chainOf } from '../lib/racks'
import { runCommand } from '../remote/commands'
import { undo, useProjectStore } from '../stores/projectStore'

vi.hoisted(() => vi.stubGlobal('window', globalThis))
const synth = () => useProjectStore.getState().tracks.find((t) => t.name === 'Synth')!
const rack = () => synth().devices.find((d) => d.type === 'rack')!
const types = (chain?: number) => chainOf(synth().devices, chain && rack() ? rack().id : undefined, chain).map((d) => d.type)
const add = (args: object) => runCommand('add_effect', { track: 'Synth', ...args })

beforeEach(async () => {
  await runCommand('project_file', { action: 'new', discard_current: true })
  await add({ type: 'eq' })
  await add({ type: 'rack' })
  await add({ type: 'compressor', chain: 1 })
  await add({ type: 'saturator', chain: 2 })
  await add({ type: 'filter', chain: 2, position: 1 })
  await add({ type: 'reverb' })
})

it('keeps chains apart, each in its own order', () => {
  expect([types(), types(1), types(2), types(3)]).toEqual([['eq', 'rack', 'reverb'], ['compressor'], ['filter', 'saturator'], []])
})

it('moves effects along, into and out of chains', async () => {
  await runCommand('set_device', { track: 'Synth', device: 'reverb', position: 1 })
  await runCommand('set_device', { track: 'Synth', device: 'saturator', position: 1 })
  expect([types(), types(2)]).toEqual([['reverb', 'eq', 'rack'], ['saturator', 'filter']])
  await runCommand('set_device', { track: 'Synth', device: 'filter', chain: 0 })
  await runCommand('set_device', { track: 'Synth', device: 'eq', chain: 3 })
  expect([types(), types(2), types(3)]).toEqual([['reverb', 'rack', 'filter'], ['saturator'], ['eq']])
})

it('copies a rack with its contents, and removes them together', async () => {
  useProjectStore.getState().duplicateTrack(synth().id)
  const copy = useProjectStore.getState().tracks.find((t) => t.name === 'Synth (copy)')!
  const copied = copy.devices.find((d) => d.type === 'rack')!
  expect(copied.id).not.toBe(rack().id)
  expect(chainOf(copy.devices, copied.id, 2)).toHaveLength(2)
  await runCommand('remove_effect', { track: 'Synth', device: 'rack' })
  expect(synth().devices.map((d) => d.type)).toEqual(['eq', 'reverb'])
  undo()
  expect(synth().devices).toHaveLength(6)
})

it('refuses what makes no sense, and builds presets', async () => {
  await expect(add({ type: 'rack', chain: 1 })).rejects.toThrow('inside another rack')
  await expect(runCommand('add_effect', { track: 'Drums', type: 'eq', chain: 1 })).rejects.toThrow('no rack there')
  expect(await runCommand('add_effect', { track: 'Drums', type: 'rack', preset: 'New York Drums' })).toMatchObject({ inside: [{ type: 'compressor', chain: 1 }, { type: 'eq' }] })
})
