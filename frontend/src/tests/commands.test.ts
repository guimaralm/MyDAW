import { beforeEach, expect, it, vi } from 'vitest'
import { TOOLS } from '../../api/_mcp/tools.js'
import { COMMANDS, runCommand } from '../remote/commands'
import { undo, useProjectStore } from '../stores/projectStore'

vi.hoisted(() => vi.stubGlobal('window', globalThis))

const store = () => useProjectStore.getState()

beforeEach(async () => {
  await runCommand('project_file', { action: 'new', discard_current: true })
})

it('has a command behind every MCP tool, and the other way round', () => {
  expect(Object.keys(COMMANDS).sort()).toEqual(Object.keys(TOOLS).sort())
})

it('writes a loop, and undoes it in one step', async () => {
  await runCommand('write_clip', { track: 'Drums', start_bar: 5, bars: 8, drums: { kick: 'X...X...X...X...' } })
  expect(store().clips).toHaveLength(1)
  expect(store().clips[0]).toMatchObject({ timelineStart: 8, duration: 16 })
  undo()
  expect(store().clips).toHaveLength(0)
})

it('takes back a command that fails halfway', async () => {
  const volume = store().tracks[1].volume
  await expect(runCommand('update_track', { track: 'Synth', volume_db: -20, preset: 'Nope' })).rejects.toThrow('No synth preset')
  expect(store().tracks[1].volume).toBe(volume)
})

it("won't replace a project with music in it unless told to", async () => {
  await runCommand('write_clip', { track: 'Synth', start_bar: 1, pattern: 'C3:16' })
  await expect(runCommand('project_file', { action: 'new' })).rejects.toThrow('discard_current')
})

it('copies a range without touching the original', async () => {
  await runCommand('write_clip', { track: 'Synth', start_bar: 1, bars: 4, pattern: 'C3:16' })
  await runCommand('edit_range', { action: 'copy', start_bar: 2, bars: 2, to_bar: 9 })
  expect(store().clips.map((c) => [c.timelineStart, c.duration, c.muted])).toEqual([[0, 8, false], [16, 4, false]])
})

it('runs a batch as one step, or not at all', async () => {
  const steps = [
    { tool: 'set_song', args: { bpm: 134 } },
    { tool: 'add_track', args: { name: 'Stab', instrument: 'recorded', preset: 'Brass Section' } },
    { tool: 'write_clip', args: { track: 'Stab', start_bar: 1, bars: 4, pattern: 'C3:2 .:14' } },
  ]
  await runCommand('batch', { steps })
  expect([store().bpm, store().clips.length]).toEqual([134, 1])
  undo()
  expect([store().bpm, store().clips.length]).toEqual([120, 0])
  await expect(runCommand('batch', { steps: [...steps, { tool: 'add_effect', args: { track: 'Nobody', type: 'eq' } }] })).rejects.toThrow('Step 4')
  expect([store().bpm, store().clips.length]).toEqual([120, 0])
  await expect(runCommand('batch', { steps: [{ tool: 'project_file', args: { action: 'new' } }] })).rejects.toThrow("can't go in a batch")
})

it('refuses to work on a project other than the one named', async () => {
  const { project } = (await runCommand('get_project', {})) as { project: string }
  await runCommand('set_song', { bpm: 100, project_id: project })
  await runCommand('project_file', { action: 'new' })
  await expect(runCommand('set_song', { bpm: 90, project_id: project })).rejects.toThrow('Another project is open')
})
