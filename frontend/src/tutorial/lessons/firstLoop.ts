import { barSeconds } from '../../actions'
import { SYNTH_PRESETS, makeDevice } from '../../audio-engine/devices/presets'
import { placeDevice } from '../../lib/deviceActions'
import { readPattern } from '../../lib/pattern'
import { emptyProject, makeTrack } from '../../lib/project'
import { setUi } from '../../stores/uiStore'
import { browserItem, clipBox, clipOf, drumStep, find, header, listen, openClip, project, showStart, startOfRow, trackOf, type Cell } from '../kit'
import type { Lesson, Stage } from '../types'

const KICK = 36
const CLAP = 39
const HAT = 42
const BASS = 'Rolling Bass'
const LONG_BARS = 4
const synthBefore = (s: Stage) => s.before.tracks.find((t) => t.id === s.tracks.Synth)!
const search = () => find('input[aria-label="Search sounds"]')

export const firstLoop: Lesson = {
  id: 'first-loop',
  title: 'Your first loop',
  summary: 'A beat and a bass line from nothing: clips, notes, sounds and effects.',
  minutes: 5,
  build: () => {
    const base = emptyProject()
    return {
      ...base,
      tracks: [
        makeTrack('midi', 'Drums', { instrument: makeDevice('drums'), color: '#ff5a46' }),
        makeTrack('midi', 'Synth', { instrument: makeDevice('synth'), color: '#c084fc' }),
        ...base.tracks,
      ],
    }
  },
  steps: [
    {
      title: 'Make a clip',
      text: 'Music lives in clips. Double-click at the start of the Drums row to make one.',
      prepare: showStart,
      target: (s) => [startOfRow(s, 'Drums')],
      isDone: (s) => !!clipOf(s, 'Drums'),
      doIt: (s) => openClip(s, 'Drums'),
      praise: "That's one bar, ready for drums.",
    },
    drumStep('Drums', [0, 4, 8, 12].map((i): Cell => [KICK, i]), {
      title: 'Put down a kick',
      text: 'Each column is a sixteenth of the bar. Click the four marked squares to put a kick on every beat.',
      praise: 'Four on the floor.',
    }),
    {
      ...listen({
        title: 'Listen to it',
        text: 'Press Play, or the space bar. The bar will go round and round, so you can keep adding while it plays.',
        praise: 'Leave it running.',
      }),
      prepare: () => setUi({ loop: { enabled: true, start: 0, end: barSeconds() } }),
    },
    drumStep('Drums', [[CLAP, 4], [CLAP, 12], ...[2, 6, 10, 14].map((i): Cell => [HAT, i])], {
      title: 'Add claps and hats',
      text: 'Fill in the marked squares. Clicking one again makes it louder, and once more takes it out.',
      praise: "Now it's a beat.",
    }),
    {
      title: 'Start a bass line',
      text: 'The Synth track plays notes. Double-click at the start of its row.',
      prepare: showStart,
      target: (s) => [startOfRow(s, 'Synth')],
      isDone: (s) => !!clipOf(s, 'Synth'),
      doIt: (s) => openClip(s, 'Synth'),
      praise: 'This one opens as a piano roll.',
    },
    {
      title: 'Write some notes',
      text: 'Up is higher, right is later. Click in the grid to add at least four notes. Drag them to move them, or double-click one to delete it.',
      prepare: (s) => openClip(s, 'Synth'),
      target: (s) => [find('[data-testid="piano-roll"]') ?? clipBox(clipOf(s, 'Synth'))],
      isDone: (s) => (clipOf(s, 'Synth')?.midi?.notes.length ?? 0) >= 4,
      doIt: (s) => project().setNotes(clipOf(s, 'Synth')!.id, readPattern('.:2 F1:2 .:2 F1:2 .:2 Ab1:2 .:2 Eb1:2').notes),
      praise: "You've written a part.",
    },
    {
      title: 'Pick a sound',
      text: `Sounds are in the browser on the left. Search for "rolling", then double-click ${BASS} to put it on the Synth track.`,
      prepare: (s) => setUi({ browserOpen: true, selectedTrackId: s.tracks.Synth }),
      target: () => [browserItem(BASS) ?? search()],
      isDone: (s) => trackOf(s, 'Synth').instrument?.id !== synthBefore(s).instrument?.id,
      doIt: (s) => {
        const { params } = SYNTH_PRESETS.find((p) => p.name === BASS)!
        placeDevice({ type: 'synth', name: BASS, params }, s.tracks.Synth)
      },
      praise: 'Same notes, new instrument. Its knobs are below.',
    },
    {
      title: 'Add an effect',
      text: 'Clear the search and double-click Echo. Effects line up after the instrument, in the panel below.',
      prepare: (s) => setUi({ browserOpen: true, selectedTrackId: s.tracks.Synth }),
      target: () => [browserItem('Echo') ?? search()],
      isDone: (s) => trackOf(s, 'Synth').devices.length > synthBefore(s).devices.length,
      doIt: (s) => project().addDevice(s.tracks.Synth, makeDevice('delay')),
      praise: 'Try its Dry/Wet knob whenever you like.',
    },
    {
      title: 'Balance the two',
      text: "Drag the Synth's volume until you can hear both the drums and the bass clearly.",
      prepare: () => setUi({ view: 'arrangement' }),
      target: (s) => [header(s, 'Synth')?.querySelector('input[type="range"]') ?? null],
      isDone: (s) => Math.abs(trackOf(s, 'Synth').volume - synthBefore(s).volume) > 0.01,
      doIt: (s) => project().updateTrack(s.tracks.Synth, { volume: synthBefore(s).volume * 0.7 }),
      praise: "That's mixing.",
    },
    {
      title: 'Stretch it out',
      text: `Drag the right edge of the Drums clip to bar ${LONG_BARS + 1}. The beat repeats to fill it.`,
      prepare: showStart,
      target: (s) => [clipBox(clipOf(s, 'Drums'))?.lastElementChild ?? null],
      isDone: (s) => (clipOf(s, 'Drums')?.duration ?? 0) >= (LONG_BARS - 0.1) * barSeconds(),
      doIt: (s) => project().trimClipRight(clipOf(s, 'Drums')!.id, LONG_BARS * barSeconds()),
      praise: 'The bass can do the same.',
    },
  ],
  remember: ['Save and Export are at the top, and undo takes back anything.', 'The ? button lists every shortcut.', 'The example songs show how a whole track is put together.'],
}
