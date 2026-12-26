import { renderMix } from '../audio-engine/offlineRender'
import { ACOUSTIC_KIT_INDEX } from '../audio-engine/devices/recorded'
import { KICK_PRESETS, WAVE_PRESETS, makeDevice } from '../audio-engine/devices/presets'
import type { AutomationLane, Clip, Device, EffectType, InstrumentType, Note, ProjectData, Track } from '../types/project'
import { dice, uid } from './clipOps'
import { dbToLin, midiToHz } from './music'
import { readPattern } from './pattern'

/**
 * MyDAW's own sample library. Each sample is a recipe for the sound engine, cooked the first time
 * it is wanted: nothing to download, no loss, and nobody else's rights in it. The drum breaks play
 * the recorded kits.
 */
export const CATEGORIES = ['kick', 'rumble', 'bass', 'metal', 'percussion', 'hat', 'snare', 'break', 'loop', 'impact', 'riser', 'texture', 'drone', 'stab', 'voice', 'glitch'] as const
export type Category = (typeof CATEGORIES)[number]
export const LIBRARY_LICENCE = 'Made by MyDAW: free to use in any music, sold or not, no credit needed'

type NoteSpec = [pitch: number, start: number, length: number, velocity?: number]
interface Layer {
  d: Device
  /** Pitches with times in beats. */
  n: NoteSpec[] | Note[]
  fx?: [EffectType, Record<string, number>][]
  db?: number
  /** Parameter (of the instrument, or "0:mix" for the first effect) against [beat, value, curve]. */
  auto?: Record<string, [number, number, number?][]>
}
export interface LibrarySample {
  id: string
  name: string
  category: Category
  character: string[]
  seconds: number
  bpm?: number
  /** Root note, with "m" where it is minor. */
  key?: string
  /** The note it plays, as written. */
  root?: number
  layers: () => Layer[]
  master?: [EffectType, Record<string, number>][]
  reverse?: boolean
}

const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const keyOf = (pitch: number) => NOTES[((pitch % 12) + 12) % 12]
const tuned = (root: number, mode = '') => ({ key: keyOf(root) + mode, root })
/** Repeatable choices for one recipe. */
const chooser = (id: string) => {
  let n = 0
  const next = () => dice(`${id}/${n++}`)
  return { of: <T>(list: readonly T[]) => list[Math.floor(next() * list.length)], between: (a: number, b: number) => a + (b - a) * next(), int: (a: number, b: number) => a + Math.floor(next() * (b - a + 1)) }
}
const device = (type: InstrumentType, params: Record<string, number>) => makeDevice(type, params)
const wave = (params: Record<string, number>) => device('wave', params)
const kit = (name: number, params: Record<string, number> = {}) => device('drums', { kit: name, ...params })

const all: LibrarySample[] = []
const add = (sample: LibrarySample) => void all.push(sample)

// --- Kicks -----------------------------------------------------------------------------------
const KICK_CHARACTER: Record<string, string[]> = {
  'Clean Techno': ['clean', 'punchy', 'techno'], Industrial: ['industrial', 'distorted', 'hard'], Warehouse: ['warehouse', 'distorted', 'dark', 'rumble'], Rumble: ['rumble', 'deep', 'dark', 'techno'],
  'Hard Distorted': ['distorted', 'hard', 'industrial', 'aggressive'], Gabber: ['gabber', 'distorted', 'aggressive', 'hardcore'], Hardgroove: ['punchy', 'groovy', 'techno', 'tight'], 'Hypnotic Deep': ['deep', 'soft', 'hypnotic', 'techno'],
  '909 Style': ['classic', 'punchy', 'house', 'techno'], '808 Style': ['classic', 'long', 'sub', 'trap'], House: ['house', 'punchy', 'warm'], 'Metal Kick': ['metallic', 'industrial', 'experimental'], 'Sub Boom': ['sub', 'long', 'cinematic', 'deep'],
}
for (const preset of KICK_PRESETS) {
  const slug = preset.name.toLowerCase().replace(/\W+/g, '-')
  for (const v of [1, 2, 3]) {
    const id = `kick-${slug}-${v}`
    const r = chooser(id)
    // Written low: 28 is E0, 36 is C1.
    const root = v === 1 ? 29 : r.int(27, 34)
    const p = preset.params
    const seconds = Math.min(3.2, (p.rumble ? 1.6 : 0.35) + (p.hold ?? 0.05) + (p.decay ?? 0.32) * 1.8)
    const change: Record<string, number> = v === 1 ? {} : { sweep: (p.sweep ?? 40) * r.between(0.8, 1.25), click: Math.min(1, (p.click ?? 0.35) * r.between(0.5, 1.6)), clickHz: (p.clickHz ?? 3500) * r.between(0.6, 1.7), dist: Math.min(48, (p.dist ?? 0) + (p.dist ? r.between(-4, 8) : v === 3 ? 6 : 0)), decay: (p.decay ?? 0.32) * r.between(0.8, 1.35), dtype: p.dist && v === 3 ? r.of([0, 1, 2, 4]) : (p.dtype ?? 0) }
    add({ id, name: `${preset.name} Kick ${v}`, category: 'kick', character: KICK_CHARACTER[preset.name], seconds, ...tuned(root), layers: () => [{ d: device('kick', { ...p, ...change, freq: midiToHz(root) }), n: [[36, 0, 0.4, 1]] }] })
  }
}

