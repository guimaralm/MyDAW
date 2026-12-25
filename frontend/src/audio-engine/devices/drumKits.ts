/**
 * Every drum sound is computed sample by sample instead of loaded: no downloads, no licences,
 * and the same hit comes out identically live and in an export (the noise is seeded).
 * The "Nave" kit is a port of the drum voices in Pajarracum's audio.js.
 */
export interface PadInfo {
  pitch: number
  name: string
  /** Pads sharing a group cut each other off (open hat / closed hat). */
  choke?: number
}

/** General MIDI positions, so imported MIDI drums land on the right pad. */
export const PADS: PadInfo[] = [
  { pitch: 36, name: 'Kick' },
  { pitch: 37, name: 'Rim' },
  { pitch: 38, name: 'Snare' },
  { pitch: 39, name: 'Clap' },
  { pitch: 40, name: 'Snare 2' },
  { pitch: 41, name: 'Tom Low' },
  { pitch: 42, name: 'Hat Closed', choke: 1 },
  { pitch: 43, name: 'Perc' },
  { pitch: 44, name: 'Hat Pedal', choke: 1 },
  { pitch: 45, name: 'Tom Mid' },
  { pitch: 46, name: 'Hat Open', choke: 1 },
  { pitch: 47, name: 'Shaker' },
  { pitch: 48, name: 'Tom High' },
  { pitch: 49, name: 'Crash' },
  { pitch: 50, name: 'Cowbell' },
  { pitch: 51, name: 'Ride' },
]

/** General MIDI percussion without a pad of its own, and the pad that comes closest. */
const STAND_IN: Record<number, number> = {
  35: 36, 52: 49, 53: 51, 54: 47, 55: 49, 56: 50, 57: 49, 58: 47, 59: 51, 60: 43, 61: 43, 62: 43, 63: 43, 64: 43,
  65: 48, 66: 45, 67: 50, 68: 50, 69: 47, 70: 47, 75: 37, 76: 37, 77: 37, 80: 51, 81: 51, 82: 47,
}
export const nearestPad = (pitch: number): number => STAND_IN[pitch] ?? pitch

/** Pads that stray from General MIDI (percussion, shaker, cowbell), as pad → standard pitch. */
const TO_GM: Record<number, number> = { 43: 64, 47: 70, 50: 56 }
/** Standard pitches that would land on one of those: toms. */
const FROM_GM: Record<number, number> = { 43: 41, 47: 45, 50: 48, 64: 43, 70: 47, 56: 50 }
export const padToGm = (pitch: number): number => TO_GM[pitch] ?? pitch
export const gmToPad = (pitch: number): number => FROM_GM[pitch] ?? pitch

type Voice = (t: number, noise: () => number) => number
interface Sound {
  dur: number
  /** Builds a fresh voice, because most voices keep oscillator phase or filter state. */
  make: (sr: number) => Voice
}

const TAU = Math.PI * 2
const decay = (t: number, tau: number) => Math.exp(-t / tau)
const sat = (x: number, k: number) => Math.tanh(x * k) / Math.tanh(k)

function highpass(sr: number, freq: number): (x: number) => number {
  const a = Math.exp((-TAU * freq) / sr)
  let x1 = 0
  let y1 = 0
  return (x) => {
    y1 = a * (y1 + x - x1)
    x1 = x
    return y1
  }
}
/** Two-pole resonant band-pass. */
function bandpass(sr: number, freq: number, q: number): (x: number) => number {
  const w = (TAU * freq) / sr
  const alpha = Math.sin(w) / (2 * q)
  const a0 = 1 + alpha
  const b = alpha / a0
  const a1 = (-2 * Math.cos(w)) / a0
  const a2 = (1 - alpha) / a0
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  return (x) => {
    const y = b * (x - x2) - a1 * y1 - a2 * y2
    x2 = x1
    x1 = x
    y2 = y1
    y1 = y
    return y
  }
}

function kick(o: { f: number; sweep: number; sweepT: number; tau: number; drive: number; click: number; dur: number }): Sound {
  return {
    dur: o.dur,
    make: (sr) => {
      let phase = 0
      return (t, noise) => {
        phase += (o.f + o.f * o.sweep * decay(t, o.sweepT)) / sr
        return sat(Math.sin(TAU * phase) * decay(t, o.tau) + noise() * o.click * decay(t, 0.003), o.drive) * 0.95
      }
    },
  }
}

