import type { Device, EffectType, InstrumentType } from '../../types/project'
import { uid } from '../../lib/clipOps'

export function makeDevice(type: EffectType | InstrumentType, params: Record<string, number> = {}): Device {
  return { id: uid(), type, on: true, params: { ...params } }
}

export const SYNTH_PRESETS: { name: string; params: Record<string, number> }[] = [
  { name: 'Init Saw', params: {} },
  { name: 'Reese Bass', params: { unison: 3, spread: 22, osc2: 2, fine2: -12, mix2: 0.8, sub: 0.5, cutoff: 420, res: 3, s: 1, r: 0.08, mono: 1, glide: 0.04 } },
  { name: 'Acid 303', params: { osc1: 2, mix2: 0, cutoff: 260, res: 17, fenv: 42, fd: 0.18, d: 0.25, s: 0.3, r: 0.05, mono: 1, glide: 0.05 } },
  { name: 'Sub Bass', params: { osc1: 0, mix2: 0, sub: 0.6, cutoff: 800, s: 1, r: 0.08, mono: 1 } },
  { name: 'Rolling Bass', params: { osc1: 2, osc2: 3, semi2: -12, mix2: 0.7, cutoff: 300, res: 6, fenv: 30, fd: 0.09, d: 0.14, s: 0, r: 0.04, mono: 1 } },
  { name: 'Hoover', params: { unison: 5, spread: 34, osc2: 3, semi2: -12, mix2: 0.9, sub: 0.3, cutoff: 5200, res: 3, lfoPitch: 14, lfoRate: 5.5, s: 1, r: 0.25, mono: 1, glide: 0.12, vol: -12 } },
  { name: 'Supersaw Lead', params: { unison: 7, spread: 26, semi2: 12, mix2: 0.4, cutoff: 9000, res: 1, s: 0.9, r: 0.35, vol: -13 } },
  { name: 'Rave Stab', params: { unison: 3, spread: 18, osc2: 3, semi2: 7, mix2: 0.6, cutoff: 1400, res: 5, fenv: 36, fd: 0.22, d: 0.3, s: 0, r: 0.12, vol: -11 } },
  { name: 'Pluck', params: { osc1: 2, osc2: 3, mix2: 0.4, cutoff: 700, res: 4, fenv: 44, fd: 0.16, d: 0.35, s: 0, r: 0.25 } },
  { name: 'Warm Pad', params: { unison: 5, spread: 16, osc2: 1, semi2: -12, mix2: 0.7, cutoff: 1100, res: 1, fenv: 12, fa: 1.2, fd: 3, fs: 0.5, a: 0.6, d: 1, s: 0.85, r: 1.4, lfoRate: 0.3, lfoCut: 4, vol: -13 } },
  { name: 'Cold Strings', params: { unison: 7, spread: 20, osc2: 2, semi2: 12, mix2: 0.5, cutoff: 3600, res: 0.5, a: 0.25, s: 0.9, r: 0.8, vol: -15 } },
  { name: 'Electric Keys', params: { osc1: 0, osc2: 1, semi2: 12, mix2: 0.25, cutoff: 4000, fenv: 12, fd: 0.4, d: 1.4, s: 0.15, r: 0.35 } },
  { name: 'Organ', params: { osc1: 0, osc2: 0, semi2: 12, fine2: 0, mix2: 0.8, sub: 0.7, cutoff: 8000, a: 0.004, s: 1, r: 0.06 } },
  { name: 'Chip Lead', params: { osc1: 3, mix2: 0, cutoff: 12000, res: 0, s: 0.6, r: 0.05, lfoPitch: 10, lfoRate: 6, mono: 1, vol: -12 } },
  // The next five are translated from the patches in Pajarracum's synth.
  { name: 'Wobble', params: { osc1: 3, osc2: 3, fine2: 8, sub: 0.45, cutoff: 505, res: 11, lfoCut: 19, lfoRate: 4.9, s: 0.9, r: 0.04, mono: 1, vol: -11 } },
  { name: 'Órgano house', params: { osc1: 0, osc2: 0, fine2: 3, mix2: 1, sub: 0.55, cutoff: 3000, res: 1, fenv: 10, d: 0.25, s: 0.45, r: 0.03, vol: -7 } },
  { name: 'Sirena', params: { osc1: 1, osc2: 1, mix2: 1, cutoff: 3900, res: 4, a: 0.012, d: 0.35, s: 0.9, r: 0.17, lfoRate: 1.45, lfoPitch: 100, vol: -10 } },
  { name: 'Stab de nave', params: { osc1: 2, osc2: 2, fine2: 9, mix2: 1, cutoff: 1100, res: 4, fenv: 17, fd: 0.15, d: 0.3, s: 0, r: 0.12, vol: -13 } },
  { name: 'Ácido de nave', params: { osc1: 2, mix2: 0, cutoff: 560, res: 16, fenv: 31, fd: 0.22, d: 0.19, s: 0, r: 0.03, mono: 1, glide: 0.03, vol: -6 } },
  { name: 'Noise Riser', params: { osc1: 0, mix2: 0, noise: 1, cutoff: 600, res: 8, fenv: 60, fa: 4, fs: 1, a: 2.5, s: 1, r: 0.4, vol: -12 } },
]

export const EFFECT_PRESETS: { name: string; type: EffectType; params: Record<string, number> }[] = [
  { name: 'Sidechain Pump', type: 'compressor', params: { threshold: -34, ratio: 12, attack: 0.001, release: 0.18, knee: 3 } },
  { name: 'Vocal Glue', type: 'compressor', params: { threshold: -22, ratio: 3, attack: 0.008, release: 0.15, makeup: 4 } },
  { name: 'Trance Gate', type: 'tremolo', params: { rate: 2, amount: 1, shape: 3 } },
  { name: 'Radio Voice', type: 'eq', params: { hp: 450, p1F: 1600, p1G: 8, lp: 3600 } },
  { name: 'Cathedral', type: 'reverb', params: { decay: 7, pre: 0.04, damp: 0.35, mix: 0.45 } },
  { name: 'Dub Echo', type: 'delay', params: { time: 6, feedback: 0.72, tone: 1800, mix: 0.4 } },
]
