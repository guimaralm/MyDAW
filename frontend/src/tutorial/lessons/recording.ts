import { toggleRecord } from '../../actions'
import { synth } from '../../lib/exampleSongs'
import { makeMidiClip, makeTrack } from '../../lib/project'
import { readPattern } from '../../lib/pattern'
import { setUi } from '../../stores/uiStore'
import { byText, clipBox, clipOf, clipsOf, find, header, look, openClip, project, trackOf, ui } from '../kit'
import { BAND_BPM, band, loopProject } from '../music'
import type { Lesson, Stage } from '../types'

const recordButton = () => find('button[aria-label="Record"]')
const loose = (s: Stage) => clipsOf(s, 'Synth').flatMap((c) => c.midi?.notes ?? []).some((n) => Math.abs(n.start * 4 - Math.round(n.start * 4)) > 0.01)

export const recording: Lesson = {
  id: 'recording',
  title: 'Record yourself',
  summary: 'Play a part with your computer keyboard, then tidy up the timing.',
  minutes: 4,
  build: () => {
    const { Kick, Drums, Bass } = band()
    const p = loopProject({ Kick: { ...Kick, db: -7 }, Drums: { ...Drums, db: -8 }, Bass: { ...Bass, db: -3 } }, 8)
    return { ...p, tracks: [makeTrack('midi', 'Synth', { instrument: synth('Electric Keys', { d: 1 }), color: '#c084fc' }), ...p.tracks] }
  },
  steps: [
    {
      title: 'Turn your keyboard into a piano',
      text: 'Press Keys, at the top right. The letters A to L become white keys, and W E T Y U the black ones.',
      prepare: (s) => setUi({ view: 'arrangement', selectedTrackId: s.tracks.Synth }),
      target: () => [find('header button[title^="Play notes with the letter keys"]')],
      isDone: () => ui().typingKeyboard,
      doIt: () => setUi({ typingKeyboard: true }),
      praise: 'M does the same, until the letters are taken.',
    },
    look({
      title: 'Try it',
      text: 'Play A, D, G and H, then K. Z and X change the octave. These white keys are all in the key of this song, so you cannot go wrong. A MIDI keyboard works too: press MIDI in.',
    }, (s) => [header(s, 'Synth')], (s) => setUi({ selectedTrackId: s.tracks.Synth })),
    {
      title: 'Get a count-in',
      text: 'Turn on Click. It gives you one bar to get ready before recording starts.',
      target: () => [byText('header button', 'Click')],
      isDone: () => ui().metronome,
      doIt: () => setUi({ metronome: true }),
      praise: 'Four clicks, then go.',
    },
    {
      title: 'Arm the track',
      text: 'Press ● on the Synth track. Recording goes to the tracks that are armed.',
      prepare: () => setUi({ view: 'arrangement' }),
      target: (s) => [header(s, 'Synth')?.querySelector('[aria-label="Arm to record notes"]') ?? null],
      isDone: (s) => trackOf(s, 'Synth').armed,
      doIt: (s) => project().updateTrack(s.tracks.Synth, { armed: true }),
      praise: 'Red means ready.',
    },
    {
      title: 'Record',
      text: 'Press ● at the top, wait for the four clicks, and play a few notes over the beat. Mistakes are fine.',
      prepare: (s) => setUi({ selectedTrackId: s.tracks.Synth }),
      target: () => [recordButton()],
      isDone: () => ui().isRecording,
      doIt: () => void toggleRecord(),
      praise: 'Play!',
    },
    {
      title: 'Stop when you have something',
      text: 'Press ● again to finish. If you did not play any notes, press it twice and have another go.',
      target: () => [recordButton()],
      isDone: (s) => !ui().isRecording && clipsOf(s, 'Synth').some((c) => c.midi?.notes.length),
      doIt: (s) => {
        if (ui().isRecording) void toggleRecord()
        if (!clipOf(s, 'Synth')) {
          const { notes, lengthBeats } = readPattern('E3:3 G3:3 A3:2 C4:4 B3:4')
          project().addClips([makeMidiClip(s.tracks.Synth, 0, lengthBeats, BAND_BPM, { name: 'Take', midi: { notes: notes.map((n, i) => ({ ...n, start: Math.max(0, n.start + ((i % 3) - 1) * 0.06) })), lengthBeats, offsetBeats: 0 } })])
        }
      },
      praise: 'Your take is a clip like any other.',
    },
    {
      title: 'Tidy the timing',
      text: 'Press Quantize to pull every note to the nearest sixteenth.',
      prepare: (s) => {
        // Letters should be shortcuts again from here on.
        setUi({ typingKeyboard: false })
        openClip(s, 'Synth')
      },
      target: (s) => [byText('button', 'Quantize') ?? clipBox(clipOf(s, 'Synth'))],
      isDone: (s) => !loose(s),
      doIt: (s) => clipsOf(s, 'Synth').forEach((c) => project().setNotes(c.id, c.midi!.notes.map((n) => ({ ...n, start: Math.round(n.start * 4) / 4 })))),
      praise: 'Tight. Undo if you liked it loose.',
    },
    look({
      title: 'Voice and instruments',
      text: 'For a microphone, press + Audio, arm that track and record in the same way. Your browser will ask for permission. Wear headphones, or it will record the song too.',
    }, () => [byText('button', '+ Audio')]),
  ],
  cleanup: () => {
    if (ui().isRecording) void toggleRecord()
    setUi({ typingKeyboard: false, metronome: false })
  },
  remember: ['Arm, count in, play.', 'Record several takes and keep the best bits.', 'Quantize fixes timing, not wrong notes. Drag those.'],
}
