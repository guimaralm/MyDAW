import { copyDevices, insertDevice, reorderDevice, withContents } from '../lib/racks'
import { create } from 'zustand'
import { temporal } from 'zundo'
import { bufferCache } from '../audio-engine/bufferCache'
import {
  MIN_CLIP_DURATION, carve, clipEnd, mod, overlapsAny, retimeClip, sliceClip, splitAt, uid, warpClip,
} from '../lib/clipOps'
import { emptyProject, makeTrack } from '../lib/project'
import { TRACK_COLORS } from '../lib/stemColors'
import type { AutomationPoint, Clip, Device, Note, ProjectData, SessionClip, Track } from '../types/project'

// Continuous controls (volume, pan, clip gain, fade handles) fire on every pointer move, so a
// single fader drag used to push dozens of history entries — making Undo look broken, since it
// stepped back one imperceptible increment at a time. During a coalesced session we keep only
// the state from *before* the drag started, so one drag == one undo step.
let coalescing = false
let coalescedThisSession = false

/** Call on pointerdown of a continuous control; ends automatically on pointerup. */
export function startCoalescedDrag(): void {
  coalescing = true
  coalescedThisSession = false
  const end = () => {
    coalescing = false
    coalescedThisSession = false
    window.removeEventListener('pointerup', end)
    window.removeEventListener('pointercancel', end)
  }
  window.addEventListener('pointerup', end)
  window.addEventListener('pointercancel', end)
}

/** Everything `change` does to the project becomes a single undo step. `change` must be synchronous. */
export function asOneUndo<T>(change: () => T): T {
  if (coalescing) return change()
  coalescing = true
  coalescedThisSession = false
  try {
    return change()
  } finally {
    coalescing = false
    coalescedThisSession = false
  }
}

type DeviceOwner = string // a track id, or 'master'

export interface ProjectState extends ProjectData {
  /** Any edit that doesn't need its own action. One call is one undo step. */
  edit: (patch: (s: ProjectData) => Partial<ProjectData>) => void

  setBpm: (bpm: number) => void
  addTrack: (track: Track, clips?: Clip[], afterTrackId?: string) => void
  updateTrack: (trackId: string, patch: Partial<Track>) => void
  removeTrack: (trackId: string) => void
  duplicateTrack: (trackId: string) => void
  moveTrack: (trackId: string, toIndex: number) => void
  setSend: (trackId: string, returnId: string, level: number) => void

  /** Patch a clip wherever it lives, arrangement or session. */
  updateClip: (clipId: string, patch: Partial<SessionClip>) => void
  addClips: (clips: Clip[]) => void
  removeClips: (clipIds: string[]) => void
  trimClipLeft: (clipId: string, newStart: number) => void
  trimClipRight: (clipId: string, newEnd: number) => void
  splitClip: (clipId: string, at: number) => void
  /** Split every clip under `at`, on all tracks, in one undo step (keeps stems aligned). */
  splitAllAt: (at: number) => void
  silenceRange: (trackIds: string[], a: number, b: number) => void
  deleteRange: (trackIds: string[], a: number, b: number) => void
  /** Give the range its own lane per track. `keep` copies instead of moving. */
  rangeToNewTracks: (trackIds: string[], a: number, b: number, keep: boolean) => void
  /** Repeat the range right after itself, or on a new lane if something is already there. */
  duplicateRange: (trackIds: string[], a: number, b: number) => void
  duplicateClip: (clipId: string) => string | null
  /** Move a clip in time and/or to another track; takes a fresh lane rather than cover other audio. */
  moveClip: (clipId: string, start: number, trackId?: string) => void
  clipToNewTrack: (clipId: string) => void
  /** Crop the whole song to [start,end] across all tracks, re-basing so it begins at 0. */
  cropSong: (start: number, end: number) => void
  setWarp: (clipId: string, sourceBpm: number | null) => void

  setNotes: (clipId: string, notes: Note[]) => void
  /** Change a MIDI clip's content length; a clip that isn't looped out follows along. */
  setMidiLength: (clipId: string, beats: number) => void

  addSessionClip: (clip: SessionClip) => void
  removeSessionClip: (clipId: string) => void

