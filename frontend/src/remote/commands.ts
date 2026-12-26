import {
  barSeconds, exportMidi, exportMix, exportStems, importFiles, launchClip, launchScene, masteringSettings, newProject, open, openProjectData,
  keepThisVersion, play, save, seek, stop, stopAllClips, stopTrack, togglePlay, versions,
} from '../actions'
import { audioEngine } from '../audio-engine/AudioEngine'
import { bufferCache } from '../audio-engine/bufferCache'
import { EFFECT_DEFS, INSTRUMENT_DEFS, deviceDef, isInstrument, type ParamDef } from '../audio-engine/devices/params'
import { EFFECT_PRESETS, KICK_PRESETS, SYNTH_PRESETS, WAVE_PRESETS, makeDevice, presetsFor } from '../audio-engine/devices/presets'
import { RECORDED, RECORDED_GROUPS, recorded, recordedFile } from '../audio-engine/devices/recorded'
import { automationTargets } from '../lib/automationTargets'
import { clipEnd, overlapsAny, quantizeNotes, uid } from '../lib/clipOps'
import { EXAMPLE_SONGS, buildSong } from '../lib/exampleSongs'
import { dbToLin, linToDb } from '../lib/music'
import { PAD_NAMES, pitchName, pitchOf, readPattern } from '../lib/pattern'
import { STYLES as POLISH_STYLES, type Role } from '../lib/polish'
import { makeMidiClip, makeTrack } from '../lib/project'
import { GROOVES, applyGroove, grooveOf } from '../lib/groove'
import { RACK_PRESETS, rackContents, rehouse } from '../lib/racks'
import { SCALES } from '../lib/scales'
import { STYLES, buildStyle } from '../lib/starters'
import { polish } from '../polishActions'
import { listProjects } from '../services/persistence'
import { AUDIO_COMMANDS } from './audioCommands'
import { SAMPLE_COMMANDS } from './sampleCommands'
import { findClip, findTrack, inSession, pick, project, round, short, songEnd, toBar, toSeconds, ui, type Args } from './lookup'
import { useMasteringStore } from '../stores/masteringStore'
import { asOneUndo, projectData, redo, undo, useProjectStore } from '../stores/projectStore'
import { setUi } from '../stores/uiStore'
import type { Clip, Device, Note, SessionClip, Track } from '../types/project'

/**
 * What a language model can do to the open project. Arguments arrive already checked against the
 * schemas in mcp/tools.js; what's checked here is whether they make sense for this project.
 * Bars count from 1, as on screen. Every command is one undo step.
 */
const kits = INSTRUMENT_DEFS.drums.params.find((p) => p.id === 'kit')!.options!

// --- Finding things ------------------------------------------------------------------------

/** A track's or the master's devices, instrument first. */
function chain(ref: string): { owner: string; devices: Device[] } {
  if (ref.toLowerCase() === 'master') return { owner: 'master', devices: project().masterDevices }
  const t = findTrack(ref)
  return { owner: t.id, devices: [...(t.instrument ? [t.instrument] : []), ...t.devices] }
}
/** By id, by type ("reverb"), or "instrument". */
function findDevice(trackRef: string, ref: string): { owner: string; device: Device } {
  const { owner, devices } = chain(trackRef)
  const found = devices.filter((d) => d.id === ref || (ref.length >= 8 && d.id.startsWith(ref)) || d.type === ref || (ref === 'instrument' && isInstrument(d.type)))
  if (found.length === 1) return { owner, device: found[0] }
  const list = devices.map((d) => `${d.type} (${short(d.id)})`).join(', ') || 'nothing'
  throw new Error(`${found.length ? `More than one device matches "${ref}"; use its id` : `No device "${ref}" there`}. On it: ${list}.`)
}

/** Which rack and chain an effect should go in. `on` is the track's devices as they are now. */
function chainFrom(owner: string, a: Args, moving?: Device): { rack: string; chain: number } {
  const racks = chain(owner).devices.filter((d) => d.type === 'rack')
  const rack = a.rack ? findDevice(owner, a.rack).device : (racks.find((r) => r.id === moving?.rack) ?? (racks.length === 1 ? racks[0] : null))
  if (!rack) throw new Error(racks.length ? `Say which rack: ${racks.map((r) => short(r.id)).join(', ')}.` : 'There is no rack there. Add one first with add_effect, type "rack".')
  if (rack.type !== 'rack') throw new Error(`${rack.type} is not a rack.`)
  return { rack: rack.id, chain: a.chain || 1 }
}

function checkParams(type: Device['type'], params: Record<string, number | string> = {}): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [id, value] of Object.entries(params)) {
    const def = deviceDef(type).params.find((p) => p.id === id)
    if (!def) throw new Error(`${type} has no parameter "${id}". It has: ${deviceDef(type).params.map((p) => p.id).join(', ')}.`)
    const v = typeof value === 'string' ? (def.options?.findIndex((o) => o.toLowerCase() === value.toLowerCase()) ?? -1) : value
    if (!(v >= def.min && v <= def.max) || (def.options && !Number.isInteger(v))) {
      throw new Error(`${type}.${id} can't be ${JSON.stringify(value)}. It takes ${describeRange(def)}.`)
    }
    out[id] = v
  }
  return out
}
const withCheckedLocks = (notes: Note[], track: Track) => notes.forEach((n) => n.locks && (n.locks = checkLocks(track, n.locks)))
/** Instrument settings one note may carry. */
function checkLocks(track: Track, locks: Record<string, number | string>): Record<string, number> {
  const type = track.instrument?.type ?? 'synth'
  if (type !== 'drums') return checkParams(type, locks)
  const odd = Object.keys(locks).find((k) => !['vol', 'tune', 'decay', 'pan'].includes(k) || typeof locks[k] !== 'number')
  if (odd) throw new Error(`A drum hit can have its own vol, tune, decay and pan, as numbers. Not "${odd}".`)
  return locks as Record<string, number>
}
const describeRange = (d: ParamDef) => (d.options ? d.options.map((o, i) => `${i} ${o}`).join(', ') : `${d.min} to ${d.max}${d.unit && d.unit !== '%' ? ` ${d.unit}` : ''}`)

