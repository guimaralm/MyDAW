import type { Note } from '../types/project'

/** How far each sixteenth sits from the grid (in sixteenths) and how hard it is hit, repeating. */
export interface Groove {
  late: number[]
  hard: number[]
}
export const GROOVES: Record<string, Groove> = {
  'light swing': { late: [0, 0.08], hard: [1, 0.92] },
  'mpc swing': { late: [0, 0.16], hard: [1, 0.88] },
  'heavy swing': { late: [0, 0.32], hard: [1, 0.85] },
  'laid back': { late: [0, 0.06, 0.1, 0.08, 0.14, 0.06, 0.1, 0.1], hard: [1, 0.8, 0.9, 0.8] },
  pushed: { late: [0, -0.06, -0.08, -0.06], hard: [1, 0.85, 0.95, 0.85] },
  drunk: { late: [0, 0.22, -0.08, 0.12, 0.18, 0.05, -0.1, 0.25, 0.03, 0.2, -0.05, 0.14, 0.2, 0.08, -0.06, 0.28], hard: [1, 0.7, 0.85, 0.75, 0.95, 0.65, 0.9, 0.7] },
  'techno drive': { late: [0, 0.03, 0, 0.03], hard: [0.85, 0.65, 1, 0.7] },
  shaker: { late: [0, 0.1, 0.02, 0.12], hard: [1, 0.55, 0.8, 0.6] },
}

/** The feel of what is already played: how each of the bar's sixteenths is placed and hit on average. */
export function grooveOf(notes: Note[], beatsPerBar = 4): Groove {
  const steps = beatsPerBar * 4
  const at = Array.from({ length: steps }, () => ({ late: 0, hard: 0, n: 0 }))
  for (const n of notes) {
    const step = Math.round(n.start * 4)
    const slot = at[step % steps]
    slot.late += n.start * 4 - step
    slot.hard += n.velocity
    slot.n++
  }
  const top = Math.max(0.01, ...at.map((s) => (s.n ? s.hard / s.n : 0)))
  return { late: at.map((s) => (s.n ? s.late / s.n : 0)), hard: at.map((s) => (s.n ? s.hard / s.n / top : 1)) }
}

/** `amount` 1 takes on the groove fully, 0 leaves the notes alone. */
export function applyGroove(notes: Note[], groove: Groove, amount = 1): Note[] {
  return notes.map((n) => {
    const step = Math.round(n.start * 4)
    const target = (step + groove.late[step % groove.late.length]) / 4
    const hard = groove.hard[step % groove.hard.length]
    return { ...n, start: Math.max(0, n.start + (target - n.start) * amount), velocity: Math.max(0.03, Math.min(1, n.velocity * (1 + (hard - 1) * amount))) }
  })
}
