import { enableWarp } from '../../actions'
import { clipEnd } from '../../lib/clipOps'
import { drums } from '../../lib/exampleSongs'
import { makeAudioClip, makeTrack } from '../../lib/project'
import { setUi } from '../../stores/uiStore'
import type { Clip } from '../../types/project'
import { byText, clipBox, clipsOf, cut, find, header, listen, look, project, showStart, trackOf } from '../kit'
import { BAND_BAR, BAND_BPM, band, loopProject, record } from '../music'
import type { Lesson, Stage } from '../types'

const bars = (n: number) => n * BAND_BAR
const BEAT = BAND_BAR / 4
const LOOP_BPM = 100
const first = (s: Stage) => clipsOf(s, 'Take')[0] as Clip | undefined
const last = (s: Stage) => clipsOf(s, 'Take').at(-1)
const edit = (s: Stage, clip?: Clip) => {
  showStart()
  setUi({ selectedTrackId: s.tracks.Take, selectedClipId: clip?.id ?? null, detail: 'clip' })
}

export const audioEditing: Lesson = {
  id: 'audio-editing',
  title: 'Edit audio',
  summary: 'Clean up a recording and fit a loop from another tempo into your song.',
  minutes: 5,
  build: async () => {
    const { Kick, Drums, Keys } = band()
    // A take with everything that goes wrong: counting before it starts, a knock in the middle, an ending cut dead.
    const messy = loopProject({ Keys }, 8)
    const keys = messy.clips[0]
    const noises = loopProject({
      Count: { instrument: drums(1), pattern: { rim: 'X...X...X...X...' }, color: '', db: 0 },
      Knock: { instrument: drums(3), pattern: { tomLow: '........X.X.....', snare: '.........X......' }, color: '', db: 1 },
    }, 1)
    const [count, knock] = noises.clips
    const loud = noises.tracks.filter((t) => t.kind !== 'return')
    const take = await record({
      ...messy,
      swing: 50,
      tracks: [...messy.tracks, ...loud],
      clips: [
        { ...keys, timelineStart: bars(1), duration: bars(7) },
        count, { ...knock, timelineStart: bars(4) },
      ],
    }, bars(8) - BEAT)
    const other = loopProject({ Loop: { instrument: drums(1), pattern: { shaker: 'XoxoXoxoXoxoXoxo', bell: 'x..x..x...x.x...', tomHigh: '......x..x....xx' }, color: '#7ee0a1', db: 0 } }, 2, LOOP_BPM)
    const loop = await record({ ...other, swing: 50 }, (2 * 240) / LOOP_BPM)

    const p = loopProject({ Kick: { ...Kick, db: -8 }, Drums: { ...Drums, db: -9 } }, 8)
    const takeTrack = makeTrack('audio', 'Take', { color: '#a9dbe2', volume: 1.2 })
    const loopTrack = makeTrack('audio', 'Loop', { color: '#7ee0a1', muted: true })
    return {
      ...p,
      tracks: [takeTrack, loopTrack, ...p.tracks],
      clips: [
        makeAudioClip(takeTrack.id, take.bufferId, 0, take.duration, { name: 'Take' }),
        makeAudioClip(loopTrack.id, loop.bufferId, 0, loop.duration, { name: `Loop ${LOOP_BPM} BPM` }),
        ...p.clips,
      ],
    }
  },
  steps: [
    listen({
      title: 'Listen to the take',
      text: 'Press Play. A good performance on a messy recording: someone counts in, something gets knocked over in bar 5, and the end is cut off dead.',
      praise: 'All of it can be fixed.',
    }),
    {
      title: 'Trim the start',
      text: 'Drag the left edge of the Take clip to bar 2, where the playing begins. Nothing is lost: drag it back and the count returns.',
      prepare: showStart,
      target: (s) => [clipBox(first(s))?.lastElementChild?.previousElementSibling ?? null],
      isDone: (s) => (first(s)?.timelineStart ?? 0) >= bars(1) - 0.08 && (first(s)?.timelineStart ?? 0) < bars(2),
      doIt: (s) => {
        const c = first(s)
        if (c) project().trimClipLeft(c.id, bars(1))
      },
      praise: 'Clean entrance.',
    },
    cut(['Take'], bars(4) + 2 * BEAT, bars(5), {
      title: 'Cut out the knock',
      text: 'Drag over the marked half bar on the Take to select it, then press Delete. Everything else stays where it was.',
      praise: 'Gone. The clip is now two.',
    }),
    {
      title: 'Smooth the join',
      text: 'Audio that starts suddenly can click. Turn Fade in, on the second piece, to between 0.05 and 1 second.',
      prepare: (s) => edit(s, clipsOf(s, 'Take')[1]),
      target: () => [find('[aria-label="Fade in"]')],
      isDone: (s) => clipsOf(s, 'Take').slice(1).some((c) => c.fadeIn >= 0.05 && c.fadeIn <= 1.2),
      doIt: (s) => {
        const c = clipsOf(s, 'Take')[1]
        if (c) project().updateClip(c.id, { fadeIn: 0.2 })
      },
      praise: 'You can also drag the white dots on a clip.',
    },
    {
      title: 'Fade the ending',
      text: 'Now turn Fade out to a second or more, so the take dies away instead of stopping.',
      prepare: (s) => edit(s, last(s)),
      target: () => [find('[aria-label="Fade out"]')],
      isDone: (s) => (last(s)?.fadeOut ?? 0) >= 1,
      doIt: (s) => {
        const c = last(s)
        if (c) project().updateClip(c.id, { fadeOut: 2 })
      },
      praise: 'Sounds intended now.',
    },
    {
      title: 'Bring in a loop',
      text: `The Loop track has percussion recorded at ${LOOP_BPM} BPM, and this song runs at ${BAND_BPM}. Press M to unmute it and hear it fall apart against the kick.`,
      prepare: showStart,
      target: (s) => [header(s, 'Loop')?.querySelector('[aria-label="Mute"]') ?? null],
      isDone: (s) => !trackOf(s, 'Loop').muted,
      doIt: (s) => project().updateTrack(s.tracks.Loop, { muted: false }),
      praise: 'Two drummers who cannot hear each other.',
    },
    {
      title: 'Warp it',
      text: 'With the loop selected, press Warp. It is stretched to the tempo of your song without changing its pitch.',
      prepare: (s) => setUi({ view: 'arrangement', selectedTrackId: s.tracks.Loop, selectedClipId: clipsOf(s, 'Loop')[0]?.id ?? null, detail: 'clip' }),
      target: (s) => [byText('button', 'Warp') ?? clipBox(clipsOf(s, 'Loop')[0])],
      isDone: (s) => clipsOf(s, 'Loop').some((c) => c.warpBpm),
      doIt: (s) => {
        const c = clipsOf(s, 'Loop')[0]
        if (c) void enableWarp(c.id)
      },
      praise: 'Locked to the beat.',
    },
    {
      title: 'Repeat it',
      text: 'With the loop still selected, press ⌘D or Ctrl+D until it runs for the whole eight bars.',
      prepare: (s) => setUi({ view: 'arrangement', selection: null, selectedClipId: clipsOf(s, 'Loop').at(-1)?.id ?? null }),
      target: (s) => [clipBox(clipsOf(s, 'Loop').at(-1))],
      isDone: (s) => Math.max(0, ...clipsOf(s, 'Loop').map(clipEnd)) >= bars(7.9),
      doIt: (s) => {
        while (Math.max(0, ...clipsOf(s, 'Loop').map(clipEnd)) < bars(7.9)) if (!project().duplicateClip(clipsOf(s, 'Loop').at(-1)!.id)) break
      },
      praise: 'It belongs to the song now.',
    },
    look({
      title: 'Now with your own',
      text: 'Import… brings in any audio, MIDI or a zip of loops, or just drop files on a track. Right-click a clip for more: split it, move it to the playhead, turn it into an instrument.',
    }, () => [byText('button', 'Import…')]),
  ],
  remember: ['Editing never touches the original recording.', 'Put a tiny fade wherever you cut.', `Hold ⌘ or Ctrl while dragging to ignore the grid.`],
}
