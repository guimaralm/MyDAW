export const SCALES: Record<string, number[]> = {
  Chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  Major: [0, 2, 4, 5, 7, 9, 11],
  Minor: [0, 2, 3, 5, 7, 8, 10],
  Phrygian: [0, 1, 3, 5, 7, 8, 10],
  Dorian: [0, 2, 3, 5, 7, 9, 10],
  Mixolydian: [0, 2, 4, 5, 7, 9, 10],
  'Harmonic minor': [0, 2, 3, 5, 7, 8, 11],
  'Phrygian dominant': [0, 1, 4, 5, 7, 8, 10],
  'Minor pentatonic': [0, 3, 5, 7, 10],
}

export function inScale(pitch: number, scale: { root: number; name: string }): boolean {
  return (SCALES[scale.name] ?? SCALES.Chromatic).includes((((pitch - scale.root) % 12) + 12) % 12)
}
