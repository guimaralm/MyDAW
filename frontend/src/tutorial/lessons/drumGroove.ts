import { drums } from '../../lib/exampleSongs'
import { barSeconds } from '../../actions'
import { setUi } from '../../stores/uiStore'
import { byText, clipBox, clipOf, deviceOf, drumStep, find, listen, openClip, project, showDevices, type Cell } from '../kit'
import { loopProject } from '../music'
import type { Lesson, Stage } from '../types'

const HAT = 42
const RIM = 37
const SNARE = 38
const PAT = { kick: 'x...x...x...x...', clap: '....x.......x...', hat: 'xxxxxxxxxxxxxxxx' }
const kit = (s: Stage) => Math.round(deviceOf(s, 'Drums', 'drums')?.params.kit ?? 0)
const kitBefore = (s: Stage) => s.before.tracks.find((t) => t.id === s.tracks.Drums)?.instrument?.params.kit ?? 0
const beats = (s: Stage) => clipOf(s, 'Drums')?.midi?.lengthBeats ?? 0

export const drumGroove: Lesson = {
  id: 'drum-groove',
  title: 'Drums that groove',
  summary: 'Turn a stiff, robotic beat into one that moves: accents, swing and a fill.',
  minutes: 4,
  build: () => ({ ...loopProject({ Drums: { instrument: drums(0), pattern: PAT, color: '#ff5a46', db: -4 } }, 1), swing: 50 }),
  steps: [
    listen({
      title: 'Hear the problem',
      text: 'Press Play. Every hat is exactly as loud and as even as the last one. Nobody drums like that. Let it loop while you fix it.',
      praise: 'Stiff, right?',
    }),
    drumStep('Drums', [2, 6, 10, 14].map((i): Cell => [HAT, i]), {
      title: 'Accent the off-beats',
      text: 'Click the marked hats once each to make them louder. They fall halfway between the kicks, which is where dancers feel the lift.',
      praise: 'Loud and quiet make a rhythm, not just hits.',
    }, 0.95),
    drumStep('Drums', [3, 6, 11, 14].map((i): Cell => [RIM, i]), {
      title: 'Play around the beat',
      text: 'Add the four marked Rim hits. None of them lands on a kick, so they pull against it. That tension is called syncopation.',
      praise: 'Now it leans forward.',
    }),
    {
      title: 'Add swing',
      text: 'Swing delays every second sixteenth. Drag the Swing number up to somewhere between 56% and 64%, and listen to the hats loosen.',
      target: () => [find('[title^="Swing: 50%"]')],
      isDone: () => project().swing >= 56 && project().swing <= 64,
      doIt: () => project().edit(() => ({ swing: 58 })),
      praise: 'House usually sits around here. 50% is straight techno.',
    },
    {
      title: 'Loosen it a little more',
      text: 'Humanize nudges the timing and loudness of every hit by a tiny random amount. Press it once.',
      prepare: (s) => openClip(s, 'Drums'),
      target: (s) => [byText('button', 'Humanize') ?? clipBox(clipOf(s, 'Drums'))],
      isDone: (s) => clipOf(s, 'Drums')?.midi?.notes !== s.before.clips.find((c) => c.trackId === s.tracks.Drums)?.midi?.notes,
      doIt: (s) => {
        const clip = clipOf(s, 'Drums')!
        project().setNotes(clip.id, clip.midi!.notes.map((n, i) => ({ ...n, velocity: Math.max(0.05, n.velocity - (i % 3) * 0.05) })))
      },
      praise: 'Once is enough. Too much and it sounds sloppy.',
    },
    {
      title: 'Try another kit',
      text: 'The same beat can be house, techno or hip-hop depending on the sounds. Pick a different Kit.',
      prepare: showDevices('Drums'),
      target: () => [find('[data-device="drums"] select[aria-label="Kit"]')],
      isDone: (s) => kit(s) !== Math.round(kitBefore(s)),
      doIt: (s) => project().setParam(s.tracks.Drums, deviceOf(s, 'Drums', 'drums')!.id, 'kit', 2),
      praise: 'Each pad can also take your own sample.',
    },
    {
      title: 'Make room for a fill',
      text: 'Press ×2 to turn one bar into two. The second bar starts as a copy.',
      prepare: (s) => openClip(s, 'Drums'),
      target: (s) => [byText('button', '×2') ?? clipBox(clipOf(s, 'Drums'))],
      isDone: (s) => beats(s) >= 8,
      doIt: (s) => {
        const clip = clipOf(s, 'Drums')!
        project().edit((p) => ({
          clips: p.clips.map((c) => (c.id === clip.id ? { ...c, duration: c.duration * 2, midi: { ...c.midi!, lengthBeats: 8, notes: [...c.midi!.notes, ...c.midi!.notes.map((n) => ({ ...n, id: `${n.id}b`, start: n.start + 4 }))] } } : c)),
        }))
      },
      praise: 'Two bars to play with.',
    },
    (() => {
      const fill = drumStep('Drums', [26, 28, 29, 30, 31].map((i): Cell => [SNARE, i]), {
        title: 'Write the fill',
        text: 'Add the marked snares at the end of bar 2. A fill tells the ear that something is about to start again.',
        praise: 'And round it goes.',
      })
      return {
        ...fill,
        prepare: (s: Stage) => {
          fill.prepare?.(s)
          setUi({ loop: { enabled: true, start: 0, end: 2 * barSeconds() } })
        },
      }
    })(),
  ],
  remember: ['Vary loudness before you add more hits.', 'Swing is for the whole project; 50% is off.', 'Save fills for the end of every 4 or 8 bars.'],
}
