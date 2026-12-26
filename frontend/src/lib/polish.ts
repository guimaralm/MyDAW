import { SYNTH_PRESETS, makeDevice } from '../audio-engine/devices/presets'
import { ACOUSTIC_KIT_INDEX, RECORDED_KITS, recordedIndex } from '../audio-engine/devices/recorded'
import type { Clip, Device, EffectType, ProjectData, SessionClip, Track } from '../types/project'
import { clipEnd, occurrences } from './clipOps'
import { makeTrack } from './project'

/**
 * "Make it sound good": works out what each track does, then gives it a fitting sound, effects, a
 * place in the stereo field and a level. Everything here is plain data in, plain data out; the
 * measuring happens in polishActions.ts.
 */
export type Role = 'kick' | 'drums' | 'bass' | 'chords' | 'pad' | 'lead' | 'vocal' | 'other'
export type StyleId = 'band' | 'club' | 'acoustic' | 'orchestra' | 'keep'

export const ROLE_NAMES: Record<Role, string> = {
  kick: 'Kick', drums: 'Drums', bass: 'Bass', chords: 'Chords', pad: 'Background', lead: 'Melody', vocal: 'Voice', other: 'Other',
}

interface Sound {
  name: string
  make: () => Device
  /** Pitches it sounds natural at. */
  range?: [number, number]
}
const real = (name: string, low: number, high: number): Sound => ({ name, range: [low, high], make: () => makeDevice('recorded', { inst: recordedIndex(name) }) })
const synth = (name: string): Sound => ({ name, make: () => makeDevice('synth', SYNTH_PRESETS.find((p) => p.name === name)!.params) })
const kit = (name: string, index: number): Sound => ({ name, make: () => makeDevice('drums', { kit: index }) })

type Palette = Record<Exclude<Role, 'vocal' | 'other'>, Sound[]>
export interface Style {
  id: StyleId
  name: string
  hint: string
  /** Absent: the tracks keep the sounds they have. */
  sounds?: Palette
  /** Integrated loudness to master to. */
  lufs: number
  /** How hard bass and chords duck under the kick, as a compressor ratio. */
  duck: number
  /** Loosen timing and accents the way players do. */
  human: boolean
}

const recordedKit = (name: string) => kit(`${name} kit`, ACOUSTIC_KIT_INDEX + RECORDED_KITS.findIndex((k) => k.name === name))
const acousticKit = recordedKit('Acoustic')
const brushKit = recordedKit('Brushes')
const orchestraKit = recordedKit('Orchestra')
export const STYLES: Style[] = [
  {
    id: 'band', name: 'Live band', hint: 'Acoustic drums, electric bass, piano and strings', lufs: -12, duck: 2, human: true,
    sounds: {
      kick: [acousticKit], drums: [acousticKit],
      bass: [real('Electric Bass', 24, 60)],
      chords: [real('Grand Piano', 28, 100), real('Clean Electric Guitar', 40, 84), real('Electric Piano', 28, 96)],
      pad: [real('String Section', 36, 91), real('Rock Organ', 36, 96)],
      lead: [real('Clean Electric Guitar', 52, 86), real('Tenor Sax', 44, 76), real('Vibraphone', 53, 90), real('Grand Piano', 24, 108)],
    },
  },
  {
    id: 'club', name: 'Club', hint: '909 drums, rolling bass, house organ and synths that pump', lufs: -9.5, duck: 8, human: false,
    sounds: {
      kick: [kit('909 kit', 2)], drums: [kit('909 kit', 2)],
      bass: [synth('Rolling Bass'), synth('Sub Bass')],
      chords: [synth('Órgano house'), synth('Stab de nave')],
      pad: [synth('Warm Pad'), synth('Cold Strings')],
      lead: [synth('Pluck'), synth('Supersaw Lead'), synth('Electric Keys')],
    },
  },
  {
    id: 'acoustic', name: 'Acoustic', hint: 'Nylon guitar, upright bass, flute and soft drums', lufs: -14, duck: 1, human: true,
    sounds: {
      kick: [brushKit], drums: [brushKit],
      bass: [real('Upright Bass', 24, 60)],
      chords: [real('Nylon Guitar', 40, 84), real('Grand Piano', 24, 108), real('Steel Guitar', 40, 84)],
      pad: [real('String Section', 36, 91), real('Choir', 45, 84)],
      lead: [real('Flute', 60, 96), real('Clarinet', 50, 86), real('Nylon Guitar', 40, 84), real('Harp', 28, 96)],
    },
  },
  {
    id: 'orchestra', name: 'Cinematic', hint: 'String section, choir, brass and harp', lufs: -14, duck: 1, human: true,
    sounds: {
      kick: [orchestraKit], drums: [orchestraKit],
      bass: [real('Cello', 36, 60), real('String Section', 24, 60)],
      chords: [real('String Section', 36, 91), real('Harp', 28, 96), real('Grand Piano', 24, 108)],
      pad: [real('Choir', 45, 84), real('String Section', 36, 91)],
      lead: [real('Violin', 57, 96), real('Trumpet', 54, 82), real('Clarinet', 50, 86), real('Cello', 36, 72), real('Harp', 28, 96)],
    },
  },
  { id: 'keep', name: 'Keep my sounds', hint: 'Only clean up, mix and master', lufs: -11, duck: 3, human: false },
]