// --- Rumbles and sub textures ------------------------------------------------------------------
for (const [i, [bpm, root, space, character]] of ([[130, 29, 4, 'deep'], [134, 31, 5, 'dark'], [138, 28, 4, 'distorted'], [142, 33, 6, 'metallic'], [146, 30, 4, 'industrial'], [150, 32, 5, 'hard']] as const).entries()) {
  const hard = i > 1
  add({
    id: `rumble-loop-${i + 1}`, name: `${character[0].toUpperCase()}${character.slice(1)} Rumble ${bpm}`, category: 'rumble', character: [character, 'techno', 'loop', 'kick'], seconds: (4 * 60) / bpm, bpm, ...tuned(root),
    layers: () => {
      const n: NoteSpec[] = [0, 1, 2, 3].map((b) => [36, b, 0.3, 1])
      const params = { freq: midiToHz(root), decay: 0.22, dist: hard ? 12 : 0, dtype: 4, dmix: 0.6, tone: 7000 }
      return [
        { d: device('kick', params), n },
        // The same kick, only as the room hears it, chopped into sixteenths between the hits.
        { d: device('kick', { ...params, decay: 0.3, click: 0.1 }), n, db: -5, fx: [['convolution', { space, mix: 1, low: 30, size: 0.7 }], ['multidist', { type: hard ? 4 : 0, dLow: hard ? 22 : 14, dMid: hard ? 20 : 8, gMid: -9, gHigh: -30, lo: 110 }], ['filter', { freq: hard ? 260 : 150, res: 3 }], ['tremolo', { rate: 2, amount: 0.65, shape: 2 }]] },
      ]
    },
  })
}
for (const [i, name] of ['Tectonic', 'Submarine', 'Engine Room', 'Pressure'].entries()) {
  const r = chooser(`sub${i}`)
  const root = r.int(26, 33)
  add({ id: `rumble-sub-${i + 1}`, name: `${name} Sub Texture`, category: 'rumble', character: ['sub', 'dark', 'texture', 'long'], seconds: 8, ...tuned(root), layers: () => [{
    d: wave({ tableA: r.of([0, 8, 11]), posA: 0.1, sub: 0.8, noise: 0.25, ntype: 2, ftype: 2, cutoff: 130, res: 5, a: 1.5, s: 1, r: 1.5, drive: 10, unison: 3, detune: 14, l1shape: 6, l1rate: r.between(0.2, 1.2), m1src: 1, m1dst: 0, m1amt: 0.2, m2src: 1, m2dst: 13, m2amt: 0.35 }), n: [[root + 12, 0, 6.5, 0.9]], fx: [['multidist', { type: 1, dLow: 8, dMid: 14 }]],
  }] })
}

// --- Bass hits ----------------------------------------------------------------------------------
for (const [i, name] of ['Morph Bass', 'Neuro Growl', 'Dark Reese', 'Industrial Bass', 'FM Metal Bass', 'Acid Ladder'].entries()) {
  for (const v of [1, 2]) {
    const root = [41, 43, 45, 40, 45, 48][i] + (v - 1) * 5
    const preset = WAVE_PRESETS.find((p) => p.name === name)!.params
    add({ id: `bass-${i + 1}-${v}`, name: `${name} ${keyOf(root)}`, category: 'bass', character: [['warm', 'moving'], ['neuro', 'aggressive', 'moving'], ['reese', 'dark', 'wide'], ['industrial', 'distorted'], ['metallic', 'fm'], ['acid', 'squelchy']][i], seconds: 1.8, ...tuned(root), layers: () => [{ d: wave({ ...preset, r: 0.3 }), n: [[root, 0, v === 1 ? 1.3 : 0.5, 0.95]], fx: [['multidist', { type: v === 1 ? 1 : 4, lo: 120, dMid: v === 1 ? 8 : 20, dHigh: 6 }]] }] })
  }
}