  /** `index` counts among its neighbours: the track's own effects, or those of its chain in a rack. */
  addDevice: (owner: DeviceOwner, device: Device, index?: number) => void
  /** Rearrange a row of effects; see lib/racks. */
  editDevices: (owner: DeviceOwner, change: (devices: Device[]) => Device[]) => void
  updateDevice: (owner: DeviceOwner, deviceId: string, patch: Partial<Device>) => void
  setParam: (owner: DeviceOwner, deviceId: string, param: string, value: number) => void
  removeDevice: (owner: DeviceOwner, deviceId: string) => void
  moveDevice: (owner: DeviceOwner, deviceId: string, toIndex: number) => void

  setAutomation: (trackId: string, target: string, points: AutomationPoint[]) => void
  removeAutomation: (trackId: string, target: string) => void
}

export function projectData(s: ProjectData): ProjectData {
  const { tracks, clips, sessionClips, scenes, automation, masterDevices, bpm, beatsPerBar, swing, scale } = s
  return { tracks, clips, sessionClips, scenes, automation, masterDevices, bpm, beatsPerBar, swing, scale }
}

const sameData = (a: ProjectData, b: ProjectData): boolean =>
  (Object.keys(a) as (keyof ProjectData)[]).every((k) => a[k] === b[k])

/** Insert before the return tracks, which always sit at the bottom. */
function insertTracks(tracks: Track[], added: Track[], afterId?: string): Track[] {
  const after = afterId ? tracks.findIndex((t) => t.id === afterId) : -1
  const firstReturn = tracks.findIndex((t) => t.kind === 'return')
  const index = after >= 0 ? after + 1 : firstReturn >= 0 ? firstReturn : tracks.length
  return [...tracks.slice(0, index), ...added, ...tracks.slice(index)]
}

/** A lane that sounds like its source: same fader, pan, effects and instrument. */
function laneLike(source: Track, suffix: string): Track {
  const base = source.name.replace(/\s*\((moved|copy)\)$/, '')
  return {
    ...source,
    id: uid(),
    name: `${base} (${suffix})`,
    muted: false,
    soloed: source.soloed,
    armed: false,
    instrument: source.instrument && { ...source.instrument, id: uid() },
    devices: copyDevices(source.devices, uid),
  }
}

function updateDevices(s: ProjectData, owner: DeviceOwner, fn: (devices: Device[]) => Device[]): Partial<ProjectData> {
  if (owner === 'master') return { masterDevices: fn(s.masterDevices) }
  return { tracks: s.tracks.map((t) => (t.id === owner ? { ...t, devices: fn(t.devices) } : t)) }
}

