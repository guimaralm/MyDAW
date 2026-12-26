import { audioEngine } from '../../audio-engine/AudioEngine'
import { makeDevice } from '../../audio-engine/devices/presets'
import { synth } from '../../lib/exampleSongs'
import { emptyProject, makeAudioClip, makeTrack } from '../../lib/project'
import { setUi } from '../../stores/uiStore'
import { byText, bypass, find, listen, look, master, masteringPanel, showStart, ui } from '../kit'
import { BAND_BAR, band, loopProject, record } from '../music'
import type { Lesson } from '../types'

const bars = (n: number) => n * BAND_BAR
const LOUD = [4, 8] as const
const END = 12
const panel = (section: string) => find(`[data-section="${section}"]`)

export const mastering: Lesson = {
  id: 'mastering',
  title: 'Master a finished song',
  summary: 'Remaster a dull, quiet mix so it holds up next to a release, then export it.',
  minutes: 7,
  build: async () => {
    const b = band()
    const p = loopProject({ ...b, Pad: { instrument: synth('Warm Pad', { unison: 1 }), pattern: 'A2+C3+E3:16 A2+C3+F3:16 G2+C3+E3:16 G2+B2+D3:16', color: '', db: -9 } }, END)
    // Quiet beginning, loud middle, quiet end, all printed to one stereo file: boomy, dull and low.
    const gone: Record<string, [number, number][]> = { Kick: [[0, 2], [10, END]], Drums: [[0, 2], [11, END]], Bass: [[0, 2], [10, END]], Lead: [[0, 4]], Keys: [], Pad: [] }
    const clips = p.clips.flatMap((c) => {
      const name = p.tracks.find((t) => t.id === c.trackId)!.name
      const from = Math.max(0, ...gone[name].filter(([a]) => a === 0).map(([, z]) => z))
      const to = Math.min(END, ...gone[name].filter(([a]) => a > 0).map(([a]) => a))
      return [{ ...c, timelineStart: bars(from), duration: bars(to - from) }]
    })
    const mix = await record({
      ...p, clips, masterDevices: [makeDevice('eq', { lsF: 110, lsG: 5, hsF: 7000, hsG: -7 }), makeDevice('utility', { gain: -9.5 })],
    }, bars(END))
    const track = makeTrack('audio', 'Old mix', { color: '#7aa2f7' })
    const base = emptyProject()
    return { ...base, bpm: p.bpm, tracks: [track, ...base.tracks], clips: [makeAudioClip(track.id, mix.bufferId, 0, mix.duration, { name: 'Old mix' })] }
  },
  steps: [
    look({
      title: 'One finished song',
      text: 'This is a whole song in a single stereo file, like one you would download. The parts cannot be changed any more. Mastering is the last polish on the sum. Later, do the same with a song of yours: drop it on an empty project.',
    }, () => [find('[data-clip]')], showStart),
    {
      title: 'Work on the loudest part',
      text: 'The loop is set to the fullest section, because whatever works there will work everywhere. Press Play.',
      prepare: () => {
        showStart()
        audioEngine.seek(bars(LOUD[0]))
        setUi({ loop: { enabled: true, start: bars(LOUD[0]), end: bars(LOUD[1]) } })
      },
      target: () => [find('button[aria-label="Play"]')],
      isDone: () => ui().isPlaying,
      doIt: listen({ title: '', text: '' }).doIt,
      praise: 'Boomy, dull and quiet. Leave it looping.',
    },
    {
      title: 'Open the mastering panel',
      text: 'Press Mastering, at the top right. Everything there works on the whole song at once.',
      target: () => [byText('header button', 'Mastering')],
      isDone: () => ui().masteringOpen,
      doIt: () => setUi({ masteringOpen: true }),
      praise: 'Sound flows through it from top to bottom.',
    },
    { ...look({
      title: 'Read the loudness',
      text: 'LUFS measures how loud it feels. Mom is right now, Short the last three seconds, Integrated everything since you pressed Play. Streaming services play songs at around −14. This one is far below.',
    }, () => [panel('Loudness')], () => setUi({ masteringOpen: true })), avoid: masteringPanel },
    master('eqLowDb', 'EQ', 'Low', [-6, -2], -4, {
      title: 'Tame the boom',
      text: 'Pull Low down to between −2 and −6 dB. A master EQ touches every part at once, so work in small moves.',
      praise: 'The kick is tighter, and there is room to go louder.',
    }),
    master('eqHighDb', 'EQ', 'High', [3, 8], 5.5, {
      title: 'Lift the blanket',
      text: 'Raise High to between 3 and 8 dB. On a good mix 1 or 2 is enough; this one is very dull.',
      praise: 'Hats and air are back.',
    }),
    master('compressorRatio', 'Compressor', 'Ratio', [1.5, 2.5], 2, {
      title: 'Glue it gently',
      text: 'Lower Ratio to around 2:1. On a master, the compressor should hold the song together without anyone noticing.',
      praise: 'Gentle is the whole idea.',
    }),
    master('compressorThreshold', 'Compressor', 'Threshold', [-38, -27], -32, {
      title: 'Let it work a little',
      text: 'Lower Threshold to between −27 and −38 until Reduction moves by 1 to 3 dB. If it hardly comes back to zero, that is too much.',
      praise: 'Breathing with the music.',
    }),
    { ...look({
      title: 'The safety net',
      text: 'The limiter comes last. Nothing gets past its Ceiling, so you can turn the song up without distortion. −1 dB leaves room for MP3 and streaming; keep it there.',
    }, () => [panel('Limiter')]), avoid: masteringPanel },
    master('masterGainDb', 'Master', 'Gain', [8, 12], 9.5, {
      title: 'Bring it up to level',
      text: 'Raise Gain and watch Short climb to about −14 LUFS. The limiter may flash on the kicks. If its Reduction stays past 3 dB, you are crushing it.',
      praise: 'As loud as everything else out there.',
    }),
    bypass({
      title: 'Compare with the original',
      text: 'Press Bypass to hear the old mix, then again to come back. The new one is louder, so ask something else: is it clearer, and is the punch still there?',
      praise: 'Same song, finished.',
    }),
    look({
      title: 'Check the whole song',
      text: 'The loop is off. Click the ruler near the start and listen to the end. The quiet parts should still feel quiet. That contrast is worth more than loudness.',
    }, undefined, () => setUi({ loop: { ...ui().loop, enabled: false } })),
    look({
      title: 'Export it',
      text: 'Use Export at the top: WAV to upload or archive, MP3 to send to friends. Then listen on your phone, in the car and on headphones. If it holds up on all three, it is done.',
    }, () => [find('header select[aria-label="Export"]')]),
  ],
  remember: ['Fix the mix first; mastering only polishes.', 'Moves of 1 to 3 dB are normal.', 'Aim for about −14 LUFS with a −1 dB ceiling.', 'Compare with a song you love, at the same loudness.'],
}
