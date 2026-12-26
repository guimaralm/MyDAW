import { synth } from '../../lib/exampleSongs'
import { uid } from '../../lib/clipOps'
import { faderToNorm } from '../../lib/automationTargets'
import { setUi } from '../../stores/uiStore'
import type { AutomationPoint } from '../../types/project'
import { find, header, listen, look, project, showStart, trackOf, ui } from '../kit'
import { BAND_BAR, band, loopProject } from '../music'
import type { Box, Lesson, Stage } from '../types'

const BARS = 8
const cutoff = (s: Stage) => `dev:${trackOf(s, 'Synth').instrument?.id}:cutoff`
const points = (s: Stage, name: string, target: string): AutomationPoint[] =>
  project().automation.find((l) => l.trackId === s.tracks[name] && l.target === target)?.points ?? []
const show = (s: Stage, name: string, target: string) => {
  showStart()
  setUi({ automationOpen: { ...ui().automationOpen, [s.tracks[name]]: target } })
}
/** A spot on an automation lane: bars across, 0 to 1 up. */
function spot(target: string, bar: number, height: number): Box | null {
  const lane = find(`[data-automation="${target}"]`)?.getBoundingClientRect()
  const clip = project().clips[0]
  const drawn = clip && find(`[data-clip="${clip.id}"]`)?.getBoundingClientRect()
  if (!lane || !drawn) return null
  const x = lane.left + (drawn.width / clip.duration) * bar * BAND_BAR
  const y = lane.top + 6 + (1 - height) * (lane.height - 12)
  return { left: Math.max(lane.left, x - 9), right: x + 9, top: Math.max(lane.top, y - 8), bottom: Math.min(lane.bottom, y + 8) }
}

export const automation: Lesson = {
  id: 'automation',
  title: 'Movement with automation',
  summary: 'Have knobs and faders move by themselves: a filter that opens, drums that fade in.',
  minutes: 4,
  build: () => {
    const { Kick, Drums, Bass } = band()
    return loopProject({
      Synth: { instrument: synth('Rave Stab', { cutoff: 380, fenv: 14, vol: -9 }), pattern: '.:2 A2+C3+E3:2 .:4 A2+C3+E3:1 .:2 A2+C3+E3:3 .:2 .:2 F2+A2+C3:2 .:4 F2+A2+C3:1 .:2 G2+B2+D3:3 .:2', color: '#c084fc', db: -3 },
      Drums, Bass: { ...Bass, db: -2 }, Kick,
    }, BARS)
  },
  steps: [
    listen({
      title: 'Hear it stand still',
      text: 'Press Play. The synth sounds muffled, and it stays exactly the same for eight bars. We will make it open up.',
      praise: 'Leave it playing.',
    }),
    {
      title: "Open the synth's automation",
      text: 'Press A on the Synth track. A lane appears under it, where you draw how a control moves over time.',
      prepare: showStart,
      target: (s) => [header(s, 'Synth')?.querySelector('[aria-label="Show automation"]') ?? null],
      isDone: (s) => !!ui().automationOpen[s.tracks.Synth],
      doIt: (s) => show(s, 'Synth', 'volume'),
      praise: 'It starts on Volume.',
    },
    {
      title: 'Choose the filter',
      text: 'In the menu under the track, pick "Analog · Filter Cutoff". Any knob of any device on the track is in that list.',
      prepare: (s) => {
        if (!ui().automationOpen[s.tracks.Synth]) show(s, 'Synth', 'volume')
      },
      target: (s) => [header(s, 'Synth')?.querySelector('[aria-label="Automated parameter"]') ?? null],
      isDone: (s) => ui().automationOpen[s.tracks.Synth] === cutoff(s),
      doIt: (s) => show(s, 'Synth', cutoff(s)),
      praise: 'The dashed line is where the knob is now.',
    },
    {
      title: 'Draw the opening',
      text: 'Click the two marked spots: low at bar 1, high at bar 8. The line between them is the filter opening.',
      prepare: (s) => show(s, 'Synth', cutoff(s)),
      target: (s) => [spot(cutoff(s), 0.1, 0.4), spot(cutoff(s), 7.5, 0.88)],
      isDone: (s) => {
        const p = points(s, 'Synth', cutoff(s))
        return p.length >= 2 && p[p.length - 1].v > p[0].v * 3 && p[p.length - 1].t - p[0].t > 3 * BAND_BAR
      },
      doIt: (s) => project().setAutomation(s.tracks.Synth, cutoff(s), [{ id: uid(), t: 0, v: 300 }, { id: uid(), t: 7.5 * BAND_BAR, v: 9000 }]),
      praise: 'Eight bars of rising tension, from one line.',
    },
    {
      title: 'Fade the drums in',
      text: 'The Drums lane is open too, on Volume. Click the marked spots: silent at bar 1, up by bar 5. Drag a point to fix it, or double-click it to remove it.',
      prepare: (s) => show(s, 'Drums', 'volume'),
      target: (s) => [spot('volume', 0.1, 0.04), spot('volume', 4, faderToNorm(trackOf(s, 'Drums').volume))],
      isDone: (s) => {
        const p = points(s, 'Drums', 'volume')
        return p.length >= 2 && p[0].v < 0.12 && p[0].t < 1.5 * BAND_BAR && Math.max(...p.map((q) => q.v)) > 0.3
      },
      doIt: (s) => project().setAutomation(s.tracks.Drums, 'volume', [{ id: uid(), t: 0, v: 0.001 }, { id: uid(), t: 4 * BAND_BAR, v: trackOf(s, 'Drums').volume }]),
      praise: 'They creep in instead of just starting.',
    },
    look({
      title: 'Hear the whole build',
      text: 'Go back to the start with the Home key and listen to all eight bars. To automate a knob you can see, right-click it and choose Show automation.',
    }, () => [find('button[aria-label="Back to start"]')]),
  ],
  remember: ['A slow filter move is the classic way to build tension.', 'A red dot on a knob means it is automated.', 'Automate sends too: one word or snare thrown into the reverb.'],
}
