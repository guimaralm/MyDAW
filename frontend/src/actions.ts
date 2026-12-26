import { audioEngine, type Take } from './audio-engine/AudioEngine'
import { bufferCache } from './audio-engine/bufferCache'
import { gmToPad, padToGm } from './audio-engine/devices/drumKits'
import { makeDevice } from './audio-engine/devices/presets'
import { RECORDED, recorded } from './audio-engine/devices/recorded'
import { renderMix } from './audio-engine/offlineRender'
import { swingDelayBeats } from './audio-engine/sequencer'
import { carve, clipEnd, occurrences, uid } from './lib/clipOps'
import { parseMidi, readZip, writeMidi, type ParsedMidi } from './lib/midiFile'
import { instrumentFor } from './lib/midiInstruments'
import { guessLoopBpm } from './lib/music'
import { emptyProject, makeAudioClip, makeMidiClip, makeTrack } from './lib/project'
import { detectTempo } from './services/analysis'
import { audioBufferToMp3Blob, audioBufferToWavBlob, downloadBlob } from './services/exportEncoders'
import {
  dropWorkingCopy, findWorkingCopy, keepVersion, listVersions, loadProject, newVersionId, pruneVersions, savedAtOf, saveProject, workingId, type ProjectRecord,
} from './services/persistence'
import { claimTab, otherTabs, tabId } from './services/tab'
import { getStemUrl, pollJobUntilDone, submitSeparationJob } from './services/stemSeparationApi'
import { useMasteringStore } from './stores/masteringStore'
import { findClip, loadProjectData, projectData, useProjectStore } from './stores/projectStore'
import { useStemJobStore } from './stores/stemJobStore'
import { setUi, toast, useUiStore } from './stores/uiStore'
import type { Clip, Device, InstrumentType, Note, ProjectData, SessionClip, Track } from './types/project'

/**
 * Everything the user can do that involves more than one store. Components and keyboard
 * shortcuts call these, so each command behaves the same however it is reached.
 */

const project = () => useProjectStore.getState()
const ui = () => useUiStore.getState()
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

const beatSeconds = () => 60 / project().bpm
export const barSeconds = (): number => beatSeconds() * project().beatsPerBar

export function masteringSettings() {
  const { eqLowDb, eqMidDb, eqHighDb, compressorThreshold, compressorRatio, limiterCeilingDb, masterGainDb } = useMasteringStore.getState()
  return { eqLowDb, eqMidDb, eqHighDb, compressorThreshold, compressorRatio, limiterCeilingDb, masterGainDb }
}

// --- Wiring --------------------------------------------------------------------------------

/** Connect stores to the audio engine. Returns a function that undoes it. */
export function connectEngine(): () => void {
  audioEngine.setProject(projectData(project()))
  audioEngine.setMastering(masteringSettings())
  const applyUi = () => {
    const s = ui()
    audioEngine.loop = s.loop
    audioEngine.metronome = s.metronome
    audioEngine.launchQuantize = s.launchQuantize < 0 ? project().beatsPerBar : s.launchQuantize
  }
  applyUi()
  audioEngine.onEnded(() => setUi({ isPlaying: false }))
  audioEngine.onSessionChange((session) => setUi({ session, isPlaying: audioEngine.isPlaying() }))

  const leaving = () => {
    if (changed && document.visibilityState === 'hidden') void autosaveNow()
  }
  document.addEventListener('visibilitychange', leaving)
  const stop = [
    () => document.removeEventListener('visibilitychange', leaving),
    useProjectStore.subscribe((s, prev) => {
      if (projectKeys.every((k) => s[k] === prev[k])) return
      audioEngine.setProject(projectData(s))
      if (s.bpm !== prev.bpm) {
        const { loop } = ui()
        const k = prev.bpm / s.bpm
        if (loop.end > loop.start) setUi({ loop: { ...loop, start: loop.start * k, end: loop.end * k } })
      }
      applyUi()
      saveSoon()
    }),
    useMasteringStore.subscribe(() => {
      audioEngine.setMastering(masteringSettings())
      saveSoon()
    }),
    useUiStore.subscribe(applyUi),
    recorded.onFailure((message) => toast(message, true)),
    () => {
      window.clearTimeout(autosave)
      audioEngine.onEnded(null)
      audioEngine.onSessionChange(null)
    },
  ]
  return () => stop.forEach((f) => f())
}
const projectKeys = Object.keys(projectData(useProjectStore.getState())) as (keyof ProjectData)[]

let autosave = 0
function saveSoon(): void {
  changed = true
  window.clearTimeout(autosave)
  autosave = window.setTimeout(() => void autosaveNow(), 250)
}

// --- Transport -----------------------------------------------------------------------------

export function play(): void {
  audioEngine.resetIntegratedLufs()
  audioEngine.play()
  setUi({ isPlaying: true })
}

export function togglePlay(): void {
  if (ui().isRecording) finishRecording()
  if (audioEngine.isPlaying()) {
    audioEngine.pause()
    setUi({ isPlaying: false })
  } else play()
}

export function stop(): void {
  if (ui().isRecording) finishRecording()
  audioEngine.stop()
  setUi({ isPlaying: false })
}

export const seek = (seconds: number): void => audioEngine.seek(seconds)

