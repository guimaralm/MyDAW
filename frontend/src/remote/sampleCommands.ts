import { barSeconds, freezeTrack, masteringSettings, unfreezeTrack } from '../actions'
import { audioEngine } from '../audio-engine/AudioEngine'
import { makeDevice } from '../audio-engine/devices/presets'
import { sliceAt } from '../audio-engine/devices/sampleTricks'
import { renderMix } from '../audio-engine/offlineRender'
import { warpCache } from '../audio-engine/warpCache'
import { PADS } from '../audio-engine/devices/drumKits'
import { analyse } from '../lib/analysis'
import { channelsOf, crop, newBuffer, reverse, trimmed } from '../lib/audioEdits'
import { clipEnd, overlapsAny, uid } from '../lib/clipOps'
import { shiftFormants } from '../lib/formants'
import { searchSounds } from '../lib/onlineSounds'
import { PAD_NAMES, pitchName, pitchOf } from '../lib/pattern'
import { makeAudioClip, makeMidiClip, makeTrack } from '../lib/project'
import { CATEGORIES, searchLibrary } from '../lib/sampleLibrary'
import { getSample, keepSample, myTakes, type Sample } from '../lib/samples'
import { stretchBuffer } from '../services/analysis'
import { asOneUndo, projectData } from '../stores/projectStore'
import { setUi } from '../stores/uiStore'
import type { Clip, Device, Track, Zone } from '../types/project'
import { report } from './audioCommands'
import { findClip, findTrack, inSession, project, round, short, songEnd, toBar, toSeconds, ui, type Args } from './lookup'
import { audioMedia, picture } from './media'

/** Finding sounds, using them, and turning what the project plays into new ones. */

const PAGE = 15
const MAX_SECONDS = 90
const about = (s: Sample) => ({ sample: s.id, name: s.name, seconds: round(s.buffer.duration), ...(s.bpm && { bpm: s.bpm }), ...(s.key && { key: s.key }) })
/** What an answer says about a sound that was just made. */
const made = (s: Sample) => ({ ...about(s), measured: report(s.buffer), next: 'preview_sample to hear it, load_sample or assign_drum_pad to use it.' })

const HZ_TO_KEY = (hz: number) => Math.round(69 + 12 * Math.log2(hz / 440))
/** The key a sample sounds at, when it has a clear one. */
function rootOf(s: Sample): number {
  if (s.root !== undefined) return s.root
  const hz = analyse(channelsOf(s.buffer), s.buffer.sampleRate).fundamentalHz
  if (hz && hz > 25 && hz < 2000) return HZ_TO_KEY(hz)
  return 60
}
const keyNumber = (v: string | number) => (typeof v === 'number' ? v : pitchOf(v))

function audioTrack(ref: string | undefined, name: string): Track {
  if (ref) {
    const track = findTrack(ref)
    if (track.kind !== 'audio') throw new Error(`${track.name} is a ${track.kind} track. Audio goes on audio tracks; leave track out for a new one, or use as: "instrument".`)
    return track
  }
  const track = makeTrack('audio', name)
  project().addTrack(track)
  return track
}
function midiTrack(ref: string | undefined, name: string, device: Device): Track {
  if (!ref) {
    const track = makeTrack('midi', name, { instrument: device })
    project().addTrack(track)
    return track
  }
  const track = findTrack(ref)
  if (track.kind !== 'midi') throw new Error(`${track.name} is ${track.kind === 'audio' ? 'an audio' : 'a return'} track, so it has no instrument.`)
  if (track.instrument?.type !== device.type) project().updateTrack(track.id, { instrument: device })
  return findTrack(track.id)
}

/** What follows a wait is no longer covered by the command's own undo step. */
const step = asOneUndo