// --- What each track does ------------------------------------------------------------------

const NAMED: [RegExp, Role][] = [
  [/vocal|voz|voice|sing|acapella/i, 'vocal'],
  [/bombo|kick/i, 'kick'],
  [/drum|bater|percu|hat|clap|palmas|snare|caja|cymbal|plato|ride|shaker|\btom/i, 'drums'],
  [/bajo|bass|\bsub\b|303|[aá]cid/i, 'bass'],
  [/pad|string|cuerda|atmos|choir|coro/i, 'pad'],
  [/stab|acorde|chord|piano|keys|teclas|rhodes|organ|[oó]rgano/i, 'chords'],
  [/lead|melod|sirena|arp|pluck|solo/i, 'lead'],
]
const allClips = (p: ProjectData, trackId: string): (Clip | SessionClip)[] => [...p.clips, ...p.sessionClips].filter((c) => c.trackId === trackId)
const notesOf = (p: ProjectData, trackId: string) => allClips(p, trackId).flatMap((c) => c.midi?.notes ?? [])

export function roleOf(track: Track, p: ProjectData): Role {
  const notes = notesOf(p, track.id)
  if (track.instrument?.type === 'drums') {
    const kicks = new Set(notes.map((n) => n.pitch))
    return notes.length && [...kicks].every((k) => k === 35 || k === 36) ? 'kick' : /bombo|kick/i.test(track.name) && kicks.size === 1 ? 'kick' : 'drums'
  }
  const named = NAMED.find(([match]) => match.test(track.name))?.[1]
  if (track.kind === 'audio') return named ?? 'other'
  if (named && named !== 'vocal') return named === 'drums' || named === 'kick' ? 'other' : named
  if (!notes.length) return 'other'
  const pitch = notes.reduce((s, n) => s + n.pitch, 0) / notes.length
  const length = notes.reduce((s, n) => s + n.length, 0) / notes.length
  const starts = new Set(allClips(p, track.id).flatMap((c) => (c.midi?.notes ?? []).map((n) => `${c.id}:${Math.round(n.start * 8)}`))).size
  const together = notes.length / starts
  if (pitch < 48 && together < 1.6) return 'bass'
  if (together >= 1.6) return length >= 3 ? 'pad' : 'chords'
  return 'lead'
}

export interface Part {
  trackId: string
  role: Role
  /** The new sound; absent when the track keeps its own. */
  sound?: Sound
}