/** Pajarracum's kick: a three-stage sweep into a shaper, plus a mid body audible on a laptop. */
const naveKick: Sound = {
  dur: 0.5,
  make: (sr) => {
    const f = 47.4
    let phase = 0
    let body = 0
    return (t, noise) => {
      const freq = t < 0.022 ? f * 7 * Math.pow(2 / 7, t / 0.022) : t < 0.1 ? f * 2 * Math.pow(0.5, (t - 0.022) / 0.078) : f
      phase += freq / sr
      const env = t < 0.03 ? 1 : Math.pow(0.0008, (t - 0.03) / 0.34)
      const bodyF = t < 0.05 ? 420 * Math.pow(150 / 420, t / 0.05) : 110 + 40 * decay(t - 0.05, 0.04)
      body += bodyF / sr
      const tri = 1 - 4 * Math.abs(((body + 0.25) % 1) - 0.5)
      const click = noise() * 0.6 * Math.pow(0.0017, Math.min(1, t / 0.016))
      return sat((Math.sin(TAU * phase) * env + click) * 1.8, 1.6) * 0.85 + tri * 0.32 * Math.pow(0.002, Math.min(1, t / 0.17))
    }
  },
}

function snare(o: { f: number; tone: number; toneT: number; noise: number; noiseT: number; hp: number; dur: number }): Sound {
  return {
    dur: o.dur,
    make: (sr) => {
      const hp = highpass(sr, o.hp)
      let phase = 0
      return (t, noise) => {
        phase += (o.f * (1 + 0.6 * decay(t, 0.012))) / sr
        const tone = (Math.sin(TAU * phase) + 0.5 * Math.sin(TAU * phase * 1.78)) * decay(t, o.toneT) * o.tone
        return sat(tone + hp(noise()) * o.noise * decay(t, o.noiseT), 1.5) * 0.8
      }
    },
  }
}

function clap(freq: number, tail: number): Sound {
  return {
    dur: tail * 5 + 0.05,
    make: (sr) => {
      const bp = bandpass(sr, freq, 1.1)
      return (t, noise) => {
        let env = 0
        for (const at of [0, 0.011, 0.023]) if (t >= at && t < at + 0.011) env = Math.exp(-(t - at) / 0.005)
        if (t >= 0.034) env = decay(t - 0.034, tail)
        return sat(bp(noise()) * env * 3.4, 1.4) * 0.8
      }
    },
  }
}

const METAL = [205.3, 304.4, 369.6, 522.7, 540, 800]
function metal(o: { tau: number; hp: number; noise: number; pitch: number; gain: number; dur: number }): Sound {
  return {
    dur: o.dur,
    make: (sr) => {
      const hp = highpass(sr, o.hp)
      const hp2 = highpass(sr, o.hp)
      return (t, noise) => {
        let s = 0
        for (const f of METAL) s += (t * f * 1.9 * o.pitch) % 1 < 0.5 ? 1 : -1
        return hp2(hp(s / 9 + noise() * o.noise)) * decay(t, o.tau) * o.gain
      }
    },
  }
}

function tom(f: number, tau: number): Sound {
  return {
    dur: tau * 5,
    make: (sr) => {
      let phase = 0
      return (t, noise) => {
        phase += (f * (1 + 0.7 * decay(t, 0.03))) / sr
        return sat(Math.sin(TAU * phase) * decay(t, tau) + noise() * 0.12 * decay(t, 0.01), 1.4) * 0.8
      }
    },
  }
}

const rim: Sound = {
  dur: 0.08,
  make: () => (t) => sat((Math.sin(TAU * 1720 * t) + Math.sin(TAU * 540 * t)) * decay(t, 0.008), 2) * 0.7,
}
const shaker: Sound = {
  dur: 0.16,
  make: (sr) => {
    const hp = highpass(sr, 6000)
    return (t, noise) => hp(noise()) * Math.min(1, t / 0.02) * decay(t, 0.035) * 0.7
  },
}
const cowbell: Sound = {
  dur: 0.5,
  make: (sr) => {
    const bp = bandpass(sr, 900, 1.5)
    return (t) => bp(((t * 540) % 1 < 0.5 ? 1 : -1) + ((t * 800) % 1 < 0.5 ? 1 : -1)) * (0.6 * decay(t, 0.02) + 0.4 * decay(t, 0.12))
  },
}
/** FM percussion, also from Pajarracum. */
function fmPerc(f: number, d: number): Sound {
  return {
    dur: d * 1.2,
    make: (sr) => {
      let phase = 0
      return (t) => {
        const mod = Math.sin(TAU * f * 1.414 * t) * f * 1.6 * Math.pow(0.004, Math.min(1, t / (d * 0.6)))
        phase += (f * (1 + 0.25 * decay(t, 0.012)) + mod) / sr
        return Math.sin(TAU * phase) * Math.pow(0.0024, t / d) * 0.6
      }
    },
  }
}

const common: Record<number, Sound> = {
  37: rim,
  41: tom(82, 0.2),
  45: tom(120, 0.17),
  47: shaker,
  48: tom(170, 0.14),
  49: metal({ tau: 0.55, hp: 4200, noise: 0.6, pitch: 1.1, gain: 0.75, dur: 2.4 }),
  50: cowbell,
  51: metal({ tau: 0.4, hp: 5600, noise: 0.15, pitch: 1.3, gain: 0.7, dur: 1.8 }),
}

