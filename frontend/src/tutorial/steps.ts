import { barSeconds, createMidiClip, play } from '../actions'
import { SYNTH_PRESETS, makeDevice } from '../audio-engine/devices/presets'
import { uid } from '../lib/clipOps'
import { placeDevice } from '../lib/deviceActions'
import { readPattern } from '../lib/pattern'
import { useProjectStore } from '../stores/projectStore'
import { setUi, useUiStore } from '../stores/uiStore'
import type { Clip, Track } from '../types/project'

/** What the tutorial works on, plus how the synth was when the current step began. */
export interface Lesson {
  drums: string
  synth: string
  before: Track
}

export interface Box { left: number; top: number; right: number; bottom: number }
export type Target = Element | Box | null

export interface Step {
  title: string
  text: string
  /** Get the right panels on screen. Runs when the step begins and before "Do it for me". */
  prepare?: (l: Lesson) => void
  /** What to point at. Empty when it is out of sight. */
  target: (l: Lesson) => Target[]
  isDone: (l: Lesson) => boolean
  doIt: (l: Lesson) => void
  /** Said for a moment before moving on. */
  praise: string
}

const project = () => useProjectStore.getState()
export const trackOf = (id: string): Track | undefined => project().tracks.find((t) => t.id === id)
const clipOf = (trackId: string): Clip | undefined => project().clips.find((c) => c.trackId === trackId)

const find = (selector: string) => document.querySelector(selector)

/** The start of a track's row: a clip made there sits inside the bar that loops. */
function startOfRow(trackId: string): Box | null {
  const r = find(`[data-lane="${trackId}"]`)?.getBoundingClientRect()
  return r ? { left: r.left, top: r.top, right: r.left + 90, bottom: r.bottom } : null
}
function showStart(): void {
  setUi({ view: 'arrangement' })
  find('[data-testid="arrangement"]')?.scrollTo({ left: 0 })
}

function openClip(trackId: string): void {
  if (!clipOf(trackId)) createMidiClip(trackId, 0)
  const clip = clipOf(trackId)!
  // Made further along, it would be outside the loop and never be heard.
  if (clip.timelineStart > 0) project().moveClip(clip.id, 0)
  setUi({ view: 'arrangement', selectedClipId: clip.id, selectedTrackId: trackId, detail: 'clip' })
}

const KICK = 36
const CLAP = 39
const HAT = 42
type Cell = [pitch: number, step: number]
const isOn = (l: Lesson, [pitch, step]: Cell) => !!clipOf(l.drums)?.midi?.notes.some((n) => n.pitch === pitch && Math.round(n.start * 4) === step)

/** A step that asks for certain squares of the drum grid. */
function drumStep(cells: Cell[], words: Pick<Step, 'title' | 'text' | 'praise'>): Step {
  const missing = (l: Lesson) => cells.filter((c) => !isOn(l, c))
  return {
    ...words,
    prepare: (l) => openClip(l.drums),
    // With the grid closed, point at the clip that opens it.
    target: (l) => {
      const squares = missing(l).map(([pitch, step]) => find(`[data-pitch="${pitch}"][data-step="${step}"]`))
      return squares[0] ? squares : [find(`[data-clip="${clipOf(l.drums)?.id}"]`)]
    },
    isDone: (l) => missing(l).length === 0,
    doIt: (l) => {
      const clip = clipOf(l.drums)!
      const added = missing(l).map(([pitch, step]) => ({ id: uid(), pitch, start: step / 4, length: 0.25, velocity: 0.78 }))
      project().setNotes(clip.id, [...clip.midi!.notes, ...added])
    },
  }
}

const browserItem = (name: string) =>
  [...document.querySelectorAll('aside button[draggable]')].find((b) => b.textContent === name) ?? find('input[aria-label="Search sounds"]')

const BASS = 'Rolling Bass'
const LONG_BARS = 4

