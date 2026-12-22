import { SYNTH_PRESETS, makeDevice } from '../audio-engine/devices/presets'
import type { AutomationLane, Clip, Device, Note, ProjectData, SessionClip, Track } from '../types/project'
import { uid } from './clipOps'
import { emptyProject, makeMidiClip, makeTrack } from './project'

/**
 * Drum rows by pad, one character per sixteenth: "X" accent, "x" hit, "o" ghost, "." rest.
 * Pitched parts are text: "A2:4 .:2 C3+E3:8" is A2 for four sixteenths, a two-step rest, a chord.
 */
type Pattern = string | Record<string, string>

interface Part {
  name: string
  color: string
  volume: number
  instrument: Device
  /** Alternative patterns for the same track, picked by the sections. */
  patterns: Record<string, Pattern>
  devices?: Device[]
  /** Duck under the kick; 0..1. */
  pump?: number
  pan?: number
  reverb?: number
  echo?: number
  velocity?: number
  /** Automation as [bar, value] points. Devices are addressed "synth:cutoff" or "<index>:param". */
  moves?: Record<string, [number, number][]>
}

interface Section {
  name: string
  bars: number
  /** Which pattern each part plays, by part name. */
  play: Record<string, string>
}

export interface ExampleSong {
  name: string
  genre: string
  hint: string
  bpm: number
  swing: number
  scale: ProjectData['scale']
  /** Drive into the master limiter, in dB. */
  gain: number
  parts: () => Part[]
  sections: Section[]
}

const PAD: Record<string, number> = {
  kick: 36, rim: 37, snare: 38, clap: 39, snare2: 40, tomLow: 41, hat: 42, perc: 43, pedal: 44, tomMid: 45,
  open: 46, shaker: 47, tomHigh: 48, crash: 49, bell: 50, ride: 51,
}
const STEP_VELOCITY: Record<string, number> = { X: 1, x: 0.75, o: 0.4 }
const SEMITONE: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

