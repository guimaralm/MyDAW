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

type Preset = { name: string; params: Record<string, number> }
// Modulation in these reads: m1src where from, m1dst where to, m1amt how much. Numbers are places in the lists in params.ts.
export const WAVE_PRESETS: Preset[] = [
  { name: 'Morph Bass', params: { tableA: 6, posA: 0.2, sub: 0.6, ftype: 2, cutoff: 500, res: 6, fenv: 26, fd: 0.22, drive: 8, s: 0.7, r: 0.08, mono: 1, glide: 0.04, m1src: 1, m1dst: 2, m1amt: 0.35, l1rate: 0.4, vol: 0 } },
  { name: 'Neuro Growl', params: { tableA: 6, posA: 0.4, tableB: 5, posB: 0.3, fm: 0.3, unison: 3, detune: 12, sub: 0.55, ftype: 5, cutoff: 900, res: 12, drive: 16, s: 1, r: 0.06, mono: 1, l1sync: 6, m1src: 1, m1dst: 0, m1amt: 0.4, m2src: 1, m2dst: 2, m2amt: 0.5, vol: -7 } },
  { name: 'Dark Reese', params: { tableA: 11, posA: 0.3, unison: 5, detune: 26, sub: 0.6, ftype: 1, cutoff: 650, res: 3, drive: 10, s: 1, r: 0.1, mono: 1, glide: 0.05, m1src: 2, m1dst: 2, m1amt: 0.3, m2src: 2, m2dst: 0, m2amt: 0.15, l2rate: 0.17, vol: -8 } },
  { name: 'Industrial Bass', params: { tableA: 8, posA: 0.35, tableB: 3, posB: 0.4, semiB: 7, fm: 0.35, ftype: 2, cutoff: 1100, res: 9, fenv: 30, fd: 0.12, drive: 24, d: 0.2, s: 0.25, r: 0.05, sub: 0.45, mono: 1, vol: 6 } },
  { name: 'FM Metal Bass', params: { tableA: 0, posA: 0, tableB: 0, posB: 0, semiB: 19, fm: 0.55, m1src: 3, m1dst: 4, m1amt: 0.4, fd: 0.15, d: 0.4, s: 0.3, r: 0.08, sub: 0.3, cutoff: 6000, mono: 1, vol: -2 } },
  { name: 'Acid Ladder', params: { posA: 0.66, ftype: 2, cutoff: 300, res: 19, fenv: 44, fd: 0.16, drive: 12, d: 0.25, s: 0.2, r: 0.04, mono: 1, glide: 0.05, rand: 0, vol: 3 } },
  { name: 'Dub Techno Chord', params: { posA: 0.7, unison: 3, detune: 10, levelB: 0.4, posB: 0.66, semiB: -12, ftype: 4, cutoff: 900, res: 6, fenv: 20, fd: 0.2, d: 0.28, s: 0, r: 0.3, noise: 0.06, ntype: 1, vol: -5 } },
  { name: 'Hypnotic Sequence', params: { tableA: 1, posA: 0.4, ftype: 1, cutoff: 700, res: 13, fenv: 24, fd: 0.09, d: 0.15, s: 0, r: 0.12, l1shape: 7, l1sync: 10, l1mode: 1, m1src: 1, m1dst: 0, m1amt: 0.25, m2src: 1, m2dst: 2, m2amt: 0.4, vol: 4 } },
  { name: 'Metal Hit', params: { tableA: 3, posA: 0.3, tableB: 10, posB: 0.8, semiB: 11, fineB: 37, ring: 0.8, fm: 0.4, d: 0.35, s: 0, r: 0.4, m1src: 3, m1dst: 2, m1amt: 0.6, fd: 0.2, cutoff: 12000, key: 0.5, vol: 1 } },
  { name: 'Bell', params: { posA: 0, posB: 0, semiB: 36, fineB: 4, fm: 0.42, m1src: 3, m1dst: 4, m1amt: 0.2, fd: 1.2, d: 2.2, s: 0, r: 1.8, cutoff: 14000, vol: -8 } },
  { name: 'Glass Pluck', params: { tableA: 10, posA: 0.7, unison: 2, detune: 8, d: 0.7, s: 0, r: 0.8, cutoff: 5000, fenv: 24, fd: 0.3, m1src: 3, m1dst: 2, m1amt: 0.4, vol: -6 } },
  { name: 'Wide Supersaw', params: { posA: 0.66, unison: 7, detune: 24, width: 1, levelB: 0.5, posB: 0.66, semiB: 12, cutoff: 12000, res: 1, s: 0.9, r: 0.35, a: 0.01, vol: -14 } },
  { name: 'Sync Lead', params: { posA: 0.66, sync: 3.2, unison: 3, detune: 10, cutoff: 9000, s: 0.85, r: 0.2, mono: 1, glide: 0.06, l1rate: 5.5, m1src: 1, m1dst: 1, m1amt: 0.012, m2src: 3, m2dst: 0, m2amt: 0.2, vol: -9 } },
  { name: 'Drifting Pad', params: { tableA: 11, posA: 0.5, unison: 6, detune: 18, width: 1, tableB: 2, posB: 0.3, levelB: 0.35, ftype: 1, cutoff: 1500, res: 2, a: 1.2, d: 2, s: 0.85, r: 2.6, l1shape: 6, l1rate: 0.25, m1src: 1, m1dst: 2, m1amt: 0.5, m2src: 2, m2dst: 0, m2amt: 0.25, m3src: 1, m3dst: 3, m3amt: 0.4, l2rate: 0.09, vol: -5 } },
  { name: 'Choir of Machines', params: { tableA: 2, posA: 0.2, unison: 5, detune: 20, ftype: 7, cutoff: 700, res: 14, noise: 0.08, ntype: 1, a: 0.5, s: 0.9, r: 1.5, l1rate: 0.13, m1src: 1, m1dst: 0, m1amt: 0.4, m2src: 2, m2dst: 2, m2amt: 0.5, vol: -11 } },
  { name: 'Dark Drone', params: { tableA: 5, posA: 0.12, unison: 4, detune: 30, tableB: 11, posB: 0.4, semiB: -12, levelB: 0.7, ftype: 6, cutoff: 200, res: 14, a: 2.5, s: 1, r: 4, drive: 6, l1shape: 6, l1rate: 0.11, m1src: 1, m1dst: 2, m1amt: 0.4, m2src: 2, m2dst: 0, m2amt: 0.3, l2rate: 0.05, vol: -5 } },
  { name: 'Scream Lead', params: { tableA: 7, posA: 0.4, tableB: 0, posB: 0.66, bcut: 0.3, ftype: 2, cutoff: 2600, res: 14, drive: 20, unison: 2, s: 1, r: 0.12, mono: 1, glide: 0.08, l1rate: 0.7, m1src: 1, m1dst: 2, m1amt: 0.4, vol: -8 } },
  { name: 'Digital Noise Hat', params: { levelA: 0, noise: 1, ntype: 3, ftype: 3, cutoff: 6500, res: 5, d: 0.05, s: 0, r: 0.04, vol: 4 } },
  { name: 'Siren', params: { posA: 0.8, unison: 2, detune: 9, l1shape: 1, l1rate: 0.5, m1src: 1, m1dst: 1, m1amt: 0.29, ftype: 4, cutoff: 1800, res: 4, s: 1, r: 0.3, mono: 1, vol: -7 } },
  { name: 'Riser', params: { posA: 0.66, unison: 6, detune: 40, noise: 0.5, a: 4, s: 1, r: 0.3, penv: -24, ptime: 5, cutoff: 500, fenv: 60, fa: 6, fs: 1, res: 6, vol: -4 } },
]