// --- Metallic percussion -------------------------------------------------------------------------
const METAL = ['Pipe', 'Anvil', 'Sheet', 'Chain', 'Girder', 'Hatch', 'Rail', 'Bolt', 'Cage', 'Drum Lid', 'Spring', 'Blade', 'Vent', 'Crank', 'Shutter', 'Tank', 'Valve', 'Gear', 'Scaffold', 'Rivet']
METAL.forEach((name, i) => {
  const id = `metal-${name.toLowerCase().replace(/\W+/g, '-')}`
  const r = chooser(id)
  const pitch = r.int(48, 79)
  const big = i % 4 === 0
  const params = { tableA: r.of([3, 5, 10]), posA: r.between(0.1, 0.8), tableB: r.of([3, 8, 10]), posB: r.between(0.2, 1), semiB: r.int(5, 31), fineB: r.int(-60, 60), ring: r.between(0.3, 1), fm: r.between(0.15, 0.6), levelA: r.between(0.2, 0.8), noise: r.between(0, 0.3), ntype: 3, d: big ? 0.9 : r.between(0.08, 0.4), s: 0, r: big ? 0.8 : 0.2, m1src: 3, m1dst: 4, m1amt: r.between(0.1, 0.5), fd: 0.08, penv: r.between(0, 7), ptime: 0.03, cutoff: pitch * 110 + 2500, ftype: r.of([0, 1, 6]), key: 0.3 }
  add({ id, name: `${name} Hit`, category: 'metal', character: ['metallic', 'industrial', big ? 'long' : 'short', ...(pitch < 58 ? ['low'] : pitch > 70 ? ['bright'] : [])], seconds: big ? 2.4 : 1.1, layers: () => [{ d: wave(params), n: [[pitch, 0, 0.15, 1]], fx: [['resonator', { note: pitch - 12, chord: 6, decay: big ? 1.6 : 0.4, tone: 9000, mix: r.between(0.2, 0.5) }], ['saturator', { drive: r.between(4, 16) }], ['convolution', { space: r.of([0, 4, 6]), mix: big ? 0.3 : 0.14, low: 200 }]] }] })
})

// --- Drums ---------------------------------------------------------------------------------------
const SHORT = [['Tick', 0.03, 9000], ['Sizzle', 0.12, 7000], ['Grain', 0.05, 5000], ['Air', 0.3, 8000], ['Static', 0.08, 6000], ['Needle', 0.02, 11000], ['Spray', 0.22, 5500], ['Rust', 0.1, 3800]] as const
SHORT.forEach(([name, d, cutoff], i) => {
  const r = chooser(`hat${i}`)
  add({ id: `hat-${name.toLowerCase()}`, name: `${name} Hat`, category: 'hat', character: [d > 0.15 ? 'open' : 'closed', r.of(['noisy', 'digital']), 'techno'], seconds: d * 3 + 0.25, layers: () => [{ d: wave({ levelA: 0.25, tableA: 3, posA: 0.8, ring: 0.6, tableB: 10, posB: 1, semiB: 17, noise: 0.9, ntype: i % 3 === 2 ? 3 : 0, ftype: 3, cutoff, res: r.between(1, 8), d, s: 0, r: d }), n: [[84, 0, 0.02 + d, 0.9]], fx: [['saturator', { drive: r.between(2, 12) }]] }] })
})
for (const [i, name] of ['Warehouse', 'Tight', 'Torn', 'Wide', 'Gated', 'Crushed', 'Brush', 'Concert'].entries()) {
  add({ id: `snare-${name.toLowerCase()}`, name: `${name} ${i % 2 ? 'Snare' : 'Clap'}`, category: 'snare', character: [name.toLowerCase(), i > 5 ? 'acoustic' : 'techno', i % 2 ? 'snare' : 'clap', ...([2, 5].includes(i) ? ['distorted'] : [])], seconds: [1.4, 0.4, 0.7, 1, 0.6, 0.5, 0.6, 2.2][i], layers: () => [{
    d: kit([1, 2, 3, 1, 5, 6, 8, 11][i]), n: [[i % 2 || i > 5 ? 38 : 39, 0, 0.2, 1]],
    fx: [['transient', { attack: 6, sustain: i === 1 ? -12 : 2 }], ...(i === 2 || i === 5 ? [['multidist', { type: i === 5 ? 5 : 2, dMid: 24, dHigh: 18 }] as [EffectType, Record<string, number>]] : []), ['convolution', { space: [4, 0, 0, 3, 8, 0, 0, 1][i], mix: [0.35, 0.08, 0.15, 0.3, 0.5, 0.1, 0.1, 0.4][i], low: 250 }]],
  }] })
}
for (const [i, name] of ['Wood', 'Skin', 'Tribal', 'Hollow', 'Zap', 'Knock', 'Bongo', 'Drip', 'Rim', 'Laser'].entries()) {
  const r = chooser(`perc${i}`)
  const pitch = r.int(45, 69)
  add({ id: `perc-${name.toLowerCase()}`, name: `${name} Perc`, category: 'percussion', character: ['short', i % 3 === 1 ? 'warm' : 'dry', 'techno', ...(['Zap', 'Laser', 'Drip'].includes(name) ? ['synthetic'] : ['organic'])], seconds: 0.7, ...tuned(pitch), layers: () => [{ d: wave({ tableA: i % 2 ? 0 : 9, posA: r.between(0, 0.3), penv: ['Zap', 'Laser'].includes(name) ? 40 : r.between(3, 14), ptime: ['Zap', 'Laser'].includes(name) ? 0.12 : 0.02, noise: r.between(0.05, 0.4), ntype: 1, d: r.between(0.05, 0.2), s: 0, r: 0.1, cutoff: r.between(1500, 9000), res: 4 }), n: [[pitch, 0, 0.1, 1]], fx: [['resonator', { note: pitch, chord: 0, decay: 0.15, mix: 0.25 }], ['convolution', { space: 0, mix: 0.12 }]] }] })
}

