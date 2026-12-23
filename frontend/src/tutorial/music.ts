import { bufferCache } from '../audio-engine/bufferCache'
import { renderMix, type RenderMasteringSettings } from '../audio-engine/offlineRender'
import { uid } from '../lib/clipOps'
import { drums, overChords, overRoots, synth } from '../lib/exampleSongs'
import { dbToLin } from '../lib/music'
import { readPattern, type Pattern } from '../lib/pattern'
import { emptyProject, makeAudioClip, makeMidiClip, makeTrack } from '../lib/project'
import type { Clip, Device, ProjectData, Track } from '../types/project'

export interface BandPart {
  instrument: Track['instrument']
  pattern: Pattern
  color: string
  db: number
}

/** Four bars of house in A minor. The faders are where a good balance has them. */
export const band = () => ({
  Kick: { instrument: drums(2), pattern: { kick: 'X...X...X...X...' }, color: '#ff5a46', db: -4 },
  Drums: { instrument: drums(2), pattern: { clap: '....X.......X...', open: '..x...x...x...x.', shaker: 'oxooxooxoxooxoox' }, color: '#46b4d8', db: -5 },
  Bass: { instrument: synth('Sub Bass', { osc1: 1, cutoff: 700, fenv: 14, s: 0.7 }), pattern: overRoots('r:3 .:3 r:2 .:2 u:1 .:1 u:2 .:2', ['A0', 'F0', 'C1', 'G0']), color: '#ff7d42', db: 0 },
  Keys: { instrument: synth('Electric Keys', { d: 0.8, vol: -9 }), pattern: overChords('c:3 .:3 c:2 .:2 c:4 .:2', ['A2+C3+E3+G3', 'A2+C3+E3+F3', 'G2+B2+C3+E3', 'G2+B2+D3+A3']), color: '#a9dbe2', db: -4 },
  Lead: { instrument: synth('Pluck', { d: 0.5 }), pattern: 'E4:3 C4:3 B3:2 A3:4 .:4 C4:3 A3:3 G3:2 E3:4 .:4 E4:3 G4:3 E4:2 D4:4 C4:4 B3:6 D4:2 B3:4 .:4', color: '#e8b34b', db: -5 },
}) satisfies Record<string, BandPart>

export const BAND_BPM = 122
export const BAND_BAR = 240 / BAND_BPM

/** Lay parts out as loops from bar 1. */
export function loopProject(parts: Record<string, BandPart>, bars = 4, bpm = BAND_BPM): ProjectData {
  const base = emptyProject()
  const clips: Clip[] = []
  const tracks = Object.entries(parts).map(([name, part]) => {
    const track = makeTrack('midi', name, { instrument: part.instrument, color: part.color, volume: dbToLin(part.db) })
    clips.push(makeMidiClip(track.id, 0, bars * 4, bpm, { name, midi: { ...readPattern(part.pattern), offsetBeats: 0 } }))
    return track
  })
  return { ...base, bpm, swing: 56, scale: { root: 9, name: 'Minor' }, tracks: [...tracks, ...base.tracks], clips }
}

const FLAT: RenderMasteringSettings = { eqLowDb: 0, eqMidDb: 0, eqHighDb: 0, compressorThreshold: 0, compressorRatio: 1, limiterCeilingDb: 0, masterGainDb: 0 }

/** Play a project into a recording, as if it had arrived as a file. */
export async function record(p: ProjectData, seconds: number): Promise<{ bufferId: string; duration: number }> {
  const buffer = await renderMix(p, FLAT, { from: 0, to: seconds, dry: true, cutTail: true })
  const bufferId = uid()
  bufferCache.set(bufferId, buffer)
  return { bufferId, duration: buffer.duration }
}

/** Swap a part for a recording of itself with effects baked in, so its flaws can't just be switched off. */
export async function recordPart(p: ProjectData, name: string, devices: Device[]): Promise<ProjectData> {
  const track = p.tracks.find((t) => t.name === name)!
  const clip = p.clips.find((c) => c.trackId === track.id)!
  const alone = { ...p, tracks: p.tracks.filter((t) => t.id === track.id || t.kind === 'return').map((t) => (t.id === track.id ? { ...t, volume: 1, devices } : t)), clips: [clip] }
  const { bufferId } = await record(alone, clip.duration)
  const audio: Track = { ...track, kind: 'audio', instrument: undefined, devices: [] }
  return {
    ...p,
    tracks: p.tracks.map((t) => (t.id === track.id ? audio : t)),
    clips: p.clips.map((c) => (c.id === clip.id ? makeAudioClip(track.id, bufferId, 0, clip.duration, { name }) : c)),
  }
}
