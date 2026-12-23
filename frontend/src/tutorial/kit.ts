import { createMidiClip, play } from '../actions'
import { paramValue } from '../audio-engine/devices/params'
import { makeDevice } from '../audio-engine/devices/presets'
import { clipEnd, uid } from '../lib/clipOps'
import { dbToLin, linToDb } from '../lib/music'
import { useMasteringStore } from '../stores/masteringStore'
import { useProjectStore } from '../stores/projectStore'
import { setUi, useUiStore } from '../stores/uiStore'
import type { Clip, Device, EffectType, InstrumentType, Track } from '../types/project'
import type { Box, Stage, Step, Target } from './types'

export const project = () => useProjectStore.getState()
export const ui = () => useUiStore.getState()

/** ⌘ on a Mac, Ctrl elsewhere. */
export const MOD = /Mac|iP/.test(navigator.platform ?? '') ? '⌘' : 'Ctrl+'

export const trackById = (id: string): Track | undefined => project().tracks.find((t) => t.id === id)
export const trackOf = (s: Stage, name: string): Track => trackById(s.tracks[name])!
export const clipsOf = (s: Stage, name: string): Clip[] => project().clips.filter((c) => c.trackId === s.tracks[name]).sort((a, b) => a.timelineStart - b.timelineStart)
export const clipOf = (s: Stage, name: string): Clip | undefined => clipsOf(s, name)[0]
export const deviceOf = (s: Stage, name: string, type: EffectType | InstrumentType): Device | undefined => {
  const t = trackOf(s, name)
  return t.instrument?.type === type ? t.instrument : t.devices.find((d) => d.type === type)
}

export const find = (selector: string): Element | null => document.querySelector(selector)
export const byText = (selector: string, text: string): Element | null => [...document.querySelectorAll(selector)].find((e) => e.textContent?.trim() === text) ?? null
export const header = (s: Stage, name: string) => find(`[data-track-header="${s.tracks[name]}"]`)
export const clipBox = (clip?: Clip) => (clip ? find(`[data-clip="${clip.id}"]`) : null)
export const browserItem = (name: string) => byText('aside button[draggable]', name)

/** The start of a track's row: a clip made there sits inside the bar that loops. */
export function startOfRow(s: Stage, name: string): Box | null {
  const r = find(`[data-lane="${s.tracks[name]}"]`)?.getBoundingClientRect()
  return r ? { left: r.left, top: r.top, right: r.left + 90, bottom: r.bottom } : null
}
export function showStart(): void {
  setUi({ view: 'arrangement' })
  find('[data-testid="arrangement"]')?.scrollTo({ left: 0 })
}

export function openClip(s: Stage, name: string): void {
  const id = s.tracks[name]
  if (!clipOf(s, name)) createMidiClip(id, 0)
  const clip = clipOf(s, name)!
  // Made further along, it would be outside the loop and never be heard.
  if (clip.timelineStart > 0) project().moveClip(clip.id, 0)
  setUi({ view: 'arrangement', selectedClipId: clip.id, selectedTrackId: id, detail: 'clip' })
}
export const showDevices = (name: string) => (s: Stage): void => setUi({ view: 'arrangement', selectedTrackId: s.tracks[name], detail: 'devices' })
export const showMixer = (): void => setUi({ view: 'session' })

type Words = Pick<Step, 'title' | 'text'> & { praise?: string }

export const listen = (words: Words): Step => ({
  ...words,
  target: () => [find('button[aria-label="Play"]')],
  isDone: () => ui().isPlaying,
  doIt: play,
})

/** Nothing to do but read, listen or look around. */
export const look = (words: Words, target?: Step['target'], prepare?: Step['prepare']): Step => ({ ...words, target, prepare })

/** Solo exactly these tracks; none of them to hear everything again. */
export const solo = (names: string[], words: Words): Step => ({
  ...words,
  prepare: () => setUi({ view: 'arrangement' }),
  target: (s) => Object.keys(s.tracks).filter((n) => trackOf(s, n).soloed !== names.includes(n)).map((n) => header(s, n)?.querySelector('[aria-label="Solo"]') ?? null),
  isDone: (s) => Object.keys(s.tracks).every((n) => trackOf(s, n).soloed === names.includes(n)),
  doIt: (s) => Object.keys(s.tracks).forEach((n) => project().updateTrack(s.tracks[n], { soloed: names.includes(n) })),
})

type Range = readonly [lowest: number, highest: number]
const within = (v: number, [lo, hi]: Range) => v >= lo && v <= hi

interface Level { track: string; range: Range; goal: number }
/** Bring faders into a range, in dB. */
export const faders = (levels: Level[], words: Words): Step => {
  const off = (s: Stage) => levels.filter((l) => !within(linToDb(trackOf(s, l.track).volume), l.range))
  return {
    ...words,
    prepare: () => setUi({ view: 'arrangement' }),
    target: (s) => off(s).map((l) => header(s, l.track)?.querySelector('input[type="range"]') ?? null),
    isDone: (s) => !off(s).length,
    doIt: (s) => off(s).forEach((l) => project().updateTrack(s.tracks[l.track], { volume: dbToLin(l.goal) })),
  }
}