export function toggleLoop(): void {
  const { loop, selection } = ui()
  if (!loop.enabled && selection) setUi({ loop: { enabled: true, start: selection.start, end: selection.end } })
  else if (!loop.enabled && loop.end - loop.start < 0.05) {
    const bar = barSeconds()
    const start = Math.floor(audioEngine.getCurrentTime() / bar + 1e-6) * bar
    setUi({ loop: { enabled: true, start, end: start + 4 * bar } })
  } else setUi({ loop: { ...loop, enabled: !loop.enabled } })
}

// --- Recording -----------------------------------------------------------------------------

export async function toggleRecord(): Promise<void> {
  if (ui().isRecording) {
    finishRecording()
    return
  }
  const armed = project().tracks.filter((t) => t.armed)
  const selected = project().tracks.find((t) => t.id === ui().selectedTrackId)
  if (!armed.length && ui().view === 'arrangement') {
    // Pressing record with nothing armed almost always means "record what I have selected".
    if (selected && selected.kind !== 'return') {
      project().updateTrack(selected.id, { armed: true })
      armed.push({ ...selected, armed: true })
    } else {
      toast('Arm a track first: press its ● button', true)
      return
    }
  }
  if (armed.some((t) => t.kind === 'audio')) {
    try {
      await audioEngine.openInput()
    } catch (e) {
      toast(`No microphone: ${errorText(e)}`, true)
      return
    }
  }
  audioEngine.startRecording(ui().metronome)
  setUi({ isRecording: true, isPlaying: true })
}

function finishRecording(): void {
  const take = audioEngine.finishRecording()
  setUi({ isRecording: false })
  if (take) commitTake(take)
}

function commitTake(take: Take): void {
  const s = project()
  const bps = s.bpm / 60
  const bar = barSeconds()
  const inserted: Clip[] = []

  const overdubs = new Map<string, Note[]>()
  const lanes = new Map<string, Take['notes']>()
  for (const n of take.notes) {
    if (n.sessionClipId) {
      const note: Note = { id: uid(), pitch: n.pitch, start: n.sessionBeat!, length: Math.max(0.05, (n.end - n.start) * bps), velocity: n.velocity }
      overdubs.set(n.sessionClipId, [...(overdubs.get(n.sessionClipId) ?? []), note])
    } else lanes.set(n.trackId, [...(lanes.get(n.trackId) ?? []), n])
  }

  for (const [trackId, notes] of lanes) {
    // Whole bars, so the new clip loops and duplicates cleanly.
    const start = Math.floor(Math.min(take.from, notes[0].start) / bar + 1e-3) * bar
    const end = Math.max(start + bar, Math.ceil(Math.max(...notes.map((n) => n.start)) / bar - 1e-3) * bar)
    const beats = (end - start) * bps
    inserted.push(
      makeMidiClip(trackId, start, beats, s.bpm, {
        name: 'Take',
        midi: {
          lengthBeats: beats,
          offsetBeats: 0,
          notes: notes.map((n) => ({
            id: uid(), pitch: n.pitch, start: (n.start - start) * bps, length: Math.max(0.05, (n.end - n.start) * bps), velocity: n.velocity,
          })),
        },
      }),
    )
  }

  if (take.audio) {
    const bufferId = uid()
    bufferCache.set(bufferId, take.audio.buffer)
    for (const t of s.tracks.filter((t) => t.armed && t.kind === 'audio')) {
      inserted.push(makeAudioClip(t.id, bufferId, take.audio.start, take.audio.buffer.duration, { name: 'Take' }))
    }
  }

  // What was launched in the Session becomes arrangement: Ableton's way of turning a jam into a song.
  for (const l of take.launches) {
    const { sceneId: _scene, loop, ...clip } = l.clip
    const length = l.end - l.start
    if (clip.midi) {
      inserted.push({ ...clip, id: uid(), timelineStart: l.start, duration: loop ? length : Math.min(length, clip.duration) })
      continue
    }
    for (let at = 0; at < (loop ? length : 1e-3); at += clip.duration) {
      inserted.push({ ...clip, id: uid(), timelineStart: l.start + at, duration: Math.min(clip.duration, length - at) })
    }
  }

  if (!inserted.length && !overdubs.size) return
  s.edit((p) => {
    let clips = p.clips
    // A take replaces what it was recorded over.
    for (const c of inserted) clips = carve(clips, [c.trackId], c.timelineStart, clipEnd(c), p.bpm).outside
    return {
      clips: [...clips, ...inserted],
      sessionClips: p.sessionClips.map((c) => {
        const add = overdubs.get(c.id)
        return add && c.midi ? { ...c, midi: { ...c.midi, notes: [...c.midi.notes, ...add] } } : c
      }),
    }
  })
  if (take.launches.length) {
    audioEngine.backToArrangement()
    toast('Session performance recorded into the arrangement')
  }
}

// --- Session -------------------------------------------------------------------------------

export function launchClip(clip: SessionClip): void {
  audioEngine.launch([{ trackId: clip.trackId, clipId: clip.id }])
  setUi({ isPlaying: true })
}
export function launchScene(sceneId: string): void {
  const s = project()
  const lanes = s.tracks.filter((t) => t.kind !== 'return')
  // Like Live: tracks with nothing in this scene stop.
  audioEngine.launch(
    lanes.map((t) => ({
      trackId: t.id,
      clipId: s.sessionClips.find((c) => c.trackId === t.id && c.sceneId === sceneId)?.id ?? null,
    })),
  )
  if (s.sessionClips.some((c) => c.sceneId === sceneId)) setUi({ isPlaying: true })
}
export const stopTrack = (trackId: string): void => audioEngine.launch([{ trackId, clipId: null }])
export const stopAllClips = (): void =>
  audioEngine.launch(project().tracks.map((t) => ({ trackId: t.id, clipId: null })))

