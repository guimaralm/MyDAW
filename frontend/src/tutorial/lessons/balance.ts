import { byText, faders, listen, look, pan, solo } from '../kit'
import { band, loopProject } from '../music'
import type { Lesson } from '../types'

export const balance: Lesson = {
  id: 'balance',
  title: 'Balance and panning',
  summary: 'Fix a messy mix with nothing but faders and left-to-right placement.',
  minutes: 5,
  build: () => {
    const b = band()
    return loopProject({
      Kick: { ...b.Kick, db: -14 }, Drums: { ...b.Drums, db: 1 }, Bass: { ...b.Bass, db: -11 },
      Keys: { ...b.Keys, db: 4 }, Lead: { ...b.Lead, db: 3 },
    })
  },
  steps: [
    listen({
      title: 'Hear a bad balance',
      text: 'Press Play. Good parts, wrong levels: the keys and lead shout, and the kick and bass are hardly there. Faders fix most mixes before any effect does.',
      praise: 'Leave it playing while you work.',
    }),
    solo(['Kick', 'Bass'], {
      title: 'Start from the bottom',
      text: 'Press S on Kick and on Bass to hear only those two. In dance music they carry the song, so they come first.',
      praise: 'Everything else will be set against these.',
    }),
    faders([{ track: 'Kick', range: [-6, -2.5], goal: -4 }, { track: 'Bass', range: [-2.5, 2], goal: 0 }], {
      title: 'Set the kick and bass',
      text: 'Bring Kick up to around −4 dB and Bass to around 0. You should feel the kick hit first and the bass fill the space behind it.',
      praise: 'That is your foundation. Leave it alone now.',
    }),
    solo([], {
      title: 'Bring the rest back',
      text: 'Press S on both again to hear every track.',
      praise: 'The others are far too loud now. Good to know.',
    }),
    faders([{ track: 'Drums', range: [-8, -3], goal: -5 }, { track: 'Keys', range: [-7, -2], goal: -4 }, { track: 'Lead', range: [-8, -3], goal: -5 }], {
      title: 'Fit the others around them',
      text: 'Pull Drums, Keys and Lead down to around −5 dB. Try this for each: bring it down until you miss it, then up a touch.',
      praise: 'Same parts, a different song.',
    }),
    pan('Keys', [-0.6, -0.2], -0.35, {
      title: 'Move the keys left',
      text: 'This is the mixer, in the Session view. Drag the Pan knob on Keys down until it reads between −0.2 and −0.6.',
      praise: 'Now they are beside the lead instead of behind it.',
    }),
    pan('Lead', [0.15, 0.6], 0.3, {
      title: 'And the lead right',
      text: 'Turn the Pan knob on Lead up to between 0.2 and 0.6 to balance the keys. Kick and bass stay in the centre, where they are strongest.',
      praise: 'Close your eyes: everyone has their own place.',
    }),
    look({
      title: 'Test it quietly',
      text: 'Turn your speakers down until you can barely hear the song. If kick, lead and claps are all still there, the balance is right. Then look at Master: its meter should stay out of the red.',
    }, () => [byText('[data-testid="session"] button', 'Master')]),
  ],
  remember: ['Start from the kick and bass and build up.', 'If something is lost, turn others down before turning it up.', 'Low sounds stay in the centre; spread the rest.', 'Check at low volume.'],
}
