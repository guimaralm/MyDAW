import { synth } from '../../lib/exampleSongs'
import { setUi } from '../../stores/uiStore'
import { addEffect, compare, deviceOf, find, header, listen, look, project, showDevices, solo, turn, ui } from '../kit'
import { band, loopProject } from '../music'
import type { Lesson } from '../types'

const comp = { track: 'Bass', device: 'compressor' } as const

export const sidechain: Lesson = {
  id: 'sidechain',
  title: 'Sidechain: the pump',
  summary: 'Make the bass step aside for the kick, the heartbeat of house and techno.',
  minutes: 4,
  build: () => {
    const b = band()
    return loopProject({
      Kick: { ...b.Kick, db: -6 }, Drums: { ...b.Drums, db: -7 },
      Bass: { instrument: synth('Reese Bass', { cutoff: 620, sub: 0.8 }), pattern: 'A0:16 F0:16 C1:16 G0:16', color: '#ff7d42', db: -1 },
      Pad: { instrument: synth('Warm Pad'), pattern: 'A2+C3+E3:16 A2+C3+F3:16 G2+C3+E3:16 G2+B2+D3:16', color: '#7aa2f7', db: -7 },
    })
  },
  steps: [
    listen({
      title: 'Hear them collide',
      text: 'Press Play. The bass never stops, so every kick lands on top of it and drowns. Both want the same low space at the same time.',
      praise: 'Turning the kick up would only make it louder mud.',
    }),
    solo(['Kick', 'Bass'], {
      title: 'Listen to just the two',
      text: 'Press S on Kick and on Bass.',
      praise: 'Can you tell where each kick starts? Barely.',
    }),
    addEffect('Bass', 'compressor', 'Compressor', {
      title: 'Compress the bass',
      text: 'Double-click Compressor in the browser to add one to Bass. So far it reacts to the bass itself.',
      praise: 'Next, we make it listen to something else.',
    }),
    {
      title: 'Let the kick control it',
      text: 'Under Sidechain, pick Kick. Now the bass is turned down whenever the kick plays.',
      prepare: showDevices('Bass'),
      target: (s) => [ui().selectedTrackId === s.tracks.Bass ? find('[data-device="compressor"] select[aria-label="Duck when this track plays"]') : header(s, 'Bass')],
      isDone: (s) => deviceOf(s, 'Bass', 'compressor')?.sidechainTrackId === s.tracks.Kick,
      doIt: (s) => {
        const d = deviceOf(s, 'Bass', 'compressor')
        if (d) project().updateDevice(s.tracks.Bass, d.id, { sidechainTrackId: s.tracks.Kick })
      },
      praise: 'The bass ducks on every beat.',
    },
    turn({ ...comp, param: 'threshold', label: 'Threshold', range: [-30, -23], goal: -25 }, {
      title: 'Duck deeper',
      text: 'Lower Threshold to between −23 and −30 dB. GR should jump down with each kick.',
      praise: 'The kick has its hole.',
    }),
    turn({ ...comp, param: 'release', label: 'Release', range: [0.04, 0.09], goal: 0.06 }, {
      title: 'Time the return',
      text: 'Release is how fast the bass comes back. Shorten it to between 40 and 90 ms, so it is fully up again just before the next kick.',
      praise: 'That breathing is the groove.',
    }),
    compare('Bass', 'compressor', 'Compressor', {
      title: 'Compare',
      text: 'Click the round switch to turn the compressor off, listen to the kick, and turn it on again.',
      praise: 'Same kick, same level. It just has room.',
    }),
    solo([], {
      title: 'Hear it all together',
      text: 'Press S on both again to bring everything back.',
      praise: 'Now it moves.',
    }),
    look({
      title: 'Try it on the pad',
      text: 'Add a Compressor to Pad and pick Kick there too. A little on every long sound makes the whole track pulse. For a subtle version, raise Threshold until you only notice it when it is off.',
    }, (s) => [header(s, 'Pad')], (s) => setUi({ view: 'arrangement', selectedTrackId: s.tracks.Pad, detail: 'devices' })),
  ],
  remember: ['Kick and bass should take turns, not compete.', 'Set the release by ear, to the tempo.', 'Long pads and basses need it most; short notes hardly.'],
}