export const STEPS: Step[] = [
  {
    title: 'Make a clip',
    text: 'Music lives in clips. Double-click at the start of the Drums row to make one.',
    prepare: showStart,
    target: (l) => [startOfRow(l.drums)],
    isDone: (l) => !!clipOf(l.drums),
    doIt: (l) => openClip(l.drums),
    praise: "That's one bar, ready for drums.",
  },
  drumStep([0, 4, 8, 12].map((s): Cell => [KICK, s]), {
    title: 'Put down a kick',
    text: 'Each column is a sixteenth of the bar. Click the four marked squares to put a kick on every beat.',
    praise: 'Four on the floor.',
  }),
  {
    title: 'Listen to it',
    text: 'Press Play, or the space bar. The bar will go round and round, so you can keep adding while it plays.',
    prepare: () => setUi({ loop: { enabled: true, start: 0, end: barSeconds() } }),
    target: () => [find('button[aria-label="Play"]')],
    isDone: () => useUiStore.getState().isPlaying,
    doIt: () => play(),
    praise: 'Leave it running.',
  },
  drumStep([[CLAP, 4], [CLAP, 12], ...[2, 6, 10, 14].map((s): Cell => [HAT, s])], {
    title: 'Add claps and hats',
    text: 'Fill in the marked squares. Clicking one again makes it louder, and once more takes it out.',
    praise: "Now it's a beat.",
  }),
  {
    title: 'Start a bass line',
    text: 'The Synth track plays notes. Double-click at the start of its row.',
    prepare: showStart,
    target: (l) => [startOfRow(l.synth)],
    isDone: (l) => !!clipOf(l.synth),
    doIt: (l) => openClip(l.synth),
    praise: 'This one opens as a piano roll.',
  },
  {
    title: 'Write some notes',
    text: 'Up is higher, right is later. Click in the grid to add at least four notes. Drag them to move them, or double-click one to delete it.',
    prepare: (l) => openClip(l.synth),
    target: (l) => [find('[data-testid="piano-roll"]') ?? find(`[data-clip="${clipOf(l.synth)?.id}"]`)],
    isDone: (l) => (clipOf(l.synth)?.midi?.notes.length ?? 0) >= 4,
    doIt: (l) => project().setNotes(clipOf(l.synth)!.id, readPattern('.:2 F1:2 .:2 F1:2 .:2 Ab1:2 .:2 Eb1:2').notes),
    praise: "You've written a part.",
  },
  {
    title: 'Pick a sound',
    text: `Sounds are in the browser on the left. Search for "rolling", then double-click ${BASS} to put it on the Synth track.`,
    prepare: (l) => setUi({ browserOpen: true, selectedTrackId: l.synth }),
    target: () => [browserItem(BASS)],
    isDone: (l) => trackOf(l.synth)?.instrument?.id !== l.before.instrument?.id,
    doIt: (l) => {
      const { params } = SYNTH_PRESETS.find((p) => p.name === BASS)!
      placeDevice({ type: 'synth', name: BASS, params }, l.synth)
    },
    praise: 'Same notes, new instrument. Its knobs are below.',
  },
  {
    title: 'Add an effect',
    text: 'Clear the search and double-click Echo. Effects line up after the instrument, in the panel below.',
    prepare: (l) => setUi({ browserOpen: true, selectedTrackId: l.synth }),
    target: () => [browserItem('Echo')],
    isDone: (l) => (trackOf(l.synth)?.devices.length ?? 0) > l.before.devices.length,
    doIt: (l) => project().addDevice(l.synth, makeDevice('delay')),
    praise: 'Try its Dry/Wet knob whenever you like.',
  },
  {
    title: 'Balance the two',
    text: "Drag the Synth's volume until you can hear both the drums and the bass clearly.",
    prepare: () => setUi({ view: 'arrangement' }),
    target: (l) => [find(`[data-track-header="${l.synth}"] input[type="range"]`)],
    isDone: (l) => Math.abs((trackOf(l.synth)?.volume ?? 0) - l.before.volume) > 0.01,
    doIt: (l) => project().updateTrack(l.synth, { volume: l.before.volume * 0.7 }),
    praise: "That's mixing.",
  },
  {
    title: 'Stretch it out',
    text: `Drag the right edge of the Drums clip to bar ${LONG_BARS + 1}. The beat repeats to fill it.`,
    prepare: showStart,
    target: (l) => [find(`[data-clip="${clipOf(l.drums)?.id}"] > :last-child`)],
    isDone: (l) => (clipOf(l.drums)?.duration ?? 0) >= (LONG_BARS - 0.1) * barSeconds(),
    doIt: (l) => project().trimClipRight(clipOf(l.drums)!.id, LONG_BARS * barSeconds()),
    praise: 'The bass can do the same.',
  },
]