// --- Breaks: the recorded kits, played ------------------------------------------------------------
const BREAKS: { name: string; bpm: number; rows: Record<string, string>; tags: string[] }[] = [
  { name: 'Funk', bpm: 104, tags: ['funk', 'groovy'], rows: { kick: 'X.x.......x..x..X.x.......x...x.', snare: '....X..o.o..X..o....X..o.o..X.oo', hat: 'x.x.x.x.x.x.x.x.x.x.x.x.x.x.x.o.', open: '..............x...............x.' } },
  { name: 'Boom Bap', bpm: 90, tags: ['hip hop', 'laid back'], rows: { kick: 'X..x..x...X.....X..x..x..xX.....', snare: '....X.......X..o....X.......X...', hat: 'x.o.x.o.x.o.x.o.x.o.x.o.x.o.x.xo' } },
  { name: 'Jungle', bpm: 166, tags: ['jungle', 'drum and bass', 'fast'], rows: { kick: 'X.X.......X.....X.X.......X.....', snare: '....X..o.o..X..o....X..o.o....X.', ride: 'x.x.x.x.x.x.x.x.x.x.x.x.x.x.x.x.' } },
  { name: 'Roller', bpm: 174, tags: ['drum and bass', 'fast', 'rolling'], rows: { kick: 'X.........X.....X.....x...X.....', snare: '....X..o....X..o....X..o....X.o.', hat: 'x.x.x.x.x.x.x.x.x.xxx.x.x.x.x.xx' } },
  { name: 'Breakbeat Techno', bpm: 136, tags: ['breakbeat', 'techno', 'rave'], rows: { kick: 'X.....X...x.....X..x..X...x..x..', snare: '....X.....o.X.......X..o....X..o', hat: 'x.xxx.x.x.xxx.x.x.xxx.x.x.x.x.x.', crash: 'x...............................' } },
  { name: 'Broken Tom', bpm: 128, tags: ['tribal', 'dark'], rows: { kick: 'X.....x...X.....X.....x...X..x..', tomLow: '...x....x....x.....x....x..x....', tomMid: '......x.......x.......x.......xx', snare: '............X...............X...' } },
]
for (const [b, pattern] of BREAKS.entries()) {
  for (const [k, [kitName, offset, fx]] of ([
    ['Dry', 0, [['multicomp', { ratio: 3, mix: 0.6 }], ['convolution', { space: 0, mix: 0.12 }]]],
    ['Dusty', 3, [['tape', { drive: 12, age: 0.6, wow: 0.25, flutter: 0.3, hiss: 0.15 }], ['crusher', { mix: 0.25 }]]],
    ['Smashed', 1, [['multicomp', { ratio: 12, up: 0.8, attack: 0.002, release: 0.06, gLow: 6, gMid: 9, gHigh: 9 }], ['multidist', { type: 2, dLow: 14, dMid: 24, dHigh: 16, mix: 0.9 }]]],
  ] as [string, number, [EffectType, Record<string, number>][]][]).entries()) {
    add({ id: `break-${b + 1}-${k + 1}`, name: `${kitName} ${pattern.name} Break`, category: 'break', character: [...pattern.tags, 'acoustic', 'drum break', ['clean', 'lo-fi', 'distorted'][k]], seconds: (8 * 60) / pattern.bpm, bpm: pattern.bpm, layers: () => [{ d: kit(ACOUSTIC_KIT_INDEX + offset, { vol: 8 }), n: loosen(readPattern(pattern.rows).notes, `${b}${k}`), fx }] })
  }
}
/** A drummer, not a grid. */
function loosen(notes: Note[], seed: string): Note[] {
  return notes.map((n, i) => ({ ...n, start: n.start + dice(`${seed}t${i}`) * 0.018, velocity: Math.max(0.15, Math.min(1, n.velocity * (0.88 + dice(`${seed}v${i}`) * 0.24))) }))
}

