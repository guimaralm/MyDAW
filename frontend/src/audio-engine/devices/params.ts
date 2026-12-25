import type { Device, EffectType, InstrumentType } from '../../types/project'
import { RECORDED, RECORDED_KITS } from './recorded'

export interface ParamDef {
  id: string
  label: string
  min: number
  max: number
  def: number
  unit?: string
  /** Knob travel is logarithmic (frequencies, times). */
  log?: boolean
  /** Discrete choices; the value is the index. */
  options?: string[]
  /** Rebuilds something offline when changed, so it can't be automated. */
  fixed?: boolean
  group?: string
}

export interface DeviceDef {
  type: EffectType | InstrumentType
  name: string
  hint: string
  params: ParamDef[]
}

const WAVES = ['Sine', 'Triangle', 'Saw', 'Square']
/** Tempo-synced lengths in beats, index-matched to the labels below. */
export const SYNC_BEATS = [0.125, 1 / 6, 0.25, 1 / 3, 0.375, 0.5, 0.75, 1, 2, 4, 8, 16]
const SYNC_LABELS = ['1/32', '1/16T', '1/16', '1/8T', '1/16D', '1/8', '1/8D', '1/4', '1/2', '1 Bar', '2 Bars', '4 Bars']

const hz = (id: string, label: string, def: number, group?: string): ParamDef => ({
  id, label, min: 20, max: 20000, def, unit: 'Hz', log: true, group,
})
const secs = (id: string, label: string, def: number, max = 5, group?: string): ParamDef => ({
  id, label, min: 0.001, max, def, unit: 's', log: true, group,
})
const pct = (id: string, label: string, def: number, group?: string): ParamDef => ({
  id, label, min: 0, max: 1, def, unit: '%', group,
})
const db = (id: string, label: string, min: number, max: number, def = 0, group?: string): ParamDef => ({
  id, label, min, max, def, unit: 'dB', group,
})
const choice = (id: string, label: string, options: string[], def = 0, group?: string): ParamDef => ({
  id, label, min: 0, max: options.length - 1, def, options, fixed: true, group,
})

export const INSTRUMENT_DEFS: Record<InstrumentType, DeviceDef> = {
  synth: {
    type: 'synth',
    name: 'Analog',
    hint: 'Two oscillators, sub, noise, filter and LFO',
    params: [
      choice('osc1', 'Osc 1', WAVES, 2, 'Oscillators'),
      { id: 'unison', label: 'Unison', min: 1, max: 7, def: 1, fixed: true, group: 'Oscillators' },
      { id: 'spread', label: 'Detune', min: 0, max: 60, def: 14, unit: 'ct', fixed: true, group: 'Oscillators' },
      choice('osc2', 'Osc 2', WAVES, 2, 'Oscillators'),
      { id: 'semi2', label: 'Semi', min: -24, max: 24, def: 0, unit: 'st', fixed: true, group: 'Oscillators' },
      { id: 'fine2', label: 'Fine', min: -50, max: 50, def: 6, unit: 'ct', fixed: true, group: 'Oscillators' },
      pct('mix2', 'Osc 2 lvl', 0.5, 'Oscillators'),
      pct('sub', 'Sub', 0, 'Oscillators'),
      pct('noise', 'Noise', 0, 'Oscillators'),
      hz('cutoff', 'Cutoff', 3000, 'Filter'),
      { id: 'res', label: 'Reso', min: 0, max: 24, def: 2, group: 'Filter' },
      { id: 'fenv', label: 'Env amt', min: -48, max: 72, def: 0, unit: 'st', fixed: true, group: 'Filter' },
      secs('fa', 'Attack', 0.003, 5, 'Filter'),
      secs('fd', 'Decay', 0.3, 5, 'Filter'),
      pct('fs', 'Sustain', 0, 'Filter'),
      secs('a', 'Attack', 0.003, 5, 'Amp'),
      secs('d', 'Decay', 0.3, 5, 'Amp'),
      pct('s', 'Sustain', 0.7, 'Amp'),
      secs('r', 'Release', 0.15, 5, 'Amp'),
      { id: 'lfoRate', label: 'Rate', min: 0.05, max: 20, def: 4, unit: 'Hz', log: true, group: 'LFO' },
      { id: 'lfoPitch', label: 'Pitch', min: 0, max: 100, def: 0, unit: 'ct', group: 'LFO' },
      { id: 'lfoCut', label: 'Filter', min: 0, max: 48, def: 0, unit: 'st', group: 'LFO' },
      choice('mono', 'Mode', ['Poly', 'Mono'], 0, 'Global'),
      { id: 'glide', label: 'Glide', min: 0, max: 0.5, def: 0, unit: 's', fixed: true, group: 'Global' },
      db('vol', 'Volume', -36, 6, -8, 'Global'),
    ],
  },
  drums: {
    type: 'drums',
    name: 'Drum Rack',
    hint: '16 pads: synthesized kits, recorded kits, or your own samples',
    params: [
      choice('kit', 'Kit', ['Nave', '808', '909', 'Hard', ...RECORDED_KITS.map((k) => k.name)], 0),
      db('vol', 'Volume', -36, 6, -3),
    ],
  },
  sampler: {
    type: 'sampler',
    name: 'Simpler',
    hint: 'Plays any piece of audio across the keyboard',
    params: [
      { id: 'root', label: 'Root key', min: 24, max: 96, def: 60, fixed: true },
      { id: 'start', label: 'Start', min: 0, max: 1, def: 0, unit: '%', fixed: true },
      { id: 'end', label: 'End', min: 0, max: 1, def: 1, unit: '%', fixed: true },
      choice('loop', 'Mode', ['One-shot', 'Gate', 'Loop'], 1),
      secs('a', 'Attack', 0.002),
      secs('r', 'Release', 0.08),
      hz('cutoff', 'Cutoff', 20000),
      { id: 'res', label: 'Reso', min: 0, max: 24, def: 0 },
      db('vol', 'Volume', -36, 12, 0),
    ],
  },
  recorded: {
    type: 'recorded',
    name: 'Real Instruments',
    hint: 'Recorded piano, guitars, basses, strings, winds and more',
    params: [
      choice('inst', 'Instrument', RECORDED.map((r) => r.name)),
      hz('tone', 'Tone', 20000),
      { id: 'dyn', label: 'Dynamics', min: 0, max: 1, def: 1, unit: '%' },
      secs('a', 'Attack', 0.001, 2),
      { id: 'r', label: 'Release', min: 0.1, max: 4, def: 1, unit: 'x', log: true },
      db('vol', 'Volume', -36, 12, 0),
    ],
  },
}