const strip = (s: Stage, name: string, label: string) => find(`[data-strip="${s.tracks[name]}"] [aria-label="${label}"]`)
const mixerTab = () => byText('[role="tab"]', 'session')

export const pan = (name: string, range: Range, goal: number, words: Words): Step => ({
  ...words,
  prepare: showMixer,
  target: (s) => [strip(s, name, 'Pan') ?? mixerTab()],
  isDone: (s) => within(trackOf(s, name).pan, range),
  doIt: (s) => project().updateTrack(s.tracks[name], { pan: goal }),
})

export const send = (name: string, to: string, range: Range, goal: number, words: Words): Step => ({
  ...words,
  prepare: showMixer,
  target: (s) => [strip(s, name, to) ?? mixerTab()],
  isDone: (s) => within(trackOf(s, name).sends[s.tracks[to]] ?? 0, range),
  doIt: (s) => project().setSend(s.tracks[name], s.tracks[to], goal),
})

/** A control on one of a track's devices, or the way there if another panel is open. */
function control(s: Stage, name: string, type: string, label: string, group?: string): Target {
  if (ui().selectedTrackId !== s.tracks[name] || ui().detail !== 'devices') return header(s, name)
  const card = find(`[data-device="${type}"]`)
  const scope = group ? [...(card?.querySelectorAll('h4') ?? [])].find((h) => h.textContent === group)?.parentElement : card
  return scope?.querySelector(`[aria-label="${label}"]`) ?? null
}

interface Knob {
  track: string
  device: EffectType | InstrumentType
  param: string
  label: string
  group?: string
  range: Range
  goal: number
}
/** Turn a knob, or several at once, into a range. */
export const turn = (knobs: Knob | Knob[], words: Words, alsoPointAt?: Step['target']): Step => {
  const all = [knobs].flat()
  const value = (s: Stage, k: Knob) => {
    const d = deviceOf(s, k.track, k.device)
    return d ? paramValue(d, k.param) : NaN
  }
  return {
    ...words,
    prepare: showDevices(all[0].track),
    avoid: () => find(`[data-device="${all[0].device}"]`),
    target: (s) => [
      ...(ui().detail === 'devices' ? (alsoPointAt?.(s) ?? []) : []),
      ...all.filter((k) => !within(value(s, k), k.range)).map((k) => control(s, k.track, k.device, k.label, k.group)),
    ],
    isDone: (s) => all.every((k) => within(value(s, k), k.range)),
    doIt: (s) => all.forEach((k) => {
      // The lesson can't go on without the device, so bring it back if it was deleted.
      if (!deviceOf(s, k.track, k.device)) project().addDevice(s.tracks[k.track], makeDevice(k.device))
      project().setParam(s.tracks[k.track], deviceOf(s, k.track, k.device)!.id, k.param, k.goal)
    }),
  }
}

export const addEffect = (name: string, type: EffectType, label: string, words: Words): Step => ({
  ...words,
  prepare: (s) => {
    setUi({ browserOpen: true })
    showDevices(name)(s)
  },
  target: () => [browserItem(label) ?? find('select[aria-label="Add an effect"]')],
  isDone: (s) => !!deviceOf(s, name, type),
  doIt: (s) => project().addDevice(s.tracks[name], makeDevice(type)),
})

/** Off, listen, on again: the only fair way to judge a change. */
export const compare = (name: string, type: EffectType, label: string, words: Words): Step => ({
  ...words,
  prepare: showDevices(name),
  avoid: () => find(`[data-device="${type}"]`),
  target: (s) => [control(s, name, type, `${label} on`)],
  isDone: (s) => {
    const on = deviceOf(s, name, type)?.on ?? true
    if (!on) s.memo.off = true
    return !!s.memo.off && on
  },
  doIt: (s) => {
    s.memo.off = true
    const d = deviceOf(s, name, type)
    // Touch the project even if it is on already, so the card notices.
    if (d) project().updateDevice(s.tracks[name], d.id, { on: true })
  },
})

type MasterKnob = 'eqLowDb' | 'eqMidDb' | 'eqHighDb' | 'compressorThreshold' | 'compressorRatio' | 'limiterCeilingDb' | 'masterGainDb'
export const masteringPanel = () => find('[data-section="Loudness"]')?.closest('aside') ?? null
export const master = (param: MasterKnob, section: string, label: string, range: Range, goal: number, words: Words): Step => ({
  ...words,
  prepare: () => setUi({ masteringOpen: true }),
  avoid: masteringPanel,
  target: () => [find(`[data-section="${section}"] input[aria-label="${label}"]`) ?? byText('header button', 'Mastering')],
  isDone: () => within(useMasteringStore.getState()[param], range),
  doIt: () => useMasteringStore.setState({ [param]: goal }),
})