// --- Percussion and synth loops -------------------------------------------------------------------
for (const [i, [name, bpm]] of ([['Machine Floor', 135], ['Conveyor', 138], ['Metal Shuffle', 132], ['Steam Works', 142], ['Assembly', 145], ['Night Shift', 130]] as [string, number][]).entries()) {
  add({ id: `loop-metal-${i + 1}`, name: `${name} Loop`, category: 'loop', character: ['metallic', 'industrial', 'percussion', 'techno'], seconds: (4 * 60) / bpm, bpm, layers: () => {
    const r = chooser(`metalloop${i}`)
    const hits = (row: string, pitch: number): NoteSpec[] => [...row].flatMap((c, s): NoteSpec[] => (c === '.' ? [] : [[pitch, s / 4, 0.1, c === 'X' ? 1 : 0.6]]))
    const row = () => Array.from({ length: 16 }, () => r.of(['.', '.', 'x', '.', 'X'])).join('')
    const hit = (pitch: number) => wave({ tableA: 3, posA: r.between(0.2, 0.8), tableB: 10, posB: r.between(0.3, 1), semiB: r.int(5, 26), ring: 0.8, fm: 0.35, d: r.between(0.05, 0.2), s: 0, r: 0.08, key: 0.2, vol: 0, penv: pitch < 60 ? 9 : 0, ptime: 0.02 })
    return [{ d: hit(52), n: hits(row(), 52), fx: [['resonator', { note: 45, chord: 6, decay: 0.4, mix: 0.4 }]] }, { d: hit(76), n: hits(row(), 76), db: -5 }, { d: wave({ levelA: 0, noise: 1, ftype: 3, cutoff: 7000, d: 0.04, s: 0, r: 0.03 }), n: hits('..x...x...x...x.', 72), db: -4 }]
  }, master: [['multidist', { type: 4, dLow: 6, dMid: 12, dHigh: 8, mix: 0.5 }], ['convolution', { space: 4, mix: 0.18, low: 200 }]] })
}
for (const [i, [name, bpm, preset, root, steps]] of ([
  ['Hypnotic Line', 132, 'Hypnotic Sequence', 57, '0 . 0 3 . 0 7 . 0 . 10 0 . 3 . 7'], ['Acid Line', 138, 'Acid Ladder', 45, '0 0 12 0 3 . 0 10 0 12 . 0 3 5 0 .'], ['Growl Line', 140, 'Neuro Growl', 33, '0 . . 0 . . 1 . 0 . . 0 . 3 1 .'], ['Bell Pattern', 128, 'Bell', 69, '0 . . 7 . . 3 . . 10 . . 2 . 7 .'], ['Metal Line', 142, 'FM Metal Bass', 41, '0 . 0 . 1 . 0 6 . 0 . 0 1 . 6 .'], ['Dub Chords', 126, 'Dub Techno Chord', 57, '. . . 0 . . . . . . 0 . . . . .'],
] as [string, number, string, number, string][]).entries()) {
  add({ id: `loop-synth-${i + 1}`, name: `${name} ${bpm}`, category: 'loop', character: [['hypnotic', 'melodic'], ['acid', 'squelchy'], ['neuro', 'bass', 'aggressive'], ['melodic', 'bright'], ['industrial', 'metallic', 'bass'], ['dub', 'chords', 'deep']][i].concat('synth', 'techno'), seconds: (8 * 60) / bpm, bpm, ...tuned(root, 'm'), layers: () => {
    const notes = [0, 4].flatMap((bar) => steps.split(' ').flatMap((s, k): NoteSpec[] => (s === '.' ? [] : (i === 5 ? [0, 3, 7, 10] : [0]).map((c) => [root + Number(s) + c, bar + k / 4, i === 5 ? 0.4 : 0.2, k % 4 ? 0.75 : 0.95]))))
    return [{ d: wave(WAVE_PRESETS.find((p) => p.name === preset)!.params), n: notes, fx: [['delay', { mix: [0.2, 0.12, 0.05, 0.3, 0.05, 0.4][i] }], ['convolution', { space: [1, 3, 4, 2, 4, 4][i], mix: [0.15, 0.1, 0.12, 0.35, 0.15, 0.35][i], low: 200 }]] }]
  } })
}

