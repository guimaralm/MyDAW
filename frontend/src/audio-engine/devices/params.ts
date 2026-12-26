import type { Device, EffectType, InstrumentType } from '../../types/project'
import { SPACES } from './impulses'
import { RECORDED, RECORDED_KITS } from './recorded'
import { TABLES } from './wavetables'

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

const num = (id: string, label: string, min: number, max: number, def: number, group?: string, extra: Partial<ParamDef> = {}): ParamDef => ({
  id, label, min, max, def, group, ...extra,
})
/** Read when a note starts, so it can be turned but not automated. */
const atStart = (p: ParamDef): ParamDef => ({ ...p, fixed: true })
const LFO_SHAPES = ['Sine', 'Triangle', 'Fall', 'Rise', 'Square', 'Random', 'Drift', 'Steps', 'Smooth steps']
const MOD_SOURCES = ['Off', 'LFO 1', 'LFO 2', 'Filter env', 'Pitch env', 'Velocity', 'Key', 'Random']
const MOD_TARGETS = ['Cutoff', 'Pitch', 'Position A', 'Position B', 'FM', 'Level A', 'Level B', 'Noise', 'Pan', 'Reso', 'Drive', 'LFO 2 rate', 'Ring', 'Volume']
const lfo = (n: 1 | 2): ParamDef[] => [
  choice(`l${n}shape`, 'Shape', LFO_SHAPES, 0, `LFO ${n}`),
  choice(`l${n}sync`, 'Sync', ['Free', ...SYNC_LABELS], 0, `LFO ${n}`),
  num(`l${n}rate`, 'Rate', 0.02, 40, n === 1 ? 4 : 0.3, `LFO ${n}`, { unit: 'Hz', log: true }),
  choice(`l${n}mode`, 'Start', ['Each note', 'Runs free'], 0, `LFO ${n}`),
]
const slot = (n: number): ParamDef[] => [
  choice(`m${n}src`, `From ${n}`, MOD_SOURCES, 0, 'Modulation'),
  choice(`m${n}dst`, `To ${n}`, MOD_TARGETS, 0, 'Modulation'),
  num(`m${n}amt`, `Amount ${n}`, -1, 1, 0, 'Modulation'),
]
/** Which part of the stereo picture an effect works on. */
const placement = choice('ms', 'Works on', ['Stereo', 'Middle', 'Sides'])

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
      atStart(secs('d', 'Decay', 1)),
      atStart(pct('s', 'Sustain', 1)),
      choice('play', 'Playback', ['Normal', 'Stretch', 'Slices', 'Grains'], 0, 'Playback'),
      choice('reverse', 'Direction', ['Forward', 'Reverse'], 0, 'Playback'),
      atStart(pct('rand', 'Start var.', 0, 'Playback')),
      atStart(pct('xfade', 'Loop fade', 0, 'Playback')),
      atStart(num('slices', 'Slices', 1, 64, 16, 'Playback')),
      choice('sliceBy', 'Cut at', ['Equal', 'Hits'], 0, 'Playback'),
      atStart(num('speed', 'Speed', 0, 4, 1, 'Grains', { unit: 'x' })),
      atStart(num('grain', 'Size', 0.01, 0.5, 0.08, 'Grains', { unit: 's', log: true })),
      atStart(num('density', 'Density', 1, 12, 4, 'Grains')),
      atStart(pct('spray', 'Spray', 0.05, 'Grains')),
      atStart(pct('gwidth', 'Width', 0.2, 'Grains')),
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
  wave: {
    type: 'wave',
    name: 'Wave',
    hint: 'Morphing wavetables, FM, eight filters and a modulation matrix',
    params: [
      choice('tableA', 'Table', TABLES.map((t) => t.name), 0, 'Osc A'),
      pct('posA', 'Position', 0.66, 'Osc A'),
      pct('levelA', 'Level', 0.8, 'Osc A'),
      atStart(num('semiA', 'Semi', -36, 36, 0, 'Osc A', { unit: 'st' })),
      atStart(num('fineA', 'Fine', -100, 100, 0, 'Osc A', { unit: 'ct' })),
      atStart(num('sync', 'Sync', 1, 8, 1, 'Osc A', { unit: 'x' })),
      atStart(num('unison', 'Voices', 1, 8, 1, 'Unison')),
      atStart(num('detune', 'Detune', 0, 100, 14, 'Unison', { unit: 'ct' })),
      atStart(pct('width', 'Width', 0.8, 'Unison')),
      atStart(pct('phase', 'Phase', 0, 'Unison')),
      atStart(pct('rand', 'Phase var.', 1, 'Unison')),
      choice('tableB', 'Table', TABLES.map((t) => t.name), 0, 'Osc B'),
      pct('posB', 'Position', 0, 'Osc B'),
      pct('levelB', 'Level', 0, 'Osc B'),
      atStart(num('semiB', 'Semi', -36, 48, 0, 'Osc B', { unit: 'st' })),
      atStart(num('fineB', 'Fine', -100, 100, 0, 'Osc B', { unit: 'ct' })),
      pct('fm', 'FM B→A', 0, 'Osc B'),
      pct('ring', 'Ring B×A', 0, 'Osc B'),
      choice('subshape', 'Sub', ['Sine', 'Triangle', 'Square'], 0, 'Sub and noise'),
      choice('suboct', 'Octave', ['-1', '-2'], 0, 'Sub and noise'),
      pct('sub', 'Sub lvl', 0, 'Sub and noise'),
      choice('ntype', 'Noise', ['White', 'Pink', 'Brown', 'Digital', 'Crackle'], 0, 'Sub and noise'),
      pct('noise', 'Noise lvl', 0, 'Sub and noise'),
      choice('ftype', 'Model', ['Low 12', 'Low 24', 'Ladder', 'High', 'Band', 'Notch', 'Comb', 'Vowel'], 0, 'Filter'),
      hz('cutoff', 'Cutoff', 8000, 'Filter'),
      num('res', 'Reso', 0, 24, 2, 'Filter'),
      db('drive', 'Drive', 0, 36, 0, 'Filter'),
      pct('bcut', 'Osc B mod', 0, 'Filter'),
      atStart(pct('key', 'Key track', 0, 'Filter')),
      atStart(num('fenv', 'Env amt', -72, 72, 0, 'Filter', { unit: 'st' })),
      atStart(secs('fa', 'Attack', 0.002, 10, 'Filter envelope')),
      atStart(secs('fd', 'Decay', 0.3, 10, 'Filter envelope')),
      atStart(pct('fs', 'Sustain', 0, 'Filter envelope')),
      atStart(secs('fr', 'Release', 0.2, 10, 'Filter envelope')),
      atStart(secs('a', 'Attack', 0.002, 10, 'Amp')),
      atStart(secs('d', 'Decay', 0.3, 10, 'Amp')),
      atStart(pct('s', 'Sustain', 0.8, 'Amp')),
      atStart(secs('r', 'Release', 0.15, 10, 'Amp')),
      atStart(pct('velo', 'Velocity', 0.7, 'Amp')),
      atStart(num('penv', 'Pitch env', -48, 48, 0, 'Amp', { unit: 'st' })),
      atStart(secs('ptime', 'Pitch time', 0.05, 5, 'Amp')),
      ...lfo(1),
      ...lfo(2),
      ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => atStart(num(`st${i}`, `${i}`, -1, 1, [1, -1, 0.5, -0.5, 1, 0, -1, 0.25][i - 1], 'LFO steps'))),
      ...slot(1), ...slot(2), ...slot(3), ...slot(4),
      choice('mono', 'Mode', ['Poly', 'Mono'], 0, 'Global'),
      atStart(num('glide', 'Glide', 0, 1, 0, 'Global', { unit: 's' })),
      db('vol', 'Volume', -36, 12, -6, 'Global'),
    ],
  },
  kick: {
    type: 'kick',
    name: 'Kick Designer',
    hint: 'Builds a kick from its pitch fall, click, body, distortion and rumble',
    params: [
      atStart(num('freq', 'Note', 25, 120, 48, 'Pitch', { unit: 'Hz', log: true })),
      atStart(num('sweep', 'Punch', 0, 84, 40, 'Pitch', { unit: 'st' })),
      atStart(num('fall', 'Punch time', 0.001, 0.2, 0.018, 'Pitch', { unit: 's', log: true })),
      atStart(num('curve', 'Curve', 0.3, 2, 0.8, 'Pitch')),
      atStart(num('bend', 'Bend', -12, 24, 6, 'Pitch', { unit: 'st' })),
      atStart(num('bendT', 'Bend time', 0.01, 1, 0.07, 'Pitch', { unit: 's', log: true })),
      atStart(pct('key', 'Key track', 1, 'Pitch')),
      atStart(num('hold', 'Hold', 0.001, 0.5, 0.05, 'Tail', { unit: 's', log: true })),
      atStart(num('decay', 'Decay', 0.03, 4, 0.32, 'Tail', { unit: 's', log: true })),
      atStart(db('drive', 'Warmth', 0, 30, 6, 'Tail')),
      atStart(pct('phase', 'Phase', 0, 'Tail')),
      choice('gated', 'Length', ['Full', 'As the note'], 0, 'Tail'),
      choice('ctype', 'Click', ['Noise', 'Tick', 'Metal'], 0, 'Click'),
      atStart(pct('click', 'Level', 0.35, 'Click')),
      atStart(num('clickHz', 'Tone', 300, 14000, 3500, 'Click', { unit: 'Hz', log: true })),
      atStart(num('clickT', 'Length', 0.0005, 0.06, 0.004, 'Click', { unit: 's', log: true })),
      atStart(num('clickAt', 'Delay', 0, 0.02, 0, 'Click', { unit: 's' })),
      atStart(pct('body', 'Body', 0.15, 'Body')),
      atStart(num('bodyT', 'Body time', 0.005, 0.5, 0.06, 'Body', { unit: 's', log: true })),
      choice('dtype', 'Distortion', ['Soft', 'Hard', 'Fold', 'Tube', 'Warehouse'], 0, 'Distortion'),
      atStart(db('dist', 'Drive', 0, 48, 0, 'Distortion')),
      atStart(pct('dmix', 'Mix', 1, 'Distortion')),
      atStart({ ...hz('tone', 'Tone', 14000, 'Distortion'), min: 100 }),
      pct('rumble', 'Rumble', 0, 'Rumble'),
      atStart(num('rdecay', 'Decay', 0.2, 4, 1.4, 'Rumble', { unit: 's', log: true })),
      num('rtone', 'Tone', 40, 600, 110, 'Rumble', { unit: 'Hz', log: true }),
      db('rdrive', 'Drive', 0, 36, 12, 'Rumble'),
      atStart(pct('rduck', 'Duck', 0.4, 'Rumble')),
      db('vol', 'Volume', -36, 6, -3, 'Global'),
    ],
  },
}

