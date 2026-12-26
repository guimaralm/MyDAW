import { makeDevice } from '../../audio-engine/devices/presets'
import { addEffect, compare, find, listen, look, solo, turn } from '../kit'
import { synth } from '../../lib/exampleSongs'
import { band, loopProject, recordPart } from '../music'
import type { Lesson, Target } from '../types'

const keys = { track: 'Keys', device: 'eq' } as const
/** The numbered dots on the curve do the same as the knobs. */
const dot = (n: number) => (): Target[] => [find(`[data-device="eq"] svg g:nth-of-type(${n}) circle`)]

export const eq: Lesson = {
  id: 'eq',
  title: 'EQ: clean and shape',
  summary: 'Find what makes a mix muddy, boxy or harsh, and take it out.',
  minutes: 7,
  build: async () => {
    const b = band()
    const p = loopProject({ Keys: { ...b.Keys, instrument: synth('Electric Keys', { osc1: 2, mix2: 0.15, cutoff: 7000, d: 0.8, vol: -14 }), db: -4 }, Lead: { ...b.Lead, db: -5 }, Bass: b.Bass, Drums: b.Drums, Kick: b.Kick })
    // The flaws are recorded in: a rumble, a boxy ring at 400 Hz, and a harsh edge at 3 kHz on the lead.
    const boxy = await recordPart(p, 'Keys', [makeDevice('eq', { lsF: 130, lsG: 15, p1F: 400, p1G: 12, p1Q: 2.5, hsF: 2200, hsG: -10 }), makeDevice('utility', { gain: -3 })])
    return recordPart(boxy, 'Lead', [makeDevice('eq', { p2F: 3000, p2G: 14, p2Q: 2 }), makeDevice('utility', { gain: -3 })])
  },
  steps: [
    listen({
      title: 'Hear the mud',
      text: 'Press Play. The keys cloud the bass and sound as if they were inside a box, and the lead stings. An EQ turns single regions of a sound up or down.',
      praise: 'Leave it looping.',
    }),
    solo(['Keys'], {
      title: 'Listen to the keys alone',
      text: 'Press S on Keys. Alone, the boxy ring and the low rumble are easy to hear.',
      praise: 'Remember this sound for later.',
    }),
    addEffect('Keys', 'eq', 'EQ Six', {
      title: 'Add an EQ',
      text: 'Double-click EQ Six in the browser. Its curve runs from low sounds on the left to high ones on the right.',
      praise: 'Drag the numbered dots, or use the knobs. They do the same.',
    }),
    turn({ ...keys, param: 'hp', label: 'Low cut', range: [110, 280], goal: 180 }, {
      title: 'Cut the rumble',
      text: 'Move dot 1, or Low cut, up to between 110 and 280 Hz. Keys have nothing useful down there; it only fights the bass.',
      praise: 'Do this on nearly everything except kick and bass.',
    }, dot(1)),
    turn({ ...keys, param: 'p1G', label: 'Mid 1', range: [7, 18], goal: 11 }, {
      title: 'Hunt for the boxy part',
      text: 'Turn Mid 1 up past 7 dB, which is far too much on purpose. A boost makes a bad region easy to find.',
      praise: 'Ugly, and very useful.',
    }, dot(3)),
    turn({ ...keys, param: 'p1F', label: 'Mid 1 F', range: [330, 480], goal: 400 }, {
      title: 'Sweep to find it',
      text: 'Now drag Mid 1 F slowly down from 500 Hz. Somewhere between 330 and 480 Hz it honks the most. Stop there.',
      praise: 'Found it.',
    }),
    turn({ ...keys, param: 'p1G', label: 'Mid 1', range: [-14, -5], goal: -9 }, {
      title: 'Then cut it',
      text: 'At that same spot, pull Mid 1 down to between −5 and −14 dB. Boost, sweep, cut: this works on any sound.',
      praise: 'The box is gone.',
    }),
    turn({ ...keys, param: 'p2G', label: 'Mid 2', range: [3, 10], goal: 7 }, {
      title: 'Bring out the detail',
      text: 'The keys are dull too. Turn Mid 2 up to between 3 and 10 dB. Around 2.5 kHz is where ears pick out detail.',
      praise: 'Clear, but still soft.',
    }, dot(4)),
    compare('Keys', 'eq', 'EQ Six', {
      title: 'Compare before and after',
      text: "Click the round switch in the EQ's corner to turn it off, listen, and click it again. If you prefer it off, you have done too much.",
      praise: 'Always check. Ears get used to anything.',
    }),
    solo([], {
      title: 'Back to the mix',
      text: 'Press S on Keys again. What counts is how it sounds with everything else.',
      praise: 'You can hear the bass notes now.',
    }),
    addEffect('Lead', 'eq', 'EQ Six', {
      title: 'Now the lead',
      text: 'It stings around 3 kHz, where ears are most sensitive. Double-click EQ Six again to add one to this track.',
      praise: 'Same tool, different problem.',
    }),
    turn({ track: 'Lead', device: 'eq', param: 'p2G', label: 'Mid 2', range: [-15, -5], goal: -10 }, {
      title: 'Take out the sting',
      text: 'The same Mid 2 does the opposite job here. Pull it down to between −5 and −15 dB.',
      praise: 'You can turn it up now without wincing.',
    }, dot(4)),
    look({
      title: 'A map to keep',
      text: 'Below 100 Hz is weight. 200 to 500 is mud and boxes. 1 to 4 kHz is clarity, then harshness. Above 8 kHz is air. When two parts fight, cut one where the other lives.',
    }),
  ],
  remember: ['Cut before you boost.', 'Low cut everything that is not kick or bass.', 'Boost, sweep, cut finds any bad spot.', 'Judge with the whole mix playing, not in solo.'],
}
