import type { Clip, Device, ProjectData, Track, TrackKind } from '../types/project'
import { deviceDef } from '../audio-engine/devices/params'
import { makeDevice } from '../audio-engine/devices/presets'
import { uid } from './clipOps'

export function makeTrack(kind: TrackKind, name: string, extra: Partial<Track> = {}): Track {
  return { id: uid(), kind, name, volume: 1, muted: false, soloed: false, pan: 0, armed: false, devices: [], sends: {}, ...extra }
}

export function makeAudioClip(trackId: string, bufferId: string, start: number, duration: number, extra: Partial<Clip> = {}): Clip {
  return {
    id: uid(), trackId, bufferId, timelineStart: start, bufferOffset: 0, duration,
    fadeIn: 0, fadeOut: 0, gainDb: 0, muted: false, ...extra,
  }
}

export function makeMidiClip(trackId: string, start: number, beats: number, bpm: number, extra: Partial<Clip> = {}): Clip {
  return {
    ...makeAudioClip(trackId, '', start, (beats * 60) / bpm),
    midi: { notes: [], lengthBeats: beats, offsetBeats: 0 },
    ...extra,
  }
}

export function emptyProject(): ProjectData {
  return {
    tracks: [
      makeTrack('return', 'A Reverb', { devices: [makeDevice('reverb', { mix: 1 })] }),
      makeTrack('return', 'B Echo', { devices: [makeDevice('delay', { mix: 1 })] }),
    ],
    clips: [],
    sessionClips: [],
    scenes: Array.from({ length: 6 }, (_, i) => ({ id: uid(), name: `${i + 1}` })),
    automation: [],
    masterDevices: [],
    bpm: 120,
    beatsPerBar: 4,
    swing: 50,
    scale: { root: 5, name: 'Phrygian' },
  }
}

/** Fill in whatever an older save didn't have, so projects from before instruments still open. */
export function upgradeProject(saved: Partial<ProjectData> & { tracks: Partial<Track>[]; clips: Clip[] }): ProjectData {
  const base = emptyProject()
  // Better not to open it than to open it with something else in the place of what we don't know.
  const devices = [...saved.tracks.flatMap((t) => [t.instrument, ...(t.devices ?? [])]), ...(saved.masterDevices ?? [])]
  const unknown = devices.find((d) => d && !deviceDef(d.type))
  if (unknown) throw new Error(`This project uses "${unknown.type}", which this version of MyDAW doesn't have. Reload the page to get the latest one.`)
  const tracks = saved.tracks.map((t) => ({ ...makeTrack('audio', 'Track'), ...t }) as Track)
  return {
    ...base,
    ...saved,
    tracks: saved.scenes ? tracks : [...tracks, ...base.tracks],
    clips: saved.clips.map((c) => ({ ...c, gainDb: c.gainDb ?? 0, muted: c.muted ?? false })),
  }
}

/** Every audio buffer a project refers to, wherever it is used. */
export function bufferIdsOf(p: ProjectData): string[] {
  const ids = new Set<string>()
  for (const c of [...p.clips, ...p.sessionClips]) if (c.bufferId) ids.add(c.bufferId)
  const visit = (d?: Device) => {
    if (d?.bufferId) ids.add(d.bufferId)
    for (const pad of Object.values(d?.pads ?? {})) ids.add(pad.bufferId)
    for (const zone of d?.zones ?? []) ids.add(zone.bufferId)
  }
  for (const t of p.tracks) [t.instrument, ...t.devices].forEach(visit)
  p.masterDevices.forEach(visit)
  return [...ids]
}