export function createSessionClip(trackId: string, sceneId: string): void {
  const s = project()
  const track = s.tracks.find((t) => t.id === trackId)
  if (track?.kind !== 'midi') return
  const clip: SessionClip = { ...makeMidiClip(trackId, 0, s.beatsPerBar, s.bpm), sceneId, loop: true }
  s.addSessionClip(clip)
  setUi({ selectedClipId: clip.id, selectedTrackId: trackId, detail: 'clip' })
}

/** Copy an arrangement clip into the first free slot of its track, adding a scene if they're full. */
export function clipToSession(clipId: string): void {
  const clip = findClip(clipId)
  if (!clip) return
  project().edit((p) => {
    let scenes = p.scenes
    let scene = scenes.find((sc) => !p.sessionClips.some((c) => c.trackId === clip.trackId && c.sceneId === sc.id))
    if (!scene) {
      scene = { id: uid(), name: `${scenes.length + 1}` }
      scenes = [...scenes, scene]
    }
    return { scenes, sessionClips: [...p.sessionClips, { ...clip, id: uid(), timelineStart: 0, sceneId: scene.id, loop: true }] }
  })
  toast('Added to the Session')
}

/** Drop a Session clip on the timeline at the playhead. */
export function sessionClipToArrangement(clipId: string): void {
  const clip = findClip(clipId) as SessionClip | null
  if (!clip) return
  const { sceneId: _scene, loop: _loop, ...rest } = clip
  const bar = barSeconds()
  const start = Math.round(audioEngine.getCurrentTime() / bar) * bar
  project().addClips([{ ...rest, id: uid(), timelineStart: start }])
  toast('Added to the arrangement at the playhead')
}

// --- Tracks and clips ----------------------------------------------------------------------

export function addMidiTrack(device: Device = makeDevice('synth'), name?: string): string {
  const label = name ?? { synth: 'Synth', wave: 'Wave', kick: 'Kick', drums: 'Drums', sampler: 'Sampler', recorded: RECORDED[device.params.inst ?? 0]?.name }[device.type as InstrumentType]
  const track = makeTrack('midi', label, { instrument: device })
  project().addTrack(track)
  setUi({ selectedTrackId: track.id, detail: 'devices' })
  return track.id
}
export function addAudioTrack(): void {
  const count = project().tracks.filter((t) => t.kind === 'audio').length
  const track = makeTrack('audio', `Audio ${count + 1}`)
  project().addTrack(track)
  setUi({ selectedTrackId: track.id })
}
export function addReturnTrack(): void {
  const count = project().tracks.filter((t) => t.kind === 'return').length
  const track = makeTrack('return', `${String.fromCharCode(65 + count)} Return`)
  project().edit((p) => ({ tracks: [...p.tracks, track] }))
  setUi({ selectedTrackId: track.id, detail: 'devices' })
}

/** Load an instrument: onto the selected MIDI track, or a new one. */
export function loadInstrument(device: Device, trackId?: string | null, name?: string): void {
  const track = project().tracks.find((t) => t.id === trackId)
  if (track?.kind === 'midi') {
    project().updateTrack(track.id, { instrument: device })
    setUi({ selectedTrackId: track.id, detail: 'devices' })
  } else addMidiTrack(device, name)
}

export function createMidiClip(trackId: string, at: number): void {
  const s = project()
  const bar = barSeconds()
  const start = Math.floor(at / bar + 1e-6) * bar
  const next = Math.min(...s.clips.filter((c) => c.trackId === trackId && c.timelineStart > start - 1e-3).map((c) => c.timelineStart), start + bar)
  if (next - start < bar * 0.24) return
  const clip = makeMidiClip(trackId, start, s.beatsPerBar, s.bpm, { duration: next - start })
  s.addClips([clip])
  setUi({ selectedClipId: clip.id, selectedTrackId: trackId, detail: 'clip', selection: null })
}

export function deleteSelection(): void {
  const { selection, selectedClipId } = ui()
  if (selection) {
    project().deleteRange(selection.trackIds, selection.start, selection.end)
    setUi({ selection: null })
  } else if (selectedClipId) {
    if (project().clips.some((c) => c.id === selectedClipId)) project().removeClips([selectedClipId])
    else project().removeSessionClip(selectedClipId)
    setUi({ selectedClipId: null })
  }
}

export function copySelection(): void {
  const { selection, selectedClipId } = ui()
  const s = project()
  if (selection) {
    const { inside } = carve(s.clips, selection.trackIds, selection.start, selection.end, s.bpm)
    setUi({
      clipboard: {
        clips: inside.map((c) => ({ ...c, timelineStart: c.timelineStart - selection.start })),
        length: selection.end - selection.start,
      },
    })
  } else {
    const clip = findClip(selectedClipId)
    if (clip) setUi({ clipboard: { clips: [{ ...clip, timelineStart: 0 }], length: clip.duration } })
  }
}

