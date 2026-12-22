import { SYNTH_PRESETS, makeDevice } from '../audio-engine/devices/presets'
import type { Clip, Device, Note, ProjectData, SessionClip, Track } from '../types/project'
import { uid } from './clipOps'
import { emptyProject, makeMidiClip, makeTrack } from './project'

/** A sixteen-step row: which steps sound, which are accented, and (for pitched parts) scale degrees. */
interface Row {
  on: number[]
  accents?: number[]
  degrees?: number[]
  /** Steps before it repeats. Other than 16 it drifts against the bar (polymetre). */
  length?: number
  /** Note length in steps. */
  gate?: number
}

interface Style {
  name: string
  hint: string
  bpm: number
  swing: number
  /** 0..100, as in the game. */
  drive: number
  pump: number
  rows: Partial<Record<'kick' | 'clap' | 'ch' | 'oh' | 'perc' | 'bass' | 'acid' | 'stab', Row>>
}

const BEAT = [0, 4, 8, 12]
const OFF = [2, 6, 10, 14]
const ALL = Array.from({ length: 16 }, (_, i) => i)
const PHRYGIAN = [0, 1, 3, 5, 7, 8, 10, 12]
const BASE = { bass: 29, acid: 41, stab: 53 }
const DRUM = { kick: 36, clap: 39, ch: 42, oh: 46, perc: 43 }

/** The four techno styles from Pajarracum's studio (missions.js), step for step. */
export const STYLES: Style[] = [
  {
    name: 'Detroit', hint: '128 BPM, chords through delay and plenty of swing', bpm: 128, swing: 58, drive: 35, pump: 60,
    rows: {
      kick: { on: BEAT }, clap: { on: [4, 12] }, oh: { on: OFF },
      ch: { on: [0, 1, 3, 4, 6, 7, 8, 9, 11, 12, 14, 15], accents: [3, 7, 11, 15] },
      bass: { on: [2, 5, 7, 10, 14], degrees: [0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 6, 0] },
      stab: { on: [3, 6, 11] }, perc: { on: [2, 5], length: 12 },
    },
  },
  {
    name: 'Berlín hipnótico', hint: '134 BPM, rolling rumble and percussion every 7 steps', bpm: 134, swing: 52, drive: 60, pump: 85,
    rows: {
      kick: { on: BEAT }, ch: { on: ALL, accents: OFF },
      bass: { on: [1, 2, 3, 5, 6, 7, 9, 10, 11, 13, 14, 15], accents: [3, 7, 11, 15] },
      perc: { on: [0, 3, 5], length: 7 }, stab: { on: [10] },
    },
  },
  {
    name: 'Acid', hint: '136 BPM, the line is in charge: ride its cutoff', bpm: 136, swing: 54, drive: 35, pump: 60,
    rows: {
      kick: { on: BEAT }, clap: { on: [4, 12] }, oh: { on: OFF }, ch: { on: ALL.filter((i) => i % 4 !== 2) },
      acid: { on: [0, 1, 3, 4, 6, 7, 9, 10, 12, 13, 15], accents: [3, 6, 10, 15], degrees: [0, 0, 0, 7, 0, 0, 2, 0, 0, 0, 7, 0, 0, 1, 0, 6], gate: 0.7 },
    },
  },
  {
    name: 'Industrial', hint: '142 BPM, a wrecked kick and claps that stumble', bpm: 142, swing: 50, drive: 95, pump: 70,
    rows: {
      kick: { on: [0, 4, 8, 12, 14], accents: [0, 8] }, clap: { on: [4, 7, 12], accents: [12] },
      ch: { on: ALL.filter((i) => i % 2 === 1), accents: [3, 11] }, oh: { on: OFF, accents: [6, 14] },
      bass: { on: [2, 3, 6, 7, 10, 11, 15], degrees: [0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1] },
      perc: { on: [0, 2, 3], length: 5 },
    },
  },
]

/** Which of the eight sections each part plays in: the game's own default arrangement. */
const SECTIONS: Record<string, string> = {
  kick: '11101111', clap: '00101100', ch: '11111110', oh: '00101110', perc: '01111111',
  bass: '01101110', acid: '00011100', stab: '00011000',
}
const BARS_PER_SECTION = 4
const SCENES: { name: string; parts: string[] }[] = [
  { name: 'Intro', parts: ['kick', 'ch'] },
  { name: 'Groove', parts: ['kick', 'ch', 'oh', 'perc', 'bass'] },
  { name: 'Full', parts: ['kick', 'clap', 'ch', 'oh', 'perc', 'bass', 'acid', 'stab'] },
  { name: 'Break', parts: ['ch', 'perc', 'acid', 'stab'] },
]

