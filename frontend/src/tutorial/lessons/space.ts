import { header, listen, look, project, send, setUiArrangement, trackOf, turn } from '../kit'
import { band, loopProject } from '../music'
import type { Lesson } from '../types'

const RETURNS = ['A Reverb', 'B Echo']

export const space: Lesson = {
  id: 'space',
  title: 'Reverb and echo',
  summary: 'Give a dry mix depth: what goes at the front, what goes at the back, and how to keep it clear.',
  minutes: 5,
  build: () => loopProject(band()),
  steps: [
    listen({
      title: 'Hear it dry',
      text: 'Press Play. Everything is right at the front, as if it was glued to the speakers. Left and right come from panning; near and far come from reverb and echo.',
      praise: 'Leave it playing.',
    }),
    send('Keys', 'A Reverb', [0.2, 0.6], 0.35, {
      title: 'Send the keys to the back',
      text: 'The tracks share one reverb, on the return called A Reverb. Turn that knob on Keys to between 20% and 60%.',
      praise: 'The more you send, the further away it sits.',
    }),
    send('Lead', 'B Echo', [0.2, 0.6], 0.35, {
      title: 'Give the lead an echo',
      text: 'Turn B Echo on Lead to between 20% and 60%. The repeats follow the tempo and fill the gaps in the tune.',
      praise: 'Echo gives space without pushing it back.',
    }),
    send('Drums', 'A Reverb', [0.05, 0.22], 0.12, {
      title: 'A touch on the drums',
      text: 'Give Drums just 5% to 20% of A Reverb, enough to put them in the same room as the keys.',
      praise: 'Sharing one reverb makes a band out of separate parts.',
    }),
    look({
      title: 'Keep the lows dry',
      text: 'Leave Kick and Bass with no reverb at all. Low sounds in a reverb turn to fog, and these two need to stay close and solid.',
    }, (s) => [header(s, 'Kick'), header(s, 'Bass')], setUiArrangement),
    turn({ track: 'A Reverb', device: 'reverb', param: 'low', label: 'Low cut', range: [280, 700], goal: 400 }, {
      title: 'Clean up the reverb',
      text: 'This is the reverb itself, on its return track. Raise its Low cut to between 280 and 700 Hz so the tail stays clear.',
      praise: 'Less fog, same space.',
    }),
    turn({ track: 'A Reverb', device: 'reverb', param: 'decay', label: 'Decay', range: [0.8, 1.8], goal: 1.3 }, {
      title: 'Fit it to the tempo',
      text: 'Decay is how long it rings. Shorten it to between 0.8 and 1.8 s, so each tail is gone before the next chord.',
      praise: 'Fast songs want short rooms.',
    }),
    turn({ track: 'A Reverb', device: 'reverb', param: 'pre', label: 'Pre-delay', range: [0.025, 0.08], goal: 0.04 }, {
      title: 'Separate sound and room',
      text: 'Pre-delay waits before the reverb starts. Between 25 and 80 ms, you hear the note first and then the room.',
      praise: 'Big and clear at once.',
    }),
    {
      title: 'Compare with none',
      text: 'Press M on A Reverb and on B Echo to silence them, listen, and press both again. If you only miss them once they are gone, the amount is right.',
      prepare: setUiArrangement,
      target: (s) => {
        const quiet = RETURNS.every((n) => trackOf(s, n).muted)
        if (quiet) s.memo.off = true
        return RETURNS.filter((n) => trackOf(s, n).muted === !!s.memo.off).map((n) => header(s, n)?.querySelector('[aria-label="Mute"]') ?? null)
      },
      isDone: (s) => {
        if (RETURNS.every((n) => trackOf(s, n).muted)) s.memo.off = true
        return !!s.memo.off && RETURNS.every((n) => !trackOf(s, n).muted)
      },
      doIt: (s) => {
        s.memo.off = true
        RETURNS.forEach((n) => project().updateTrack(s.tracks[n], { muted: false }))
      },
      praise: 'Width, depth, and nothing lost.',
    },
  ],
  remember: ['Use sends, so every track shares the same room.', 'More reverb means further away.', 'Keep kick and bass dry.', 'If you notice the reverb, it is probably too much.'],
}