/** Tracks with something on them, their role, and the sound the style gives them. */
export function planParts(p: ProjectData, style: Style, roles: Record<string, Role> = {}): Part[] {
  const used = new Map<string, number>()
  return p.tracks.flatMap((track): Part[] => {
    if (track.kind === 'return' || !allClips(p, track.id).length) return []
    const role = roles[track.id] ?? roleOf(track, p)
    const custom = track.instrument?.type === 'sampler' || Object.keys(track.instrument?.pads ?? {}).length > 0
    const choices = track.kind === 'midi' && !custom && role !== 'vocal' && role !== 'other' ? style.sounds?.[role] : undefined
    if (!choices) return [{ trackId: track.id, role }]
    const pitches = notesOf(p, track.id).map((n) => n.pitch).sort((a, b) => a - b)
    const low = pitches[Math.floor(pitches.length * 0.1)] ?? 60
    const high = pitches[Math.floor(pitches.length * 0.9)] ?? 60
    // In range beats out of range; after that, whichever is used least, then the order given.
    const cost = (s: Sound) => (s.range ? Math.max(0, s.range[0] - low) + Math.max(0, high - s.range[1]) : 0) * 10 + (used.get(s.name) ?? 0) * 5
    const sound = role === 'kick' || role === 'drums' ? choices[0] : choices.reduce((best, s) => (cost(s) < cost(best) ? s : best))
    // A bass on low strings is no reason to take the strings away from the chords.
    if (role !== 'bass') used.set(sound.name, (used.get(sound.name) ?? 0) + 1)
    return [{ trackId: track.id, role, sound }]
  })
}

// --- Notes ---------------------------------------------------------------------------------

/** Repeatable, so running it twice on the same song gives the same song. */
function noise(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453
  return (x - Math.floor(x)) * 2 - 1
}

export interface Tidied {
  removed: number
  accented: number
}

/** Remove what conversions from audio leave behind, and give flat notes some life. */
export function tidyNotes<T extends Clip>(clip: T, role: Role, human: boolean, beatsPerBar: number, count: Tidied): T {
  if (!clip.midi?.notes.length) return clip
  const drums = role === 'kick' || role === 'drums'
  const sorted = [...clip.midi.notes].sort((a, b) => a.start - b.start || b.velocity - a.velocity)
  const lastAt = new Map<number, number>()
  let notes = sorted.filter((n) => {
    const previous = lastAt.get(n.pitch)
    if ((previous !== undefined && n.start - previous < 0.03) || (!drums && n.length < 0.05)) return false
    lastAt.set(n.pitch, n.start)
    return true
  })
  count.removed += sorted.length - notes.length
  // A kick part written on some other single key would play the wrong pad.
  if (role === 'kick' && notes.every((n) => n.pitch === notes[0]?.pitch)) notes = notes.map((n) => ({ ...n, pitch: 36 }))

  const loudness = notes.map((n) => n.velocity)
  const flat = notes.length > 3 && Math.max(...loudness) - Math.min(...loudness) < 0.05
  if (flat && role !== 'kick') {
    count.accented += notes.length
    const base = Math.min(0.85, Math.max(0.65, loudness[0]))
    notes = notes.map((n, i) => {
      const beat = n.start % beatsPerBar
      const near = (grid: number) => Math.abs(beat / grid - Math.round(beat / grid)) * grid < 0.06
      const accent = beat < 0.06 || beat > beatsPerBar - 0.06 ? 0.1 : near(1) ? 0.04 : near(0.5) ? -0.05 : -0.12
      return { ...n, velocity: Math.max(0.2, Math.min(1, base + accent + noise(i + n.pitch) * 0.04)) }
    })
  }
  if (flat && human && role !== 'kick') {
    const end = clip.midi.lengthBeats
    // Late only, by up to a fiftieth of a beat: early notes would be lost at the edge of the clip.
    notes = notes.map((n, i) => ({ ...n, start: Math.min(end - 0.05, n.start + (noise(i * 3 + n.pitch) + 1) * 0.01) }))
  }
  return { ...clip, midi: { ...clip.midi, notes } }
}