function buildDevice(type: string, preset?: string, params?: Record<string, number | string>): Device {
  if (!isInstrument(type) && !(type in EFFECT_DEFS)) throw new Error(`No device "${type}". Instruments: ${Object.keys(INSTRUMENT_DEFS).join(', ')}. Effects: ${Object.keys(EFFECT_DEFS).join(', ')}.`)
  const kind = type as Device['type']
  let base: Record<string, number> = {}
  if (preset) {
    const presets = kind === 'recorded' ? RECORDED.map((r, inst) => ({ name: r.name, params: { inst } })) : kind === 'drums' ? kits.map((name, kit) => ({ name, params: { kit } })) : kind === 'rack' ? RACK_PRESETS : presetsFor(kind)
    const found = presets.find((p) => p.name.toLowerCase() === preset.toLowerCase())
    if (!found) throw new Error(`No ${kind} preset "${preset}". There ${presets.length ? `is: ${presets.map((p) => p.name).join(', ')}` : 'are none'}.`)
    base = found.params
  }
  return makeDevice(kind, { ...base, ...checkParams(kind, params) })
}

function sendLevels(track: Track, sends: Record<string, number>): Record<string, number> {
  const returns = project().tracks.filter((t) => t.kind === 'return')
  const out = { ...track.sends }
  for (const [name, db] of Object.entries(sends)) {
    const target = pick('return track', returns, name)
    if (target.id === track.id) throw new Error("A return can't send to itself.")
    out[target.id] = dbToLin(db)
  }
  return out
}

function readNotes(a: Args): { notes: Note[]; lengthBeats: number } | null {
  const given = [a.pattern, a.drums, a.notes].filter((x) => x !== undefined).length
  if (!given) return null
  if (given > 1) throw new Error('Give one of pattern, drums or notes.')
  if (a.notes) {
    const notes = (a.notes as Args[]).map((n) => ({
      id: uid(), pitch: typeof n.pitch === 'number' ? n.pitch : (PAD_NAMES[n.pitch] ?? pitchOf(n.pitch)), start: n.start, length: n.length, velocity: n.velocity ?? 0.8,
      ...(n.chance !== undefined && n.chance < 1 && { chance: n.chance }), ...(n.bend?.length && { bend: n.bend }), ...(n.locks && { locks: n.locks }),
    }))
    const beats = project().beatsPerBar
    return { notes, lengthBeats: Math.max(1, Math.ceil(Math.max(0, ...notes.map((n) => n.start + n.length)) / beats - 1e-6)) * beats }
  }
  return readPattern(a.pattern ?? a.drums, a.velocity, a.polymeter)
}

// --- Describing things ---------------------------------------------------------------------

function describeDevice(d: Device) {
  const def = deviceDef(d.type)
  return {
    id: short(d.id), type: d.type, ...(d.on ? {} : { on: false }),
    params: Object.fromEntries(def.params.flatMap((p) => (p.id in d.params ? [[p.id, p.options ? p.options[d.params[p.id]] : round(d.params[p.id], 3)]] : []))),
    ...(d.sidechainTrackId && { sidechain: project().tracks.find((t) => t.id === d.sidechainTrackId)?.name }),
    ...(d.rack && { rack: short(d.rack), chain: d.chain ?? 1 }),
    ...(d.sampleName && { sample: d.sampleName }),
    ...(d.zones?.length && { layers: d.zones.map((z) => `${z.name}: ${pitchName(z.lo)}-${pitchName(z.hi)}, velocity ${round(z.velLo)}-${round(z.velHi)}, root ${pitchName(z.root)}`) }),
    ...(d.pads && Object.keys(d.pads).length && { pad_samples: Object.fromEntries(Object.entries(d.pads).map(([pitch, s]) => [Object.keys(PAD_NAMES).find((k) => PAD_NAMES[k] === Number(pitch)) ?? pitch, s.name])) }),
    ...soundStatus(d),
  }
}
/** Whether an instrument's recordings are there: "loading", or what went wrong. Nothing when all is well. */
function soundStatus(d: Device): { sound?: string } {
  const file = recordedFile(d)
  const state = file ? recorded.status(file) : 'ready'
  if (state !== 'ready') return { sound: state }
  const missing = [...(d.bufferId ? [d.bufferId] : []), ...Object.values(d.pads ?? {}).map((p) => p.bufferId), ...(d.zones ?? []).map((z) => z.bufferId)].some((id) => !bufferCache.get(id))
  if (missing) return { sound: 'error: its sample is missing from this browser' }
  return d.type === 'sampler' && !d.bufferId && !d.zones?.length ? { sound: 'empty: load a sample' } : {}
}
function describeClip(c: Clip | SessionClip) {
  return {
    id: short(c.id), ...(c.name && { name: c.name }),
    ...(inSession(c) ? {} : { start_bar: toBar(c.timelineStart), bars: round(c.duration / barSeconds(), 3) }),
    ...(c.midi ? { notes: c.midi.notes.length, content_bars: round(c.midi.lengthBeats / project().beatsPerBar, 3) } : { audio: true, seconds: round(c.duration), ...(c.warpBpm && { source_bpm: round(c.warpBpm) }) }),
    ...(c.muted && { muted: true }), ...(c.gainDb && { gain_db: round(c.gainDb) }), ...(c.semitones && { semitones: c.semitones }),
  }
}
function describeTrack(t: Track) {
  const s = project()
  const returns = s.tracks.filter((r) => r.kind === 'return' && (t.sends[r.id] ?? 0) > 0)
  return {
    id: short(t.id), name: t.name, kind: t.kind, ...(s.tracks.some((o) => o.freezes === t.id) && { frozen: true }), volume_db: round(linToDb(t.volume), 1), pan: round(t.pan),
    ...(t.muted && { muted: true }), ...(t.soloed && { soloed: true }),
    ...(t.instrument && { instrument: describeDevice(t.instrument) }),
    ...(t.devices.length && { effects: t.devices.map(describeDevice) }),
    ...(returns.length && { sends_db: Object.fromEntries(returns.map((r) => [r.name, round(linToDb(t.sends[r.id]), 1)])) }),
    ...(t.kind !== 'return' && { clips: s.clips.filter((c) => c.trackId === t.id).sort((x, y) => x.timelineStart - y.timelineStart).map(describeClip) }),
  }
}
function hasMusic(): boolean {
  const s = project()
  return s.clips.length + s.sessionClips.length > 0
}
function guardUnsaved(a: Args): void {
  if (hasMusic() && !ui().project && !a.discard_current) throw new Error('A song that was never saved is open and this would replace it. Save it under a name first (project_file save), or repeat with discard_current: true: it is then kept only under list_versions.')
}

