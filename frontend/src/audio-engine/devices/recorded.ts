import { create } from 'zustand'
import type { Device } from '../../types/project'

/**
 * Instruments recorded from real players, downloaded the first time they are used. The files in
 * public/instruments are built by scripts/instruments/build.py, which describes their format.
 */
export interface RecordedInstrument {
  file: string
  name: string
  group: string
  /** Evens out how loud the recordings are, in dB. */
  trim: number
  /** The General MIDI program it is, for imports. */
  gm?: number
}

/** Projects store the position in this list: only ever add at the end. */
export const RECORDED: RecordedInstrument[] = [
  { file: 'grand-piano', name: 'Grand Piano', group: 'Keys', trim: 0, gm: 0 },
  { file: 'electric-piano', name: 'Electric Piano', group: 'Keys', trim: -6, gm: 4 },
  { file: 'organ', name: 'Rock Organ', group: 'Organs', trim: -6.5, gm: 18 },
  { file: 'accordion', name: 'Accordion', group: 'Organs', trim: -2.5, gm: 21 },
  { file: 'nylon-guitar', name: 'Nylon Guitar', group: 'Guitars', trim: 1, gm: 24 },
  { file: 'steel-guitar', name: 'Steel Guitar', group: 'Guitars', trim: 2.5, gm: 25 },
  { file: 'clean-guitar', name: 'Clean Electric Guitar', group: 'Guitars', trim: -5, gm: 27 },
  { file: 'distorted-guitar', name: 'Distorted Guitar', group: 'Guitars', trim: -8.5, gm: 30 },
  { file: 'upright-bass', name: 'Upright Bass', group: 'Basses', trim: 1.5, gm: 32 },
  { file: 'electric-bass', name: 'Electric Bass', group: 'Basses', trim: -2, gm: 33 },
  { file: 'slap-bass', name: 'Slap Bass', group: 'Basses', trim: 1.5, gm: 36 },
  { file: 'string-section', name: 'String Section', group: 'Strings', trim: -1, gm: 48 },
  { file: 'violin', name: 'Violin', group: 'Strings', trim: -8.5, gm: 40 },
  { file: 'cello', name: 'Cello', group: 'Strings', trim: -9.5, gm: 42 },
  { file: 'harp', name: 'Harp', group: 'Strings', trim: -1, gm: 46 },
  { file: 'choir', name: 'Choir', group: 'Voices', trim: -3, gm: 52 },
  { file: 'brass-section', name: 'Brass Section', group: 'Brass', trim: -7.5, gm: 61 },
  { file: 'trumpet', name: 'Trumpet', group: 'Brass', trim: -10, gm: 56 },
  { file: 'tenor-sax', name: 'Tenor Sax', group: 'Woodwinds', trim: -7.5, gm: 66 },
  { file: 'clarinet', name: 'Clarinet', group: 'Woodwinds', trim: -8.5, gm: 71 },
  { file: 'flute', name: 'Flute', group: 'Woodwinds', trim: -11.5, gm: 73 },
  { file: 'vibraphone', name: 'Vibraphone', group: 'Mallets and bells', trim: 0, gm: 11 },
  { file: 'marimba', name: 'Marimba', group: 'Mallets and bells', trim: -2, gm: 12 },
  { file: 'glockenspiel', name: 'Glockenspiel', group: 'Mallets and bells', trim: -1, gm: 9 },
  { file: 'electric-grand', name: 'Electric Grand', group: 'Keys', trim: 0.5, gm: 2 },
  { file: 'dx-piano', name: 'FM Electric Piano', group: 'Keys', trim: 4.5, gm: 5 },
  { file: 'harpsichord', name: 'Harpsichord', group: 'Keys', trim: 1, gm: 6 },
  { file: 'clavinet', name: 'Clavinet', group: 'Keys', trim: -1.5, gm: 7 },
  { file: 'celesta', name: 'Celesta', group: 'Keys', trim: -1, gm: 8 },
  { file: 'drawbar-organ', name: 'Drawbar Organ', group: 'Organs', trim: -3, gm: 16 },
  { file: 'percussive-organ', name: 'Percussive Organ', group: 'Organs', trim: -8, gm: 17 },
  { file: 'church-organ', name: 'Church Organ', group: 'Organs', trim: -6, gm: 19 },
  { file: 'reed-organ', name: 'Reed Organ', group: 'Organs', trim: -7.5, gm: 20 },
  { file: 'bandoneon', name: 'Bandoneon', group: 'Organs', trim: -5, gm: 23 },
  { file: 'harmonica', name: 'Harmonica', group: 'Organs', trim: -4.5, gm: 22 },
  { file: 'twelve-string-guitar', name: '12-String Guitar', group: 'Guitars', trim: 1.5 },
  { file: 'jazz-guitar', name: 'Jazz Guitar', group: 'Guitars', trim: 0, gm: 26 },
  { file: 'muted-guitar', name: 'Muted Guitar', group: 'Guitars', trim: -2, gm: 28 },
  { file: 'funk-guitar', name: 'Funk Guitar', group: 'Guitars', trim: -10 },
  { file: 'overdrive-guitar', name: 'Overdrive Guitar', group: 'Guitars', trim: -7, gm: 29 },
  { file: 'guitar-harmonics', name: 'Guitar Harmonics', group: 'Guitars', trim: -7, gm: 31 },
  { file: 'hawaiian-guitar', name: 'Hawaiian Guitar', group: 'Guitars', trim: -11.5 },
  { file: 'ukulele', name: 'Ukulele', group: 'Guitars', trim: -7 },
  { file: 'mandolin', name: 'Mandolin', group: 'Guitars', trim: -4.5 },
  { file: 'banjo', name: 'Banjo', group: 'Guitars', trim: -4, gm: 105 },
  { file: 'picked-bass', name: 'Picked Bass', group: 'Basses', trim: -3, gm: 34 },
  { file: 'fretless-bass', name: 'Fretless Bass', group: 'Basses', trim: -3, gm: 35 },
  { file: 'pop-bass', name: 'Pop Bass', group: 'Basses', trim: -1.5, gm: 37 },
  { file: 'synth-bass-1', name: 'Synth Bass 1', group: 'Basses', trim: 1.5, gm: 38 },
  { file: 'synth-bass-2', name: 'Synth Bass 2', group: 'Basses', trim: -0.5, gm: 39 },
  { file: 'viola', name: 'Viola', group: 'Strings', trim: -8.5, gm: 41 },
  { file: 'double-bass', name: 'Double Bass', group: 'Strings', trim: -5, gm: 43 },
  { file: 'tremolo-strings', name: 'Tremolo Strings', group: 'Strings', trim: 1, gm: 44 },
  { file: 'pizzicato-strings', name: 'Pizzicato Strings', group: 'Strings', trim: 0, gm: 45 },
  { file: 'synth-strings', name: 'Synth Strings', group: 'Strings', trim: 1, gm: 50 },
  { file: 'voice-oohs', name: 'Voice Oohs', group: 'Voices', trim: -6, gm: 53 },
  { file: 'synth-voice', name: 'Synth Voice', group: 'Voices', trim: -5.5, gm: 54 },
  { file: 'solo-vox', name: 'Solo Vox', group: 'Voices', trim: -12, gm: 85 },
  { file: 'space-voice', name: 'Space Voice', group: 'Voices', trim: -8, gm: 91 },
  { file: 'trombone', name: 'Trombone', group: 'Brass', trim: -14, gm: 57 },
  { file: 'tuba', name: 'Tuba', group: 'Brass', trim: -11.5, gm: 58 },
  { file: 'muted-trumpet', name: 'Muted Trumpet', group: 'Brass', trim: -10, gm: 59 },
  { file: 'french-horns', name: 'French Horns', group: 'Brass', trim: -7, gm: 60 },
  { file: 'synth-brass', name: 'Synth Brass', group: 'Brass', trim: -1, gm: 62 },
  { file: 'soprano-sax', name: 'Soprano Sax', group: 'Woodwinds', trim: -9, gm: 64 },
  { file: 'alto-sax', name: 'Alto Sax', group: 'Woodwinds', trim: -9, gm: 65 },
  { file: 'baritone-sax', name: 'Baritone Sax', group: 'Woodwinds', trim: -6, gm: 67 },
  { file: 'oboe', name: 'Oboe', group: 'Woodwinds', trim: -9, gm: 68 },
  { file: 'english-horn', name: 'English Horn', group: 'Woodwinds', trim: -0.5, gm: 69 },
  { file: 'bassoon', name: 'Bassoon', group: 'Woodwinds', trim: -6, gm: 70 },
  { file: 'piccolo', name: 'Piccolo', group: 'Woodwinds', trim: -10, gm: 72 },
  { file: 'recorder', name: 'Recorder', group: 'Woodwinds', trim: -11.5, gm: 74 },
  { file: 'pan-flute', name: 'Pan Flute', group: 'Woodwinds', trim: -8, gm: 75 },
  { file: 'blown-bottle', name: 'Blown Bottle', group: 'Woodwinds', trim: -9.5, gm: 76 },
  { file: 'whistle', name: 'Whistle', group: 'Woodwinds', trim: -13, gm: 78 },
  { file: 'ocarina', name: 'Ocarina', group: 'Woodwinds', trim: -12, gm: 79 },
  { file: 'music-box', name: 'Music Box', group: 'Mallets and bells', trim: 0.5, gm: 10 },
  { file: 'xylophone', name: 'Xylophone', group: 'Mallets and bells', trim: 3, gm: 13 },
  { file: 'tubular-bells', name: 'Tubular Bells', group: 'Mallets and bells', trim: -3, gm: 14 },
  { file: 'church-bell', name: 'Church Bell', group: 'Mallets and bells', trim: -3.5 },
  { file: 'steel-drums', name: 'Steel Drums', group: 'Mallets and bells', trim: -6, gm: 114 },
  { file: 'kalimba', name: 'Kalimba', group: 'Mallets and bells', trim: -2, gm: 108 },
  { file: 'sitar', name: 'Sitar', group: 'World', trim: -1, gm: 104 },
  { file: 'shamisen', name: 'Shamisen', group: 'World', trim: 2, gm: 106 },
  { file: 'koto', name: 'Koto', group: 'World', trim: -3.5, gm: 107 },
  { file: 'dulcimer', name: 'Dulcimer', group: 'World', trim: 3, gm: 15 },
  { file: 'shakuhachi', name: 'Shakuhachi', group: 'World', trim: -7, gm: 77 },
  { file: 'bagpipe', name: 'Bagpipe', group: 'World', trim: -10.5, gm: 109 },
  { file: 'shenai', name: 'Shenai', group: 'World', trim: -7, gm: 111 },
  { file: 'timpani', name: 'Timpani', group: 'Percussion', trim: 5.5, gm: 47 },
  { file: 'taiko', name: 'Taiko', group: 'Percussion', trim: 2.5, gm: 116 },
  { file: 'concert-bass-drum', name: 'Concert Bass Drum', group: 'Percussion', trim: 4.5 },
  { file: 'melodic-tom', name: 'Melodic Tom', group: 'Percussion', trim: 5, gm: 117 },
  { file: 'agogo', name: 'Agogo', group: 'Percussion', trim: 8.5, gm: 113 },
  { file: 'woodblock', name: 'Woodblock', group: 'Percussion', trim: 6.5, gm: 115 },
  { file: 'castanets', name: 'Castanets', group: 'Percussion', trim: 2 },
  { file: 'temple-blocks', name: 'Temple Blocks', group: 'Percussion', trim: 3.5 },
  { file: 'square-lead', name: 'Square Lead', group: 'Synths', trim: -3.5, gm: 80 },
  { file: 'saw-lead', name: 'Saw Lead', group: 'Synths', trim: -7, gm: 81 },
  { file: 'calliope-lead', name: 'Calliope Lead', group: 'Synths', trim: -4.5, gm: 82 },
  { file: 'chiffer-lead', name: 'Chiffer Lead', group: 'Synths', trim: -8.5, gm: 83 },
  { file: 'charang', name: 'Charang', group: 'Synths', trim: -13, gm: 84 },
  { file: 'fifths-lead', name: 'Fifths Lead', group: 'Synths', trim: -8, gm: 86 },
  { file: 'bass-and-lead', name: 'Bass and Lead', group: 'Synths', trim: -3, gm: 87 },
  { file: 'fantasia', name: 'Fantasia', group: 'Synths', trim: -3, gm: 88 },
  { file: 'bowed-glass', name: 'Bowed Glass', group: 'Synths', trim: -1, gm: 92 },
  { file: 'metal-pad', name: 'Metal Pad', group: 'Synths', trim: -3.5, gm: 93 },
  { file: 'halo-pad', name: 'Halo Pad', group: 'Synths', trim: -7.5, gm: 94 },
  { file: 'sweep-pad', name: 'Sweep Pad', group: 'Synths', trim: -3.5, gm: 95 },
  { file: 'ice-rain', name: 'Ice Rain', group: 'Synths', trim: 10.5, gm: 96 },
  { file: 'soundtrack', name: 'Soundtrack', group: 'Synths', trim: -4.5, gm: 97 },
  { file: 'crystal', name: 'Crystal', group: 'Synths', trim: -5, gm: 98 },
  { file: 'atmosphere', name: 'Atmosphere', group: 'Synths', trim: -2, gm: 99 },
  { file: 'brightness', name: 'Brightness', group: 'Synths', trim: -2.5, gm: 100 },
  { file: 'goblin', name: 'Goblin', group: 'Synths', trim: -8.5, gm: 101 },
  { file: 'echo-drops', name: 'Echo Drops', group: 'Synths', trim: -3, gm: 102 },
  { file: 'star-theme', name: 'Star Theme', group: 'Synths', trim: -7, gm: 103 },
  { file: 'orchestra-hit', name: 'Orchestra Hit', group: 'Sound effects', trim: 3.5, gm: 55 },
  { file: 'tinker-bell', name: 'Tinker Bell', group: 'Sound effects', trim: 0.5, gm: 112 },
  { file: 'reverse-cymbal', name: 'Reverse Cymbal', group: 'Sound effects', trim: 9.5, gm: 119 },
  { file: 'fret-noise', name: 'Fret Noise', group: 'Sound effects', trim: -1.5, gm: 120 },
  { file: 'breath-noise', name: 'Breath Noise', group: 'Sound effects', trim: -0.5, gm: 121 },
  { file: 'sea-shore', name: 'Sea Shore', group: 'Sound effects', trim: 2, gm: 122 },
  { file: 'bird-tweet', name: 'Bird Tweet', group: 'Sound effects', trim: -6.5, gm: 123 },
  { file: 'telephone', name: 'Telephone', group: 'Sound effects', trim: -7, gm: 124 },
  { file: 'helicopter', name: 'Helicopter', group: 'Sound effects', trim: 12, gm: 125 },
  { file: 'applause', name: 'Applause', group: 'Sound effects', trim: -5.5, gm: 126 },
  { file: 'gun-shot', name: 'Gun Shot', group: 'Sound effects', trim: -4.5, gm: 127 },
]
export const RECORDED_GROUPS = ['Keys', 'Organs', 'Guitars', 'Basses', 'Strings', 'Voices', 'Brass', 'Woodwinds', 'Mallets and bells', 'World', 'Percussion', 'Synths', 'Sound effects']