export const EFFECT_DEFS: Record<EffectType, DeviceDef> = {
  eq: {
    type: 'eq',
    name: 'EQ Six',
    hint: 'Low cut, two shelves, two bells, high cut',
    params: [
      { id: 'hp', label: 'Low cut', min: 10, max: 2000, def: 10, unit: 'Hz', log: true },
      hz('lsF', 'Low F', 120),
      db('lsG', 'Low', -18, 18),
      hz('p1F', 'Mid 1 F', 500),
      db('p1G', 'Mid 1', -18, 18),
      { id: 'p1Q', label: 'Mid 1 Q', min: 0.2, max: 12, def: 1, log: true },
      hz('p2F', 'Mid 2 F', 2500),
      db('p2G', 'Mid 2', -18, 18),
      { id: 'p2Q', label: 'Mid 2 Q', min: 0.2, max: 12, def: 1, log: true },
      hz('hsF', 'High F', 8000),
      db('hsG', 'High', -18, 18),
      { id: 'lp', label: 'High cut', min: 500, max: 22000, def: 22000, unit: 'Hz', log: true },
    ],
  },
  compressor: {
    type: 'compressor',
    name: 'Compressor',
    hint: 'With sidechain, for pumping under the kick',
    params: [
      db('threshold', 'Threshold', -60, 0, -20),
      { id: 'ratio', label: 'Ratio', min: 1, max: 20, def: 4, unit: ':1', log: true },
      { id: 'attack', label: 'Attack', min: 0.0001, max: 0.3, def: 0.005, unit: 's', log: true },
      { id: 'release', label: 'Release', min: 0.01, max: 2, def: 0.12, unit: 's', log: true },
      db('knee', 'Knee', 0, 24, 6),
      db('makeup', 'Makeup', 0, 24, 0),
      pct('mix', 'Dry/Wet', 1),
    ],
  },
  filter: {
    type: 'filter',
    name: 'Auto Filter',
    hint: 'Resonant filter with a tempo-synced LFO',
    params: [
      choice('type', 'Type', ['Low-pass', 'High-pass', 'Band-pass', 'Notch']),
      hz('freq', 'Frequency', 1200),
      { id: 'res', label: 'Reso', min: 0, max: 24, def: 4 },
      { id: 'lfoAmt', label: 'LFO amt', min: 0, max: 48, def: 0, unit: 'st' },
      choice('lfoRate', 'LFO rate', SYNC_LABELS, 9),
    ],
  },
  saturator: {
    type: 'saturator',
    name: 'Saturator',
    hint: 'Warmth to outright distortion',
    params: [
      choice('curve', 'Curve', ['Soft', 'Hard', 'Fold']),
      db('drive', 'Drive', 0, 36, 6),
      db('out', 'Output', -24, 6, -3),
      pct('mix', 'Dry/Wet', 1),
    ],
  },
  delay: {
    type: 'delay',
    name: 'Echo',
    hint: 'Tempo-synced ping-pong delay',
    params: [
      choice('time', 'Time', SYNC_LABELS, 6),
      { id: 'feedback', label: 'Feedback', min: 0, max: 0.95, def: 0.45, unit: '%' },
      hz('tone', 'Tone', 5000),
      choice('mode', 'Mode', ['Stereo', 'Ping-pong'], 1),
      pct('mix', 'Dry/Wet', 0.3),
    ],
  },
  reverb: {
    type: 'reverb',
    name: 'Reverb',
    hint: 'From small room to cathedral',
    params: [
      { id: 'decay', label: 'Decay', min: 0.2, max: 10, def: 2.4, unit: 's', log: true, fixed: true },
      { id: 'pre', label: 'Pre-delay', min: 0, max: 0.2, def: 0.015, unit: 's' },
      { id: 'damp', label: 'Damping', min: 0, max: 1, def: 0.5, unit: '%', fixed: true },
      { id: 'low', label: 'Low cut', min: 20, max: 1000, def: 180, unit: 'Hz', log: true },
      pct('mix', 'Dry/Wet', 0.3),
    ],
  },
  chorus: {
    type: 'chorus',
    name: 'Chorus',
    hint: 'Width and shimmer',
    params: [
      { id: 'rate', label: 'Rate', min: 0.05, max: 8, def: 0.6, unit: 'Hz', log: true },
      pct('depth', 'Depth', 0.4),
      pct('mix', 'Dry/Wet', 0.5),
    ],
  },
  phaser: {
    type: 'phaser',
    name: 'Phaser',
    hint: 'Sweeping notches',
    params: [
      { id: 'rate', label: 'Rate', min: 0.02, max: 8, def: 0.25, unit: 'Hz', log: true },
      { id: 'depth', label: 'Depth', min: 0, max: 36, def: 18, unit: 'st' },
      hz('freq', 'Centre', 900),
      pct('mix', 'Dry/Wet', 0.5),
    ],
  },
  tremolo: {
    type: 'tremolo',
    name: 'Auto Pan',
    hint: 'Synced tremolo, trance gate or panning',
    params: [
      choice('rate', 'Rate', SYNC_LABELS, 5),
      pct('amount', 'Amount', 0.8),
      choice('shape', 'Shape', WAVES, 0),
      choice('mode', 'Mode', ['Tremolo', 'Pan'], 0),
    ],
  },
  crusher: {
    type: 'crusher',
    name: 'Redux',
    hint: 'Bit and sample-rate reduction',
    params: [
      { id: 'bits', label: 'Bits', min: 1, max: 16, def: 8 },
      { id: 'down', label: 'Downsample', min: 1, max: 40, def: 4, log: true },
      pct('mix', 'Dry/Wet', 1),
    ],
  },
  utility: {
    type: 'utility',
    name: 'Utility',
    hint: 'Gain and stereo width',
    params: [
      db('gain', 'Gain', -36, 24),
      { id: 'width', label: 'Width', min: 0, max: 2, def: 1, unit: '%' },
    ],
  },
  limiter: {
    type: 'limiter',
    name: 'Limiter',
    hint: 'Hard ceiling',
    params: [db('gain', 'Gain', 0, 24), { ...db('ceiling', 'Ceiling', -12, 0, -0.5), fixed: true }],
  },
}