/** Paste at the playhead on the original tracks, or on the selected one for a single clip. */
export function paste(): void {
  const { clipboard, selectedTrackId } = ui()
  if (!clipboard?.clips.length) return
  const s = project()
  const at = audioEngine.getCurrentTime()
  const sources = new Set(clipboard.clips.map((c) => c.trackId))
  const target = s.tracks.find((t) => t.id === selectedTrackId)
  const kind = clipboard.clips[0].midi ? 'midi' : 'audio'
  const retarget = sources.size === 1 && target?.kind === kind ? target.id : null
  const pasted = clipboard.clips
    .map((c) => ({ ...c, id: uid(), trackId: retarget ?? c.trackId, timelineStart: at + c.timelineStart }))
    .filter((c) => s.tracks.some((t) => t.id === c.trackId))
  s.edit((p) => {
    let clips = p.clips
    for (const id of new Set(pasted.map((c) => c.trackId))) clips = carve(clips, [id], at, at + clipboard.length, p.bpm).outside
    return { clips: [...clips, ...pasted] }
  })
  audioEngine.seek(at + clipboard.length)
}

export function duplicateSelection(): void {
  const { selection, selectedClipId } = ui()
  if (selection) {
    project().duplicateRange(selection.trackIds, selection.start, selection.end)
  } else if (selectedClipId) {
    const id = project().duplicateClip(selectedClipId)
    if (id) setUi({ selectedClipId: id })
  }
}

/** Turn a piece of audio into a playable instrument on its own track. */
export function clipToSampler(clipId: string, range?: { start: number; end: number }): void {
  const clip = findClip(clipId)
  const buffer = clip && bufferCache.get(clip.bufferId)
  if (!clip || !buffer) return
  const stretch = clip.stretch ?? 1
  const from = clip.bufferOffset + (range ? Math.max(0, range.start - clip.timelineStart) : 0)
  const to = range ? Math.min(clip.duration, range.end - clip.timelineStart) + clip.bufferOffset : clip.bufferOffset + clip.duration
  // Cut the piece out for real: the sampler shouldn't drag a whole song along.
  const first = Math.floor((from / stretch) * buffer.sampleRate)
  const length = Math.max(1, Math.min(buffer.length - first, Math.ceil(((to - from) / stretch) * buffer.sampleRate)))
  const piece = new AudioBuffer({ numberOfChannels: buffer.numberOfChannels, length, sampleRate: buffer.sampleRate })
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) piece.copyToChannel(buffer.getChannelData(ch).slice(first, first + length), ch)
  const bufferId = uid()
  bufferCache.set(bufferId, piece)
  const track = project().tracks.find((t) => t.id === clip.trackId)
  addMidiTrack({ ...makeDevice('sampler'), bufferId, sampleName: track?.name ?? 'Sample' }, `${track?.name.split(' · ').pop() ?? 'Sample'} sampler`)
  toast('Play it with your keyboard: press M for the typing keyboard')
}

/** Find a song's tempo, set the project to it, and line its beats up with the grid. */
export async function matchProjectTempo(clipId: string): Promise<void> {
  const clip = findClip(clipId)
  const buffer = clip && bufferCache.get(clip.bufferId)
  if (!clip || !buffer) return
  toast('Listening for the tempo…')
  try {
    const found = await detectTempo(buffer)
    if (!found) {
      toast("Couldn't find a steady beat in this clip", true)
      return
    }
    const s = project()
    s.edit((p) => {
      const beat = 60 / found.bpm
      const phase = clip.timelineStart - clip.bufferOffset + found.firstBeat
      const shift = (((-phase % beat) + beat) % beat)
      const nudge = shift < 0.004 || beat - shift < 0.004 ? 0 : shift
      return { clips: p.clips.map((c) => (c.midi || c.warpBpm ? c : { ...c, timelineStart: c.timelineStart + nudge })) }
    })
    s.setBpm(found.bpm)
    toast(`Project tempo set to ${found.bpm} BPM`)
  } catch (e) {
    toast(errorText(e), true)
  }
}

/** Warp a clip so it follows the project tempo, working out its own tempo first. */
export async function enableWarp(clipId: string): Promise<void> {
  const clip = findClip(clipId)
  const buffer = clip && bufferCache.get(clip.bufferId)
  if (!clip || !buffer) return
  const s = project()
  if (buffer.duration < 20) {
    s.setWarp(clipId, guessLoopBpm(buffer.duration, s.bpm, s.beatsPerBar))
    return
  }
  toast('Listening for the tempo…')
  try {
    const found = await detectTempo(buffer)
    s.setWarp(clipId, found?.bpm ?? s.bpm)
    toast(found ? `Warped from ${found.bpm} BPM` : 'No steady beat found: set the clip tempo by hand', !found)
  } catch (e) {
    toast(errorText(e), true)
  }
}

/** Play a track from a recording of itself, so its instrument and effects can rest. */
export async function freezeTrack(trackId: string): Promise<void> {
  const s = project()
  const track = s.tracks.find((t) => t.id === trackId)
  if (!track || s.tracks.some((t) => t.freezes === trackId)) return
  const buffer = await renderMix(projectData(s), masteringSettings(), { soloTrackId: trackId, dry: true })
  const bufferId = uid()
  bufferCache.set(bufferId, buffer)
  const stand = makeTrack('audio', `${track.name} (frozen)`, { color: track.color, freezes: trackId, muted: track.muted })
  project().edit((p) => {
    const at = p.tracks.findIndex((t) => t.id === trackId) + 1
    const tracks = p.tracks.map((t) => (t.id === trackId ? { ...t, muted: true } : t))
    return { tracks: [...tracks.slice(0, at), stand, ...tracks.slice(at)], clips: [...p.clips, makeAudioClip(stand.id, bufferId, 0, buffer.duration, { name: stand.name })] }
  })
}
export function unfreezeTrack(trackId: string): void {
  const stand = project().tracks.find((t) => t.freezes === trackId)
  if (!stand) return
  project().edit((p) => ({
    tracks: p.tracks.filter((t) => t.id !== stand.id).map((t) => (t.id === trackId ? { ...t, muted: stand.muted } : t)),
    clips: p.clips.filter((c) => c.trackId !== stand.id), automation: p.automation.filter((l) => l.trackId !== stand.id),
  }))
}