export const bypass = (words: Words): Step => ({
  ...words,
  prepare: () => setUi({ masteringOpen: true }),
  avoid: masteringPanel,
  target: () => [find('aside button[title^="Compare processed"]')],
  isDone: (s) => {
    const off = ui().masteringBypassed
    if (off) s.memo.off = true
    return !!s.memo.off && !off
  },
  doIt: (s) => {
    s.memo.off = true
    setUi({ masteringBypassed: false })
  },
})

export type Cell = [pitch: number, step: number]
/** Asks for certain squares of the drum grid, at least this hard. */
export function drumStep(name: string, cells: Cell[], words: Words, velocity = 0): Step {
  const missing = (s: Stage) => cells.filter(([pitch, step]) => !clipOf(s, name)?.midi?.notes.some((n) => n.pitch === pitch && Math.round(n.start * 4) === step && n.velocity >= velocity))
  return {
    ...words,
    prepare: (s) => openClip(s, name),
    // With the grid closed, point at the clip that opens it.
    target: (s) => {
      const squares = missing(s).map(([pitch, step]) => find(`[data-pitch="${pitch}"][data-step="${step}"]`))
      return squares[0] ? squares : [clipBox(clipOf(s, name))]
    },
    isDone: (s) => missing(s).length === 0,
    doIt: (s) => {
      const clip = clipOf(s, name)!
      const cellsLeft = missing(s)
      const kept = clip.midi!.notes.filter((n) => !cellsLeft.some(([pitch, step]) => n.pitch === pitch && Math.round(n.start * 4) === step))
      project().setNotes(clip.id, [...kept, ...cellsLeft.map(([pitch, step]) => ({ id: uid(), pitch, start: step / 4, length: 0.25, velocity: velocity || 0.78 }))])
    },
  }
}

/** Where a note goes in the open piano roll, or null when that spot is scrolled away. */
export function noteBox(pitchLabel: string, startBeat: number, beats: number, clipBeats: number): Box | null {
  const roll = find('[data-testid="piano-roll"]')?.getBoundingClientRect()
  const grid = find('[data-testid="piano-roll"] .cursor-crosshair')?.getBoundingClientRect()
  const key = find(`[data-testid="piano-roll"] [aria-label="${pitchLabel}"]`)?.getBoundingClientRect()
  const strip = find('[data-testid="piano-roll"] [title^="Velocity"]')?.getBoundingClientRect()
  if (!roll || !grid || !key) return null
  const left = Math.max(roll.left, grid.left + (startBeat / clipBeats) * grid.width)
  const right = Math.min(roll.right, grid.left + ((startBeat + beats) / clipBeats) * grid.width)
  return right - left > 6 && key.top >= roll.top && key.bottom <= (strip?.top ?? roll.bottom) ? { left, right, top: key.top, bottom: key.bottom } : null
}

/** Scroll the piano roll, once it is on screen, so this key is in the middle. */
export const centreOn = (pitchLabel: string): number => window.setTimeout(() => {
  const roll = find('[data-testid="piano-roll"]')
  const key = find(`[data-testid="piano-roll"] [aria-label="${pitchLabel}"]`)
  // A little above the true middle: the velocity strip covers the bottom.
  if (roll && key) roll.scrollTop += key.getBoundingClientRect().top - roll.getBoundingClientRect().top - roll.clientHeight / 2 + 24
}, 60)

/** Zoom so the whole song is on screen. */
export const showAll = (): void => {
  showStart()
  const fit = byText('button', 'Fit')
  if (fit) (fit as HTMLElement).click()
}

/** A stretch of time across tracks that sit next to each other. */
export function timeBox(s: Stage, names: string[], from: number, to: number): Box | null {
  const clip = project().clips.find((c) => clipBox(c))
  const drawn = clipBox(clip)?.getBoundingClientRect()
  const lanes = names.map((n) => find(`[data-lane="${s.tracks[n]}"]`)?.getBoundingClientRect())
  const [first, last] = [lanes[0], lanes[lanes.length - 1]]
  if (!clip || !drawn || !first || !last) return null
  const pps = drawn.width / clip.duration
  return { left: first.left + from * pps, right: first.left + to * pps, top: first.top, bottom: last.bottom }
}

/** Is anything audible on these tracks between two times? */
const sounds = (s: Stage, names: string[], from: number, to: number) => names.some((n) => clipsOf(s, n).some((c) => !c.muted && c.timelineStart < to - 0.05 && clipEnd(c) > from + 0.05))

/** Drag over a stretch of some tracks and delete it. */
export const cut = (names: string[], from: number, to: number, words: Words): Step => ({
  ...words,
  prepare: showStart,
  target: (s) => {
    const picked = ui().selection
    // Selected closely enough: what is left to press is Delete.
    if (picked && names.every((n) => picked.trackIds.includes(s.tracks[n])) && picked.start < from + 0.06 && picked.end > to - 0.06) return [byText('button', 'Delete')]
    return [timeBox(s, names, from, to)]
  },
  isDone: (s) => !sounds(s, names, from, to),
  doIt: (s) => {
    project().deleteRange(names.map((n) => s.tracks[n]), from, to)
    setUi({ selection: null })
  },
})

export const setUiArrangement = (): void => setUi({ view: 'arrangement' })