// --- Impacts, risers, falls ------------------------------------------------------------------------
for (const [i, name] of ['Collapse', 'Gate Slam', 'Black Hole', 'Steel Door', 'Deep Hit', 'Distant Blast', 'Trailer Hit', 'Crater', 'Iron Curtain', 'Shockwave'].entries()) {
  const r = chooser(`impact${i}`)
  const root = r.int(26, 34)
  add({ id: `impact-${i + 1}`, name, category: 'impact', character: ['cinematic', 'dark', i % 3 === 1 ? 'metallic' : 'deep', 'long'], seconds: 6, ...tuned(root), layers: () => [
    { d: device('kick', { freq: midiToHz(root), sweep: 50, fall: 0.05, curve: 0.6, hold: 0.2, decay: 2.2, drive: 16, dist: r.between(6, 20), dtype: 4, dmix: 0.5, click: 0.8, clickT: 0.03, clickHz: 1200, tone: 6000 }), n: [[36, 0, 1, 1]], fx: [['convolution', { space: r.of([4, 5, 2]), mix: 0.4, low: 30 }]] },
    { d: wave({ tableA: i % 3 === 1 ? 3 : 5, posA: 0.4, tableB: 3, posB: 0.5, semiB: r.int(6, 20), ring: 0.7, fm: 0.5, noise: 0.7, ntype: 1, d: 1.4, s: 0, r: 1, cutoff: 6000, fenv: -30, fd: 1.5 }), n: [[root + 24, 0, 0.6, 1]], db: -6, fx: [['convolution', { space: i % 3 === 1 ? 6 : 2, mix: 0.6 }]] },
  ], master: [['multidist', { type: 1, dMid: 8, dHigh: 4 }]] })
}
for (const [i, name] of ['Pressure Rise', 'Siren Climb', 'Noise Sweep', 'Metal Ascent', 'Swarm', 'Turbine', 'Vacuum', 'Elevator Down'].entries()) {
  const down = i > 5
  const beats = i % 2 ? 4 : 8
  add({ id: `riser-${i + 1}`, name, category: 'riser', character: [down ? 'falling' : 'rising', 'tension', 'transition', ['noisy', 'tonal'][i % 2]], seconds: beats + (down ? 1 : 0), layers: () => {
    const [from, to]: [number, number] = down ? [9000, 120] : [200, 12000]
    return [{
      d: wave({ tableA: [0, 0, 0, 3, 11, 7, 0, 5][i], posA: 0.66, levelA: i === 2 || i === 6 ? 0 : 0.8, unison: 6, detune: 35, noise: i % 2 ? 0.15 : 0.8, ntype: 1, ftype: 1, res: 8, cutoff: from, a: down ? 0.01 : beats * 0.9, s: 1, r: 0.4 }), n: [{ id: `r${i}`, pitch: 45, start: 0, length: beats - 0.05, velocity: 1, bend: [{ at: 0, semitones: down ? 12 : -12 }, { at: beats, semitones: down ? -24 : 24 }] }],
      auto: { cutoff: [[0, from, down ? -0.4 : 0.4], [beats, to]] }, fx: [['tremolo', { rate: 2 + (i % 3), amount: i % 3 ? 0.4 : 0 }], ['convolution', { space: 4, mix: 0.25, low: 300 }]],
    }]
  } })
}

// --- Atmospheres -----------------------------------------------------------------------------------
for (const [i, name] of ['Empty Factory', 'Cold Wind', 'Radio Dust', 'Under the Bridge', 'Slow Machines', 'Glass Fog', 'Power Station', 'Night Rain on Steel', 'Signal Lost', 'Deep Tunnel', 'Frozen Lake', 'Breathing Walls'].entries()) {
  add({ id: `texture-${i + 1}`, name, category: 'texture', character: ['atmospheric', i % 2 ? 'dark' : 'noisy', 'ambient', 'long', ...([0, 4, 6, 9].includes(i) ? ['industrial'] : [])], seconds: 12, layers: () => {
    const r = chooser(`texture${i}`)
    const drops: NoteSpec[] = Array.from({ length: 14 }, () => [r.int(60, 96), r.between(0, 11), 0.05, r.between(0.2, 0.7)])
    return [
      { d: wave({ levelA: r.between(0.05, 0.3), tableA: r.of([2, 5, 10, 11]), posA: r.between(0.1, 0.8), noise: r.between(0.5, 1), ntype: r.of([1, 2, 4]), ftype: r.of([1, 4, 6, 7]), cutoff: r.between(300, 2500), res: r.between(3, 14), a: 2, s: 1, r: 2, unison: 4, detune: 40, width: 1, l1shape: 6, l1rate: r.between(0.08, 0.5), m1src: 1, m1dst: 0, m1amt: r.between(0.15, 0.45), l2rate: 0.07, m2src: 2, m2dst: 2, m2amt: 0.5 }), n: [[r.int(33, 52), 0, 10, 0.8]], fx: [['granular', { size: 0.3, density: 6, spray: 1.2, spread: 1, mix: 0.5 }], ['convolution', { space: r.of([4, 5, 6, 11]), mix: 0.5, low: 120 }]] },
      { d: wave({ tableA: 3, posA: 0.6, tableB: 10, posB: 0.7, semiB: 13, ring: 0.8, fm: 0.4, d: 0.15, s: 0, r: 0.2 }), n: drops, db: i % 2 ? -14 : -20, fx: [['convolution', { space: r.of([4, 5, 6]), mix: 0.8, low: 250 }], ['delay', { mix: 0.3 }]] },
    ]
  } })
}
for (const [i, [name, preset, root]] of ([['Dark', 'Dark Drone', 45], ['Machine Choir', 'Choir of Machines', 45], ['Reese', 'Dark Reese', 41], ['Drift', 'Drifting Pad', 40], ['Harmonic', 'Bell', 38], ['Rust', 'Dark Drone', 38], ['Vowel', 'Choir of Machines', 38], ['Low', 'Drifting Pad', 45]] as [string, string, number][]).entries()) {
  add({ id: `drone-${i + 1}`, name: `${name} Drone ${keyOf(root)}`, category: 'drone', character: ['dark', 'long', 'evolving', 'ambient'], seconds: 12, ...tuned(root), layers: () => [{ d: wave({ ...WAVE_PRESETS.find((p) => p.name === preset)!.params, a: 2, s: 1, r: 2, d: 6, mono: 0 }), n: [[root, 0, 10, 0.85], [root + 7, 0.5, 9.5, 0.5], [root + 12, 1, 9, 0.5]], fx: [['multidist', { type: 1, dMid: i % 2 ? 6 : 14 }], ['convolution', { space: i % 2 ? 11 : 4, mix: 0.4, low: 100 }]] }] })
}