export async function bounceTrack(trackId: string): Promise<void> {
  const s = project()
  const track = s.tracks.find((t) => t.id === trackId)
  if (!track) return
  toast('Rendering…')
  try {
    const buffer = await renderMix(projectData(s), masteringSettings(), { soloTrackId: trackId })
    const bufferId = uid()
    bufferCache.set(bufferId, buffer)
    const audio = makeTrack('audio', `${track.name} audio`, { color: track.color })
    project().edit((p) => {
      const at = p.tracks.findIndex((t) => t.id === trackId) + 1
      const tracks = p.tracks.map((t) => (t.id === trackId ? { ...t, muted: true } : t))
      return {
        tracks: [...tracks.slice(0, at), audio, ...tracks.slice(at)],
        clips: [...p.clips, makeAudioClip(audio.id, bufferId, 0, buffer.duration)],
      }
    })
    toast('Bounced to audio; the original is muted')
  } catch (e) {
    toast(errorText(e), true)
  }
}

// --- Importing -----------------------------------------------------------------------------

export interface DropTarget {
  trackId?: string
  /** Timeline seconds. */
  at?: number
  /** Session slot instead of the timeline. */
  sceneId?: string
}

const isMidiName = (name: string) => /\.(mid|midi)$/i.test(name)
const baseName = (name: string) => name.split('/').pop()!.replace(/\.[^.]+$/, '')
const isPristine = () => {
  const s = project()
  return s.clips.length === 0 && s.sessionClips.length === 0
}

/** Import audio, MIDI and zipped packs of either. */
export async function importFiles(files: File[], target: DropTarget = {}): Promise<void> {
  const midi: { name: string; data: ArrayBuffer }[] = []
  const audio: { name: string; data: ArrayBuffer }[] = []
  const failed: string[] = []
  for (const file of files) {
    try {
      const data = await file.arrayBuffer()
      if (isMidiName(file.name)) midi.push({ name: file.name, data })
      else if (/\.zip$/i.test(file.name)) {
        const inside = await readZip(data)
        const parts = inside.filter((f) => isMidiName(f.name) && !f.name.startsWith('__MACOSX'))
        midi.push(...parts)
        // A pack with both holds the same music twice; the editable version wins.
        if (!parts.length) audio.push(...inside.filter((f) => /\.(wav|mp3|flac|ogg|m4a|aiff?)$/i.test(f.name) && !f.name.startsWith('__MACOSX')))
      } else audio.push({ name: file.name, data })
    } catch (e) {
      failed.push(`${file.name}: ${errorText(e)}`)
    }
  }
  if (midi.length) {
    const parsed: { name: string; midi: ParsedMidi }[] = []
    for (const m of midi) {
      try {
        parsed.push({ name: baseName(m.name), midi: parseMidi(m.data) })
      } catch (e) {
        failed.push(`${m.name}: ${errorText(e)}`)
      }
    }
    if (parsed.length) importMidi(parsed, target)
  }
  for (const a of audio) {
    try {
      importAudio(baseName(a.name), await audioEngine.decode(a.data), target)
    } catch {
      failed.push(`${a.name}: not an audio file this browser can read`)
    }
  }
  if (failed.length) toast(failed.join(' · '), true)
}

function importAudio(name: string, buffer: AudioBuffer, target: DropTarget): void {
  const s = project()
  const bufferId = uid()
  bufferCache.set(bufferId, buffer)
  const existing = s.tracks.find((t) => t.id === target.trackId && t.kind === 'audio')
  const track = existing ?? makeTrack('audio', name)
  if (!existing) s.addTrack(track)
  const clip = makeAudioClip(track.id, bufferId, target.at ?? 0, buffer.duration, { name })
  if (target.sceneId) {
    s.addSessionClip({ ...clip, sceneId: target.sceneId, loop: buffer.duration < 30 })
    // Loops are useless in the grid unless they run in time with everything else.
    if (buffer.duration < 20) s.setWarp(clip.id, guessLoopBpm(buffer.duration, s.bpm, s.beatsPerBar))
  } else s.addClips([clip])
  setUi({ selectedTrackId: track.id, selectedClipId: clip.id })
}