// --- Mixing --------------------------------------------------------------------------------

const auto = (type: EffectType, params: Record<string, number>): Device => ({ ...makeDevice(type, params), auto: true })

/** Loudness each role aims for, measured alone. The final level comes from mastering. */
const TARGET: Record<Role, number> = { kick: -17, drums: -20, bass: -20, chords: -24, pad: -27, lead: -20.5, vocal: -18, other: -21 }

function effectsFor(role: Role, style: Style, kickId: string | undefined): Device[] {
  const duck = (ratio: number): Device[] =>
    kickId && ratio > 1 ? [{ ...auto('compressor', { threshold: -30, ratio, attack: 0.003, release: 0.14, knee: 6 }), sidechainTrackId: kickId }] : []
  switch (role) {
    case 'kick': return [auto('eq', { hp: 28, p1F: 350, p1G: -3 })]
    case 'drums': return [auto('eq', { hp: kickId ? 110 : 30, p1F: 420, p1G: -2, hsF: 9000, hsG: 1.5 })]
    case 'bass': return [auto('eq', { hp: 32, p1F: 280, p1G: -2.5 }), auto('compressor', { threshold: -24, ratio: 3, attack: 0.01, release: 0.12 }), ...duck(style.duck)]
    case 'chords': return [auto('eq', { hp: 130, p1F: 350, p1G: -2 }), ...duck(style.duck)]
    case 'pad': return [auto('eq', { hp: 170, p1F: 400, p1G: -2 }), auto('utility', { width: 1.25 }), ...duck(style.duck)]
    case 'lead': return [auto('eq', { hp: 150, p2F: 3200, p2G: 1.5 })]
    case 'vocal': return [auto('eq', { hp: 90, p1F: 300, p1G: -2, p2F: 3500, p2G: 2 }), auto('compressor', { threshold: -24, ratio: 3, attack: 0.008, release: 0.15, makeup: 3 })]
    case 'other': return []
  }
}
/** Send levels in dB: reverb, echo. */
const SPACE: Partial<Record<Role, [number, number?]>> = { drums: [-24], chords: [-17], pad: [-13], lead: [-15, -20], vocal: [-16, -24] }
const PAN: Partial<Record<Role, number[]>> = { chords: [-0.2, 0.3, -0.4], pad: [0.15, -0.3], lead: [0, 0.3, -0.35, 0.45] }

/** Everything but the levels: sounds, notes, effects, sends, pan. Running it again replaces its own effects and keeps yours. */
export function dressProject(p: ProjectData, parts: Part[], style: Style): { project: ProjectData; tidied: Tidied } {
  const tidied: Tidied = { removed: 0, accented: 0 }
  const partOf = new Map(parts.map((x) => [x.trackId, x]))
  const kickId = parts.find((x) => x.role === 'kick' && !p.tracks.find((t) => t.id === x.trackId)?.muted)?.trackId
  const single = parts.length === 1 && parts[0].role === 'other'

  const extra: Track[] = []
  const returnWith = (type: EffectType, name: string): string => {
    const found = [...p.tracks, ...extra].find((t) => t.kind === 'return' && t.devices.some((d) => d.type === type && d.on))
    if (found) return found.id
    const track = makeTrack('return', name, { devices: [makeDevice(type, { mix: 1 })] })
    extra.push(track)
    return track.id
  }
  const seen = new Map<Role, number>()
  const tracks = p.tracks.map((track): Track => {
    const part = partOf.get(track.id)
    if (!part || single) return track
    const nth = seen.get(part.role) ?? 0
    seen.set(part.role, nth + 1)
    const [reverb, echo] = SPACE[part.role] ?? []
    const sends = { ...track.sends }
    const send = (type: EffectType, name: string, db: number) => {
      const id = returnWith(type, name)
      if (!sends[id]) sends[id] = Math.pow(10, db / 20)
    }
    if (reverb !== undefined) send('reverb', 'Reverb', reverb)
    if (echo !== undefined) send('delay', 'Echo', echo)
    const places = PAN[part.role]
    return {
      ...track,
      ...(part.sound && { instrument: part.sound.make() }),
      devices: [...track.devices.filter((d) => !d.auto), ...effectsFor(part.role, style, kickId === track.id ? undefined : kickId)],
      sends,
      pan: track.pan || !places ? track.pan : places[nth % places.length],
    }
  })
  const tidy = <T extends Clip>(c: T): T => {
    const part = partOf.get(c.trackId)
    return part ? tidyNotes(c, part.role, style.human, p.beatsPerBar, tidied) : c
  }
  // Automation of a device that was swapped out has nothing left to move.
  const devices = new Set([...tracks.flatMap((t) => [t.instrument, ...t.devices]), ...p.masterDevices].map((d) => d?.id))
  const automation = p.automation.filter((l) => !l.target.startsWith('dev:') || devices.has(l.target.split(':')[1]))
  return { project: { ...p, tracks: [...tracks, ...extra], clips: p.clips.map(tidy), sessionClips: p.sessionClips.map(tidy), automation }, tidied }
}