/** Recorded drum kits: they follow the synthesized ones in the drum rack's "kit" options, in this order. */
export const RECORDED_KITS: { file: string; name: string; gm: number }[] = [
  { file: 'acoustic-kit', name: 'Acoustic', gm: 0 },
  { file: 'room-kit', name: 'Room', gm: 8 },
  { file: 'power-kit', name: 'Power', gm: 16 },
  { file: 'jazz-kit', name: 'Jazz', gm: 32 },
  { file: 'brush-kit', name: 'Brushes', gm: 40 },
  { file: 'electronic-kit', name: 'Electronic', gm: 24 },
  { file: 'sampled-808-kit', name: 'Sampled 808', gm: 25 },
  { file: 'orchestra-kit', name: 'Orchestra', gm: 48 },
]
/** Position of the first recorded kit in the "kit" options. */
export const ACOUSTIC_KIT_INDEX = 4
export const recordedKit = (kit: number): string | undefined => RECORDED_KITS[kit - ACOUSTIC_KIT_INDEX]?.file

export const recordedIndex = (name: string): number => RECORDED.findIndex((r) => r.name === name)

export interface Region {
  /** Which sample. */
  s: number
  /** Lowest and highest key, then velocity (0..127), that this recording covers. */
  k: [number, number]
  v: [number, number]
  /** The key it was played at; cents as a fraction. */
  root: number
  g: number
  /** Seconds. */
  loop?: [number, number]
  pan?: number
  /** Low-pass in Hz, where the bank asks for one. */
  fc?: number
  /** Attack, hold, decay (time to fall 100 dB), sustain (dB below peak), release (time to fall 100 dB). */
  env: [number, number, number, number, number]
}
export interface Bank {
  regions: Region[]
  buffers: AudioBuffer[]
}