/** "F#2" → 54: C3 is 60. */
export function pitchOf(name: string): number {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(name)
  if (!m) throw new Error(`Bad note "${name}"`)
  return SEMITONE[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (Number(m[3]) + 2) * 12
}

export function readPattern(pattern: Pattern, velocity = 0.8): { notes: Note[]; lengthBeats: number } {
  if (typeof pattern !== 'string') {
    const rows = Object.entries(pattern)
    const steps = Math.max(...rows.map(([, row]) => row.length))
    const notes = rows.flatMap(([pad, row]) =>
      Array.from({ length: steps }, (_, i) => i).flatMap((i) => {
        const v = STEP_VELOCITY[row[i % row.length]]
        return v ? [{ id: uid(), pitch: PAD[pad], start: i / 4, length: 0.2, velocity: v }] : []
      }),
    )
    return { notes, lengthBeats: steps / 4 }
  }
  let step = 0
  const notes: Note[] = []
  for (const token of pattern.trim().split(/\s+/)) {
    const [what, length] = token.split(':')
    const steps = Number(length)
    if (!(steps > 0)) throw new Error(`Bad length in "${token}"`)
    if (what !== '.') {
      for (const name of what.split('+')) {
        // A hair short, so a repeated note is struck again; a downbeat is a little stronger.
        notes.push({ id: uid(), pitch: pitchOf(name), start: step / 4, length: steps / 4 - 0.02, velocity: velocity * (step % 4 === 0 ? 1.1 : 0.95) })
      }
    }
    step += steps
  }
  return { notes, lengthBeats: step / 4 }
}

const synth = (preset: string, extra: Record<string, number> = {}): Device =>
  makeDevice('synth', { ...SYNTH_PRESETS.find((p) => p.name === preset)!.params, ...extra })
const drums = (kit: number): Device => makeDevice('drums', { kit })
/** The same rhythm over each bar's root note: "r:2" is the root, "u:2" the octave above, "f:2" the fifth. */
const overRoots = (rhythm: string, roots: string[]): string =>
  roots.map((root) => rhythm.replace(/[ruf](?=:)/g, (k) => {
    const pitch = pitchOf(root) + { r: 0, u: 12, f: 7 }[k as 'r' | 'u' | 'f']
    return `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][pitch % 12]}${Math.floor(pitch / 12) - 2}`
  })).join(' ')
const overChords = (rhythm: string, chords: string[]): string =>
  chords.map((chord) => rhythm.replace(/c(?=:)/g, chord)).join(' ')

export const EXAMPLE_SONGS: ExampleSong[] = [
  {
    name: 'Última salida', genre: 'Bakalao', hint: '148 BPM. Hoover, off-beat bass and a melody for the last exit', bpm: 148, swing: 50,
    scale: { root: 9, name: 'Minor' }, gain: 4,
    parts: (): Part[] => [
      { name: 'Kick', color: '#ff5a46', volume: 0.5, instrument: drums(2), devices: [makeDevice('saturator', { drive: 7, out: -4 })],
        patterns: { A: { kick: 'X...X...X...X...' }, fill: { kick: `${'X...X...X...X...'.repeat(3)}X...X...X.X.XXXX` } } },
      { name: 'Drums', color: '#46b4d8', volume: 1.0, instrument: drums(2), reverb: 0.08,
        patterns: {
          light: { hat: '..x...x...x...x.', shaker: 'o.o.o.o.o.o.o.o.' },
          A: { clap: '....X.......X...', open: '..X...X...X...X.', hat: 'x.oxx.oxx.oxx.ox' },
          roll: { snare: `${'x...x...x...x...'.repeat(2)}${'x.x.x.x.x.x.x.x.'}${'xxxxxxxxXXXXXXXX'}`, crash: `X${'.'.repeat(63)}` },
        } },
      { name: 'Bass', color: '#ff7d42', volume: 1.1, instrument: synth('Rolling Bass', { cutoff: 480, sub: 0.6, d: 0.2 }), pump: 0.6,
        patterns: { A: overRoots('.:2 r:2 .:2 r:2 .:2 r:2 .:2 u:2', ['A0', 'F0', 'C1', 'G0']) } },
      { name: 'Hoover', color: '#e8b34b', volume: 0.8, instrument: synth('Hoover'), pump: 0.5, reverb: 0.12, echo: 0.15,
        patterns: { A: 'A2:3 A2:3 C3:2 A2:3 G2:3 E2:2 F2:3 F2:3 A2:2 C3:4 A2:4 G2:3 G2:3 C3:2 E3:3 D3:3 C3:2 B2:3 B2:3 G2:2 D3:4 B2:4' } },
      { name: 'Lead', color: '#c084fc', volume: 1.0, instrument: synth('Supersaw Lead'), pump: 0.5, reverb: 0.25, echo: 0.25,
        patterns: {
          A: 'E3:3 A3:3 C4:2 B3:3 A3:3 G3:2 A3:6 F3:2 C3:4 F3:4 G3:3 C4:3 E4:2 D4:3 C4:3 B3:2 D4:6 B3:2 G3:4 B3:4',
          B: 'E4:3 D4:3 C4:2 B3:3 C4:3 A3:2 F4:6 E4:2 C4:4 A3:4 G4:3 E4:3 C4:2 E4:3 D4:3 C4:2 B3:6 C4:2 D4:4 G4:4',
        } },
      { name: 'Strings', color: '#7aa2f7', volume: 0.7, instrument: synth('Cold Strings'), pump: 0.35, reverb: 0.3,
        patterns: { A: 'A2+C3+E3:16 F2+A2+C3:16 G2+C3+E3:16 G2+B2+D3:16' }, moves: { 'synth:cutoff': [[0, 700], [8, 3600], [32, 1200], [40, 7000], [56, 3600]] } },
      { name: 'Riser', color: '#a9dbe2', volume: 0.2, instrument: synth('Noise Riser', { a: 5, fa: 6 }), reverb: 0.3, patterns: { A: 'C3:60 .:4' } },
    ],
    sections: [
      { name: 'Intro', bars: 8, play: { Kick: 'A', Drums: 'light', Strings: 'A' } },
      { name: 'Groove', bars: 8, play: { Kick: 'A', Drums: 'A', Bass: 'A', Hoover: 'A' } },
      { name: 'Melody', bars: 16, play: { Kick: 'A', Drums: 'A', Bass: 'A', Lead: 'A', Strings: 'A' } },
      { name: 'Break', bars: 4, play: { Lead: 'A', Strings: 'A' } },
      { name: 'Build', bars: 4, play: { Kick: 'fill', Drums: 'roll', Lead: 'B', Strings: 'A', Riser: 'A' } },
      { name: 'Drop', bars: 16, play: { Kick: 'A', Drums: 'A', Bass: 'A', Hoover: 'A', Lead: 'B', Strings: 'A' } },
      { name: 'Outro', bars: 8, play: { Kick: 'A', Drums: 'light', Bass: 'A' } },
    ],
  },
  {
    name: 'Cumbia del patio', genre: 'Electro cumbia', hint: '98 BPM. Güiro, cowbell and an accordion that answers itself', bpm: 98, swing: 54,
    scale: { root: 2, name: 'Harmonic minor' }, gain: 5,
    parts: (): Part[] => [
      { name: 'Kick', color: '#ff5a46', volume: 0.56, instrument: drums(1), patterns: { A: { kick: 'X.......X.....o.' }, four: { kick: 'X...X...X...X...' } } },
      { name: 'Percussion', color: '#e8b34b', volume: 0.65, instrument: drums(1), reverb: 0.08,
        patterns: {
          guiro: { shaker: 'X.xxX.xxX.xxX.xx' },
          A: { shaker: 'X.xxX.xxX.xxX.xx', bell: 'x...x...x...x...', tomHigh: '......xx......xx', tomMid: '...x.......x....', rim: '....X.......X...' },
          fill: { shaker: 'X.xxX.xxX.xxX.xx', bell: 'x...x...x...x...', tomHigh: 'X.xx....X.xx....', tomMid: '....X.xx........', tomLow: '............X.XX' },
        } },
      { name: 'Bass', color: '#ff7d42', volume: 1.3, instrument: synth('Sub Bass', { osc1: 1, cutoff: 1100, s: 0.6 }), pump: 0.25,
        patterns: { A: 'D1:6 .:2 A1:4 F1:4 G1:6 .:2 D2:4 A#1:4 A1:6 .:2 E1:4 C#2:4 D1:6 .:2 A1:4 D1:4' } },
      { name: 'Organ', color: '#7ee0a1', volume: 0.42, instrument: synth('Órgano house'), pump: 0.3, reverb: 0.15, pan: -0.2,
        patterns: { A: overChords('.:2 c:1 .:3 c:1 .:3 c:1 .:3 c:1 .:1', ['D3+F3+A3', 'D3+G3+Bb3', 'C#3+E3+A3', 'D3+F3+A3']) } },
      { name: 'Accordion', color: '#f27fa8', volume: 0.55, pan: 0.12, reverb: 0.18, echo: 0.16,
        instrument: synth('Organ', { osc1: 2, osc2: 3, semi2: 0, fine2: 11, mix2: 0.6, sub: 0, cutoff: 3400, a: 0.015, lfoPitch: 7, lfoRate: 5.5, vol: -12 }),
        patterns: {
          A: 'A2:2 D3:2 F3:2 E3:2 D3:4 A2:4 A#2:2 D3:2 G3:2 F3:2 D3:4 A#2:4 A2:2 C#3:2 E3:2 G3:2 F3:2 E3:2 C#3:4 D3:4 F3:2 E3:2 D3:6 .:2',
          B: 'F3+A3:3 F3+A3:1 F3+A3:2 E3+G3:2 D3+F3:2 E3+G3:2 F3+A3:4 G3+A#3:3 G3+A#3:1 G3+A#3:2 F3+A3:2 D3+G3:8 E3+G3:3 E3+G3:1 E3+G3:2 F3+A3:2 G3+A#3:2 F3+A3:2 E3+G3:4 D3+F3:12 .:4',
        } },
      { name: 'Siren', color: '#46b4d8', volume: 0.35, instrument: synth('Sirena'), echo: 0.4, reverb: 0.2, patterns: { A: 'A3:6 .:58' } },
    ],
    sections: [
      { name: 'Intro', bars: 4, play: { Percussion: 'guiro', Organ: 'A', Siren: 'A' } },
      { name: 'Verse', bars: 8, play: { Kick: 'A', Percussion: 'A', Bass: 'A', Organ: 'A', Accordion: 'A' } },
      { name: 'Chorus', bars: 8, play: { Kick: 'four', Percussion: 'A', Bass: 'A', Organ: 'A', Accordion: 'B' } },
      { name: 'Drum break', bars: 4, play: { Kick: 'A', Percussion: 'fill', Siren: 'A' } },
      { name: 'Verse 2', bars: 4, play: { Kick: 'A', Percussion: 'A', Bass: 'A', Accordion: 'A' } },
      { name: 'Last chorus', bars: 8, play: { Kick: 'four', Percussion: 'A', Bass: 'A', Organ: 'A', Accordion: 'B', Siren: 'A' } },
      { name: 'Outro', bars: 4, play: { Percussion: 'guiro', Bass: 'A', Organ: 'A' } },
    ],
  },
  {
    name: 'Azotea', genre: 'Deep house', hint: '122 BPM. Minor ninths, a round bass and a filter opening with the sun', bpm: 122, swing: 56,
    scale: { root: 5, name: 'Minor' }, gain: 5,
    parts: (): Part[] => [
      { name: 'Kick', color: '#ff5a46', volume: 0.63, instrument: drums(2), patterns: { A: { kick: 'X...X...X...X...' } } },
      { name: 'Drums', color: '#46b4d8', volume: 0.8, instrument: drums(2), reverb: 0.1,
        patterns: {
          light: { hat: '..x...x...x...x.', shaker: 'oxooxooxoxooxoox' },
          A: { clap: '....X.......X...', open: '..x...x...x...x.', shaker: 'oxooxooxoxooxoox', rim: '...x......x..x..' },
        } },
      { name: 'Bass', color: '#ff7d42', volume: 1.3, instrument: synth('Sub Bass', { osc1: 1, cutoff: 700, fenv: 14, s: 0.7 }), pump: 0.5,
        patterns: { A: 'F0:3 .:3 F0:2 .:2 F1:1 .:1 D#1:2 F1:2 A#0:3 .:3 A#0:2 .:2 A#1:1 .:1 G#1:2 F1:2 C#1:3 .:3 C#1:2 .:2 C#2:1 .:1 C2:2 G#1:2 C1:3 .:3 C1:2 .:2 C2:1 .:1 A#1:2 G1:2' } },
      { name: 'Keys', color: '#a9dbe2', volume: 0.9, instrument: synth('Electric Keys', { d: 0.8, vol: -9 }), pump: 0.35, reverb: 0.2, echo: 0.14, devices: [makeDevice('chorus', { mix: 0.35 })],
        patterns: { A: overChords('c:3 .:3 c:2 .:2 c:4 .:2', ['Ab2+C3+Eb3+G3', 'Ab2+C3+Db3+F3', 'Ab2+C3+Eb3+F3', 'G2+Bb2+C3+Eb3']) } },
      { name: 'Pad', color: '#7aa2f7', volume: 0.55, instrument: synth('Warm Pad', { vol: -11 }), pump: 0.6, reverb: 0.3,
        patterns: { A: 'C3+G3:32 C3+F3:16 Bb2+Eb3:16' }, moves: { 'synth:cutoff': [[0, 250], [16, 1100], [28, 500], [36, 3200], [48, 700]] } },
      { name: 'Pluck', color: '#e8b34b', volume: 0.8, pan: 0.2, instrument: synth('Pluck'), pump: 0.25, reverb: 0.2, echo: 0.4,
        patterns: { A: '.:4 C4:2 G3:2 .:2 F3:2 G3:4 .:2 G#3:2 .:2 F3:2 .:2 C3:2 D#3:4 .:4 C4:2 G#3:2 .:2 G3:2 F3:4 .:2 D#3:2 .:2 G3:2 .:2 A#3:2 C4:4' } },
    ],
    sections: [
      { name: 'Intro', bars: 8, play: { Kick: 'A', Drums: 'light', Pad: 'A' } },
      { name: 'Groove', bars: 8, play: { Kick: 'A', Drums: 'A', Bass: 'A', Keys: 'A' } },
      { name: 'Full', bars: 12, play: { Kick: 'A', Drums: 'A', Bass: 'A', Keys: 'A', Pad: 'A', Pluck: 'A' } },
      { name: 'Break', bars: 8, play: { Keys: 'A', Pad: 'A', Pluck: 'A' } },
      { name: 'Full 2', bars: 12, play: { Kick: 'A', Drums: 'A', Bass: 'A', Keys: 'A', Pad: 'A', Pluck: 'A' } },
      { name: 'Outro', bars: 4, play: { Kick: 'A', Drums: 'light', Bass: 'A' } },
    ],
  },
  {
    name: 'Seis de la mañana', genre: 'Dark electronics', hint: '104 BPM. A broken machine, cold strings and three lonely notes', bpm: 104, swing: 50,
    scale: { root: 4, name: 'Phrygian' }, gain: 5,
    parts: (): Part[] => [
      { name: 'Kick', color: '#ff5a46', volume: 0.42, instrument: drums(3), devices: [makeDevice('saturator', { drive: 8, out: -5 })],
        patterns: { A: { kick: 'X.....x...X.....' }, B: { kick: 'X..x..x...X..x..' } } },
      { name: 'Machine', color: '#46b4d8', volume: 0.9, instrument: drums(3), reverb: 0.22, echo: 0.08, devices: [makeDevice('crusher', { mix: 0.35 })],
        patterns: { light: { hat: 'x..x..x.x..x..x.', perc: 'x......' }, A: { snare: '....X.......X...', clap: '............x..o', hat: 'x.xxx.xxx.xxx.xx', perc: 'x..o...', open: '..............x.' } } },
      { name: 'Reese', color: '#ff7d42', volume: 0.75, instrument: synth('Reese Bass'), pump: 0.4, devices: [makeDevice('saturator', { drive: 6, out: -5 })],
        patterns: { A: 'E0:6 E0:2 E0:4 B0:4 F0:6 F0:2 F0:4 E0:4 E0:6 E0:2 E1:4 D1:4 D0:6 D0:2 D0:4 F0:4' }, moves: { 'synth:cutoff': [[8, 260], [20, 900], [24, 300], [36, 1500]] } },
      { name: 'Sequence', color: '#cdf53c', volume: 1.3, pan: -0.15, instrument: synth('Acid 303', { res: 10, vol: -12 }), pump: 0.4, echo: 0.2,
        patterns: { A: 'E1:1 E1:1 E2:1 E1:1 B1:1 E1:1 F2:1 E1:1 E1:1 G1:1 E1:1 E2:1 E1:1 D2:1 B1:1 F1:1' }, moves: { 'synth:cutoff': [[12, 180], [20, 700], [28, 220], [36, 1600]] } },
      { name: 'Strings', color: '#7aa2f7', volume: 0.8, instrument: synth('Cold Strings', { a: 0.9, r: 1.6 }), reverb: 0.4, pump: 0.2,
        patterns: { A: 'E2+B2+G3:16 F2+C3+A3:16 E2+B2+G3:16 D2+A2+F3:16' }, moves: { 'synth:cutoff': [[0, 600], [20, 2600], [28, 4500], [40, 500]] } },
      { name: 'Piano', color: '#ffe3d2', volume: 0.5, pan: 0.15, instrument: synth('Electric Keys', { d: 2.5, r: 1.2 }), reverb: 0.4, echo: 0.3,
        patterns: { A: 'B3:6 G3:2 F3:8 C4:6 A3:2 F3:8 B3:6 G3:2 E3:8 A3:4 F3:4 D3:8' } },
    ],
    sections: [
      { name: 'Intro', bars: 4, play: { Strings: 'A', Machine: 'light' } },
      { name: 'Alone', bars: 4, play: { Strings: 'A', Piano: 'A', Machine: 'light' } },
      { name: 'Walk', bars: 8, play: { Kick: 'A', Machine: 'A', Reese: 'A', Piano: 'A' } },
      { name: 'Machine', bars: 8, play: { Kick: 'B', Machine: 'A', Reese: 'A', Sequence: 'A', Strings: 'A' } },
      { name: 'Break', bars: 4, play: { Strings: 'A', Piano: 'A' } },
      { name: 'Full', bars: 8, play: { Kick: 'B', Machine: 'A', Reese: 'A', Sequence: 'A', Strings: 'A', Piano: 'A' } },
      { name: 'Outro', bars: 4, play: { Strings: 'A', Piano: 'A' } },
    ],
  },
  {
    name: 'Domingo en cinta', genre: 'Lo-fi', hint: '80 BPM. Lazy swing, soft keys and a worn-out tape', bpm: 80, swing: 60,
    scale: { root: 0, name: 'Major' }, gain: 6,
    parts: (): Part[] => [
      { name: 'Drums', color: '#ff5a46', volume: 0.55, instrument: drums(1), reverb: 0.06, devices: [makeDevice('crusher', { mix: 0.15 }), makeDevice('eq', { lp: 9000, hp: 35 })],
        patterns: {
          light: { hat: 'x.x.x.x.x.x.x.x.', rim: '....x.......x...' },
          A: { kick: 'X......x..x.....', snare: '....X.......X..o', hat: 'x.xox.x.x.xox.x.' },
        } },
      { name: 'Bass', color: '#ff7d42', volume: 0.7, instrument: synth('Sub Bass', { osc1: 1, cutoff: 600, s: 0.7 }), patterns: { A: 'D1:7 D1:3 A1:4 F1:2 G0:7 G0:3 D1:4 B0:2 C1:7 C1:3 G1:4 E1:2 A0:7 A0:3 E1:4 C1:2' } },
      { name: 'Keys', color: '#a9dbe2', volume: 0.65, instrument: synth('Electric Keys', { cutoff: 2200, lfoPitch: 6, lfoRate: 0.7 }), reverb: 0.18, devices: [makeDevice('chorus', { mix: 0.4 })],
        patterns: { A: overChords('c:7 c:5 .:4', ['F2+A2+C3+E3', 'F2+A2+B2+E3', 'E2+G2+B2+D3', 'E2+G2+B2+C3']) } },
      { name: 'Melody', color: '#e8b34b', volume: 0.65, pan: 0.15, instrument: synth('Pluck', { osc1: 1, osc2: 0, cutoff: 1200, d: 0.7 }), reverb: 0.2, echo: 0.3,
        patterns: {
          A: '.:4 A3:3 C4:1 E4:4 D4:4 B3:6 A3:2 .:8 .:4 G3:3 B3:1 D4:4 C4:4 A3:6 G3:2 E3:4 .:4',
          B: 'C4:4 A3:2 F3:2 .:2 A3:2 C4:4 B3:4 G3:2 E3:2 .:8 B3:4 G3:2 E3:2 .:2 G3:2 B3:4 A3:6 B3:2 C4:4 .:4',
        } },
      { name: 'Tape hiss', color: '#7aa2f7', volume: 0.05, instrument: synth('Noise Riser', { cutoff: 5000, res: 0, fenv: 0, a: 0.5 }), patterns: { A: 'C3:64' } },
    ],
    sections: [
      { name: 'Intro', bars: 4, play: { Keys: 'A', 'Tape hiss': 'A' } },
      { name: 'Beat', bars: 4, play: { Drums: 'A', Bass: 'A', Keys: 'A', 'Tape hiss': 'A' } },
      { name: 'Melody', bars: 8, play: { Drums: 'A', Bass: 'A', Keys: 'A', Melody: 'A', 'Tape hiss': 'A' } },
      { name: 'Middle', bars: 4, play: { Drums: 'light', Keys: 'A', Melody: 'B', 'Tape hiss': 'A' } },
      { name: 'Melody 2', bars: 8, play: { Drums: 'A', Bass: 'A', Keys: 'A', Melody: 'B', 'Tape hiss': 'A' } },
      { name: 'Outro', bars: 4, play: { Keys: 'A', Melody: 'A', 'Tape hiss': 'A' } },
    ],
  },
  {
    name: 'Túnel', genre: 'Drum & bass', hint: '174 BPM. Broken drums, a growling reese and wide pads', bpm: 174, swing: 50,
    scale: { root: 6, name: 'Minor' }, gain: 5,
    parts: (): Part[] => [
      { name: 'Drums', color: '#ff5a46', volume: 0.75, instrument: drums(2), reverb: 0.05, devices: [makeDevice('compressor', { threshold: -18, ratio: 3, makeup: 2 })],
        patterns: {
          light: { hat: 'x.x.x.x.x.x.x.x.', ride: '....x.......x...' },
          A: { kick: 'X.........X.....X.........X..x..', snare: '....X..o.o..X......oX..o.o..X.oo', hat: 'x.x.x.x.x.x.x.x.', ride: 'x...x...' },
          roll: { snare: `${'x.......x.......'.repeat(2)}x...x...x...x...xxxxxxxxXXXXXXXX` },
        } },
      { name: 'Reese', color: '#ff7d42', volume: 0.65, instrument: synth('Reese Bass', { cutoff: 520 }), devices: [makeDevice('saturator', { drive: 5, out: -4 })],
        patterns: { A: 'F#0:10 F#0:2 A0:4 F#0:12 E1:4 D0:10 D0:2 F#0:4 D0:12 C#1:4 A0:10 A0:2 C#1:4 A0:12 E1:4 E0:10 E0:2 G#0:4 E0:8 F0:8' }, moves: { 'synth:cutoff': [[16, 300], [32, 1100], [48, 400], [56, 500], [72, 1800]] } },
      { name: 'Pad', color: '#7aa2f7', volume: 0.55, instrument: synth('Warm Pad', { cutoff: 1800, vol: -10 }), reverb: 0.35,
        patterns: { A: 'A2+C#3+E3+G#3:32 A2+D3+F#3:32 A2+C#3+E3+B3:32 G#2+B2+E3:32' } },
      { name: 'Arp', color: '#7ee0a1', volume: 0.6, pan: -0.2, instrument: synth('Pluck', { d: 0.2 }), reverb: 0.2, echo: 0.35,
        patterns: { A: [['F#3', 'A3', 'C#4', 'E4'], ['D3', 'F#3', 'A3', 'D4'], ['E3', 'A3', 'C#4', 'E4'], ['E3', 'G#3', 'B3', 'E4']].map(([a, b, c, d]) => `${a}:2 ${c}:2 ${b}:2 ${d}:2 ${c}:2 ${b}:2 ${a}:2 .:2 `.repeat(2)).join('') } },
      { name: 'Lead', color: '#c084fc', volume: 1.1, pan: 0.1, instrument: synth('Supersaw Lead', { cutoff: 4500 }), reverb: 0.3, echo: 0.3,
        patterns: { A: 'C#4:12 B3:4 A3:16 A3:8 F#3:8 .:16 C#4:12 E4:4 C#4:16 B3:8 G#3:8 .:16' } },
    ],
    sections: [
      { name: 'Intro', bars: 8, play: { Pad: 'A', Arp: 'A' } },
      { name: 'Hats in', bars: 4, play: { Drums: 'light', Pad: 'A', Arp: 'A' } },
      { name: 'Build', bars: 4, play: { Drums: 'roll', Pad: 'A', Arp: 'A' } },
      { name: 'Drop', bars: 16, play: { Drums: 'A', Reese: 'A', Arp: 'A' } },
      { name: 'Drop + lead', bars: 16, play: { Drums: 'A', Reese: 'A', Pad: 'A', Lead: 'A' } },
      { name: 'Break', bars: 8, play: { Pad: 'A', Lead: 'A' } },
      { name: 'Last drop', bars: 16, play: { Drums: 'A', Reese: 'A', Pad: 'A', Arp: 'A', Lead: 'A' } },
      { name: 'Outro', bars: 8, play: { Drums: 'light', Pad: 'A' } },
    ],
  },
]

/** A finished arrangement, with every section also laid out as a scene to jam with. */
export function buildSong(song: ExampleSong): ProjectData {
  const base = emptyProject()
  const [reverb, echo] = base.tracks
  const seconds = (bars: number) => (bars * 240) / song.bpm
  const parts = song.parts()
  const automation: AutomationLane[] = []
  let kick: Track | undefined

  const tracks = parts.map((part) => {
    const devices = [...(part.devices ?? [])]
    if (part.pump && kick) {
      devices.push({
        ...makeDevice('compressor', { threshold: -8 - part.pump * 14, ratio: 4, attack: 0.001, release: 0.1, knee: 4 }),
        sidechainTrackId: kick.id,
      })
    }
    const track = makeTrack('midi', part.name, {
      color: part.color, volume: part.volume, pan: part.pan ?? 0, instrument: part.instrument, devices,
      sends: { ...(part.reverb && { [reverb.id]: part.reverb }), ...(part.echo && { [echo.id]: part.echo }) },
    })
    if (part.name === 'Kick') kick = track
    for (const [path, points] of Object.entries(part.moves ?? {})) {
      const [where, param] = path.split(':')
      const device = where === 'synth' ? part.instrument : devices[Number(where)]
      automation.push({ id: uid(), trackId: track.id, target: `dev:${device.id}:${param}`, points: points.map(([bar, v]) => ({ id: uid(), t: seconds(bar), v })) })
    }
    return track
  })

  const clips: Clip[] = []
  const sessionClips: SessionClip[] = []
  const scenes = song.sections.map((s) => ({ id: uid(), name: s.name }))
  parts.forEach((part, i) => {
    let open: { key: string; clip: Clip } | null = null
    let bar = 0
    song.sections.forEach((section, s) => {
      const key = section.play[part.name]
      if (key) {
        const content = () => ({ ...readPattern(part.patterns[key], part.velocity), offsetBeats: 0 })
        const midi = content()
        if (open?.key === key) open.clip.duration += seconds(section.bars)
        else {
          open = { key, clip: makeMidiClip(tracks[i].id, seconds(bar), section.bars * 4, song.bpm, { name: part.name, midi }) }
          clips.push(open.clip)
        }
        sessionClips.push({ ...makeMidiClip(tracks[i].id, 0, midi.lengthBeats, song.bpm, { name: section.name, midi: content() }), sceneId: scenes[s].id, loop: true })
      } else open = null
      bar += section.bars
    })
  })

  return {
    ...base, tracks: [...tracks, reverb, echo], clips, sessionClips, scenes, automation,
    masterDevices: [makeDevice('limiter', { gain: song.gain })], bpm: song.bpm, swing: song.swing, scale: song.scale,
  }
}
