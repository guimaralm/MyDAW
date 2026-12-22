import { beforeEach, describe, expect, it, vi } from 'vitest'
import { automationValueAt, carve, occurrences, retimeClip } from '../lib/clipOps'
import { guessLoopBpm } from '../lib/music'
import { emptyProject, makeAudioClip, makeMidiClip, makeTrack, upgradeProject } from '../lib/project'
import { loadProjectData, undo, useProjectStore } from '../stores/projectStore'
import type { Clip } from '../types/project'

// The stores expose debug handles on window in development.
vi.hoisted(() => vi.stubGlobal('window', globalThis))

const note = (start: number, length = 0.5, pitch = 60) => ({ id: `${start}`, pitch, start, length, velocity: 0.8 })
const midi = (notes = [note(0), note(3)], lengthBeats = 4, offsetBeats = 0) => ({ notes, lengthBeats, offsetBeats })

describe('looping MIDI', () => {
  it('repeats content across a longer clip', () => {
    expect(occurrences(midi(), 10, 0, 10).map((o) => o.at).sort((a, b) => a - b)).toEqual([0, 3, 4, 7, 8])
  })
  it('honours the offset and never rings past the clip', () => {
    const found = occurrences(midi([note(3, 1)], 4, 1), 2.5, 0, 2.5)
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ at: 2, length: 0.5 })
  })
  it('finds each note exactly once however the range is cut up', () => {
    let count = 0
    for (let t = 0; t < 16; t += 0.1) count += occurrences(midi(), 16, t, t + 0.1).length
    expect(count).toBe(8)
  })
  it('chases held notes after a seek', () => {
    expect(occurrences(midi([note(0, 4)]), 4, 2, 4, true)[0]).toMatchObject({ at: 2, length: 2 })
  })
})

it('carves a range out of audio without losing any', () => {
  const clip = makeAudioClip('a', 'buf', 0, 10)
  const { inside, outside } = carve([clip], ['a'], 3, 6, 120)
  expect(inside.map((c) => [c.timelineStart, c.bufferOffset, c.duration])).toEqual([[3, 3, 3]])
  expect(outside.map((c) => [c.timelineStart, c.bufferOffset, c.duration])).toEqual([[0, 0, 3], [6, 6, 4]])
})

it('retimes MIDI and warped audio but leaves plain audio alone', () => {
  const plain = makeAudioClip('a', 'buf', 4, 10)
  expect(retimeClip(plain, 120, 60)).toMatchObject({ timelineStart: 4, duration: 10 })
  expect(retimeClip({ ...plain, warpBpm: 120, stretch: 1 }, 120, 60)).toMatchObject({ timelineStart: 8, duration: 20, stretch: 2 })
  expect(retimeClip(makeMidiClip('m', 2, 4, 120), 120, 60)).toMatchObject({ timelineStart: 4, duration: 4 })
})

it('interpolates automation and holds the ends', () => {
  const lane = { id: 'l', trackId: 't', target: 'volume', points: [{ id: '1', t: 1, v: 0 }, { id: '2', t: 3, v: 1 }] }
  expect([0, 1, 2, 3, 9].map((t) => automationValueAt(lane, t))).toEqual([0, 0, 0.5, 1, 1])
})

it('guesses loop tempo from its length', () => {
  expect(guessLoopBpm(4, 126)).toBe(120)
  expect(guessLoopBpm(7.5, 120)).toBe(128)
})

it('opens projects saved before MIDI existed', () => {
  const old = { tracks: [{ id: 't', name: 'song · vocals', volume: 0.5, muted: false, soloed: false }], clips: [{ ...makeAudioClip('t', 'b', 0, 5) }] }
  const p = upgradeProject(old)
  expect(p.tracks[0]).toMatchObject({ kind: 'audio', volume: 0.5, devices: [], sends: {} })
  expect(p.bpm).toBeGreaterThan(0)
  expect(p.scenes.length).toBeGreaterThan(0)
})

describe('project store', () => {
  const store = () => useProjectStore.getState()
  let clip: Clip
  beforeEach(() => {
    const track = makeTrack('audio', 'Vocals')
    clip = makeAudioClip(track.id, 'buf', 0, 10)
    const base = emptyProject()
    loadProjectData({ ...base, tracks: [track, ...base.tracks], clips: [clip] })
  })

  it('keeps return tracks last, even in an empty project', () => {
    loadProjectData(emptyProject())
    store().addTrack(makeTrack('audio', 'New'))
    expect(store().tracks.map((t) => t.kind)).toEqual(['audio', 'return', 'return'])
  })
  it('deletes a range and undoes it in one step', () => {
    store().deleteRange([clip.trackId], 2, 4)
    expect(store().clips).toHaveLength(2)
    undo()
    expect(store().clips).toEqual([clip])
  })
  it('duplicates into a new lane when the space after is taken', () => {
    store().addClips([makeAudioClip(clip.trackId, 'buf', 10, 5)])
    store().duplicateRange([clip.trackId], 2, 6)
    expect(store().tracks.filter((t) => t.kind === 'audio')).toHaveLength(2)
    expect(store().clips.at(-1)).toMatchObject({ timelineStart: 2, duration: 4, bufferOffset: 2 })
  })
  it('crops the song and starts it at zero', () => {
    store().cropSong(3, 7)
    expect(store().clips[0]).toMatchObject({ timelineStart: 0, bufferOffset: 3, duration: 4 })
  })
  it('never covers audio when moving onto it', () => {
    const other = makeAudioClip(clip.trackId, 'buf', 20, 5)
    store().addClips([other])
    store().moveClip(other.id, 5)
    const moved = store().clips.find((c) => c.id === other.id)!
    expect(moved.trackId).not.toBe(clip.trackId)
    expect(moved.timelineStart).toBe(5)
  })
})