// --- Stabs, machine voices, glitches ------------------------------------------------------------------
for (const [i, [name, preset, chord, root]] of ([['Rave', 'Wide Supersaw', [0, 3, 7, 10], 57], ['Dub', 'Dub Techno Chord', [0, 3, 7, 10], 53], ['Detroit', 'Wide Supersaw', [0, 3, 7, 14], 55], ['Dark', 'Dub Techno Chord', [0, 1, 7], 48], ['Metal', 'Metal Hit', [0, 6, 11], 52], ['Glass', 'Glass Pluck', [0, 7, 14], 60], ['Hoover', 'Dark Reese', [0, 12], 45], ['Organ', 'Bell', [0, 5, 12], 57]] as [string, string, number[], number][]).entries()) {
  add({ id: `stab-${i + 1}`, name: `${name} Stab ${keyOf(root)}`, category: 'stab', character: [name.toLowerCase(), 'chord', 'techno', i > 2 && i < 5 ? 'dark' : 'classic'], seconds: 2, ...tuned(root, 'm'), layers: () => [{ d: wave({ ...WAVE_PRESETS.find((p) => p.name === preset)!.params, d: 0.35, s: 0, r: 0.25, mono: 0 }), n: chord.map((c): NoteSpec => [root + c, 0, 0.3, 0.95]), fx: [['saturator', { drive: 8 }], ['convolution', { space: [3, 4, 1, 4, 6, 1, 4, 2][i], mix: 0.28, low: 250 }]] }] })
}
for (const [i, name] of ['Ah', 'Oh', 'Whispering Machine', 'Robot Call', 'Choir Hit', 'Alien Speech'].entries()) {
  add({ id: `voice-${i + 1}`, name, category: 'voice', character: ['synthetic', 'vocal', i === 2 ? 'whisper' : 'dark', 'formant'], seconds: i === 4 ? 3 : 2, layers: () => {
    const breath = i === 2
    const path: [number, number, number?][] = i === 5 ? [[0, 300], [0.3, 3000], [0.5, 700], [0.8, 5000], [1.1, 200], [1.5, 1800]] : [[0, [900, 200, 400, 250, 1000, 0][i]], [1.4, [1300, 420, 4000, 2600, 700, 0][i]]]
    return [{ d: wave({ tableA: 1, posA: 0.7, levelA: breath ? 0 : 0.8, noise: breath ? 1 : 0.12, ftype: 7, cutoff: path[0][1], res: 18, unison: i === 4 ? 6 : 2, detune: i === 4 ? 26 : 9, a: 0.04, s: 0.9, r: 0.3, vol: 0 }), n: (i === 4 ? [45, 52, 57, 60] : [i === 3 ? 38 : 45]).map((p): NoteSpec => [p, 0, 1.4, 0.9]), auto: { cutoff: path }, fx: [...(i === 3 || i === 5 ? [['shifter', { mode: 1, hz: 70, mix: 0.4 }] as [EffectType, Record<string, number>]] : []), ['convolution', { space: i === 4 ? 2 : 3, mix: 0.25, low: 200 }]] }]
  } })
}
for (const i of [1, 2, 3, 4, 5, 6, 7, 8]) {
  add({ id: `glitch-${i}`, name: `Data Burst ${i}`, category: 'glitch', character: ['digital', 'short', 'experimental', i % 2 ? 'harsh' : 'clicky'], seconds: 1, layers: () => {
    const r = chooser(`glitch${i}`)
    return [{ d: wave({ tableA: r.of([5, 7, 8]), posA: r.between(0.3, 1), noise: 0.4, ntype: 3, fm: 0.3, tableB: 5, posB: 0.6, d: 0.03, s: 0.3, r: 0.02, cutoff: 14000, l1shape: 5, l1rate: r.between(12, 38), m1src: 1, m1dst: 1, m1amt: r.between(0.2, 1), m2src: 1, m2dst: 2, m2amt: 0.8 }), n: Array.from({ length: r.int(5, 12) }, (): NoteSpec => [r.int(40, 96), r.between(0, 0.75), r.between(0.01, 0.12), r.between(0.4, 1)]).sort((a, b) => a[1] - b[1]), fx: [['crusher', {}], ['granular', { size: 0.02, density: 2, spray: 0.1, reverse: 0.4, random: 0.5, mix: 0.5 }]] }]
  } })
}

