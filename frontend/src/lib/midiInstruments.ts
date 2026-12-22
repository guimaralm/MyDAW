import { SYNTH_PRESETS, makeDevice } from '../audio-engine/devices/presets'
import type { Device } from '../types/project'
import type { MidiFileTrack } from './midiFile'

const preset = (name: string): Device => makeDevice('synth', SYNTH_PRESETS.find((p) => p.name === name)?.params)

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
  { match: /pad|string|cuerda|atmos/i, make: () => preset('Warm Pad'), color: '#46b4d8' },
  { match: /piano|key|tecla|rhodes/i, make: () => preset('Electric Keys'), color: '#a9dbe2' },
  { match: /organ|[oó]rgano/i, make: () => preset('Órgano house'), color: '#e8b34b' },
  { match: /pluck|arp/i, make: () => preset('Pluck'), color: '#7ee0a1' },
  { match: /lead|melod|sirena|voz|vocal/i, make: () => preset('Supersaw Lead'), color: '#c084fc' },
]

/** General MIDI programs come in families of eight. */
const GM_FAMILIES = [
  'Electric Keys', 'Pluck', 'Organ', 'Pluck', 'Rolling Bass', 'Cold Strings', 'Cold Strings', 'Rave Stab',
  'Supersaw Lead', 'Supersaw Lead', 'Supersaw Lead', 'Warm Pad', 'Warm Pad', 'Pluck', 'Pluck', 'Noise Riser',
]

/** Pick a sound for an imported part: by its name, then its program number, then its register. */
export function instrumentFor(track: MidiFileTrack): { device: Device; color: string } {
  const named = BY_NAME.find((b) => b.match.test(track.name))
  if (track.isDrums) return { device: makeDevice('drums'), color: named?.color ?? '#ff5a46' }
  if (named) return { device: named.make(), color: named.color }
  if (track.program !== null) return { device: preset(GM_FAMILIES[track.program >> 3]), color: '#c084fc' }
  const average = track.notes.reduce((s, n) => s + n.pitch, 0) / track.notes.length
  return average < 48 ? { device: preset('Rolling Bass'), color: '#ff7d42' } : { device: preset('Pluck'), color: '#7ee0a1' }
}
