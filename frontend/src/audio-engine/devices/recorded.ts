import { create } from 'zustand'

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
}

/** Projects store the position in this list: only ever add at the end. */
export const RECORDED: RecordedInstrument[] = [
  { file: 'grand-piano', name: 'Grand Piano', group: 'Keys', trim: 0 },
  { file: 'electric-piano', name: 'Electric Piano', group: 'Keys', trim: -6 },
  { file: 'organ', name: 'Rock Organ', group: 'Keys', trim: -6.5 },
  { file: 'accordion', name: 'Accordion', group: 'Keys', trim: -2.5 },
  { file: 'nylon-guitar', name: 'Nylon Guitar', group: 'Guitars', trim: 1 },
  { file: 'steel-guitar', name: 'Steel Guitar', group: 'Guitars', trim: 2.5 },
  { file: 'clean-guitar', name: 'Clean Electric Guitar', group: 'Guitars', trim: -5 },
  { file: 'distorted-guitar', name: 'Distorted Guitar', group: 'Guitars', trim: -8.5 },
  { file: 'upright-bass', name: 'Upright Bass', group: 'Basses', trim: 1.5 },
  { file: 'electric-bass', name: 'Electric Bass', group: 'Basses', trim: -2 },
  { file: 'slap-bass', name: 'Slap Bass', group: 'Basses', trim: 1.5 },
  { file: 'string-section', name: 'String Section', group: 'Strings', trim: -1 },
  { file: 'violin', name: 'Violin', group: 'Strings', trim: -8.5 },
  { file: 'cello', name: 'Cello', group: 'Strings', trim: -9.5 },
  { file: 'harp', name: 'Harp', group: 'Strings', trim: -1 },
  { file: 'choir', name: 'Choir', group: 'Voices', trim: -3 },
  { file: 'brass-section', name: 'Brass Section', group: 'Winds', trim: -7.5 },
  { file: 'trumpet', name: 'Trumpet', group: 'Winds', trim: -10 },
  { file: 'tenor-sax', name: 'Tenor Sax', group: 'Winds', trim: -7.5 },
  { file: 'clarinet', name: 'Clarinet', group: 'Winds', trim: -8.5 },
  { file: 'flute', name: 'Flute', group: 'Winds', trim: -11.5 },
  { file: 'vibraphone', name: 'Vibraphone', group: 'Mallets', trim: 0 },
  { file: 'marimba', name: 'Marimba', group: 'Mallets', trim: -2 },
  { file: 'glockenspiel', name: 'Glockenspiel', group: 'Mallets', trim: -1 },
]
export const ACOUSTIC_KIT = 'acoustic-kit'
/** Position of the recorded kit in the drum rack's "kit" options. */
export const ACOUSTIC_KIT_INDEX = 4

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

const displayName = (file: string) => RECORDED.find((r) => r.file === file)?.name ?? 'Acoustic kit'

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

export const recorded = {
  get: (file: string): Bank | undefined => ready.get(file),
  /** Resolves when it can be played. Rejects if it couldn't be fetched; asking again retries. */
  load(file: string): Promise<void> {
    if (ready.has(file)) return Promise.resolve()
    const running = inFlight.get(file)
    if (running) return running
    useRecordedStore.setState((s) => ({ loading: [...s.loading, displayName(file)] }))
    const job = download(file)
      .then((bank) => void ready.set(file, bank))
      .catch((e) => {
        console.error(`Loading ${file} failed`, e)
        throw e instanceof Error && e.message.startsWith('This browser') ? e : new Error(`Couldn't load ${displayName(file)}. Check your connection and try again.`)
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