/** The browser only lets sound start once the person has clicked in the page. */
async function checkSounding(): Promise<string> {
  await new Promise((r) => setTimeout(r, 400))
  return audioEngine.getContext().state === 'running' ? 'Playing.' : "The browser is holding back the sound until the user clicks anywhere in the MyDAW tab. Ask them to click, then it plays."
}

// --- Commands ------------------------------------------------------------------------------

export const COMMANDS: Record<string, (a: Args) => unknown> = {
  ...AUDIO_COMMANDS,
  ...SAMPLE_COMMANDS,

  get_project() {
    const s = project()
    const tracks = new Map(s.tracks.map((t) => [t.id, t.name]))
    return {
      project: ui().songId, name: ui().project?.name ?? '(not saved)', saves_itself: !!ui().project, bpm: s.bpm, beats_per_bar: s.beatsPerBar, swing: s.swing,
      scale: `${pitchName(s.scale.root + 60).slice(0, -1)} ${s.scale.name}`,
      length_bars: round(songEnd() / barSeconds(), 2), playing: audioEngine.isPlaying(), position_bar: toBar(audioEngine.getCurrentTime()),
      tracks: s.tracks.map(describeTrack),
      scenes: s.scenes.map((sc) => ({
        id: short(sc.id), name: sc.name,
        clips: s.sessionClips.filter((c) => c.sceneId === sc.id).map((c) => ({ track: tracks.get(c.trackId), ...describeClip(c) })),
      })).filter((sc) => sc.clips.length),
      automation: s.automation.map((l) => ({
        track: tracks.get(l.trackId), target: automationName(l.trackId, l.target), points: l.points.map((p) => ({ bar: toBar(p.t), value: round(isLevel(l.target) ? linToDb(p.v) : p.v, 3), ...(p.curve && { curve: round(p.curve) }) })),
      })),
      master_effects: s.masterDevices.map(describeDevice),
      mastering: readMastering(),
    }
  },

  get_notes(a) {
    const clip = findClip(a.clip)
    if (!clip.midi) throw new Error('That clip is audio; it has no notes.')
    const drums = project().tracks.find((t) => t.id === clip.trackId)?.instrument?.type === 'drums'
    const padOf = (pitch: number) => (drums && Object.keys(PAD_NAMES).find((k) => PAD_NAMES[k] === pitch)) || pitchName(pitch)
    return {
      ...describeClip(clip), content_beats: clip.midi.lengthBeats,
      note_list: [...clip.midi.notes].sort((x, y) => x.start - y.start || x.pitch - y.pitch)
        .map((n) => ({ pitch: padOf(n.pitch), start: round(n.start, 3), length: round(n.length, 3), velocity: round(n.velocity), ...(n.chance !== undefined && { chance: n.chance }), ...(n.bend && { bend: n.bend }), ...(n.locks && { locks: n.locks }) })),
    }
  },

  list_sounds(a) {
    const params = (defs: ParamDef[]) => Object.fromEntries(defs.map((p) => [p.id, `${p.group ? `${p.group} ` : ''}${p.label}: ${describeRange(p)}, default ${p.options ? p.options[p.def] : p.def}`]))
    if (a.device) {
      const def = deviceDef(a.device)
      if (!def) throw new Error(`No device "${a.device}".`)
      return { type: def.type, about: def.hint, presets: (def.type === 'rack' ? RACK_PRESETS : presetsFor(def.type)).map((p) => p.name), params: params(def.params) }
    }
    return {
      recorded_instruments: Object.fromEntries(RECORDED_GROUPS.map((g) => [g, RECORDED.filter((r) => r.group === g).map((r) => r.name)])), synth_presets: SYNTH_PRESETS.map((p) => p.name), wave_presets: WAVE_PRESETS.map((p) => p.name), kick_presets: KICK_PRESETS.map((p) => p.name), drum_kits: kits, drum_pads: Object.keys(PAD_NAMES),
      effects: Object.fromEntries(Object.values(EFFECT_DEFS).map((d) => [d.type, d.hint])),
      effect_presets: [...EFFECT_PRESETS.map((p) => `${p.name} (${p.type})`), ...RACK_PRESETS.map((p) => `${p.name} (rack)`)],
      grooves: Object.keys(GROOVES),
      scales: Object.keys(SCALES),
      example_songs: [...EXAMPLE_SONGS.map((s) => `${s.name} (${s.genre})`), ...STYLES.map((s) => `${s.name} (techno)`)],
      more: 'Call again with device (e.g. "synth", "reverb") for its parameters.',
    }
  },

  set_song(a) {
    const s = project()
    if (a.scale) {
      const name = Object.keys(SCALES).find((k) => k.toLowerCase() === a.scale.toLowerCase())
      if (!name) throw new Error(`No scale "${a.scale}". Scales: ${Object.keys(SCALES).join(', ')}.`)
      s.edit((p) => ({ scale: { ...p.scale, name } }))
    }
    if (a.root) {
      const root = pitchOf(`${a.root}3`) % 12
      s.edit((p) => ({ scale: { ...p.scale, root } }))
    }
    if (a.swing !== undefined) s.edit(() => ({ swing: a.swing }))
    if (a.beats_per_bar) s.edit(() => ({ beatsPerBar: a.beats_per_bar }))
    if (a.bpm) s.setBpm(a.bpm)
    const now = project()
    return { bpm: now.bpm, beats_per_bar: now.beatsPerBar, swing: now.swing, scale: now.scale.name }
  },

  add_track(a) {
    const kind = a.kind ?? 'midi'
    if (kind !== 'midi' && (a.instrument || a.preset)) throw new Error('Only MIDI tracks have an instrument.')
    const instrument = kind === 'midi' ? buildDevice(a.instrument ?? 'synth', a.preset, a.params) : undefined
    if (instrument && !isInstrument(instrument.type)) throw new Error(`${instrument.type} is an effect. Use add_effect.`)
    const track = makeTrack(kind, a.name, { instrument, color: a.color })
    if (kind === 'return') project().edit((p) => ({ tracks: [...p.tracks, track] }))
    else project().addTrack(track)
    setUi({ selectedTrackId: track.id })
    applyMixer(track.id, a)
    return describeTrack(findTrack(track.id))
  },

  update_track(a) {
    const track = findTrack(a.track)
    applyMixer(track.id, a)
    if (a.instrument || a.preset) {
      if (track.kind !== 'midi') throw new Error('Only MIDI tracks have an instrument.')
      const instrument = buildDevice(a.instrument ?? track.instrument?.type ?? 'synth', a.preset, a.params)
      if (!isInstrument(instrument.type)) throw new Error(`${instrument.type} is an effect. Use add_effect.`)
      // Automation points at the device it was drawn for, so keep the id when the type stays.
      project().updateTrack(track.id, { instrument: instrument.type === track.instrument?.type ? { ...instrument, id: track.instrument.id } : instrument })
    }
    if (a.position) project().moveTrack(track.id, a.position - 1)
    setUi({ selectedTrackId: track.id })
    return describeTrack(findTrack(track.id))
  },

  delete_track(a) {
    const track = findTrack(a.track)
    project().removeTrack(track.id)
    setUi({ selectedTrackId: null, selectedClipId: null, selection: null })
    return `Deleted ${track.name}.`
  },

  write_clip(a) {
    const s = project()
    const content = readNotes(a)
    if (a.clip) {
      const clip = findClip(a.clip)
      if (!clip.midi) throw new Error('That clip is audio; it has no notes to write.')
      if (!content) throw new Error('Give the new content as pattern, drums or notes.')
      withCheckedLocks(content.notes, findTrack(clip.trackId))
      const lengthBeats = a.content_bars ? a.content_bars * s.beatsPerBar : content.lengthBeats
      s.updateClip(clip.id, {
        ...(a.name && { name: a.name }),
        ...(inSession(clip) && { duration: (lengthBeats * 60) / s.bpm }),
        midi: { ...clip.midi, notes: content.notes, lengthBeats, offsetBeats: 0 },
      })
      return describeClip(findClip(clip.id))
    }
    if (!a.track) throw new Error('Say which track, or which clip to rewrite.')
    if (!content) throw new Error('Give the content as pattern, drums or notes.')
    if (!a.start_bar === !a.scene) throw new Error('Say where: start_bar for the arrangement, or scene for the Session.')
    const track = findTrack(a.track)
    if (track.kind !== 'midi') throw new Error(`${track.name} is ${track.kind === 'audio' ? 'an audio' : 'a return'} track. Notes go on MIDI tracks.`)
    withCheckedLocks(content.notes, track)
    const lengthBeats = a.content_bars ? a.content_bars * s.beatsPerBar : content.lengthBeats
    const midi = { notes: content.notes, lengthBeats, offsetBeats: 0 }

    if (a.scene) {
      let scene = s.scenes.find((sc) => sc.id.startsWith(a.scene) || sc.name.toLowerCase() === a.scene.toLowerCase())
      if (!scene) {
        const used = new Set(s.sessionClips.map((c) => c.sceneId))
        // Reuse a blank, still-numbered scene before adding another.
        const blank = s.scenes.find((sc) => !used.has(sc.id) && /^\d+$/.test(sc.name))
        scene = { id: blank?.id ?? uid(), name: a.scene as string }
        const named = scene
        s.edit((p) => ({ scenes: blank ? p.scenes.map((sc) => (sc.id === blank.id ? named : sc)) : [...p.scenes, named] }))
      }
      const clip: SessionClip = { ...makeMidiClip(track.id, 0, lengthBeats, s.bpm, { name: a.name ?? scene.name, midi }), sceneId: scene.id, loop: true }
      s.addSessionClip(clip)
      setUi({ selectedTrackId: track.id, selectedClipId: clip.id })
      return { scene: scene.name, ...describeClip(clip) }
    }
    const start = toSeconds(a.start_bar)
    const beats = a.bars ? a.bars * s.beatsPerBar : lengthBeats
    const clip = makeMidiClip(track.id, start, beats, s.bpm, { name: a.name ?? track.name, midi })
    if (overlapsAny(s.clips, track.id, start, clipEnd(clip))) {
      if (!a.replace) throw new Error(`${track.name} already has something in bars ${a.start_bar} to ${toBar(clipEnd(clip))}. Repeat with replace: true to write over it.`)
      s.deleteRange([track.id], start, clipEnd(clip))
    }
    s.addClips([clip])
    setUi({ selectedTrackId: track.id, selectedClipId: clip.id })
    return describeClip(clip)
  },

  shape_notes(a) {
    const clip = findClip(a.clip)
    if (!clip.midi) throw new Error('That clip is audio; it has no notes.')
    const track = findTrack(clip.trackId)
    const locks = a.locks && checkLocks(track, a.locks)
    const pitches = a.only && new Set((a.only as (string | number)[]).map((p) => (typeof p === 'number' ? p : (PAD_NAMES[p] ?? pitchOf(p)))))
    const steps = a.steps && new Set(a.steps as number[])
    const all = clip.midi.notes
    const hit = (n: Note) => (!pitches || pitches.has(n.pitch)) && (!steps || steps.has(Math.round(n.start * 4) + 1))
    let chosen = all.filter(hit)
    if (!chosen.length) throw new Error('No notes there match only and steps.')
    const count = chosen.length
    const perBeat = 60 / project().bpm
    if (a.quantize !== undefined) chosen = quantizeNotes(chosen, new Set(), 0.25, a.quantize)
    if (a.groove) {
      const known = GROOVES[a.groove.toLowerCase()]
      const model = known ?? (() => {
        const other = findClip(a.groove)
        if (!other.midi?.notes.length) throw new Error('That clip has no notes to take the feel from.')
        return grooveOf(other.midi.notes, project().beatsPerBar)
      })()
      chosen = applyGroove(chosen, model, a.amount ?? 1)
    }
    chosen = chosen.map((n) => {
      const next: Note = { ...n }
      if (a.shift_ms) next.start = Math.max(0, n.start + a.shift_ms / 1000 / perBeat)
      if (a.velocity !== undefined) next.velocity = a.velocity
      if (a.length !== undefined) next.length = a.length
      if (a.random_velocity) next.velocity = Math.max(0.03, Math.min(1, next.velocity + (Math.random() * 2 - 1) * a.random_velocity))
      if (a.chance !== undefined) next.chance = a.chance < 1 ? a.chance : undefined
      if (a.bend) next.bend = a.bend.length ? a.bend : undefined
      if (locks) next.locks = Object.keys(locks).length ? { ...n.locks, ...locks } : undefined
      return next
    })
    const changed = new Map(chosen.map((n) => [n.id, n]))
    const vary = a.every_time ? { velocity: a.every_time.velocity || undefined, timing: a.every_time.timing_ms || undefined } : clip.midi.vary
    project().updateClip(clip.id, { midi: { ...clip.midi, notes: all.map((n) => changed.get(n.id) ?? n), ...(vary && { vary }) } })
    return { notes_changed: count, ...describeClip(findClip(clip.id)) }
  },

  update_clip(a) {
    const s = project()
    const clip = findClip(a.clip)
    if (inSession(clip) && (a.start_bar || a.bars || a.track)) throw new Error('Session clips have no place on the timeline.')
    if (a.start_bar || a.track) {
      const target = a.track ? findTrack(a.track) : findTrack(clip.trackId)
      if (target.kind !== findTrack(clip.trackId).kind) throw new Error(`${target.name} is a different kind of track.`)
      const at = a.start_bar ? toSeconds(a.start_bar) : clip.timelineStart
      if (overlapsAny(s.clips, target.id, at, at + clip.duration, clip.id)) throw new Error('Another clip is already there.')
      s.moveClip(clip.id, at, target.id)
    }
    if (a.bars) {
      const now = findClip(clip.id)
      const end = now.timelineStart + a.bars * barSeconds()
      if (overlapsAny(s.clips, now.trackId, now.timelineStart, end, clip.id)) throw new Error('It would run into the next clip.')
      s.trimClipRight(clip.id, end)
    }
    if (a.transpose) {
      const now = findClip(clip.id)
      if (now.midi) {
        const notes = now.midi.notes.map((n) => ({ ...n, pitch: n.pitch + a.transpose }))
        if (notes.some((n) => n.pitch < 0 || n.pitch > 127)) throw new Error('That moves notes off the keyboard.')
        s.setNotes(clip.id, notes)
      } else s.updateClip(clip.id, { semitones: (now.semitones ?? 0) + a.transpose })
    }
    s.updateClip(clip.id, {
      ...(a.name && { name: a.name }), ...(a.muted !== undefined && { muted: a.muted }), ...(a.gain_db !== undefined && { gainDb: a.gain_db }),
    })
    return describeClip(findClip(clip.id))
  },

  delete_clip(a) {
    const clip = findClip(a.clip)
    if (inSession(clip)) project().removeSessionClip(clip.id)
    else project().removeClips([clip.id])
    setUi({ selectedClipId: null })
    return 'Deleted.'
  },

  edit_range(a) {
    const s = project()
    const from = toSeconds(a.start_bar)
    const to = from + a.bars * barSeconds()
    const ids = a.tracks?.length ? (a.tracks as string[]).map((t) => findTrack(t).id) : s.tracks.filter((t) => t.kind !== 'return').map((t) => t.id)
    if (a.action === 'delete') s.deleteRange(ids, from, to)
    else if (a.action === 'silence') s.silenceRange(ids, from, to)
    else if (a.action === 'crop_song') s.cropSong(from, to)
    else if (a.action === 'copy') {
      if (!a.to_bar) throw new Error('Say where to copy it: to_bar.')
      const at = toSeconds(a.to_bar)
      if (ids.some((id) => overlapsAny(s.clips, id, at, at + to - from))) throw new Error('There is already something where it would go. Delete that range first.')
      // Cut a copy of the range, lift it out, and put the originals back untouched.
      const before = s.clips
      s.silenceRange(ids, from, to)
      const inside = project().clips.filter((c) => ids.includes(c.trackId) && c.timelineStart >= from - 1e-4 && clipEnd(c) <= to + 1e-4)
      const muted = new Set(before.filter((c) => c.muted).map((c) => `${c.trackId}@${c.bufferOffset - c.timelineStart}`))
      s.edit(() => ({
        clips: [...before, ...inside.map((c) => ({ ...c, id: uid(), timelineStart: c.timelineStart - from + at, muted: muted.has(`${c.trackId}@${c.bufferOffset - c.timelineStart}`) }))],
      }))
    }
    setUi({ selection: null, selectedClipId: null })
    return { length_bars: round(songEnd() / barSeconds(), 2) }
  },

  add_effect(a) {
    const { owner } = chain(a.track)
    const device = buildDevice(a.type, a.preset, a.params)
    if (isInstrument(device.type)) throw new Error(`${device.type} is an instrument. Use update_track.`)
    if (a.sidechain_track) device.sidechainTrackId = sidechainFrom(device, a.sidechain_track, owner)
    if (a.rack || a.chain) {
      if (device.type === 'rack') throw new Error("A rack can't go inside another rack.")
      Object.assign(device, chainFrom(owner, a))
    }
    project().addDevice(owner, device, a.position ? a.position - 1 : undefined)
    if (device.type === 'rack' && a.preset) {
      const name = RACK_PRESETS.find((p) => p.name.toLowerCase() === a.preset.toLowerCase())!.name
      const inside = rackContents(name, device.id)
      project().editDevices(owner, (list) => [...list, ...inside])
      return { ...describeDevice(device), inside: inside.map(describeDevice) }
    }
    if (owner !== 'master') setUi({ selectedTrackId: owner, detail: 'devices' })
    return describeDevice(device)
  },

  set_device(a) {
    const { owner, device } = findDevice(a.track, a.device)
    const params = checkParams(device.type, a.params)
    if (a.rack || a.chain !== undefined) {
      if (isInstrument(device.type) || device.type === 'rack') throw new Error(`Only effects go in a chain, not ${device.type}.`)
      const home = a.chain === 0 ? null : chainFrom(owner, a, device)
      project().editDevices(owner, (list) => rehouse(list, device.id, home))
    }
    if (a.position) {
      if (isInstrument(device.type)) throw new Error('The instrument always comes first.')
      project().moveDevice(owner, device.id, a.position - 1)
    }
    project().updateDevice(owner, device.id, {
      params: { ...device.params, ...params }, ...(a.on !== undefined && { on: a.on }),
      ...(a.sidechain_track !== undefined && { sidechainTrackId: a.sidechain_track ? sidechainFrom(device, a.sidechain_track, owner) : undefined }),
    })
    return describeDevice(findDevice(owner, device.id).device)
  },

  remove_effect(a) {
    const { owner, device } = findDevice(a.track, a.device)
    if (isInstrument(device.type)) throw new Error("A MIDI track needs its instrument. Swap it with update_track.")
    project().removeDevice(owner, device.id)
    return `Removed ${device.type}${device.type === 'rack' ? ' and the effects in it' : ''}.`
  },

  automate(a) {
    const track = findTrack(a.track)
    const target = resolveTarget(track, a.target)
    if (!a.points.length) {
      project().removeAutomation(track.id, target)
      return 'Automation removed.'
    }
    const level = isLevel(target)
    const [, deviceId, param] = target.split(':')
    const device = target.startsWith('dev:') ? findDevice(track.id, deviceId).device : null
    const points = (a.points as { bar: number; value: number; curve?: number }[]).map((p) => {
      if (device) checkParams(device.type, { [param]: p.value })
      else if (target === 'pan' && Math.abs(p.value) > 1) throw new Error('Pan goes from -1 to 1.')
      return { id: uid(), t: toSeconds(p.bar), v: level ? dbToLin(Math.min(6, p.value)) : p.value, ...(p.curve && { curve: p.curve }) }
    })
    project().setAutomation(track.id, target, points)
    setUi({ automationOpen: { ...ui().automationOpen, [track.id]: target } })
    return `${points.length} points on ${track.name} ${a.target}.`
  },

  async transport(a) {
    if (a.loop === false) setUi({ loop: { ...ui().loop, enabled: false } })
    else if (a.loop) setUi({ loop: { enabled: true, start: toSeconds(a.loop.start_bar), end: toSeconds(a.loop.start_bar + a.loop.bars) } })
    if (a.from_bar) seek(toSeconds(a.from_bar))
    if (a.action === 'stop') stop()
    else if (a.action === 'pause' && audioEngine.isPlaying()) togglePlay()
    else if (a.action === 'play') {
      if (!audioEngine.isPlaying()) play()
      return checkSounding()
    }
    return { playing: audioEngine.isPlaying(), position_bar: toBar(audioEngine.getCurrentTime()) }
  },

  async session(a) {
    const s = project()
    if (a.action === 'stop_all') stopAllClips()
    else if (a.action === 'back_to_arrangement') audioEngine.backToArrangement()
    else {
      if (!a.target) throw new Error('Say which one: target.')
      if (a.action === 'stop_track') stopTrack(findTrack(a.target).id)
      else {
        if (a.action === 'launch_scene') launchScene(pick('scene', s.scenes, a.target).id)
        else {
          const clip = findClip(a.target)
          if (!inSession(clip)) throw new Error('That clip is in the arrangement. Only Session clips launch.')
          launchClip(clip)
        }
        setUi({ view: 'session' })
        return checkSounding()
      }
    }
    return 'Done.'
  },

  async polish_song(a) {
    const roles = Object.fromEntries(Object.entries((a.roles ?? {}) as Record<string, Role>).map(([ref, role]) => [findTrack(ref).id, role]))
    const r = await polish(POLISH_STYLES.find((s) => s.id === a.style)!, roles)
    return {
      sounds: Object.fromEntries(r.sounds.map((s) => [s.track, s.sound])), notes_removed: r.tidied.removed,
      loudness_before: round(r.before.lufs, 1), loudness_now: round(r.after.lufs, 1), mastering: readMastering(),
    }
  },

  set_mastering(a) {
    const s = useMasteringStore.getState()
    if (a.low_db !== undefined) s.setEqLowDb(a.low_db)
    if (a.mid_db !== undefined) s.setEqMidDb(a.mid_db)
    if (a.high_db !== undefined) s.setEqHighDb(a.high_db)
    if (a.threshold_db !== undefined) s.setCompressorThreshold(a.threshold_db)
    if (a.ratio !== undefined) s.setCompressorRatio(a.ratio)
    if (a.ceiling_db !== undefined) s.setLimiterCeilingDb(a.ceiling_db)
    if (a.gain_db !== undefined) s.setMasterGainDb(a.gain_db)
    return readMastering()
  },

  history(a) {
    const h = useProjectStore.temporal.getState()
    const available = a.action === 'undo' ? h.pastStates.length : h.futureStates.length
    const steps = Math.min(a.steps ?? 1, available)
    for (let i = 0; i < steps; i++) (a.action === 'undo' ? undo : redo)()
    return steps ? `${a.action === 'undo' ? 'Undid' : 'Redid'} ${steps}.` : `Nothing to ${a.action}.`
  },

  async project_file(a) {
    if (a.action === 'list') return (await listProjects()).map((p) => ({ name: p.name, saved: new Date(p.savedAt).toISOString() }))
    if (a.action === 'save') {
      if (!a.name && !ui().project) throw new Error('It has never been saved, so it needs a name.')
      await save(a.name && a.name !== ui().project?.name ? a.name : undefined)
      return `Saved as "${ui().project?.name}" in this browser.`
    }
    if (a.action === 'keep_version') {
      await keepThisVersion()
      return 'Kept. list_versions has it.'
    }
    if (a.action === 'list_versions') return (await versions()).map((p) => ({ version: p.id, of: p.of?.name ?? p.name ?? '', saved: new Date(p.savedAt).toISOString() }))
    if (a.action === 'open_version') {
      if (!a.name) throw new Error('Say which one: name, with the version from list_versions.')
      if (!(await versions()).some((p) => p.id === a.name)) throw new Error('No such version. list_versions has them.')
      guardUnsaved(a)
      await open(a.name)
      return 'Opened as a song of its own; the project it came from is untouched. Save it under a name to keep it.'
    }
    if (a.action === 'new') {
      guardUnsaved(a)
      newProject()
      return 'New project with empty Drums, Synth and Audio 1 tracks.'
    }
    if (!a.name) throw new Error('Say which one: name.')
    const same = (n: string) => n.toLowerCase() === a.name.toLowerCase()
    if (a.action === 'open_example') {
      const song = EXAMPLE_SONGS.find((s) => same(s.name))
      const style = STYLES.find((s) => same(s.name))
      if (!song && !style) throw new Error(`No example "${a.name}". list_sounds has them.`)
      guardUnsaved(a)
      openProjectData(song ? buildSong(song) : buildStyle(style!))
      return `Opened ${a.name}.`
    }
    const saved = (await listProjects()).find((p) => same(p.name))
    if (!saved) throw new Error(`No saved project "${a.name}".`)
    guardUnsaved(a)
    if (!(await open(saved.id))) throw new Error("It couldn't be opened.")
    return `Opened ${saved.name}.`
  },

  batch(a) {
    const steps = a.steps as { tool: string; args?: Args }[]
    const results: unknown[] = []
    steps.forEach((step, i) => {
      if (!BATCHABLE.has(step.tool)) throw new Error(`Step ${i + 1}: "${step.tool}" can't go in a batch. These can: ${[...BATCHABLE].join(', ')}.`)
      try {
        results.push(COMMANDS[step.tool](step.args ?? {}) ?? 'Done.')
      } catch (e) {
        throw new Error(`Step ${i + 1} (${step.tool}): ${e instanceof Error ? e.message : String(e)} Nothing in this batch was applied.`, { cause: e })
      }
    })
    return a.brief === false ? results : results.map((r) => (r && typeof r === 'object' && 'id' in r ? { id: r.id, ...('name' in r && { name: r.name }) } : r))
  },

  async import_file(a) {
    const bytes = Uint8Array.from(atob(a.data), (c) => c.charCodeAt(0))
    setUi({ toast: null })
    const before = new Set(project().tracks.map((t) => t.id))
    await importFiles([new File([bytes], a.name)], {
      ...(a.track && { trackId: findTrack(a.track).id }), ...(a.start_bar && { at: toSeconds(a.start_bar) }),
    })
    const { toast } = ui()
    if (toast?.error) throw new Error(toast.text)
    return { bpm: project().bpm, new_tracks: project().tracks.filter((t) => !before.has(t.id) && t.kind !== 'return').map(describeTrack) }
  },

  async export_song(a) {
    if (!project().clips.length) throw new Error('The arrangement is empty, so there is nothing to export.')
    setUi({ toast: null })
    if (a.format === 'midi') exportMidi()
    else if (a.format === 'stems') await exportStems()
    else await exportMix(a.format)
    const { toast } = ui()
    if (toast?.error) throw new Error(toast.text)
    return "Exported. It's in the browser's downloads."
  },
}

