import { synth } from '../../lib/exampleSongs'
import { addEffect, find, listen, look, showDevices, turn } from '../kit'
import { band, loopProject } from '../music'
import type { Lesson } from '../types'

const knob = { track: 'Synth', device: 'synth' } as const

export const soundDesign: Lesson = {
  id: 'sound-design',
  title: 'Design a sound',
  summary: 'What the knobs of a synth do, turning a plain buzz into a sound of your own.',
  minutes: 6,
  build: () => {
    const { Kick, Drums } = band()
    return loopProject({
      Synth: { instrument: synth('Init Saw', { cutoff: 18000, res: 0, mix2: 0, fd: 0.9, d: 0.9, s: 0.9, vol: -12 }), pattern: 'A1:2 A2:2 A1:2 C2:2 A1:2 G2:2 E2:2 D2:2 F1:2 F2:2 F1:2 A1:2 G1:2 G2:2 E2:2 D2:2', color: '#c084fc', db: -2 },
      Kick: { ...Kick, db: -8 }, Drums: { ...Drums, db: -11 },
    }, 4)
  },
  steps: [
    listen({
      title: 'Start with a buzz',
      text: 'Press Play. This is a bare saw wave, the raw material of most electronic sounds. It has every harmonic, so there is plenty to take away.',
      praise: 'Bright and plain. Leave it looping.',
    }),
    turn({ ...knob, param: 'cutoff', label: 'Cutoff', group: 'Filter', range: [200, 700], goal: 380 }, {
      title: 'Close the filter',
      text: 'The filter removes everything above its Cutoff. Drag that knob down until it reads between 200 and 700 Hz.',
      praise: 'From buzz to rumble. This is the knob you will use most.',
    }),
    turn({ ...knob, param: 'res', label: 'Reso', group: 'Filter', range: [7, 15], goal: 10 }, {
      title: 'Add resonance',
      text: 'Reso makes the filter ring right at its cutoff. Turn it up to between 7 and 15, and hear the sound grow a voice.',
      praise: 'More than this and it starts to whistle.',
    }),
    turn({ ...knob, param: 'fenv', label: 'Env amt', group: 'Filter', range: [22, 50], goal: 34 }, {
      title: 'Open it on every note',
      text: 'An envelope moves a knob for you each time a note starts. Turn Env amt to between 22 and 50, so every note opens the filter and lets it close.',
      praise: 'Hear the "wow" at the front of each note?',
    }),
    turn({ ...knob, param: 'fd', label: 'Decay', group: 'Filter', range: [0.08, 0.3], goal: 0.16 }, {
      title: 'Make it snappy',
      text: "The filter's Decay is how long it takes to close again. Bring it down to between 80 and 300 ms.",
      praise: 'Short is percussive, long is a sweep.',
    }),
    turn([
      { ...knob, param: 's', label: 'Sustain', group: 'Amp', range: [0, 0.25], goal: 0.1 },
      { ...knob, param: 'd', label: 'Decay', group: 'Amp', range: [0.1, 0.4], goal: 0.22 },
    ], {
      title: 'Shape the volume',
      text: 'The Amp envelope does the same for loudness. Lower its Sustain below 25%, and its Decay to between 100 and 400 ms, and the notes become plucks.',
      praise: 'Slow Attack and long Release would make it a pad instead.',
    }),
    turn({ ...knob, param: 'unison', label: 'Unison', group: 'Oscillators', range: [3, 7], goal: 5 }, {
      title: 'Make it wide',
      text: 'Unison plays several copies slightly out of tune. Turn it to 3 or more.',
      praise: 'One voice became a crowd. Detune sets how far apart they are.',
    }),
    turn({ ...knob, param: 'sub', label: 'Sub', group: 'Oscillators', range: [0.3, 0.8], goal: 0.5 }, {
      title: 'Give it weight',
      text: 'Sub adds a plain sine an octave below. Bring it to between 30% and 80%. Use headphones or good speakers: a phone will not play it.',
      praise: 'Now it has a floor.',
    }),
    turn({ ...knob, param: 'lfoCut', label: 'Filter', group: 'LFO', range: [8, 30], goal: 14 }, {
      title: 'Keep it moving',
      text: 'An LFO moves a knob up and down for ever. Turn its Filter amount to between 8 and 30, then play with Rate.',
      praise: 'Slow rates breathe, fast ones wobble.',
    }),
    addEffect('Synth', 'delay', 'Echo', {
      title: 'Finish it with an effect',
      text: 'Double-click Echo in the browser, or pick it under Add effect. Repeats fill the gaps between the notes.',
      praise: "That's a finished sound, made from a buzz.",
    }),
    look({
      title: 'Read the presets',
      text: 'Every preset is just these same knobs in other places. Load one from the Presets menu, see where the knobs went, and change one of them.',
    }, () => [find('[data-device="synth"] select[aria-label="Load a preset"]')], showDevices('Synth')),
  ],
  remember: ['Start bright and take away with the filter.', 'Envelopes shape each note; an LFO moves all the time.', 'Double-click any knob to put it back.'],
}