/** Downloads under way, for the "Loading…" indicator, and those that failed. */
export const useRecordedStore = create<{ loading: string[] }>(() => ({ loading: [] }))

const ready = new Map<string, Bank>()
const inFlight = new Map<string, Promise<void>>()
const failures = new Set<(message: string) => void>()

export function parseBank(data: ArrayBuffer): { regions: Region[]; samples: ArrayBuffer[] } {
  const length = new DataView(data).getUint32(0, true)
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, length))) as { samples: [number, number][]; regions: Region[] }
  const base = 4 + length
  return { regions: header.regions, samples: header.samples.map(([at, size]) => data.slice(base + at, base + at + size)) }
}

const displayName = (file: string) => RECORDED.find((r) => r.file === file)?.name ?? `${RECORDED_KITS.find((k) => k.file === file)?.name} kit`

async function download(file: string): Promise<Bank> {
  const response = await fetch(`${import.meta.env.BASE_URL}instruments/${file}.bin`)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const { regions, samples } = parseBank(await response.arrayBuffer())
  // Decoding needs a context but not a running one, and this works before the first click.
  const decoder = new OfflineAudioContext(1, 1, 44100)
  try {
    return { regions, buffers: await Promise.all(samples.map((s) => decoder.decodeAudioData(s))) }
  } catch {
    // Ogg Vorbis: everywhere but Safari before 18.4.
    throw new Error("This browser can't play the recorded instruments. Update it, or use Chrome or Firefox.")
  }
}