/** The stretch of `bars` bars where most is going on, on one track or on all of them. */
export function busiest(p: ProjectData, bars: number, trackId?: string): { from: number; to: number } | null {
  const bar = (60 / p.bpm) * p.beatsPerBar
  const clips = p.clips.filter((c) => !c.muted && (!trackId || c.trackId === trackId) && !p.tracks.find((t) => t.id === c.trackId)?.muted)
  if (!clips.length) return null
  const end = Math.max(...clips.map(clipEnd))
  const activity = new Float64Array(Math.ceil(end / bar - 1e-6))
  for (const c of clips) {
    for (let i = Math.floor(c.timelineStart / bar + 1e-6); i < Math.min(activity.length, Math.ceil(clipEnd(c) / bar - 1e-6)); i++) activity[i] += 4
    if (!c.midi) continue
    for (const o of occurrences(c.midi, (c.duration * p.bpm) / 60, 0, Infinity)) {
      const i = Math.floor((c.timelineStart + (o.at * 60) / p.bpm) / bar + 1e-6)
      if (i < activity.length) activity[i] += Math.min(1, o.note.velocity)
    }
  }
  let best = 0
  let most = -1
  for (let i = 0; i <= Math.max(0, activity.length - bars); i++) {
    const sum = activity.slice(i, i + bars).reduce((a, b) => a + b, 0)
    if (sum > most + 1e-9) {
      most = sum
      best = i
    }
  }
  return { from: best * bar, to: Math.min(end, (best + bars) * bar) }
}

/**
 * New faders from each track's loudness measured alone. None goes above 0 dB: what a quiet sound
 * still lacks is made up by a Utility before the fader, so it doesn't hold the others down.
 */
export function balance(p: ProjectData, parts: Part[], measured: Record<string, number>): ProjectData {
  const automated = new Set(p.automation.filter((l) => l.target === 'volume' && l.points.length).map((l) => l.trackId))
  const levels = new Map<string, number>()
  for (const { trackId, role } of parts) {
    const track = p.tracks.find((t) => t.id === trackId)!
    const lufs = measured[trackId]
    if (lufs === undefined || lufs <= -60 || track.volume <= 0.001 || automated.has(trackId)) continue
    levels.set(trackId, 20 * Math.log10(track.volume) + TARGET[role] - lufs)
  }
  const MAX_BOOST = 20
  return {
    ...p,
    tracks: p.tracks.map((t) => {
      const level = levels.get(t.id)
      if (level === undefined) return t
      const devices = level > 0.1 ? [...t.devices, auto('utility', { gain: Math.min(MAX_BOOST, Math.round(level * 10) / 10) })] : t.devices
      return { ...t, devices, volume: Math.pow(10, Math.max(-40, Math.min(0, level)) / 20) }
    }),
  }
}
