import { SYNTH_PRESETS, makeDevice } from '../audio-engine/devices/presets'
import { ACOUSTIC_KIT_INDEX, RECORDED, RECORDED_KITS, recordedIndex } from '../audio-engine/devices/recorded'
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

/** General MIDI programs that share a recording, and those a synth plays better. */
const SAME: Record<number, number> = { 1: 0, 3: 0, 49: 48, 51: 50, 63: 62, 90: 50, 110: 40, 118: 117 }
const SYNTHS: Record<number, string> = { 81: 'Supersaw Lead', 89: 'Warm Pad' }
export function programSound(program: number): Device {
  if (SYNTHS[program]) return preset(SYNTHS[program])
  return makeDevice('recorded', { inst: Math.max(0, RECORDED.findIndex((r) => r.gm === (SAME[program] ?? program))) })
}
/** The kit for a drum channel's program: files use the first number of each family of eight, or one inside it. */
function kitFor(program: number): number {
  const at = RECORDED_KITS.findIndex((k) => k.gm === program)
  const family = RECORDED_KITS.findIndex((k) => k.gm === program - (program % 8))
  return ACOUSTIC_KIT_INDEX + Math.max(0, at < 0 ? family : at)
}

/** Pick a sound for an imported part: by its program number, then its name, then its register. */
export function instrumentFor(track: MidiFileTrack): { device: Device; color: string } {
  const named = BY_NAME.find((b) => b.match.test(track.name))
  // A file that says which instruments play was written for real ones, drums included.
  if (track.isDrums) return { device: makeDevice('drums', track.program === null ? {} : { kit: kitFor(track.program) }), color: named?.color ?? '#ff5a46' }
  const program = track.program === null ? undefined : programSound(track.program)
  // Program 0 is what programs write when nobody chose, so a telling name beats it.
  if (program && track.program) return { device: program, color: named?.color ?? '#c084fc' }
  if (named) return { device: named.make(), color: named.color }
  if (program) return { device: program, color: '#c084fc' }
  const average = track.notes.reduce((s, n) => s + n.pitch, 0) / track.notes.length
  return average < 48 ? { device: preset('Rolling Bass'), color: '#ff7d42' } : { device: preset('Pluck'), color: '#7ee0a1' }
}