const ALL: Record<string, DeviceDef> = { ...INSTRUMENT_DEFS, ...EFFECT_DEFS }

export const deviceDef = (type: Device['type']): DeviceDef => ALL[type]
export const isInstrument = (type: string): type is InstrumentType => type in INSTRUMENT_DEFS
export const paramDef = (type: Device['type'], id: string): ParamDef | undefined =>
  ALL[type].params.find((p) => p.id === id)
export const paramValue = (device: Device, id: string): number =>
  device.params[id] ?? paramDef(device.type, id)?.def ?? 0

/** Pads carry their own per-sound settings, keyed `<pitch>.<name>`. */
export const PAD_DEFAULTS: Record<string, number> = { vol: 0, tune: 0, decay: 1, pan: 0 }
export const padValue = (device: Device, pitch: number, name: string): number =>
  device.params[`${pitch}.${name}`] ?? PAD_DEFAULTS[name]

/** Position 0..1 of a value along a parameter's travel, and back. */
export function toNorm(def: Pick<ParamDef, 'min' | 'max' | 'log'>, v: number): number {
  const c = Math.max(def.min, Math.min(def.max, v))
  return def.log ? Math.log(c / def.min) / Math.log(def.max / def.min) : (c - def.min) / (def.max - def.min)
}
export function fromNorm(def: Pick<ParamDef, 'min' | 'max' | 'log'>, n: number): number {
  const c = Math.max(0, Math.min(1, n))
  return def.log ? def.min * Math.pow(def.max / def.min, c) : def.min + c * (def.max - def.min)
}

export function formatParam(def: ParamDef, v: number): string {
  if (def.options) return def.options[Math.round(v)] ?? ''
  if (def.unit === '%') return `${Math.round(v * 100)}%`
  if (def.unit === 'Hz') return v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 1 : 2)}k` : v < 20 ? v.toFixed(2) : `${v.toFixed(0)}Hz`
  if (def.unit === 's') return v < 1 ? `${(v * 1000).toFixed(v < 0.01 ? 1 : 0)}ms` : `${v.toFixed(2)}s`
  const digits = def.unit === 'dB' || def.unit === ':1' || def.unit === 'x' ? 1 : Math.abs(v) < 10 && !Number.isInteger(v) ? 1 : 0
  return `${v.toFixed(digits)}${def.unit ?? ''}`
}
