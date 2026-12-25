import { SYNTH_PRESETS, makeDevice } from '../audio-engine/devices/presets'
import { ACOUSTIC_KIT_INDEX, recordedIndex } from '../audio-engine/devices/recorded'
import type { Device } from '../types/project'
import type { MidiFileTrack } from './midiFile'

const preset = (name: string): Device => makeDevice('synth', SYNTH_PRESETS.find((p) => p.name === name)?.params)

const real = (name: string): Device => makeDevice('recorded', { inst: recordedIndex(name) })

/**
 * Track names that say what a part is, in Spanish and English. The first group covers the names
 * Pajarracum exports (bombo, palmas, hat-cerrado, bajo, acido, stab, melodia, acordes…).
 */
const BY_NAME: { match: RegExp; make: () => Device; color: string }[] = [
  { match: /hat|hihat|cymbal|plato|ride/i, make: () => makeDevice('drums'), color: '#46b4d8' },
  { match: /palmas|clap|snare|caja/i, make: () => makeDevice('drums'), color: '#a9dbe2' },
  { match: /percu/i, make: () => makeDevice('drums'), color: '#e8b34b' },
  { match: /bater|bombo|kick|drum|\btom/i, make: () => makeDevice('drums'), color: '#ff5a46' },
  { match: /[aá]cid|303/i, make: () => preset('Ácido de nave'), color: '#cdf53c' },
  { match: /bajo|bass|sub/i, make: () => preset('Rolling Bass'), color: '#ff7d42' },
  { match: /stab|acorde|chord/i, make: () => preset('Stab de nave'), color: '#f27fa8' },
  { match: /pad|atmos/i, make: () => preset('Warm Pad'), color: '#46b4d8' },
  { match: /string|cuerda|viol[ií]n/i, make: () => real('String Section'), color: '#46b4d8' },
  { match: /guitar/i, make: () => real('Nylon Guitar'), color: '#e8b34b' },
  { match: /piano/i, make: () => real('Grand Piano'), color: '#a9dbe2' },
  { match: /key|tecla|rhodes/i, make: () => real('Electric Piano'), color: '#a9dbe2' },
  { match: /organ|[oó]rgano/i, make: () => preset('Órgano house'), color: '#e8b34b' },
  { match: /pluck|arp/i, make: () => preset('Pluck'), color: '#7ee0a1' },
  { match: /lead|melod|sirena|voz|vocal/i, make: () => preset('Supersaw Lead'), color: '#c084fc' },
]

/** General MIDI programs, as the last program of each run that shares a sound. */
const GM: [last: number, make: () => Device][] = [
  [3, () => real('Grand Piano')], [7, () => real('Electric Piano')], [10, () => real('Glockenspiel')], [11, () => real('Vibraphone')],
  [15, () => real('Marimba')], [20, () => real('Rock Organ')], [23, () => real('Accordion')], [24, () => real('Nylon Guitar')],
  [25, () => real('Steel Guitar')], [28, () => real('Clean Electric Guitar')], [31, () => real('Distorted Guitar')], [32, () => real('Upright Bass')],
  [35, () => real('Electric Bass')], [37, () => real('Slap Bass')], [39, () => preset('Rolling Bass')], [41, () => real('Violin')],
  [43, () => real('Cello')], [45, () => real('String Section')], [47, () => real('Harp')], [51, () => real('String Section')], [54, () => real('Choir')],
  [55, () => preset('Rave Stab')], [56, () => real('Trumpet')], [58, () => real('Brass Section')], [59, () => real('Trumpet')], [63, () => real('Brass Section')],
  [67, () => real('Tenor Sax')], [71, () => real('Clarinet')], [79, () => real('Flute')], [87, () => preset('Supersaw Lead')], [95, () => preset('Warm Pad')],
  [118, () => preset('Pluck')], [127, () => preset('Noise Riser')],
]

/** Pick a sound for an imported part: by its program number, then its name, then its register. */
export function instrumentFor(track: MidiFileTrack): { device: Device; color: string } {
  const named = BY_NAME.find((b) => b.match.test(track.name))
  // A file that says which instruments play was written for real ones, drums included.
  if (track.isDrums) return { device: makeDevice('drums', track.program === null ? {} : { kit: ACOUSTIC_KIT_INDEX }), color: named?.color ?? '#ff5a46' }
  const program = track.program === null ? undefined : GM.find(([last]) => track.program! <= last)![1]
  // Program 0 is what programs write when nobody chose, so a telling name beats it.
  if (program && track.program) return { device: program(), color: named?.color ?? '#c084fc' }
  if (named) return { device: named.make(), color: named.color }
  if (program) return { device: program(), color: '#c084fc' }
  const average = track.notes.reduce((s, n) => s + n.pitch, 0) / track.notes.length
  return average < 48 ? { device: preset('Rolling Bass'), color: '#ff7d42' } : { device: preset('Pluck'), color: '#7ee0a1' }
}