export const LIBRARY: readonly LibrarySample[] = all

/** Library samples matching every word, best first. */
export function searchLibrary(q: { query?: string; category?: string; character?: string; bpm?: number; key?: string }): LibrarySample[] {
  const words = `${q.query ?? ''} ${q.character ?? ''}`.toLowerCase().split(/[^\p{L}\p{N}#]+/u).filter((w) => w.length > 1).map((w) => w.replace(/s$/, ''))
  const key = q.key?.replace(/ ?min(or)?$| ?maj(or)?$/i, '').replace(/m$/, '').replace(/^(.)b$/, (_, n: string) => NOTES[(NOTES.indexOf(n.toUpperCase()) + 11) % 12]).toUpperCase()
  return LIBRARY.flatMap((s) => {
    if (q.category && s.category !== q.category) return []
    // A loop stretches well for a few percent. One-shots fit any tempo.
    if (q.bpm && s.bpm && Math.abs(s.bpm / q.bpm - 1) > 0.12) return []
    if (key && s.key && s.key.replace('m', '') !== key) return []
    const text = `${s.name} ${s.category} ${s.character.join(' ')} ${s.bpm ? 'loop' : 'hit one-shot'}`.toLowerCase()
    const score = words.filter((w) => text.includes(w)).length
    return words.length && !score ? [] : [{ s, score }]
  }).sort((a, b) => b.score - a.score).map((x) => x.s)
}

/** The recipe as a small song of its own. A loop is played twice, so its second time round carries the tail of the first. */
function asProject(sample: LibrarySample): { project: ProjectData; from: number; to: number } {
  const bpm = sample.bpm ?? 60
  const beats = (sample.seconds * bpm) / 60
  const rounds = sample.bpm ? 2 : 1
  const tracks: Track[] = []
  const clips: Clip[] = []
  const automation: AutomationLane[] = []
  for (const layer of sample.layers()) {
    const id = uid()
    const devices = (layer.fx ?? []).map(([type, params]) => makeDevice(type, params))
    tracks.push({ id, kind: 'midi', name: id, volume: dbToLin(layer.db ?? 0), muted: false, soloed: false, pan: 0, armed: false, sends: {}, instrument: layer.d, devices })
    const notes: Note[] = layer.n.map((n, i) => (Array.isArray(n) ? { id: `${sample.id}${i}`, pitch: n[0], start: n[1], length: n[2], velocity: n[3] ?? 0.8 } : { ...n, id: `${sample.id}${i}` }))
    clips.push({ id: uid(), trackId: id, bufferId: '', timelineStart: 0, bufferOffset: 0, duration: sample.seconds * rounds, fadeIn: 0, fadeOut: 0, gainDb: 0, muted: false, midi: { notes, lengthBeats: beats, offsetBeats: 0 } })
    for (const [target, points] of Object.entries(layer.auto ?? {})) {
      automation.push({ id: uid(), trackId: id, target: `dev:${layer.d.id}:${target}`, points: points.map(([t, v, curve]) => ({ id: uid(), t: (t * 60) / bpm, v, curve })) })
    }
  }
  return {
    project: { tracks, clips, sessionClips: [], scenes: [], automation, masterDevices: (sample.master ?? []).map(([type, params]) => makeDevice(type, params)), bpm, beatsPerBar: 4, swing: 50, scale: { root: 0, name: 'Chromatic' } },
    from: sample.seconds * (rounds - 1), to: sample.seconds * rounds,
  }
}

const cooked = new Map<string, Promise<AudioBuffer>>()
export function cook(sample: LibrarySample): Promise<AudioBuffer> {
  const known = cooked.get(sample.id)
  if (known) return known
  const { project, from, to } = asProject(sample)
  const job = renderMix(project, { eqLowDb: 0, eqMidDb: 0, eqHighDb: 0, compressorThreshold: 0, compressorRatio: 1, limiterCeilingDb: 0, masterGainDb: 0 }, { from: 0, to, dry: true, cutTail: true }).then((whole) => {
    const start = Math.round(from * whole.sampleRate)
    const out = new AudioBuffer({ numberOfChannels: 2, length: whole.length - start, sampleRate: whole.sampleRate })
    const channels = [0, 1].map((ch) => whole.getChannelData(ch).slice(start))
    const peak = channels.reduce((m, x) => x.reduce((a, v) => Math.max(a, Math.abs(v)), m), 1e-6)
    const fade = Math.min(out.length / 4, whole.sampleRate * (sample.bpm ? 0.002 : 0.08))
    channels.forEach((x, ch) => {
      const to = out.getChannelData(ch)
      for (let i = 0; i < x.length; i++) to[i] = (x[i] * 0.89 * Math.min(1, (x.length - i) / fade)) / peak
    })
    return out
  })
  cooked.set(sample.id, job)
  if (cooked.size > 40) cooked.delete(cooked.keys().next().value!)
  job.catch(() => cooked.delete(sample.id))
  return job
}