function notesOf(part: string, row: Row): Note[] {
  return row.on.flatMap((step) => {
    const accent = row.accents?.includes(step)
    const velocity = accent ? 1 : part === 'ch' ? 0.57 : 0.78
    const drum = DRUM[part as keyof typeof DRUM]
    const degree = PHRYGIAN[row.degrees?.[step] ?? 0]
    const pitches = drum
      ? [drum]
      : (part === 'stab' ? [0, 3, 7, 10] : [0]).map((x) => BASE[part as keyof typeof BASE] + degree + x)
    return pitches.map((pitch) => ({ id: uid(), pitch, start: step / 4, length: (row.gate ?? 0.8) / 4, velocity }))
  })
}

const synth = (name: string, extra: Record<string, number> = {}): Device =>
  makeDevice('synth', { ...SYNTH_PRESETS.find((p) => p.name === name)!.params, ...extra })

/** A complete, playable project: instruments, routing, a Session to jam with and an arrangement. */
export function buildStyle(style: Style): ProjectData {
  const base = emptyProject()
  const [reverb, echo] = base.tracks
  const kick = makeTrack('midi', 'Kick', {
    color: '#ff3a24',
    volume: 0.85,
    instrument: makeDevice('drums'),
    devices: [makeDevice('saturator', { drive: (style.drive / 100) * 14, out: -3 - (style.drive / 100) * 3 })],
  })
  const pump = (): Device => ({
    ...makeDevice('compressor', { threshold: -14 - style.pump * 0.28, ratio: 10, attack: 0.001, release: 0.13, knee: 3 }),
    sidechainTrackId: kick.id,
  })
  const drums = makeTrack('midi', 'Hats & Clap', { color: '#46b4d8', volume: 0.6, instrument: makeDevice('drums'), sends: { [reverb.id]: 0.12 } })
  const perc = makeTrack('midi', 'Perc', { color: '#e8b34b', volume: 0.6, instrument: makeDevice('drums'), sends: { [reverb.id]: 0.14, [echo.id]: 0.25 } })
  const bass = makeTrack('midi', 'Bass', { color: '#ff7d42', volume: 0.8, instrument: synth('Rolling Bass', { sub: 0.7 }), devices: [pump()] })
  const acid = makeTrack('midi', 'Acid', {
    color: '#cdf53c', volume: 0.6, instrument: synth('Ácido de nave'),
    devices: [makeDevice('saturator', { drive: 10, out: -6 }), pump()], sends: { [echo.id]: 0.18 },
  })
  const stab = makeTrack('midi', 'Stab', { color: '#f27fa8', volume: 0.6, instrument: synth('Stab de nave'), devices: [pump()], sends: { [echo.id]: 0.45, [reverb.id]: 0.3 } })

  const home: Record<string, Track> = { kick, clap: drums, ch: drums, oh: drums, perc, bass, acid, stab }
  const parts = Object.keys(style.rows) as (keyof Style['rows'])[]
  const tracks = [kick, drums, perc, bass, acid, stab].filter((t) => parts.some((p) => home[p] === t))
  const seconds = (beats: number) => (beats * 60) / style.bpm

  /** One track's content when only the given parts are playing. */
  const content = (track: Track, playing: string[]) => {
    const mine = parts.filter((p) => home[p] === track && playing.includes(p))
    return {
      notes: mine.flatMap((p) => notesOf(p, style.rows[p]!)),
      lengthBeats: (style.rows[mine[0]]?.length ?? 16) / 4,
      name: mine.length ? track.name : '',
    }
  }

  const clips: Clip[] = []
  for (const track of tracks) {
    let open: { key: string; clip: Clip } | null = null
    for (let s = 0; s < 8; s++) {
      const playing = parts.filter((p) => home[p] === track && SECTIONS[p][s] === '1')
      const beats = BARS_PER_SECTION * 4
      const key = playing.join()
      if (open && open.key === key) {
        open.clip.duration += seconds(beats)
        continue
      }
      open = null
      if (!playing.length) continue
      const { notes, lengthBeats } = content(track, playing)
      const clip = makeMidiClip(track.id, seconds(s * beats), beats, style.bpm, {
        name: track.name,
        midi: { notes, lengthBeats, offsetBeats: 0 },
      })
      clips.push(clip)
      open = { key, clip }
    }
  }

  const scenes = SCENES.map((s) => ({ id: uid(), name: s.name }))
  const sessionClips: SessionClip[] = tracks.flatMap((track) =>
    SCENES.flatMap((scene, i) => {
      const { notes, lengthBeats } = content(track, scene.parts)
      if (!notes.length) return []
      return [{
        ...makeMidiClip(track.id, 0, lengthBeats, style.bpm, { name: scene.name, midi: { notes, lengthBeats, offsetBeats: 0 } }),
        sceneId: scenes[i].id,
        loop: true,
      }]
    }),
  )

  // Brings the mix up to a club-ish level; the ceiling catches the kick.
  const masterDevices = [makeDevice('limiter', { gain: 7 })]
  return { ...base, masterDevices, tracks: [...tracks, reverb, echo], clips, scenes, sessionClips, bpm: style.bpm, swing: style.swing }
}
