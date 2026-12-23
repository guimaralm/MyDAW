import { synth } from '../../lib/exampleSongs'
import { makeMidiClip } from '../../lib/project'
import { uid } from '../../lib/clipOps'
import { pitchName, pitchOf, readPattern } from '../../lib/pattern'
import { inScale } from '../../lib/scales'
import { centreOn, clipBox, clipOf, find, listen, look, noteBox, openClip, project } from '../kit'
import { BAND_BPM, band, loopProject } from '../music'
import type { Lesson, Stage, Step } from '../types'

type Spot = [pitch: number, bar: number]
const chord = (bar: number, names: string): Spot[] => names.split(' ').map((n) => [pitchOf(n), bar])
const has = (s: Stage, [pitch, bar]: Spot) =>
  !!clipOf(s, 'Chords')?.midi?.notes.some((n) => n.pitch === pitch && Math.abs(n.start - bar * 4) < 0.3 && n.length >= 2.5)

const chordStep = (spots: Spot[], words: Pick<Step, 'title' | 'text' | 'praise'>): Step => ({
  ...words,
  prepare: (s) => {
    openClip(s, 'Chords')
    const pitches = spots.map(([pitch]) => pitch)
    centreOn(pitchName(Math.floor((Math.min(...pitches) + Math.max(...pitches)) / 2)))
  },
  target: (s) => {
    const boxes = spots.filter((n) => !has(s, n)).map(([pitch, bar]) => noteBox(pitchName(pitch), bar * 4, 4, 16)).filter((b) => b !== null)
    return boxes.length ? boxes : [find('[data-testid="piano-roll"]') ?? clipBox(clipOf(s, 'Chords'))]
  },
  isDone: (s) => spots.every((n) => has(s, n)),
  doIt: (s) => {
    const clip = clipOf(s, 'Chords')!
    const kept = clip.midi!.notes.filter((n) => !spots.some(([pitch, bar]) => n.pitch === pitch && Math.abs(n.start - bar * 4) < 0.3))
    project().setNotes(clip.id, [...kept, ...spots.map(([pitch, bar]) => ({ id: uid(), pitch, start: bar * 4, length: 3.9, velocity: 0.8 }))])
  },
})
const melody = (s: Stage) => clipOf(s, 'Melody')?.midi?.notes ?? []
const wrong = (s: Stage) => melody(s).filter((n) => !inScale(n.pitch, project().scale))

export const chords: Lesson = {
  id: 'chords',
  title: 'Chords and melody',
  summary: 'Four chords that work together and a tune on top, with no theory needed first.',
  minutes: 5,
  build: () => {
    const { Kick, Drums, Bass } = band()
    const data = loopProject({
      Chords: { instrument: synth('Cold Strings', { cutoff: 2400, a: 0.05, vol: -13 }), pattern: '.:64', color: '#7aa2f7', db: -3 },
      Melody: { instrument: synth('Pluck', { d: 0.5 }), pattern: '.:64', color: '#e8b34b', db: -5 },
      Bass: { ...Bass, db: -3 }, Drums: { ...Drums, db: -9 }, Kick: { ...Kick, db: -8 },
    })
    return data
  },
  steps: [
    look({
      title: 'The lit rows are safe',
      text: 'This is an empty piano roll, set to A minor. The purple rows are the notes of that scale, and the brighter ones are A, the note that feels like home. Stay on purple and it will sound right.',
    }, () => [find('[data-testid="piano-roll"]')], (s) => openClip(s, 'Chords')),
    chordStep(chord(0, 'A2 C3 E3'), {
      title: 'Stack a chord',
      text: 'A chord is three notes from the scale, skipping one each time. In each marked box, press at the left end and drag to the right to draw a note one bar long.',
      praise: 'A minor. A little sad, and at home.',
    }),
    chordStep(chord(1, 'A2 C3 F3'), {
      title: 'Move one note',
      text: 'Draw the next chord in bar 2. Two of its notes are the same as before and only the top one moves. Small moves make chords flow.',
      praise: 'F major. It opens up.',
    }),
    chordStep([...chord(2, 'G2 C3 E3'), ...chord(3, 'G2 B2 D3')], {
      title: 'Finish the round',
      text: 'Two more chords, for bars 3 and 4. New notes keep the length of the last one, so a click is enough.',
      praise: 'C, then G, which wants to go back to the start.',
    }),
    listen({
      title: 'Hear them with the bass',
      text: 'Press Play. The bass plays the root of each chord. Listen to how the last bar pulls you back to the first.',
      praise: 'Thousands of songs live on these four chords.',
    }),
    {
      title: 'Put a tune on top',
      text: 'This is the Melody clip. While it loops, click in six notes or more on purple rows. Leave gaps, and try ending on A, C or E.',
      prepare: (s) => openClip(s, 'Melody'),
      // Enough notes but some off the scale: show which.
      target: (s) => (melody(s).length >= 6 && wrong(s).length ? wrong(s).map((n) => find(`[data-note="${n.pitch}"]`)) : [find('[data-testid="piano-roll"]') ?? clipBox(clipOf(s, 'Melody'))]),
      isDone: (s) => melody(s).length >= 6 && !wrong(s).length,
      doIt: (s) => project().setNotes(clipOf(s, 'Melody')!.id, makeMidiClip('', 0, 16, BAND_BPM, { midi: { ...readPattern(band().Lead.pattern), offsetBeats: 0 } }).midi!.notes),
      praise: "That's a song idea.",
    },
    look({
      title: 'Make it yours',
      text: 'Drag notes while it plays. Move one chord note up or down a row, or give the melody a longer note. When something surprises you, keep it.',
    }, () => [find('[data-testid="piano-roll"]')]),
  ],
  remember: ['Change the root and scale at the top; the lit rows follow.', 'Move as few notes as you can between chords.', 'A melody needs silence as much as notes.'],
}
