import { createSessionClip, launchClip, launchScene, toggleRecord } from '../../actions'
import { clipEnd } from '../../lib/clipOps'
import { makeMidiClip } from '../../lib/project'
import { readPattern } from '../../lib/pattern'
import { setUi, toast } from '../../stores/uiStore'
import type { ProjectData, SessionClip } from '../../types/project'
import { byText, find, look, project, showMixer, ui } from '../kit'
import { BAND_BPM, band, loopProject } from '../music'
import type { Lesson, Stage, Step } from '../types'

const SCENES: Record<string, string[]> = {
  Intro: ['Kick', 'Drums'], Groove: ['Kick', 'Drums', 'Bass'], Break: ['Keys'], Full: ['Kick', 'Drums', 'Bass', 'Keys', 'Lead'],
}
const scene = (name: string) => project().scenes.find((x) => x.name === name)
const slot = (s: Stage, track: string, sceneName: string): SessionClip | undefined =>
  project().sessionClips.find((c) => c.trackId === s.tracks[track] && c.sceneId === scene(sceneName)?.id)
/** Playing, or waiting for the next bar to start. */
const isGoing = (c?: SessionClip) => !!c && ui().isPlaying && (ui().session.playing[c.trackId] === c.id || ui().session.queued[c.trackId] === c.id)
const launchButton = (c?: SessionClip) => (c ? find(`[data-slot="${c.id}"] button[aria-label^="Launch"]`) : null)

const launchStep = (track: string, sceneName: string, words: Pick<Step, 'title' | 'text' | 'praise'>): Step => ({
  ...words,
  prepare: showMixer,
  target: (s) => [launchButton(slot(s, track, sceneName))],
  isDone: (s) => isGoing(slot(s, track, sceneName)),
  doIt: (s) => {
    const c = slot(s, track, sceneName)
    if (c) launchClip(c)
  },
})
const sceneStep = (name: string, words: Pick<Step, 'title' | 'text' | 'praise'>): Step => ({
  ...words,
  prepare: showMixer,
  target: () => [find(`button[aria-label="Launch scene ${name}"]`)],
  isDone: (s) => SCENES[name].every((t) => isGoing(slot(s, t, name))),
  doIt: () => {
    const found = scene(name)
    if (found) launchScene(found.id)
  },
})
const recordButton = () => find('button[aria-label="Record"]')

export const session: Lesson = {
  id: 'session',
  title: 'Play live in Session',
  summary: 'Launch loops like an instrument, then record the jam as a song.',
  minutes: 5,
  build: (): ProjectData => {
    const parts = band()
    const p = loopProject(parts)
    const scenes = Object.keys(SCENES).map((name) => ({ id: `scene-${name}`, name }))
    const sessionClips = Object.entries(SCENES).flatMap(([name, tracks]) => tracks.map((t): SessionClip => ({
      ...makeMidiClip(p.tracks.find((x) => x.name === t)!.id, 0, 16, BAND_BPM, { name: t, midi: { ...readPattern(parts[t as keyof typeof parts].pattern), offsetBeats: 0 } }),
      // Patterns of different lengths each loop at their own.
      sceneId: `scene-${name}`, loop: true,
    })).map((c) => ({ ...c, duration: (c.midi!.lengthBeats * 60) / BAND_BPM })))
    return { ...p, clips: [], sessionClips, scenes }
  },
  steps: [
    look({
      title: 'A grid of loops',
      text: 'This is the Session. Each column is a track and each row is a scene: loops that go well together. There is no timeline here. You decide what plays, and when.',
    }, () => [find('[data-testid="session"]')], showMixer),
    launchStep('Kick', 'Intro', {
      title: 'Launch a loop',
      text: 'Press ▶ on the first Kick clip.',
      praise: 'It loops until you say otherwise.',
    }),
    launchStep('Bass', 'Groove', {
      title: 'Add another',
      text: 'Press ▶ on the Bass clip in the Groove row. It blinks, waits for the next bar, and comes in exactly on time.',
      praise: 'You cannot be late.',
    }),
    sceneStep('Full', {
      title: 'Launch a whole scene',
      text: 'Press ▶ next to Full, on the right, to launch the whole row. Clips in the same column replace each other.',
      praise: 'From two loops to a full band.',
    }),
    {
      title: 'Add your own clip',
      text: 'Double-click the marked empty slot to make a clip for the lead in the Break.',
      prepare: showMixer,
      target: () => [find('button[aria-label="New clip in Lead, Break"]')],
      isDone: (s) => !!slot(s, 'Lead', 'Break'),
      doIt: (s) => {
        const found = scene('Break')
        if (found) createSessionClip(s.tracks.Lead, found.id)
      },
      praise: 'Its notes open below.',
    },
    {
      title: 'Write something in it',
      text: 'Click in at least three notes. The lit rows are in key.',
      prepare: (s) => setUi({ view: 'session', selectedTrackId: s.tracks.Lead, selectedClipId: slot(s, 'Lead', 'Break')?.id ?? null, detail: 'clip' }),
      target: (s) => [find('[data-testid="piano-roll"]') ?? find(`[data-slot="${slot(s, 'Lead', 'Break')?.id}"]`)],
      isDone: (s) => (slot(s, 'Lead', 'Break')?.midi?.notes.length ?? 0) >= 3,
      doIt: (s) => {
        const c = slot(s, 'Lead', 'Break')
        if (c) project().setNotes(c.id, readPattern('E3:3 A3:3 C4:2 B3:4 .:4').notes)
      },
      praise: 'Ready for the Break.',
    },
    {
      title: 'Record your jam',
      text: 'Press ● at the top. From now on, everything you launch is written down in the arrangement.',
      prepare: () => setUi({ view: 'session', detail: null }),
      target: () => [recordButton()],
      isDone: () => ui().isRecording,
      doIt: () => void toggleRecord(),
      praise: 'Rolling. Play something.',
    },
    sceneStep('Break', {
      title: 'Go to the break',
      text: 'Launch the Break scene. Give it a few bars to breathe.',
      praise: 'There is your clip.',
    }),
    sceneStep('Full', {
      title: 'And drop',
      text: 'When it feels right, launch Full again.',
      praise: 'That was a drop, and you played it.',
    }),
    {
      title: 'Stop recording',
      text: 'After a few more bars, press ● again to finish the take.',
      target: () => [recordButton()],
      isDone: (s) => !ui().isRecording && project().clips.length > s.before.clips.length,
      doIt: () => {
        if (ui().isRecording) void toggleRecord()
        else toast('Press ● to record another take first')
      },
      praise: 'Your jam is now an arrangement.',
    },
    {
      title: 'See what you played',
      text: 'Open the Arrangement. Every launch is there as a clip, ready to edit like any other song.',
      target: () => [byText('[role="tab"]', 'arrangement')],
      isDone: () => ui().view === 'arrangement',
      doIt: () => setUi({ view: 'arrangement', loop: { enabled: false, start: 0, end: Math.max(0, ...project().clips.map(clipEnd)) } }),
      praise: 'A song, without drawing a timeline.',
    },
  ],
  cleanup: () => {
    if (ui().isRecording) void toggleRecord()
  },
  remember: ['Tab switches between Session and Arrangement.', '"Launch on" at the top sets how long clips wait.', 'If the arrangement seems silent, press Back to Arrangement.'],
}