function applyMixer(trackId: string, a: Args): void {
  const track = findTrack(trackId)
  project().updateTrack(trackId, {
    ...(a.name && { name: a.name }), ...(a.color && { color: a.color }),
    ...(a.volume_db !== undefined && { volume: dbToLin(a.volume_db) }), ...(a.pan !== undefined && { pan: a.pan }),
    ...(a.muted !== undefined && { muted: a.muted }), ...(a.soloed !== undefined && { soloed: a.soloed }),
    ...(a.sends_db && { sends: sendLevels(track, a.sends_db) }),
  })
}

function sidechainFrom(device: Device, ref: string, owner: string): string {
  if (device.type !== 'compressor') throw new Error('Only the compressor has a sidechain.')
  const source = findTrack(ref)
  if (source.id === owner) throw new Error("A track can't duck from itself; leave sidechain_track out.")
  return source.id
}

const isLevel = (target: string) => target === 'volume' || target.startsWith('send:')
/** "volume", "pan", "send:A Reverb", "synth:cutoff" → what the project stores. */
function resolveTarget(track: Track, text: string): string {
  let target = text
  if (text.startsWith('send:')) target = `send:${pick('return track', project().tracks.filter((t) => t.kind === 'return'), text.slice(5)).id}`
  else if (text.includes(':')) {
    const [device, param] = text.split(':')
    target = `dev:${findDevice(track.id, device).device.id}:${param}`
  }
  const known = automationTargets(track, project())
  if (!known.some((k) => k.target === target)) {
    throw new Error(`"${text}" can't be automated on ${track.name}. These can: ${known.map((k) => automationName(track.id, k.target)).join(', ')}.`)
  }
  return target
}
function automationName(trackId: string, target: string): string {
  const s = project()
  const [kind, id, param] = target.split(':')
  if (kind === 'send') return `send:${s.tracks.find((t) => t.id === id)?.name}`
  if (kind !== 'dev') return target
  const t = s.tracks.find((x) => x.id === trackId)
  const devices = [...(t?.instrument ? [t.instrument] : []), ...(t?.devices ?? [])]
  const device = devices.find((d) => d.id === id)
  return `${devices.filter((d) => d.type === device?.type).length > 1 ? short(id) : device?.type}:${param}`
}
function readMastering() {
  const m = masteringSettings()
  return {
    low_db: m.eqLowDb, mid_db: m.eqMidDb, high_db: m.eqHighDb, threshold_db: m.compressorThreshold, ratio: m.compressorRatio, ceiling_db: m.limiterCeilingDb, gain_db: m.masterGainDb,
  }
}