/** Why a download failed, until it is tried again. */
const failed = new Map<string, string>()

export const recorded = {
  status: (file: string): string => (ready.has(file) ? 'ready' : failed.has(file) ? `error: ${failed.get(file)}` : inFlight.has(file) ? 'loading' : 'not loaded yet'),
  get: (file: string): Bank | undefined => ready.get(file),
  /** Resolves when it can be played. Rejects if it couldn't be fetched; asking again retries. */
  load(file: string): Promise<void> {
    if (ready.has(file)) return Promise.resolve()
    const running = inFlight.get(file)
    if (running) return running
    useRecordedStore.setState((s) => ({ loading: [...s.loading, displayName(file)] }))
    failed.delete(file)
    const job = download(file)
      .then((bank) => void ready.set(file, bank))
      .catch((e) => {
        console.error(`Loading ${file} failed`, e)
        const error = e instanceof Error && e.message.startsWith('This browser') ? e : new Error(`Couldn't load ${displayName(file)}. Check your connection and try again.`)
        failed.set(file, error.message)
        throw error
      })
      .finally(() => {
        inFlight.delete(file)
        useRecordedStore.setState((s) => ({ loading: s.loading.filter((n) => n !== displayName(file)) }))
      })
    inFlight.set(file, job)
    return job
  },
  /** Start loading without waiting; a failure is reported to the listeners. */
  request(file: string): void {
    if (ready.has(file) || inFlight.has(file)) return
    this.load(file).catch((e: Error) => failures.forEach((f) => f(e.message)))
  },
  onFailure(listener: (message: string) => void): () => void {
    failures.add(listener)
    return () => failures.delete(listener)
  },
}

export const regionsFor = (bank: Bank, pitch: number, velocity: number): Region[] => {
  const v = Math.max(1, Math.round(velocity * 127))
  const at = (key: number) => bank.regions.filter((r) => key >= r.k[0] && key <= r.k[1] && v >= r.v[0] && v <= r.v[1])
  const found = at(pitch)
  if (found.length) return found
  // Beyond what was recorded, stretch the closest recording instead of falling silent.
  const edges = bank.regions.filter((r) => v >= r.v[0] && v <= r.v[1]).flatMap((r) => r.k)
  return edges.length ? at(edges.reduce((best, k) => (Math.abs(k - pitch) < Math.abs(best - pitch) ? k : best))) : []
}

/** The recording a device plays from, if it is one of these. */
export function recordedFile(d: Device): string | undefined {
  if (d.type === 'recorded') return (RECORDED[Math.round(d.params.inst ?? 0)] as (typeof RECORDED)[number] | undefined)?.file
  return d.type === 'drums' ? recordedKit(Math.round(d.params.kit ?? 0)) : undefined
}