export const KICK_PRESETS: Preset[] = [
  { name: 'Clean Techno', params: {} },
  { name: 'Industrial', params: { freq: 47, sweep: 48, fall: 0.02, hold: 0.08, decay: 0.3, dtype: 1, dist: 14, dmix: 0.75, tone: 6500, click: 0.5, clickHz: 2600, body: 0.3, rumble: 0.35, vol: -5 } },
  { name: 'Warehouse', params: { freq: 45, sweep: 44, hold: 0.1, decay: 0.38, drive: 12, dtype: 4, dist: 18, dmix: 0.6, tone: 5000, click: 0.4, rumble: 0.6, rdecay: 1.8, rdrive: 20, vol: -5 } },
  { name: 'Rumble', params: { freq: 46, decay: 0.24, rumble: 0.85, rdecay: 2, rtone: 95, rdrive: 18, rduck: 0.5, tone: 9000, vol: -4 } },
  { name: 'Hard Distorted', params: { freq: 50, sweep: 56, fall: 0.03, curve: 0.6, hold: 0.14, decay: 0.34, drive: 20, dtype: 1, dist: 30, dmix: 0.9, tone: 7500, click: 0.6, bend: 12, bendT: 0.12, vol: -7 } },
  { name: 'Gabber', params: { freq: 52, sweep: 60, fall: 0.05, curve: 0.5, bend: 20, bendT: 0.2, hold: 0.22, decay: 0.3, drive: 26, dtype: 4, dist: 36, tone: 9000, click: 0.5, vol: -9 } },
  { name: 'Hardgroove', params: { freq: 55, sweep: 36, fall: 0.012, hold: 0.03, decay: 0.2, click: 0.5, clickHz: 5200, body: 0.35, bodyT: 0.04, drive: 10, dtype: 3, dist: 8 } },
  { name: 'Hypnotic Deep', params: { freq: 44, sweep: 28, fall: 0.014, decay: 0.26, click: 0.15, clickHz: 1800, tone: 3500, drive: 3, rumble: 0.25, rtone: 80 } },
  { name: '909 Style', params: { freq: 50, sweep: 30, fall: 0.022, curve: 1, bend: 5, decay: 0.35, click: 0.45, ctype: 0, clickHz: 4500, clickT: 0.003, drive: 4 } },
  { name: '808 Style', params: { freq: 45, sweep: 20, fall: 0.008, bend: 2, hold: 0.05, decay: 1.5, click: 0.12, ctype: 1, clickHz: 1200, body: 0, drive: 3, gated: 1 } },
  { name: 'House', params: { freq: 54, sweep: 33, fall: 0.015, decay: 0.24, body: 0.3, click: 0.4, clickHz: 4000, tone: 11000 } },
  { name: 'Metal Kick', params: { freq: 48, sweep: 50, ctype: 2, click: 0.7, clickHz: 900, clickT: 0.015, dtype: 2, dist: 10, dmix: 0.5, tone: 8000, vol: -5 } },
  { name: 'Sub Boom', params: { freq: 38, sweep: 30, fall: 0.04, hold: 0.2, decay: 2.6, click: 0.1, body: 0, tone: 1500, drive: 8 } },
]

