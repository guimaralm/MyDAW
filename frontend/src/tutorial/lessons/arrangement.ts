import { clipEnd } from '../../lib/clipOps'
import { setUi } from '../../stores/uiStore'
import { MOD, cut, listen, look, project, showAll, showStart, timeBox, ui } from '../kit'
import { BAND_BAR, band, loopProject } from '../music'
import type { Lesson } from '../types'

const bars = (n: number) => n * BAND_BAR
const ALL = ['Kick', 'Drums', 'Bass', 'Keys', 'Lead']
const songEnd = () => Math.max(0, ...project().clips.map(clipEnd))
const HOW = 'Drag across the marked area to select it, then press Delete.'

export const arrangement: Lesson = {
  id: 'arrangement',
  title: 'From loop to song',
  summary: 'Give a loop that never changes an intro, a break and an ending.',
  minutes: 5,
  build: () => loopProject(band(), 16),
  steps: [
    listen({
      title: 'Everything, all the time',
      text: 'Press Play. The loop is good, but it runs for 16 bars and nothing happens. The quickest way to a song is to take things away.',
      praise: 'By bar 8 your ears have stopped listening.',
    }),
    cut(['Bass', 'Keys', 'Lead'], 0, bars(4), {
      title: 'Carve out an intro',
      text: `Leave only the drums for the first four bars. ${HOW}`,
      praise: 'Now the bass has an entrance to make.',
    }),
    cut(['Lead'], bars(4), bars(8), {
      title: 'Hold something back',
      text: `Keep the lead for later, so there is still something to look forward to. ${HOW}`,
      praise: 'New thing at bar 5, another at bar 9.',
    }),
    cut(['Kick', 'Drums', 'Bass'], bars(8), bars(12), {
      title: 'Make a break',
      text: `Take the drums and bass out of bars 9 to 12. ${HOW}`,
      praise: 'When the kick returns at bar 13, it will feel huge.',
    }),
    {
      title: 'Make it longer',
      text: `Drag over all five tracks in bars 13 to 16, then press ${MOD}D to repeat them.`,
      prepare: showStart,
      target: (s) => [timeBox(s, ALL, bars(12), bars(16))],
      isDone: () => songEnd() >= bars(19.9),
      doIt: (s) => project().duplicateRange(ALL.map((n) => s.tracks[n]), bars(12), bars(16)),
      praise: 'Four more bars. The same works for whole choruses.',
    },
    { ...cut(['Bass', 'Keys', 'Lead'], bars(16), bars(20), {
      title: 'Let it end',
      text: `Finish the way you began, with only the drums. ${HOW}`,
      praise: 'Intro, build, break, drop, outro.',
    }), prepare: showAll },
    look({
      title: 'Hear your song',
      text: 'The loop is off now. Click the ruler near the start and play it through. Notice how each section makes the next one matter.',
    }, undefined, () => {
      showAll()
      setUi({ selection: null, loop: { ...ui().loop, enabled: false } })
    }),
  ],
  remember: ['Change something every 4 or 8 bars.', 'A drop feels big because of what was missing before it.', 'Real songs use the same moves with longer sections.'],
}