export const useProjectStore = create<ProjectState>()(
  temporal<ProjectState, [], [], ProjectData>(
    (set, get) => ({
      ...emptyProject(),

      edit: (patch) => set((s) => patch(s)),

      setBpm: (bpm) =>
        set((s) => {
          if (!(bpm >= 20 && bpm <= 400) || bpm === s.bpm) return s
          const k = s.bpm / bpm
          // Automation belongs to its track's material: it stays put over plain audio.
          const musical = new Set(s.tracks.filter((t) => t.kind === 'midi').map((t) => t.id))
          return {
            bpm,
            clips: s.clips.map((c) => retimeClip(c, s.bpm, bpm)),
            sessionClips: s.sessionClips.map((c) => ({ ...retimeClip(c, s.bpm, bpm), timelineStart: 0 })),
            automation: s.automation.map((l) =>
              musical.has(l.trackId) ? { ...l, points: l.points.map((p) => ({ ...p, t: p.t * k })) } : l,
            ),
          }
        }),

      addTrack: (track, clips = [], afterTrackId) =>
        set((s) => {
          const count = s.tracks.filter((t) => t.kind !== 'return').length
          const color = track.color ?? TRACK_COLORS[count % TRACK_COLORS.length]
          return { tracks: insertTracks(s.tracks, [{ ...track, color }], afterTrackId), clips: [...s.clips, ...clips] }
        }),

      updateTrack: (trackId, patch) =>
        set((s) => ({ tracks: s.tracks.map((t) => (t.id === trackId ? { ...t, ...patch } : t)) })),

      removeTrack: (trackId) =>
        set((s) => ({
          tracks: s.tracks.filter((t) => t.id !== trackId),
          clips: s.clips.filter((c) => c.trackId !== trackId),
          sessionClips: s.sessionClips.filter((c) => c.trackId !== trackId),
          automation: s.automation.filter((l) => l.trackId !== trackId && l.target !== `send:${trackId}`),
        })),

      duplicateTrack: (trackId) =>
        set((s) => {
          const source = s.tracks.find((t) => t.id === trackId)
          if (!source) return s
          const copy = laneLike(source, 'copy')
          const own = <T extends Clip>(list: T[]) =>
            list.filter((c) => c.trackId === trackId).map((c) => ({ ...c, id: uid(), trackId: copy.id }))
          return {
            tracks: insertTracks(s.tracks, [copy], trackId),
            clips: [...s.clips, ...own(s.clips)],
            sessionClips: [...s.sessionClips, ...own(s.sessionClips)],
          }
        }),

      moveTrack: (trackId, toIndex) =>
        set((s) => {
          const track = s.tracks.find((t) => t.id === trackId)
          if (!track) return s
          const rest = s.tracks.filter((t) => t.id !== trackId)
          const firstReturn = rest.findIndex((t) => t.kind === 'return')
          const max = firstReturn < 0 ? rest.length : firstReturn
          rest.splice(track.kind === 'return' ? rest.length : Math.max(0, Math.min(max, toIndex)), 0, track)
          return { tracks: rest }
        }),

      setSend: (trackId, returnId, level) =>
        set((s) => ({
          tracks: s.tracks.map((t) => (t.id === trackId ? { ...t, sends: { ...t.sends, [returnId]: level } } : t)),
        })),

      updateClip: (clipId, patch) =>
        set((s) =>
          s.clips.some((c) => c.id === clipId)
            ? { clips: s.clips.map((c) => (c.id === clipId ? { ...c, ...patch } : c)) }
            : { sessionClips: s.sessionClips.map((c) => (c.id === clipId ? { ...c, ...patch } : c)) },
        ),

      addClips: (clips) => set((s) => ({ clips: [...s.clips, ...clips] })),

      removeClips: (ids) => set((s) => ({ clips: s.clips.filter((c) => !ids.includes(c.id)) })),

      trimClipLeft: (clipId, newStart) =>
        set((s) => ({
          clips: s.clips.map((c) => {
            if (c.id !== clipId) return c
            // Audio can't be pulled out past its first sample; MIDI content just loops backwards.
            const earliest = c.midi ? 0 : Math.max(0, c.timelineStart - c.bufferOffset)
            const start = Math.min(Math.max(earliest, newStart), clipEnd(c) - MIN_CLIP_DURATION)
            const delta = start - c.timelineStart
            return {
              ...c,
              timelineStart: start,
              duration: c.duration - delta,
              bufferOffset: c.midi ? 0 : c.bufferOffset + delta,
              midi: c.midi && {
                ...c.midi,
                offsetBeats: mod(c.midi.offsetBeats + (delta * s.bpm) / 60, c.midi.lengthBeats),
              },
            }
          }),
        })),

      trimClipRight: (clipId, newEnd) =>
        set((s) => ({
          clips: s.clips.map((c) => {
            if (c.id !== clipId) return c
            const source = c.midi ? undefined : bufferCache.get(c.bufferId)
            const longest = source ? source.duration * (c.stretch ?? 1) - c.bufferOffset : Infinity
            return { ...c, duration: Math.min(longest, Math.max(MIN_CLIP_DURATION, newEnd - c.timelineStart)) }
          }),
        })),

      splitClip: (clipId, at) =>
        set((s) => ({
          clips: s.clips.flatMap((c) => (c.id === clipId ? splitAt([c], null, at, s.bpm) : [c])),
        })),

      splitAllAt: (at) => set((s) => ({ clips: splitAt(s.clips, null, at, s.bpm) })),

      silenceRange: (trackIds, a, b) =>
        set((s) => {
          const { inside, outside } = carve(s.clips, trackIds, a, b, s.bpm)
          return { clips: [...outside, ...inside.map((c) => ({ ...c, muted: true }))] }
        }),

      deleteRange: (trackIds, a, b) => set((s) => ({ clips: carve(s.clips, trackIds, a, b, s.bpm).outside })),

      rangeToNewTracks: (trackIds, a, b, keep) =>
        set((s) => {
          const { inside, outside } = carve(s.clips, trackIds, a, b, s.bpm)
          if (!inside.length) return s
          let tracks = s.tracks
          const moved: Clip[] = []
          for (const id of trackIds) {
            const mine = inside.filter((c) => c.trackId === id)
            const source = s.tracks.find((t) => t.id === id)
            if (!mine.length || !source) continue
            const lane = laneLike(source, keep ? 'copy' : 'moved')
            tracks = insertTracks(tracks, [lane], id)
            moved.push(...mine.map((c) => ({ ...c, trackId: lane.id, muted: false })))
          }
          return { tracks, clips: [...(keep ? s.clips : outside), ...moved] }
        }),

      duplicateRange: (trackIds, a, b) => {
        const s = get()
        if (trackIds.some((id) => overlapsAny(s.clips, id, b, b + (b - a)))) {
          s.rangeToNewTracks(trackIds, a, b, true)
          return
        }
        set((p) => ({
          clips: [
            ...p.clips,
            ...carve(p.clips, trackIds, a, b, p.bpm).inside.map((c) => ({ ...c, timelineStart: c.timelineStart + b - a })),
          ],
        }))
      },

      duplicateClip: (clipId) => {
        const s = get()
        const clip = s.clips.find((c) => c.id === clipId)
        if (!clip) return null
        const id = uid()
        const start = clipEnd(clip)
        if (!overlapsAny(s.clips, clip.trackId, start, start + clip.duration)) {
          set((p) => ({ clips: [...p.clips, { ...clip, id, timelineStart: start }] }))
          return id
        }
        s.rangeToNewTracks([clip.trackId], clip.timelineStart, clipEnd(clip), true)
        return null
      },

      moveClip: (clipId, start, trackId) =>
        set((s) => {
          const clip = s.clips.find((c) => c.id === clipId)
          if (!clip) return s
          const target = trackId ?? clip.trackId
          const at = Math.max(0, start)
          if (!overlapsAny(s.clips, target, at, at + clip.duration, clipId)) {
            return { clips: s.clips.map((c) => (c.id === clipId ? { ...c, trackId: target, timelineStart: at } : c)) }
          }
          const lane = laneLike(s.tracks.find((t) => t.id === target)!, 'moved')
          return {
            tracks: insertTracks(s.tracks, [lane], target),
            clips: s.clips.map((c) => (c.id === clipId ? { ...c, trackId: lane.id, timelineStart: at } : c)),
          }
        }),

      clipToNewTrack: (clipId) =>
        set((s) => {
          const clip = s.clips.find((c) => c.id === clipId)
          const source = clip && s.tracks.find((t) => t.id === clip.trackId)
          if (!clip || !source) return s
          const lane = laneLike(source, 'moved')
          return {
            tracks: insertTracks(s.tracks, [lane], source.id),
            clips: s.clips.map((c) => (c.id === clipId ? { ...c, trackId: lane.id } : c)),
          }
        }),

      cropSong: (start, end) =>
        set((s) => {
          const lo = Math.max(0, Math.min(start, end))
          const hi = Math.max(start, end)
          if (hi - lo < MIN_CLIP_DURATION) return s
          return {
            clips: s.clips
              .filter((c) => Math.min(clipEnd(c), hi) - Math.max(c.timelineStart, lo) >= MIN_CLIP_DURATION)
              .map((c) => sliceClip(c, lo, hi, s.bpm, c.id))
              .map((c) => ({ ...c, timelineStart: c.timelineStart - lo })),
            automation: s.automation.map((l) => ({ ...l, points: l.points.map((p) => ({ ...p, t: Math.max(0, p.t - lo) })) })),
          }
        }),

      setWarp: (clipId, sourceBpm) =>
        set((s) => ({
          clips: s.clips.map((c) => (c.id === clipId ? warpClip(c, sourceBpm, s.bpm) : c)),
          sessionClips: s.sessionClips.map((c) => (c.id === clipId ? warpClip(c, sourceBpm, s.bpm) : c)),
        })),

      setNotes: (clipId, notes) => {
        const s = get()
        const clip = s.clips.find((c) => c.id === clipId) ?? s.sessionClips.find((c) => c.id === clipId)
        if (clip?.midi) s.updateClip(clipId, { midi: { ...clip.midi, notes } })
      },

      setMidiLength: (clipId, beats) =>
        set((s) => {
          const resize = <T extends Clip>(c: T): T => {
            if (c.id !== clipId || !c.midi) return c
            const seconds = (b: number) => (b * 60) / s.bpm
            const wasWhole = Math.abs(c.duration - seconds(c.midi.lengthBeats)) < 0.01
            return {
              ...c,
              duration: wasWhole ? seconds(beats) : c.duration,
              midi: { ...c.midi, lengthBeats: beats, offsetBeats: mod(c.midi.offsetBeats, beats) },
            }
          }
          return { clips: s.clips.map(resize), sessionClips: s.sessionClips.map(resize) }
        }),

      addSessionClip: (clip) =>
        set((s) => ({
          sessionClips: [
            ...s.sessionClips.filter((c) => c.trackId !== clip.trackId || c.sceneId !== clip.sceneId),
            { ...clip, timelineStart: 0 },
          ],
        })),

      removeSessionClip: (clipId) => set((s) => ({ sessionClips: s.sessionClips.filter((c) => c.id !== clipId) })),

      addDevice: (owner, device, index) =>
        set((s) =>
          updateDevices(s, owner, (list) => insertDevice(list, device, index)),
        ),

      updateDevice: (owner, deviceId, patch) =>
        set((s) => {
          const apply = (d: Device) => (d.id === deviceId ? { ...d, ...patch } : d)
          if (owner === 'master') return { masterDevices: s.masterDevices.map(apply) }
          return {
            tracks: s.tracks.map((t) =>
              t.id === owner ? { ...t, instrument: t.instrument && apply(t.instrument), devices: t.devices.map(apply) } : t,
            ),
          }
        }),

      setParam: (owner, deviceId, param, value) => {
        const s = get()
        const track = s.tracks.find((t) => t.id === owner)
        const devices = owner === 'master' ? s.masterDevices : [...(track?.devices ?? []), ...(track?.instrument ? [track.instrument] : [])]
        const device = devices.find((d) => d.id === deviceId)
        if (device) s.updateDevice(owner, deviceId, { params: { ...device.params, [param]: value } })
      },

      removeDevice: (owner, deviceId) =>
        set((s) => {
          const list = owner === 'master' ? s.masterDevices : (s.tracks.find((t) => t.id === owner)?.devices ?? [])
          const gone = withContents(list, deviceId)
          return {
            ...updateDevices(s, owner, (all) => all.filter((d) => !gone.includes(d.id))),
            automation: s.automation.filter((l) => !gone.some((id) => l.target.startsWith(`dev:${id}:`))),
          }
        }),

      editDevices: (owner, change) => set((s) => updateDevices(s, owner, change)),

      moveDevice: (owner, deviceId, toIndex) =>
        set((s) =>
          updateDevices(s, owner, (list) => reorderDevice(list, deviceId, toIndex)),
        ),

      setAutomation: (trackId, target, points) =>
        set((s) => {
          const sorted = [...points].sort((a, b) => a.t - b.t)
          const exists = s.automation.some((l) => l.trackId === trackId && l.target === target)
          return {
            automation: exists
              ? s.automation.map((l) => (l.trackId === trackId && l.target === target ? { ...l, points: sorted } : l))
              : [...s.automation, { id: uid(), trackId, target, points: sorted }],
          }
        }),

      removeAutomation: (trackId, target) =>
        set((s) => ({ automation: s.automation.filter((l) => l.trackId !== trackId || l.target !== target) })),
    }),
    {
      limit: 100,
      partialize: projectData,
      equality: sameData,
      handleSet: (handleSet) => (pastState, replace) => {
        if (coalescing) {
          if (coalescedThisSession) return
          coalescedThisSession = true
        }
        handleSet(pastState, replace)
      },
    },
  ),
)

export const undo = (): void => useProjectStore.temporal.getState().undo()
export const redo = (): void => useProjectStore.temporal.getState().redo()

/** Swap in a whole project. Not undoable: history from another song would make no sense here. */
export function loadProjectData(data: ProjectData): void {
  useProjectStore.setState(projectData(data))
  useProjectStore.temporal.getState().clear()
}

export function findClip(clipId: string | null): Clip | SessionClip | null {
  const s = useProjectStore.getState()
  return s.clips.find((c) => c.id === clipId) ?? s.sessionClips.find((c) => c.id === clipId) ?? null
}

export { makeTrack }