EFFECT_PRESETS.push(
  { name: 'Bass Grit', type: 'multidist', params: { type: 1, lo: 120, dLow: 0, dMid: 20, dHigh: 14, gHigh: -4, mix: 0.7 } },
  { name: 'Destroy', type: 'multidist', params: { type: 4, dLow: 12, dMid: 34, dHigh: 28, gHigh: -5 } },
  { name: 'Warehouse PA', type: 'multidist', params: { type: 2, lo: 90, hi: 1800, dLow: 8, dMid: 18, dHigh: 6, gHigh: -8 } },
  { name: 'Broken Speaker', type: 'multidist', params: { type: 5, dMid: 24, dHigh: 20, gLow: -12, gHigh: -10 } },
  { name: 'In Your Face', type: 'multicomp', params: { ratio: 10, up: 0.8, attack: 0.02, release: 0.08, tLow: -26, tMid: -26, tHigh: -30, mix: 0.6 } },
  { name: 'Drum Glue', type: 'multicomp', params: { ratio: 2.5, attack: 0.015, release: 0.15, tLow: -18, tMid: -20, tHigh: -24 } },
  { name: 'Worn Cassette', type: 'tape', params: { drive: 9, wow: 0.7, flutter: 0.7, age: 0.8, hiss: 0.3 } },
  { name: 'Mix Tape', type: 'tape', params: { drive: 3, wow: 0.05, flutter: 0.05, age: 0.1, bump: 0.3 } },
  { name: 'Warehouse Space', type: 'convolution', params: { space: 4, mix: 0.35, low: 200 } },
  { name: 'Reverse Swell', type: 'convolution', params: { space: 9, mix: 0.6, low: 250 } },
  { name: 'Oil Tank', type: 'convolution', params: { space: 6, mix: 0.4 } },
  { name: 'Endless Air', type: 'convolution', params: { space: 11, mix: 0.5, low: 300 } },
  { name: 'Cloud', type: 'granular', params: { size: 0.25, density: 8, spray: 0.9, spread: 1, feedback: 0.35, mix: 0.6 } },
  { name: 'Octave Shimmer', type: 'granular', params: { size: 0.18, density: 6, pitch: 12, spray: 0.4, feedback: 0.5, mix: 0.45 } },
  { name: 'Glitch Scatter', type: 'granular', params: { size: 0.03, density: 1.2, spray: 0.5, reverse: 0.4, random: 0.4, spread: 1, mix: 0.7 } },
  { name: 'Detuned Metal', type: 'shifter', params: { hz: 37, feedback: 0.5, spread: 1, mix: 0.6 } },
  { name: 'Robot', type: 'shifter', params: { mode: 1, hz: 60 } },
  { name: 'Minor Strings', type: 'resonator', params: { note: 45, chord: 2, decay: 3, mix: 0.5 } },
  { name: 'Scrap Metal', type: 'resonator', params: { note: 57, chord: 6, decay: 0.6, tone: 9000, mix: 0.55 } },
  { name: 'More Snap', type: 'transient', params: { attack: 9, sustain: -4 } },
  { name: 'Dry Out', type: 'transient', params: { attack: 2, sustain: -15 } },
  { name: 'Stutter Fill', type: 'stutter', params: { time: 2 } },
  { name: 'Tape Stop Roll', type: 'stutter', params: { time: 5, fall: -3, fade: 0.2 } },
)

/** What can be picked by name for a device. */
export const presetsFor = (type: string): Preset[] =>
  type === 'synth' ? SYNTH_PRESETS : type === 'wave' ? WAVE_PRESETS : type === 'kick' ? KICK_PRESETS : EFFECT_PRESETS.filter((p) => p.type === type)
