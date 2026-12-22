import type { Note } from '../types/project'
import { uid } from './clipOps'

/**
 * Music as text. Drums are rows by pad, one character per sixteenth: "X" accent, "x" hit,
 * "o" ghost, "." rest. Pitched parts are "A2:4 .:2 C3+E3:8": A2 for four sixteenths, a two-step
 * rest, then a chord.
 */
export type Pattern = string | Record<string, string>

export const PAD_NAMES: Record<string, number> = {
  kick: 36, rim: 37, snare: 38, clap: 39, snare2: 40, tomLow: 41, hat: 42, perc: 43, pedal: 44, tomMid: 45,
  open: 46, shaker: 47, tomHigh: 48, crash: 49, bell: 50, ride: 51,
}
const STEP_VELOCITY: Record<string, number> = { X: 1, x: 0.75, o: 0.4 }
const SEMITONE: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']

/** "F#2" → 54: C3 is 60. */
export function pitchOf(name: string): number {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(name)
  const pitch = m ? SEMITONE[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (Number(m[3]) + 2) * 12 : -1
  if (pitch < 0 || pitch > 127) throw new Error(`"${name}" isn't a note. Write them like C3 (middle C), F#2 or Bb1.`)
  return pitch
}

export const pitchName = (pitch: number): string => `${NAMES[pitch % 12]}${Math.floor(pitch / 12) - 2}`

export function readPattern(pattern: Pattern, velocity = 0.8): { notes: Note[]; lengthBeats: number } {
  if (typeof pattern !== 'string') {
    const rows = Object.entries(pattern).map(([pad, text]) => {
      const row = text.replace(/[\s|]/g, '')
      if (!(pad in PAD_NAMES)) throw new Error(`There is no pad "${pad}". Pads: ${Object.keys(PAD_NAMES).join(', ')}.`)
      const bad = /[^Xxo.]/.exec(row)
      if (bad || !row) throw new Error(`Row "${pad}" ${bad ? `has "${bad[0]}"` : 'is empty'}. Use X (accent), x (hit), o (ghost) and . (rest).`)
      return { pitch: PAD_NAMES[pad], row }
    })
    if (!rows.length) throw new Error('No drum rows given.')
    const steps = Math.max(...rows.map((r) => r.row.length))
    const notes = rows.flatMap(({ pitch, row }) =>
      Array.from({ length: steps }, (_, i) => i).flatMap((i) => {
        const v = STEP_VELOCITY[row[i % row.length]]
        return v ? [{ id: uid(), pitch, start: i / 4, length: 0.2, velocity: v }] : []
      }),
    )
    return { notes, lengthBeats: steps / 4 }
  }
  let step = 0
  const notes: Note[] = []
  for (const token of pattern.replace(/\|/g, ' ').trim().split(/\s+/)) {
    const [what, length] = token.split(':')
    const steps = Number(length)
    if (!(steps > 0)) throw new Error(`"${token}" needs a length in sixteenths, like C3:4 or .:2.`)
    if (what !== '.') {
      for (const name of what.split('+')) {
        // A hair short, so a repeated note is struck again; a downbeat is a little stronger.
        notes.push({ id: uid(), pitch: pitchOf(name), start: step / 4, length: steps / 4 - Math.min(0.02, steps / 40), velocity: Math.min(1, velocity * (step % 4 === 0 ? 1.1 : 0.95)) })
      }
    }
    step += steps
  }
  return { notes, lengthBeats: step / 4 }
}