function importMidi(files: { name: string; midi: ParsedMidi }[], target: DropTarget): void {
  const s = project()
  const first = files.find((f) => f.midi.bpm !== null)?.midi
  // An empty project takes on the file's tempo; otherwise the music fits the project.
  if (isPristine() && first?.bpm) {
    s.setBpm(first.bpm)
    if (first.beatsPerBar && Number.isInteger(first.beatsPerBar)) s.edit(() => ({ beatsPerBar: first.beatsPerBar! }))
  }
  const { bpm, beatsPerBar } = project()
  const bars = (beats: number) => Math.max(beatsPerBar, Math.ceil(beats / beatsPerBar - 1e-3) * beatsPerBar)

  const songs = files.filter((f) => f.midi.tracks.length > 1)
  const loops = files.filter((f) => f.midi.tracks.length === 1)
  const created: Track[] = []
  const clips: Clip[] = []
  const sessionClips: SessionClip[] = []

  // A single part dropped on a MIDI track plays that track's instrument.
  const dropped = s.tracks.find((t) => t.id === target.trackId && t.kind === 'midi')
  const trackFor = (part: ParsedMidi['tracks'][number], fallback: string): Track => {
    if (dropped && files.length === 1 && files[0].midi.tracks.length === 1) return dropped
    const name = /^MIDI \d+$/.test(part.name) ? fallback : part.name
    const same = created.find((t) => t.name === name)
    if (same) return same
    const { device, color } = instrumentFor({ ...part, name })
    const track = makeTrack('midi', name, { instrument: device, color, volume: 0.8 })
    created.push(track)
    return track
  }
  const contentOf = (part: ParsedMidi['tracks'][number], file: ParsedMidi) => {
    const last = Math.max(...part.notes.map((n) => n.start + n.length))
    // Trust the file's own length when it sits on the grid: a 7-step loop should stay 7 steps.
    const exact = Math.abs(file.lengthBeats * 4 - Math.round(file.lengthBeats * 4)) < 0.02 && file.lengthBeats >= last - 0.1
    return {
      lengthBeats: exact ? Math.round(file.lengthBeats * 4) / 4 : bars(last),
      offsetBeats: 0,
      notes: part.notes.map(({ pitch, start, length, velocity }) => ({ id: uid(), pitch: part.isDrums ? gmToPad(pitch) : pitch, start, length, velocity })),
    }
  }

  const at = target.at ?? 0
  for (const { name, midi } of songs) {
    for (const part of midi.tracks) {
      const content = contentOf(part, midi)
      clips.push(makeMidiClip(trackFor(part, name).id, at, content.lengthBeats, bpm, { name: part.name, midi: content }))
    }
  }
  const longest = Math.max(0, ...loops.map((f) => bars(f.midi.lengthBeats)))
  for (const { name, midi } of loops) {
    const part = midi.tracks[0]
    const content = contentOf(part, midi)
    const track = trackFor(part, name)
    const isLoop = content.lengthBeats <= 16 * beatsPerBar
    const clip = makeMidiClip(track.id, at, content.lengthBeats, bpm, { name, midi: content })
    // With a full song in the same import, the loops belong in the Session.
    if (!songs.length && !target.sceneId) clips.push({ ...clip, duration: ((isLoop ? longest : content.lengthBeats) * 60) / bpm })
    if (isLoop || target.sceneId) {
      const free = s.scenes.find((sc) => !project().sessionClips.some((c) => c.trackId === track.id && c.sceneId === sc.id))
      const sceneId = target.sceneId ?? free?.id
      if (sceneId) sessionClips.push({ ...clip, id: uid(), timelineStart: 0, sceneId, loop: true })
    }
  }

  s.edit((p) => {
    const firstReturn = p.tracks.findIndex((t) => t.kind === 'return')
    const index = firstReturn < 0 ? p.tracks.length : firstReturn
    let kept = p.clips
    if (dropped) for (const c of clips) if (c.trackId === dropped.id) kept = carve(kept, [dropped.id], c.timelineStart, clipEnd(c), p.bpm).outside
    const replaced = p.sessionClips.filter((c) => !sessionClips.some((n) => n.trackId === c.trackId && n.sceneId === c.sceneId))
    return {
      tracks: [...p.tracks.slice(0, index), ...created, ...p.tracks.slice(index)],
      clips: [...kept, ...clips],
      sessionClips: [...replaced, ...sessionClips],
    }
  })
  const focus = clips[0] ?? sessionClips[0]
  setUi({ selectedTrackId: focus.trackId, selectedClipId: focus.id, detail: 'clip' })
  const count = files.reduce((n, f) => n + f.midi.tracks.length, 0)
  toast(`Imported ${count} MIDI part${count === 1 ? '' : 's'}`)
}

/** Send songs to the separation service and bring each stem in as its own track. */
export async function importAsStems(files: File[]): Promise<void> {
  const jobs = useStemJobStore.getState()
  for (const file of files) {
    const localId = uid()
    jobs.addJob({ id: localId, fileName: file.name, status: 'uploading' })
    try {
      const job = await submitSeparationJob(file)
      jobs.updateJob(localId, { status: job.status })
      const done = await pollJobUntilDone(job.job_id, { onUpdate: (j) => jobs.updateJob(localId, { status: j.status }) })
      if (done.status === 'error') {
        jobs.updateJob(localId, { status: 'error', error: done.error ?? 'unknown error' })
        continue
      }
      const added: { track: Track; clip: Clip }[] = []
      for (const stem of done.stems ?? []) {
        const res = await fetch(getStemUrl(done.job_id, stem))
        const buffer = await audioEngine.decode(await res.arrayBuffer())
        const bufferId = uid()
        bufferCache.set(bufferId, buffer)
        const track = makeTrack('audio', `${file.name} · ${stem}`)
        added.push({ track, clip: makeAudioClip(track.id, bufferId, 0, buffer.duration) })
      }
      project().edit((p) => {
        const at = p.tracks.findIndex((t) => t.kind === 'return')
        const index = at < 0 ? p.tracks.length : at
        return {
          tracks: [...p.tracks.slice(0, index), ...added.map((a) => a.track), ...p.tracks.slice(index)],
          clips: [...p.clips, ...added.map((a) => a.clip)],
        }
      })
      jobs.removeJob(localId)
    } catch (e) {
      jobs.updateJob(localId, { status: 'error', error: errorText(e) })
    }
  }
}