const hats = (closed: number, open: number, hp: number, noise: number, pitch = 1): Record<number, Sound> => ({
  42: metal({ tau: closed, hp, noise, pitch, gain: 0.95, dur: closed * 7 }),
  44: metal({ tau: closed * 0.7, hp: hp * 1.1, noise, pitch, gain: 0.8, dur: closed * 5 }),
  46: metal({ tau: open, hp: hp * 0.9, noise, pitch, gain: 0.8, dur: open * 6 }),
})

/** Index-matched to the drum rack's "kit" options. */
const KITS: Record<number, Sound>[] = [
  {
    ...common,
    ...hats(0.022, 0.09, 6400, 0.42),
    36: naveKick,
    38: snare({ f: 190, tone: 0.6, toneT: 0.07, noise: 0.9, noiseT: 0.09, hp: 1500, dur: 0.5 }),
    39: clap(1350, 0.045),
    40: snare({ f: 240, tone: 0.4, toneT: 0.05, noise: 1.1, noiseT: 0.06, hp: 2500, dur: 0.35 }),
    43: fmPerc(360, 0.16),
  },
  {
    ...common,
    ...hats(0.03, 0.16, 7000, 0.05),
    36: kick({ f: 46, sweep: 2.2, sweepT: 0.018, tau: 0.34, drive: 1.3, click: 0.1, dur: 1.4 }),
    38: snare({ f: 178, tone: 0.75, toneT: 0.09, noise: 0.6, noiseT: 0.08, hp: 1200, dur: 0.5 }),
    39: clap(1100, 0.06),
    40: snare({ f: 220, tone: 0.5, toneT: 0.06, noise: 0.8, noiseT: 0.13, hp: 1800, dur: 0.6 }),
    43: fmPerc(260, 0.22),
  },
  {
    ...common,
    ...hats(0.026, 0.13, 6800, 0.5, 1.15),
    36: kick({ f: 51, sweep: 4.6, sweepT: 0.022, tau: 0.16, drive: 2, click: 0.5, dur: 0.75 }),
    38: snare({ f: 200, tone: 0.55, toneT: 0.06, noise: 1, noiseT: 0.11, hp: 1600, dur: 0.6 }),
    39: clap(1250, 0.075),
    40: snare({ f: 260, tone: 0.5, toneT: 0.04, noise: 1.1, noiseT: 0.07, hp: 2600, dur: 0.4 }),
    43: fmPerc(420, 0.12),
  },
  {
    ...common,
    ...hats(0.018, 0.075, 7600, 0.8, 1.3),
    36: kick({ f: 54, sweep: 7, sweepT: 0.02, tau: 0.2, drive: 7, click: 0.8, dur: 0.8 }),
    38: snare({ f: 215, tone: 0.9, toneT: 0.05, noise: 1.6, noiseT: 0.08, hp: 1400, dur: 0.45 }),
    39: clap(1500, 0.05),
    40: snare({ f: 330, tone: 0.8, toneT: 0.05, noise: 1.2, noiseT: 0.05, hp: 3000, dur: 0.3 }),
    43: fmPerc(560, 0.18),
  },
]

/**
 * Peak level per pad, so every kit arrives balanced: filtered metal comes out far quieter than a
 * kick, and by a different amount in each kit.
 */
const LEVELS: Record<number, number> = { 36: 0.92, 38: 0.7, 40: 0.65, 39: 0.6, 42: 0.32, 44: 0.22, 46: 0.32, 47: 0.3, 49: 0.42, 51: 0.26 }
const DEFAULT_LEVEL = 0.55

const cache = new Map<string, AudioBuffer>()

export function drumBuffer(ctx: BaseAudioContext, kit: number, pitch: number): AudioBuffer | null {
  const sound = KITS[kit]?.[pitch]
  if (!sound) return null
  const key = `${kit}|${pitch}|${ctx.sampleRate}`
  const hit = cache.get(key)
  if (hit) return hit

  const sr = ctx.sampleRate
  const buffer = ctx.createBuffer(1, Math.ceil(sound.dur * sr), sr)
  const data = buffer.getChannelData(0)
  let seed = 1 + pitch * 7919
  const noise = () => {
    seed = (seed * 1664525 + 1013904223) | 0
    return seed / 2147483648
  }
  const voice = sound.make(sr)
  const fade = Math.min(data.length, Math.floor(sr * 0.004))
  let peak = 1e-6
  for (let i = 0; i < data.length; i++) {
    // Ramp the last few milliseconds to zero so a truncated tail never clicks.
    data[i] = voice(i / sr, noise) * Math.min(1, (data.length - i) / fade)
    peak = Math.max(peak, Math.abs(data[i]))
  }
  const gain = (LEVELS[pitch] ?? DEFAULT_LEVEL) / peak
  for (let i = 0; i < data.length; i++) data[i] *= gain
  cache.set(key, buffer)
  return buffer
}