function place(track: Track, s: { bufferId: string; name: string; buffer: AudioBuffer; bpm?: number }, at: number, repeat: number, replace?: boolean): string[] {
  const p = project()
  // A loop follows the song's tempo.
  const stretch = s.bpm ? s.bpm / p.bpm : 1
  const length = s.buffer.duration * stretch
  if (overlapsAny(p.clips, track.id, at, at + length * repeat)) {
    if (!replace) throw new Error(`${track.name} already has something there. Repeat with replace: true to write over it.`)
    p.deleteRange([track.id], at, at + length * repeat)
  }
  const clips = Array.from({ length: repeat }, (_, i) => makeAudioClip(track.id, s.bufferId, at + i * length, length, { name: s.name, ...(s.bpm && { warpBpm: s.bpm, stretch }) }))
  project().addClips(clips)
  setUi({ selectedTrackId: track.id, selectedClipId: clips[0].id })
  return clips.map((c) => short(c.id))
}

/** What a sample tool works on: a sample by id, or the audible part of an audio clip. */
async function material(a: Args): Promise<Sample & { clip?: Clip }> {
  if (!a.sample === !a.clip) throw new Error('Give one of sample or clip.')
  if (a.sample) return getSample(a.sample)
  const clip = findClip(a.clip)
  if (clip.midi) throw new Error('That clip is notes, not audio. Turn it into audio first with create_sample_from_selection.')
  await warpCache.ensure([clip])
  const audio = warpCache.resolve(clip)
  if (!audio) throw new Error("That clip's audio is missing from this browser.")
  const buffer = crop(audio.buffer, clip.bufferOffset, clip.bufferOffset + clip.duration)
  return { id: '', name: clip.name ?? 'Clip', buffer, bufferId: '', bpm: clip.warpBpm && project().bpm, licence: '', clip }
}
/** A changed sound: a new sample, and for a clip also in its place. */
function deliver(source: Sample & { clip?: Clip }, name: string, buffer: AudioBuffer, more: { bpm?: number; key?: string } = {}) {
  const sample = keepSample(name, buffer, { bpm: source.bpm, key: source.key, licence: source.licence || undefined, ...more })
  if (!source.clip) return made(sample)
  const { clip } = source
  const patch: Partial<Clip> = { bufferId: sample.bufferId, bufferOffset: 0, duration: buffer.duration, warpBpm: undefined, stretch: undefined, semitones: undefined, name }
  if (!inSession(clip) && overlapsAny(project().clips, clip.trackId, clip.timelineStart, clip.timelineStart + buffer.duration, clip.id)) throw new Error('It would run into the next clip. Make room first, or work on a sample instead.')
  project().edit((p) => ({ clips: p.clips.map((c) => (c.id === clip.id ? { ...c, ...patch } : c)), sessionClips: p.sessionClips.map((c) => (c.id === clip.id ? { ...c, ...patch } : c)) }))
  return { ...made(sample), clip: short(clip.id), in_place: true }
}

function span(a: Args): { from: number; to: number } {
  const from = toSeconds(a.start_bar ?? 1)
  const to = Math.min(songEnd(), from + (a.bars ?? 4) * barSeconds())
  if (!(to > from)) throw new Error('Nothing plays in those bars.')
  if (to - from > MAX_SECONDS) throw new Error(`At most ${MAX_SECONDS} seconds at a time, which is ${Math.floor(MAX_SECONDS / barSeconds())} bars here.`)
  return { from, to }
}
async function capture(trackIds: string[] | null, from: number, to: number, a: Args): Promise<AudioBuffer> {
  const buffer = await renderMix(projectData(project()), masteringSettings(), {
    from, to, cutTail: !a.tail, dry: !a.mastered, ...(trackIds && { soloTrackIds: trackIds }), ...(a.effects === false && { bypassEffects: true }),
  })
  if (report(buffer).silent) throw new Error('That comes out silent. Check the bars, and that the tracks play there.')
  return buffer
}