/** Send a clip's whole recording to the separation service. */
export async function separateClip(clipId: string): Promise<void> {
  const clip = findClip(clipId)
  const buffer = clip && bufferCache.get(clip.bufferId)
  if (!clip || !buffer) return
  const name = `${(clip.name ?? 'song').replace(/[/\\]/g, '-')}.wav`
  await importAsStems([new File([audioBufferToWavBlob(buffer)], name, { type: 'audio/wav' })])
}

/** Load a sample file into a sampler or a drum pad. */
/** Onto a track's instrument, one of its pads, or another device that uses a recording. */
export async function loadSample(trackId: string, file: File, pad?: number, deviceId?: string): Promise<void> {
  const track = project().tracks.find((t) => t.id === trackId)
  const device = deviceId ? [track?.instrument, ...(track?.devices ?? project().masterDevices)].find((d) => d?.id === deviceId) : track?.instrument
  if (!device) return
  try {
    const buffer = await audioEngine.decode(await file.arrayBuffer())
    const bufferId = uid()
    bufferCache.set(bufferId, buffer)
    const name = baseName(file.name)
    project().updateDevice(trackId, device.id, pad === undefined
      ? { bufferId, sampleName: name, zones: undefined }
      : { pads: { ...device.pads, [pad]: { bufferId, name } } })
  } catch {
    toast(`${file.name}: not an audio file this browser can read`, true)
  }
}

// --- Projects ------------------------------------------------------------------------------

function resetView(): void {
  audioEngine.backToArrangement()
  audioEngine.stop()
  setUi({
    isPlaying: false, isRecording: false, selectedClipId: null, selectedTrackId: null, selection: null,
    detail: null, automationOpen: {}, loop: { enabled: false, start: 0, end: 0 },
  })
}

/** What the open song builds on: when its project was last written, by us or by someone else. */
let basedOn: number | null = null
/** Whether this tab has already put aside the version it found, before saving over it. */
let versionKept = false
let changed = false
/** The song as its project has it. Merely opening one doesn't rewrite it. */
let stored: unknown[] = []
const contents = () => {
  const s = project()
  return [...projectKeys.map((k) => s[k]), ...Object.values(masteringSettings())]
}
const isStored = () => contents().every((v, i) => v === stored[i])
let saving: Promise<unknown> = Promise.resolve()
/** Saves happen one after another, each with the song as it was when asked. */
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const run = saving.then(job)
  saving = run.catch(() => {})
  return run
}
const hasMusic = (d: ProjectData) => d.clips.length + d.sessionClips.length > 0

export function openProjectData(data: ProjectData, identity: { id: string; name: string } | null = null, songId: string = identity?.id ?? uid()): void {
  void putAway().catch((e) => toast(`Couldn't keep the last song: ${errorText(e)}`, true))
  resetView()
  loadProjectData(data)
  // Mastering belongs to a song: the next one shouldn't inherit it.
  useMasteringStore.setState(useMasteringStore.getInitialState())
  setUi({ project: identity, songId, savedAt: null })
  basedOn = null
  versionKept = false
  stored = contents()
}

/** Another song is about to take this one's place: keep it where it can be found again. */
function putAway(): Promise<unknown> {
  const data = projectData(project())
  if (ui().project) return isStored() ? Promise.resolve() : saveNow()
  if (!hasMusic(data)) return Promise.resolve()
  const mastering = masteringSettings()
  const { songId } = ui()
  return inTurn(async () => {
    await saveProject(newVersionId(), '', data, mastering, bufferCache.get, { id: songId, name: null, savedAt: null })
    await pruneVersions()
  })
}

export function newProject(): void {
  const data = emptyProject()
  const drums = makeTrack('midi', 'Drums', { instrument: makeDevice('drums'), color: '#ff5a46' })
  const synth = makeTrack('midi', 'Synth', { instrument: makeDevice('synth'), color: '#c084fc' })
  openProjectData({ ...data, tracks: [drums, synth, makeTrack('audio', 'Audio 1'), ...data.tracks] })
}

/** Save under a name. From then on the project keeps itself up to date. */
export async function save(name?: string): Promise<void> {
  const { project: current, songId } = ui()
  if (name) {
    if (current) await saveNow()
    // The first name keeps the song's id; "save as" starts another project.
    const identity = { id: current ? uid() : songId, name }
    setUi({ project: identity, songId: identity.id })
    basedOn = null
    versionKept = true
  }
  if (ui().project) await saveNow()
}

/** Store the working copy, and the project it belongs to if it has a name. */
export function saveNow(): Promise<void> {
  window.clearTimeout(autosave)
  const write = basedOn === null || !isStored()
  changed = false
  stored = contents()
  const data = projectData(project())
  const mastering = masteringSettings()
  const { songId } = ui()
  let identity = ui().project
  const stillOpen = () => ui().songId === songId
  return inTurn(async () => {
    const based = stillOpen() ? basedOn : null
    let savedAt = based
    if (identity && write) {
      const stored = await savedAtOf(identity.id)
      if (based !== null && stored === null) {
        // Deleted from the list meanwhile. What is open goes on, unsaved.
        identity = null
        if (stillOpen()) setUi({ project: null })
      } else if (based !== null && stored !== based) {
        identity = { id: uid(), name: `${identity.name} (copy)` }
        if (stillOpen()) setUi({ project: identity, songId: identity.id })
        toast(`This project was changed in another tab, so this one continues as "${identity.name}".`, true)
      } else if (stored !== null && !versionKept && stillOpen()) {
        await keepVersion(identity.id)
        versionKept = true
      }
      if (identity) savedAt = await saveProject(identity.id, identity.name, data, mastering, bufferCache.get)
    }
    const mine = !identity || ui().songId === identity.id
    if (mine) {
      basedOn = identity ? savedAt : null
      if (identity) setUi({ savedAt })
      if (data.tracks.some((t) => t.kind !== 'return')) {
        await saveProject(workingId(tabId()), identity?.name ?? '', data, mastering, bufferCache.get, { id: identity?.id ?? songId, name: identity?.name ?? null, savedAt: basedOn })
      }
    }
  })
}