export const EFFECT_DEFS: Record<EffectType, DeviceDef> = {
  rack: {
    type: 'rack',
    name: 'Parallel Rack',
    hint: 'Up to four chains of effects side by side, mixed with the dry sound',
    params: [
      db('dry', 'Dry', -60, 6),
      ...[1, 2, 3, 4].flatMap((n) => [
        db(`vol${n}`, 'Level', -60, 12, 0, `Chain ${n}`), num(`pan${n}`, 'Pan', -1, 1, 0, `Chain ${n}`), choice(`mute${n}`, 'Mute', ['No', 'Yes'], 0, `Chain ${n}`),
      ]),
      db('out', 'Output', -24, 12),
    ],
  },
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
      placement,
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
      placement,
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
      choice('curve', 'Curve', ['Soft', 'Hard', 'Fold', 'Tube', 'Diode']),
      db('drive', 'Drive', 0, 36, 6),
      db('out', 'Output', -24, 6, -3),
      pct('mix', 'Dry/Wet', 1),
      placement,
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
    hint: 'Hard ceiling, between the samples too',
    params: [db('gain', 'Gain', 0, 24), { ...db('ceiling', 'Ceiling', -12, 0, -0.5), fixed: true }],
  },
  multidist: {
    type: 'multidist',
    name: 'Multiband Distortion',
    hint: 'Drives lows, mids and highs separately, at four times the sample rate',
    params: [
      choice('type', 'Type', ['Soft', 'Tube', 'Hard', 'Fold', 'Fuzz', 'Broken']),
      num('lo', 'Low split', 20, 2000, 160, undefined, { unit: 'Hz', log: true }),
      num('hi', 'High split', 200, 16000, 2500, undefined, { unit: 'Hz', log: true }),
      db('dLow', 'Low drive', 0, 48, 0),
      db('dMid', 'Mid drive', 0, 48, 12),
      db('dHigh', 'High drive', 0, 48, 6),
      db('gLow', 'Low level', -48, 12),
      db('gMid', 'Mid level', -48, 12),
      db('gHigh', 'High level', -48, 12),
      pct('mix', 'Dry/Wet', 1),
      placement,
    ],
  },
  multicomp: {
    type: 'multicomp',
    name: 'Multiband Compressor',
    hint: 'Three bands, down and up: from glue to in-your-face',
    params: [
      num('lo', 'Low split', 20, 2000, 120, undefined, { unit: 'Hz', log: true }),
      num('hi', 'High split', 200, 16000, 2500, undefined, { unit: 'Hz', log: true }),
      db('tLow', 'Low thresh', -60, 0, -24),
      db('tMid', 'Mid thresh', -60, 0, -24),
      db('tHigh', 'High thresh', -60, 0, -28),
      num('ratio', 'Ratio', 1, 20, 4, undefined, { unit: ':1', log: true }),
      pct('up', 'Upward', 0),
      num('attack', 'Attack', 0.0005, 0.2, 0.01, undefined, { unit: 's', log: true }),
      num('release', 'Release', 0.01, 1, 0.12, undefined, { unit: 's', log: true }),
      db('gLow', 'Low gain', -24, 24),
      db('gMid', 'Mid gain', -24, 24),
      db('gHigh', 'High gain', -24, 24),
      pct('mix', 'Dry/Wet', 1),
      placement,
    ],
  },
  tape: {
    type: 'tape',
    name: 'Tape',
    hint: 'Saturation, wow and flutter, worn highs and hiss',
    params: [db('drive', 'Drive', 0, 30, 6), pct('wow', 'Wow', 0.2), pct('flutter', 'Flutter', 0.2), pct('age', 'Age', 0.3), pct('bump', 'Low bump', 0.4), pct('hiss', 'Hiss', 0), db('out', 'Output', -24, 12), pct('mix', 'Dry/Wet', 1)],
  },
  convolution: {
    type: 'convolution',
    name: 'Convolution Reverb',
    hint: 'Halls, tanks, springs and tunnels, or a recording of your own',
    params: [
      choice('space', 'Space', SPACES.map((s) => s.name)),
      atStart(num('size', 'Size', 0.25, 3, 1, undefined, { unit: 'x', log: true })),
      atStart(num('length', 'Length', 0.05, 1, 1, undefined, { unit: '%' })),
      choice('reverse', 'Direction', ['Forward', 'Reverse']),
      num('pre', 'Pre-delay', 0, 0.3, 0.01, undefined, { unit: 's' }),
      num('low', 'Low cut', 20, 1000, 120, undefined, { unit: 'Hz', log: true }),
      hz('high', 'High cut', 14000),
      pct('mix', 'Dry/Wet', 0.3),
    ],
  },
  granular: {
    type: 'granular',
    name: 'Granular',
    hint: 'Scatters, repitches, reverses or freezes what goes through',
    params: [
      num('size', 'Grain size', 0.005, 0.8, 0.12, undefined, { unit: 's', log: true }),
      num('density', 'Density', 0.5, 16, 4, undefined, { log: true }),
      num('pitch', 'Pitch', -24, 24, 0, undefined, { unit: 'st' }),
      pct('random', 'Pitch var.', 0),
      num('spray', 'Spray', 0, 2, 0.2, undefined, { unit: 's' }),
      num('delay', 'Delay', 0, 2, 0.05, undefined, { unit: 's' }),
      pct('reverse', 'Reverse', 0),
      pct('spread', 'Spread', 0.6),
      num('feedback', 'Feedback', 0, 0.95, 0, undefined, { unit: '%' }),
      num('freeze', 'Freeze', 0, 1, 0),
      pct('mix', 'Dry/Wet', 0.5),
    ],
  },
  shifter: {
    type: 'shifter',
    name: 'Frequency Shifter',
    hint: 'Shifts by Hz, or ring modulates: metal, bells, unease',
    params: [
      choice('mode', 'Mode', ['Shift', 'Ring', 'Diode ring']),
      num('hz', 'Frequency', -5000, 5000, 100, undefined, { unit: 'Hz' }),
      num('feedback', 'Feedback', 0, 0.95, 0, undefined, { unit: '%' }),
      pct('spread', 'Stereo', 0),
      pct('mix', 'Dry/Wet', 1),
    ],
  },
  resonator: {
    type: 'resonator',
    name: 'Resonators',
    hint: 'Five tuned strings that any sound sets ringing',
    params: [
      num('note', 'Note', 12, 96, 48),
      choice('chord', 'Tuning', ['Octaves', 'Fifths', 'Minor', 'Major', 'Tense', 'Fourths', 'Metal']),
      num('decay', 'Decay', 0.05, 20, 1.5, undefined, { unit: 's', log: true }),
      hz('tone', 'Tone', 5000),
      pct('width', 'Width', 0.6),
      pct('mix', 'Dry/Wet', 0.5),
    ],
  },
  transient: {
    type: 'transient',
    name: 'Transient Shaper',
    hint: 'More or less attack, more or less tail',
    params: [db('attack', 'Attack', -24, 24), db('sustain', 'Sustain', -24, 24), num('speed', 'Speed', 0.005, 0.2, 0.03, undefined, { unit: 's', log: true }), db('out', 'Output', -24, 12), pct('mix', 'Dry/Wet', 1)],
  },
  stutter: {
    type: 'stutter',
    name: 'Beat Repeat',
    hint: 'While Hold is up, repeats the last slice. Automate Hold',
    params: [
      num('hold', 'Hold', 0, 1, 0),
      choice('time', 'Slice', SYNC_LABELS, 2),
      num('gate', 'Gate', 0.05, 1, 1, undefined, { unit: '%' }),
      num('fall', 'Pitch step', -12, 12, 0, undefined, { unit: 'st' }),
      pct('fade', 'Fade', 0),
      choice('reverse', 'Direction', ['Forward', 'Reverse']),
    ],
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