/** Everything that finishes at once, so a batch is one undo step and can be taken back whole. */
const BATCHABLE = new Set(['shape_notes', 'set_song', 'add_track', 'update_track', 'delete_track', 'write_clip', 'update_clip', 'delete_clip', 'edit_range', 'add_effect', 'set_device', 'remove_effect', 'automate', 'set_mastering'])
const READ_ONLY = new Set(['get_project', 'get_notes', 'list_sounds', 'analyze_mix', 'render_preview', 'render_master', 'render_stems', 'search_samples', 'preview_sample'])
export const changesProject = (name: string): boolean => !READ_ONLY.has(name)

export async function runCommand(name: string, { project_id: wanted, ...args }: Args = {}): Promise<unknown> {
  const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : null
  if (!command) throw new Error(`This version of MyDAW doesn't know "${name}". Reload the page or update the MCP server.`)
  if (wanted && wanted !== ui().songId) throw new Error(`Another project is open now: "${ui().project?.name ?? 'not saved'}" (${ui().songId}). Nothing was done. Look at it with get_project, or ask the user to go back.`)
  const before = project()
  const mastering = useMasteringStore.getState()
  let result: unknown
  try {
    result = asOneUndo(() => command(args))
  } catch (e) {
    // It failed halfway: take back what it had done, so the user isn't left with half a change.
    if ((Object.keys(projectData(before)) as (keyof typeof before)[]).some((k) => project()[k] !== before[k])) undo()
    useMasteringStore.setState(mastering)
    throw e
  }
  return await result
}