async function autosaveNow(): Promise<void> {
  try {
    await saveNow()
  } catch (e) {
    changed = true
    stored = []
    toast(`Autosave failed: ${errorText(e)}`, true)
  }
}
/** Don't return until the latest change is safe. */
export const settleSaves = async (): Promise<void> => {
  if (changed) await autosaveNow()
  await saving
}

export async function open(id: string): Promise<boolean> {
  await settleSaves()
  const result = await loadProject(id)
  if (!result) return false
  const { record } = result
  for (const [bufferId, buffer] of result.buffers) bufferCache.set(bufferId, buffer)
  const isProject = !record.of
  const isWorkingCopy = record.of !== undefined && id.startsWith('autosave')
  const identity = isProject ? { id, name: record.name } : isWorkingCopy && record.of!.name ? { id: record.of!.id, name: record.of!.name } : null
  // An earlier version opens as a song of its own, so it never writes over the project it came from.
  openProjectData(result.data, id === 'autosave' ? null : identity, identity?.id ?? (isWorkingCopy ? record.of!.id : uid()))
  basedOn = isProject ? record.savedAt : isWorkingCopy ? record.of!.savedAt : null
  useMasteringStore.setState({ ...record.mastering, masterGainDb: record.mastering.masterGainDb ?? 0 })
  stored = contents()
  if (result.missing.length) toast(`${result.missing.length} of this project's recordings are missing from this browser. Those parts stay silent.`, true)
  return true
}

/** Pick up where this browser left off. */
export async function restoreLast(): Promise<void> {
  await claimTab()
  const found = await findWorkingCopy(await otherTabs(), tabId())
  if (found === 'elsewhere') return toast('Your last song is open in another tab.')
  if (!found || !(await open(found))) return
  await saveNow()
  if (found !== workingId(tabId())) await dropWorkingCopy(found)
}

export const versions = async (): Promise<ProjectRecord[]> => listVersions(await otherTabs(), tabId())
/** Keep the song as it is now, to come back to. */
export async function keepThisVersion(): Promise<void> {
  const { songId, project: named } = ui()
  const data = projectData(project())
  const mastering = masteringSettings()
  await inTurn(async () => {
    await saveProject(newVersionId(), named?.name ?? '', data, mastering, bufferCache.get, { id: songId, name: named?.name ?? null, savedAt: null })
    await pruneVersions()
  })
}

// --- Exporting -----------------------------------------------------------------------------

const fileName = () => ui().project?.name.replace(/[^\p{L}\p{N} _-]/gu, '') || 'mix'

export async function exportMix(format: 'wav' | 'mp3'): Promise<void> {
  try {
    const buffer = await renderMix(projectData(project()), masteringSettings())
    downloadBlob(format === 'wav' ? audioBufferToWavBlob(buffer) : await audioBufferToMp3Blob(buffer), `${fileName()}.${format}`)
  } catch (e) {
    toast(`Export failed: ${errorText(e)}`, true)
  }
}

export async function exportStems(): Promise<void> {
  const data = projectData(project())
  try {
    for (const t of data.tracks) {
      if (t.kind === 'return' || !data.clips.some((c) => c.trackId === t.id)) continue
      toast(`Rendering ${t.name}…`)
      const to = Math.max(...data.clips.map(clipEnd))
      const buffer = await renderMix(data, masteringSettings(), { soloTrackId: t.id, to })
      downloadBlob(audioBufferToWavBlob(buffer), `${fileName()} - ${t.name.replace(/[^\p{L}\p{N} _-]/gu, '')}.wav`)
    }
    toast('Stems exported')
  } catch (e) {
    toast(`Export failed: ${errorText(e)}`, true)
  }
}

export function exportMidi(): void {
  const { tracks, clips, bpm, beatsPerBar, swing } = project()
  const bps = bpm / 60
  let length = 0
  const parts = tracks
    .filter((t) => t.kind === 'midi')
    .map((t) => ({
      name: t.name,
      isDrums: t.instrument?.type === 'drums',
      notes: clips
        .filter((c) => c.trackId === t.id && c.midi && !c.muted)
        .flatMap((c) => {
          const origin = c.timelineStart * bps
          const beats = c.duration * bps
          length = Math.max(length, origin + beats)
          return occurrences(c.midi!, beats, 0, beats).map((o) => ({
            pitch: t.instrument?.type === 'drums' ? padToGm(o.note.pitch) : o.note.pitch,
            start: origin + o.at + swingDelayBeats(origin + o.at, swing),
            length: o.length,
            velocity: o.note.velocity,
          }))
        }),
    }))
    .filter((p) => p.notes.length)
  if (!parts.length) {
    toast('There are no MIDI clips in the arrangement to export', true)
    return
  }
  downloadBlob(new Blob([writeMidi(parts, bpm, beatsPerBar, length)], { type: 'audio/midi' }), `${fileName()}.mid`)
}
