import { drums, synth } from '../../lib/exampleSongs'
import { addEffect, compare, listen, look, solo, turn } from '../kit'
import { band, loopProject } from '../music'
import type { Lesson } from '../types'

const comp = { track: 'Lead', device: 'compressor' } as const

export const compression: Lesson = {
  id: 'compression',
  title: 'Compression',
  summary: 'Even out a part that jumps around, and learn to hear what a compressor does.',
  minutes: 6,
  build: () => {
    const b = band()
    const p = loopProject({
      Lead: { instrument: synth('Electric Keys', { osc1: 2, cutoff: 2600, fenv: 0, d: 0.7, s: 0.35, r: 0.2, vol: -7 }), pattern: b.Lead.pattern, color: '#e8b34b', db: -3 },
      Drums: { ...b.Drums, instrument: drums(2), db: -7 }, Bass: { ...b.Bass, db: -3 }, Kick: { ...b.Kick, db: -6 },
    })
    // A player with no control: some notes barely there, others hit with a fist.
    const force = [1, 0.42, 0.5, 1, 0.4, 0.48, 0.98, 0.42, 1, 0.4, 0.5, 1, 0.44]
    return {
      ...p,
      clips: p.clips.map((c, i) => (i ? c : { ...c, midi: { ...c.midi!, notes: c.midi!.notes.map((n, j) => ({ ...n, velocity: force[j % force.length] })) } })),
    }
  },
  steps: [
    listen({
      title: 'Hear it jump around',
      text: 'Press Play and follow the lead. Some notes stab and others vanish under the drums. No single fader position suits them all.',
      praise: 'That is what compressors are for.',
    }),
    solo(['Lead'], {
      title: 'Listen to it alone',
      text: 'Press S on Lead, to learn what a compressor sounds like without distractions.',
      praise: 'Loud, quiet, quiet, loud…',
    }),
    addEffect('Lead', 'compressor', 'Compressor', {
      title: 'Add a compressor',
      text: 'Double-click Compressor in the browser. It turns the sound down whenever it gets too loud, faster than you could with the fader.',
      praise: 'The strip marked GR shows how much it is turning down.',
    }),
    turn({ ...comp, param: 'threshold', label: 'Threshold', range: [-44, -30], goal: -38 }, {
      title: 'Choose what is too loud',
      text: 'Threshold is the line. Lower it to between −30 and −44 dB and watch GR start to move on the loud notes.',
      praise: 'Loud notes cross the line; quiet ones slip under.',
    }),
    turn({ ...comp, param: 'ratio', label: 'Ratio', range: [12, 20], goal: 18 }, {
      title: 'Overdo it',
      text: 'Ratio is how hard it pushes back. Turn it past 12:1 so you can hear exactly what it does: flat, small and lifeless.',
      praise: 'Remember that sound. It is what too much is like.',
    }),
    turn({ ...comp, param: 'ratio', label: 'Ratio', range: [2.5, 5], goal: 4 }, {
      title: 'Now come back',
      text: 'Bring Ratio down to between 2.5 and 5. At 4:1, a note 4 dB over the line comes out only 1 dB over.',
      praise: 'Controlled, and still alive.',
    }),
    turn({ ...comp, param: 'attack', label: 'Attack', range: [0.012, 0.05], goal: 0.02 }, {
      title: 'Let the front through',
      text: 'Attack is how long it waits before reacting. Raise it to between 12 and 50 ms and the start of each note keeps its snap.',
      praise: 'Fast attack softens, slow attack punches.',
    }),
    turn({ ...comp, param: 'makeup', label: 'Makeup', range: [4, 12], goal: 8 }, {
      title: 'Bring the level back',
      text: 'It has only turned things down so far. Raise Makeup to between 4 and 12 dB, and the quiet notes come up with the rest.',
      praise: 'There they are.',
    }),
    solo([], {
      title: 'Put it in the mix',
      text: 'Press S on Lead again and follow the tune through the drums.',
      praise: 'Every note is there now.',
    }),
    compare('Lead', 'compressor', 'Compressor', {
      title: 'Compare honestly',
      text: 'Switch the compressor off and on with its round switch. Louder always seems better, so set Makeup until both are about equally loud, then decide.',
      praise: 'You are training your ear, not only this track.',
    }),
    look({
      title: 'Good places to start',
      text: 'Voice: 3:1, medium attack, 3 to 6 dB of GR. Drums: slow attack for punch. A whole group: 2:1 with 1 to 2 dB of GR, to glue it. Synths are often even already and need none.',
    }),
  ],
  remember: ['Threshold says when, ratio says how much.', 'Watch GR: 3 to 6 dB is plenty for most things.', 'Match the loudness before you judge.', 'If nothing jumps around, leave it alone.'],
}
