const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']

/** Ableton naming: MIDI 60 is C3. */
export const noteName = (pitch: number): string => `${NAMES[((pitch % 12) + 12) % 12]}${Math.floor(pitch / 12) - 2}`
export const isBlackKey = (pitch: number): boolean => [1, 3, 6, 8, 10].includes(((pitch % 12) + 12) % 12)
export const midiToHz = (pitch: number): number => 440 * Math.pow(2, (pitch - 69) / 12)

export const linToDb = (lin: number): number => (lin <= 0.001 ? -60 : 20 * Math.log10(lin))
export const dbToLin = (db: number): number => (db <= -60 ? 0 : Math.pow(10, db / 20))
export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v))

/** "bar.beat.sixteenth", all counted from 1. */
export function formatBars(seconds: number, bpm: number, beatsPerBar: number): string {
  const beats = Math.max(0, (seconds * bpm) / 60) + 1e-6
  const bar = Math.floor(beats / beatsPerBar)
  const beat = Math.floor(beats - bar * beatsPerBar)
  const six = Math.floor((beats % 1) * 4)
  return `${bar + 1}.${beat + 1}.${six + 1}`
}

export function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

/** Accepts "m:ss", bare seconds, or a decimal. Returns null when unparseable. */
export function parseTime(text: string): number | null {
  const trimmed = text.trim()
  if (!trimmed) return null
  if (trimmed.includes(':')) {
    const [m, s] = trimmed.split(':').map(Number)
    return Number.isNaN(m) || Number.isNaN(s) ? null : m * 60 + s
  }
  const n = Number(trimmed)
  return Number.isNaN(n) ? null : n
}

/** Grid sizes in beats, coarse to fine. */
export const GRID_OPTIONS: { label: string; beats: number }[] = [
  { label: '1 Bar', beats: -1 },
  { label: '1/2', beats: 2 },
  { label: '1/4', beats: 1 },
  { label: '1/8', beats: 0.5 },
  { label: '1/8T', beats: 1 / 3 },
  { label: '1/16', beats: 0.25 },
  { label: '1/16T', beats: 1 / 6 },
  { label: '1/32', beats: 0.125 },
]

/** The finest musical grid that stays readable at this zoom, in beats. */
export function adaptiveGrid(pixelsPerBeat: number, beatsPerBar: number): number {
  for (const beats of [0.125, 0.25, 0.5, 1]) if (beats * pixelsPerBeat >= 14) return beats
  for (const bars of [1, 2, 4, 8, 16, 32]) if (bars * beatsPerBar * pixelsPerBeat >= 14) return bars * beatsPerBar
  return 64 * beatsPerBar
}

/**
 * Tempo of a loop judged by its length alone: loops are nearly always a power-of-two number of
 * bars, so pick the count that lands in a normal tempo range, closest to the project's.
 */
export function guessLoopBpm(seconds: number, projectBpm: number, beatsPerBar = 4): number {
  let best = projectBpm
  let bestDist = Infinity
  for (const bars of [0.25, 0.5, 1, 2, 4, 8, 16, 32]) {
    const bpm = (bars * beatsPerBar * 60) / seconds
    const dist = Math.abs(Math.log2(bpm / projectBpm))
    if (bpm >= 50 && bpm <= 220 && dist < bestDist) {
      best = bpm
      bestDist = dist
    }
  }
  return best
}