export const SAMPLE_COMMANDS: Record<string, (a: Args) => unknown> = {
  async search_samples(a) {
    if (a.category && !(CATEGORIES as readonly string[]).includes(a.category)) throw new Error(`No category "${a.category}". There are: ${CATEGORIES.join(', ')}.`)
    const page = a.page ?? 1
    const own = a.source === 'online' ? [] : searchLibrary(a)
    const mine = own.slice((page - 1) * PAGE, page * PAGE)
    const words = [a.query, a.character, !a.query && a.category].filter(Boolean).join(' ')
    // Online searches are rationed, so they wait until asked for or until the library has nothing.
    const goOnline = words && a.source !== 'library' && (a.source === 'online' || !own.length)
    const online = goOnline ? await searchSounds(words, a.category === 'loop' || a.category === 'break' ? 'loop' : 'any', page) : null
    const takes = page === 1 && a.source !== 'online' ? myTakes().filter((t) => !a.query || t.name.toLowerCase().includes(a.query.toLowerCase())) : []
    return {
      samples: mine.map((s) => ({ sample: s.id, name: s.name, category: s.category, character: s.character, seconds: round(s.seconds, 1), ...(s.bpm && { bpm: s.bpm }), ...(s.key && { key: s.key }) })),
      ...(online && { online: online.sounds.map((s) => ({ sample: s.id, name: s.name, by: s.by, seconds: round(s.seconds, 1) })) }),
      ...(takes.length && { made_here: takes.map((t) => ({ sample: t.id, name: t.name })) }),
      more: own.length > page * PAGE || !!online?.more, licence: 'library: made by MyDAW, free for any use. online: CC0 from Freesound, free for any use.',
      ...(!online && { online_too: 'source: "online" searches Freesound: real voices, whispers, field recordings, found sounds.' }),
    }
  },

  async preview_sample(a) {
    const s = await getSample(a.sample)
    const short = s.buffer.duration > 30 ? crop(s.buffer, 0, 30) : s.buffer
    return {
      ...about(s), licence: s.licence, measured: report(s.buffer),
      media: [...(await audioMedia([{ name: s.name, buffer: short }], a.format ?? 'mp3')), ...(a.picture === false ? [] : [await picture(s.name, short, 0, 1, 's')])],
    }
  },

  async import_sample(a) {
    if (!a.url === !a.data) throw new Error('Give one of url or data.')
    let bytes: ArrayBuffer
    if (a.data) bytes = Uint8Array.from(atob(a.data), (c) => c.charCodeAt(0)).buffer
    else {
      if (!/^https:\/\//.test(a.url)) throw new Error('Only https links.')
      const response = await fetch(a.url, { credentials: 'omit', referrerPolicy: 'no-referrer' }).catch(() => null)
      if (!response) throw new Error("That site doesn't let other pages read its files, or it can't be reached. Send the file itself in data, or ask the user to drop it on MyDAW.")
      if (!response.ok) throw new Error(`The link answered ${response.status}.`)
      if (Number(response.headers.get('content-length') ?? 0) > 40e6) throw new Error('That file is over 40 MB.')
      bytes = await response.arrayBuffer()
    }
    const buffer = await audioEngine.decode(bytes).catch(() => {
      throw new Error("That isn't audio this browser can read. WAV and MP3 always work.")
    })
    return made(keepSample(a.name, buffer, { bpm: a.bpm, licence: 'Imported: its rights are the user\'s to check' }))
  },

  async load_sample(a) {
    const s = await getSample(a.sample)
    const as = a.as ?? (a.track && findTrack(a.track).kind === 'midi' ? 'instrument' : 'clip')
    if (as === 'clip') {
      const { track, clips } = step(() => {
        const track = audioTrack(a.track, a.name ?? s.name)
        return { track, clips: place(track, s, toSeconds(a.start_bar ?? 1), a.repeat ?? 1, a.replace) }
      })
      await warpCache.ensure(project().clips.filter((c) => c.bufferId === s.bufferId))
      return { track: track.name, clips, start_bar: a.start_bar ?? 1, bars_each: round((s.buffer.duration * (s.bpm ? s.bpm / project().bpm : 1)) / barSeconds(), 3) }
    }
    if (as === 'reverb') {
      if (!a.track) throw new Error('Say which track.')
      const owner = a.track === 'master' ? 'master' : findTrack(a.track).id
      const chain = owner === 'master' ? project().masterDevices : findTrack(owner).devices
      const patch = { bufferId: s.bufferId, sampleName: s.name }
      const known = chain.find((d) => d.type === 'convolution')
      if (known) project().updateDevice(owner, known.id, patch)
      else project().addDevice(owner, { ...makeDevice('convolution'), ...patch })
      return `The convolution reverb there now uses "${s.name}" as its space.`
    }
    const root = a.root === undefined ? rootOf(s) : keyNumber(a.root)
    const zone: Zone = {
      bufferId: s.bufferId, name: s.name, root, lo: a.low_key === undefined ? 0 : keyNumber(a.low_key), hi: a.high_key === undefined ? 127 : keyNumber(a.high_key), velLo: a.low_velocity ?? 0, velHi: a.high_velocity ?? 1,
    }
    if (zone.lo > zone.hi || zone.velLo > zone.velHi) throw new Error('The low end of a layer is above its high end.')
    const track = step(() => {
      const t = midiTrack(a.track, a.name ?? s.name, makeDevice('sampler'))
      const device = t.instrument!
      project().updateDevice(t.id, device.id, as === 'layer' ? { zones: [...(device.zones ?? []), zone] } : { bufferId: s.bufferId, sampleName: s.name, zones: undefined, params: { ...device.params, root } })
      return t
    })
    setUi({ selectedTrackId: track.id, detail: 'devices' })
    return { track: track.name, root: pitchName(root), layers: as === 'layer' ? findTrack(track.id).instrument!.zones!.length : undefined, next: 'write_clip to play it; set_device with "sampler" for stretch, slices, grains, reverse and loop.' }
  },

  async assign_drum_pad(a) {
    const pitch = PAD_NAMES[a.pad]
    if (pitch === undefined) throw new Error(`No pad called "${a.pad}". Pads: ${Object.keys(PAD_NAMES).join(', ')}.`)
    const s = await getSample(a.sample)
    if (a.track && findTrack(a.track).instrument?.type !== 'drums') throw new Error(`"${findTrack(a.track).name}" has no drum rack, so it has no pads. Leave track out for a new one.`)
    const knobs = Object.fromEntries((['volume_db', 'tune', 'decay', 'pan'] as const).flatMap((k) => (a[k] === undefined ? [] : [[`${pitch}.${k === 'volume_db' ? 'vol' : k}`, a[k]]])))
    const track = step(() => {
      const t = midiTrack(a.track, a.name ?? 'Drum Rack', makeDevice('drums'))
      const device = t.instrument!
      project().updateDevice(t.id, device.id, { pads: { ...device.pads, [pitch]: { bufferId: s.bufferId, name: s.name } }, params: { ...device.params, ...knobs } })
      return t
    })
    return `"${s.name}" is on the ${a.pad} pad of ${track.name}.`
  },

  // --- Resampling ---------------------------------------------------------------------------

  async resample_range(a) {
    const { from, to } = span(a)
    const tracks = a.tracks?.length ? (a.tracks as string[]).map(findTrack) : null
    const buffer = await capture(tracks && tracks.map((t) => t.id), from, to, a)
    return made(keepSample(a.name ?? `${tracks ? tracks.map((t) => t.name).join(' + ') : 'Mix'} ${toBar(from)}`, buffer, { bpm: a.tail ? undefined : project().bpm }))
  },

  async create_sample_from_selection(a) {
    const chosen = ui().selection
    let [ids, from, to]: [string[], number, number] = [[], 0, 0]
    if (a.clip) {
      const clip = findClip(a.clip)
      if (inSession(clip)) throw new Error('That clip is in the Session. Put it in the arrangement first.')
      ;[ids, from, to] = [[clip.trackId], clip.timelineStart, clipEnd(clip)]
    } else if (chosen) [ids, from, to] = [chosen.trackIds, chosen.start, chosen.end]
    else throw new Error('Nothing is selected in MyDAW. Name a clip, or use resample_range with bars.')
    if (to - from > MAX_SECONDS) throw new Error(`At most ${MAX_SECONDS} seconds.`)
    const buffer = await capture(ids, from, to, a)
    return { from_bar: toBar(from), to_bar: toBar(to), ...made(keepSample(a.name ?? `${project().tracks.find((t) => t.id === ids[0])?.name} sample`, a.trim === false ? buffer : trimmed(buffer))) }
  },

  async bounce_track(a) {
    const track = findTrack(a.track)
    const all = a.bars === undefined && a.start_bar === undefined
    const own = project().clips.filter((c) => c.trackId === track.id && !c.muted)
    if (!own.length) throw new Error(`${track.name} has nothing in the arrangement.`)
    const { from, to } = all ? { from: Math.min(...own.map((c) => c.timelineStart)), to: Math.max(...own.map(clipEnd)) } : span(a)
    const buffer = await capture([track.id], from, to, { ...a, tail: a.tail ?? all })
    const sample = keepSample(`${track.name} audio`, buffer)
    const audio = makeTrack('audio', a.name ?? `${track.name} audio`, { color: track.color })
    project().edit((p) => {
      const at = p.tracks.findIndex((t) => t.id === track.id) + 1
      const tracks = p.tracks.map((t) => (t.id === track.id && a.original !== 'keep' ? { ...t, muted: true } : t))
      return { tracks: [...tracks.slice(0, at), audio, ...tracks.slice(at)], clips: [...p.clips, makeAudioClip(audio.id, sample.bufferId, from, buffer.duration, { name: sample.name })] }
    })
    return { track: audio.name, clip: short(project().clips.find((c) => c.trackId === audio.id)!.id), original: a.original === 'keep' ? 'still playing' : 'muted', ...made(sample) }
  },

  async freeze_track(a) {
    const track = findTrack(a.track)
    const stand = project().tracks.find((t) => t.freezes === track.id)
    if (a.frozen === false) {
      if (!stand) throw new Error(`${track.name} isn't frozen.`)
      unfreezeTrack(track.id)
      return `${track.name} plays live again.`
    }
    if (stand) throw new Error(`${track.name} is already frozen.`)
    await freezeTrack(track.id)
    return `${track.name} is frozen: it plays from a recording on "${track.name} (frozen)", its instrument and effects rest, and freeze_track with frozen: false brings them back.`
  },

  async reverse_audio(a) {
    const s = await material(a)
    return deliver(s, `${s.name} reversed`, reverse(s.buffer))
  },

  async stretch_audio(a) {
    const s = await material(a)
    if ([a.factor, a.to_bpm, a.to_bars].filter((x) => x !== undefined).length !== 1) throw new Error('Give one of factor, to_bpm or to_bars.')
    if (a.to_bpm && !s.bpm && !a.from_bpm) throw new Error("Its tempo isn't known. Say from_bpm, or use factor or to_bars.")
    const factor = a.factor ?? (a.to_bpm ? (a.from_bpm ?? s.bpm!) / a.to_bpm : (a.to_bars * barSeconds()) / s.buffer.duration)
    if (!(factor >= 0.1 && factor <= 10)) throw new Error(`That is ${round(factor)} times the length; it goes from 0.1 to 10.`)
    return deliver(s, `${s.name} x${round(factor)}`, await stretchBuffer(s.buffer, factor, a.semitones ?? 0), { bpm: a.to_bpm ?? (a.to_bars ? project().bpm : s.bpm && s.bpm / factor) })
  },

  async pitch_shift_audio(a) {
    const s = await material(a)
    if (!a.semitones && a.formants === undefined) throw new Error('Say how far to shift: semitones, formants, or both.')
    let buffer = a.semitones ? await stretchBuffer(s.buffer, a.tape ? Math.pow(2, -a.semitones / 12) : 1, a.semitones) : s.buffer
    // Shifting took the formants along; put them where they were asked to be.
    if (a.formants !== undefined) buffer = newBuffer(channelsOf(buffer).map((c) => shiftFormants(c, a.formants - a.semitones)), buffer.sampleRate)
    const signed = (v: number) => `${v > 0 ? '+' : ''}${v}`
    return deliver(s, `${s.name} ${a.semitones ? signed(a.semitones) : `formants ${signed(a.formants)}`}`, buffer, { ...(a.semitones && { key: undefined }), ...(a.tape && { bpm: undefined }) })
  },

  async slice_audio(a) {
    const s = await material(a)
    const byHits = (a.by ?? 'hits') === 'hits'
    const most = a.slices ?? 16
    const cuts: [number, number][] = []
    for (let i = 0; i < most; i++) {
      const cut = sliceAt(s.buffer, 0, s.buffer.duration, most, byHits, i)
      if (cut) cuts.push(cut)
    }
    const to = a.to ?? 'instrument'
    const beats = (seconds: number) => (seconds * (s.bpm ?? project().bpm)) / 60
    let pitches = cuts.map((_, i) => 36 + i)
    if (to === 'samples') {
      return { slices: cuts.map(([x, y], i) => about(keepSample(`${s.name} ${i + 1}`, crop(s.buffer, x, y)))) }
    }
    if (to === 'pads' && cuts.length > PADS.length) throw new Error(`There are ${PADS.length} pads. Ask for at most ${PADS.length} slices.`)
    const name = a.name ?? `${s.name} slices`
    if (to === 'pads') pitches = cuts.map((_, i) => PADS[i].pitch)
    const device: Device = to === 'pads'
      ? { ...makeDevice('drums'), pads: Object.fromEntries(cuts.map(([x, y], i) => [pitches[i], { bufferId: keepSample(`${s.name} ${i + 1}`, crop(s.buffer, x, y)).bufferId, name: `Slice ${i + 1}` }])) }
      : { ...makeDevice('sampler', { play: 2, slices: most, sliceBy: byHits ? 1 : 0, loop: 0 }), bufferId: s.bufferId || keepSample(s.name, s.buffer).bufferId, sampleName: s.name }
    const { track, clip } = step(() => {
      const track = midiTrack(undefined, name, device)
      if (!a.start_bar) return { track, clip: null }
      const length = Math.max(1, Math.round(beats(s.buffer.duration) * 4) / 4)
      const notes = cuts.map(([x, y], i) => ({ id: uid(), pitch: pitches[i], start: beats(x), length: Math.max(0.05, beats(y - x) - 0.01), velocity: 0.9 }))
      const clip = makeMidiClip(track.id, toSeconds(a.start_bar), length, project().bpm, { name: track.name, midi: { notes, lengthBeats: length, offsetBeats: 0 } })
      project().addClips([clip])
      return { track, clip }
    })
    const pad = (pitch: number) => Object.keys(PAD_NAMES).find((k) => PAD_NAMES[k] === pitch)
    return {
      track: track.name, ...(clip && { clip: short(clip.id), clip_note: 'Plays the slices in their original order and rhythm; rewrite it to rearrange them.' }),
      slices: cuts.map(([x, y], i) => ({ play: to === 'pads' ? pad(pitches[i]) : pitchName(pitches[i]), at_beat: round(beats(x)), beats: round(beats(y - x)) })),
    }
  },
}
