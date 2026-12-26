import type { Device, Zone } from '../../types/project'
import { dbToLin, midiToHz } from '../../lib/music'
import { bufferCache } from '../bufferCache'
import { PADS, drumBuffer, nearestPad } from './drumKits'
import { padValue, paramValue } from './params'
import { loopFaded, reversed, sliceAt } from './sampleTricks'
import { createKick, createWave, shelve, workletVoice } from './voices'
import { RECORDED, recorded, recordedFile, recordedKit, regionsFor, type Region } from './recorded'

export interface Voice {
  /** Let go of the key: the release phase starts at `when`. */
  release(when: number): void
  /** Silence at `when` without a release (transport stopped, voice stolen). */
  kill(when: number): void
}

/** What one note does differently from the rest. */
export interface NoteOwn {
  /** Parameters for this note only. */
  locks?: Record<string, number>
  /** Seconds from its start, and semitones. */
  bend?: [number, number][]
}
export const withLocks = (device: Device, own?: NoteOwn): Device => (own?.locks ? { ...device, params: { ...device.params, ...own.locks } } : device)
/** Draw a note's bend on a parameter; `scale` is what one semitone is worth there. */
export function drawBend(param: AudioParam | undefined, own: NoteOwn | undefined, when: number, scale = 100, base = 0): void {
  if (!param || !own?.bend?.length) return
  own.bend.forEach(([t, semitones], i) => {
    if (i === 0) param.setValueAtTime(base + semitones * scale, when)
    param.linearRampToValueAtTime(base + semitones * scale, when + Math.max(t, i ? 0.001 : 0))
  })
}

export interface InstrumentNode {
  output: GainNode
  update(device: Device): void
  set(param: string, value: number, when: number): void
  setBpm?(bpm: number, when: number): void
  noteOn(pitch: number, velocity: number, when: number, own?: NoteOwn): Voice
  dispose(): void
}

const REF_HZ = 440
const SILENT: Voice = { release() {}, kill() {} }
const toCents = (hz: number) => 1200 * Math.log2(hz / REF_HZ)
const WAVES: OscillatorType[] = ['sine', 'triangle', 'sawtooth', 'square']

/** Smooth, except in the first instant of an offline render where the value must already be there. */
export function glideTo(param: AudioParam, value: number, when: number, tc = 0.012): void {
  if (when <= 0) param.setValueAtTime(value, 0)
  else param.setTargetAtTime(value, when, tc)
}

/** ADSR on a param. Linear attack, exponential decay and release. */
class Envelope {
  private param: AudioParam
  private start: number
  private peak: number
  private a: number
  private r: number

  constructor(param: AudioParam, start: number, peak: number, a: number, d: number, s: number, r: number) {
    this.param = param
    this.start = start
    this.peak = peak
    this.a = Math.max(0.001, a)
    this.r = r
    param.setValueAtTime(0, start)
    param.linearRampToValueAtTime(peak, start + this.a)
    param.setTargetAtTime(peak * s, start + this.a, Math.max(0.001, d / 3))
  }

  release(when: number): void {
    const t = Math.max(when, this.start + 0.0005)
    this.param.cancelScheduledValues(t)
    if (t < this.start + this.a) {
      // Released mid-attack: cancelling removed the ramp, so redraw the part that was reached.
      this.param.linearRampToValueAtTime((this.peak * (t - this.start)) / this.a, t)
    }
    this.param.setTargetAtTime(0, t, Math.max(0.001, this.r / 4))
  }
}

const noiseBuffers = new WeakMap<BaseAudioContext, AudioBuffer>()
function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  let buffer = noiseBuffers.get(ctx)
  if (!buffer) {
    buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    let seed = 22222
    for (let i = 0; i < data.length; i++) {
      seed = (seed * 1664525 + 1013904223) | 0
      data[i] = seed / 2147483648
    }
    noiseBuffers.set(ctx, buffer)
  }
  return buffer
}

function createSynth(ctx: BaseAudioContext, initial: Device): InstrumentNode {
  let device = initial
  const output = ctx.createGain()
  // Shared control signals: turning a knob or drawing automation moves notes already sounding.
  const constant = (v: number) => {
    const c = ctx.createConstantSource()
    c.offset.value = v
    c.start()
    return c
  }
  const cutoff = constant(toCents(paramValue(device, 'cutoff')))
  const resonance = constant(paramValue(device, 'res'))
  const lfo = ctx.createOscillator()
  const lfoPitch = ctx.createGain()
  const lfoCut = ctx.createGain()
  lfo.connect(lfoPitch)
  lfo.connect(lfoCut)
  lfo.start()

  const live = new Map<string, number>()
  let last: { pitch: number; voice: Voice } | null = null

  const node: InstrumentNode = {
    output,
    update(next) {
      device = next
    },
    set(param, value, when) {
      live.set(param, value)
      if (param === 'cutoff') glideTo(cutoff.offset, toCents(value), when)
      else if (param === 'res') glideTo(resonance.offset, value, when)
      else if (param === 'lfoRate') glideTo(lfo.frequency, value, when)
      else if (param === 'lfoPitch') glideTo(lfoPitch.gain, value, when)
      else if (param === 'lfoCut') glideTo(lfoCut.gain, value * 100, when)
      else if (param === 'vol') glideTo(output.gain, dbToLin(value), when)
    },
    noteOn(pitch, velocity, when, own) {
      const p = (id: string) => own?.locks?.[id] ?? live.get(id) ?? paramValue(device, id)
      const mono = p('mono') === 1
      const glide = p('glide')
      const glideFrom = mono && glide > 0 && last ? last.pitch : null
      if (mono) last?.voice.kill(when)

      const gate = ctx.createGain()
      const amp = ctx.createGain()
      amp.gain.value = 0
      const filter = ctx.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.value = REF_HZ
      // A note with its own cutoff doesn't listen to the shared one.
      const shared = [...(own?.locks?.cutoff === undefined ? [[cutoff, filter.detune] as const] : []), ...(own?.locks?.res === undefined ? [[resonance, filter.Q] as const] : [])]
      filter.detune.value = own?.locks?.cutoff === undefined ? 0 : toCents(own.locks.cutoff)
      filter.Q.value = own?.locks?.res ?? 0
      for (const [from, to] of shared) from.connect(to)
      lfoCut.connect(filter.detune)
      filter.connect(amp).connect(gate).connect(output)

      const sources: AudioScheduledSourceNode[] = []
      const mixer = (level: number) => {
        const g = ctx.createGain()
        g.gain.value = level
        g.connect(filter)
        return g
      }
      const osc = (type: OscillatorType, offset: number, cents: number, dest: AudioNode) => {
        const o = ctx.createOscillator()
        o.type = type
        const f = midiToHz(pitch + offset)
        if (glideFrom === null) o.frequency.value = f
        else {
          o.frequency.setValueAtTime(midiToHz(glideFrom + offset), when)
          o.frequency.exponentialRampToValueAtTime(f, when + glide)
        }
        o.detune.value = cents
        drawBend(o.detune, own, when, 100, cents)
        lfoPitch.connect(o.detune)
        o.connect(dest)
        o.start(when)
        sources.push(o)
      }

      const unison = Math.round(p('unison'))
      const main = mixer(0.5 / Math.sqrt(unison))
      for (let i = 0; i < unison; i++) {
        const spread = unison === 1 ? 0 : (i / (unison - 1)) * 2 - 1
        let dest: AudioNode = main
        if (unison > 1) {
          const pan = ctx.createStereoPanner()
          pan.pan.value = spread * 0.7
          pan.connect(main)
          dest = pan
        }
        osc(WAVES[p('osc1')], 0, spread * p('spread'), dest)
      }
      if (p('mix2') > 0) osc(WAVES[p('osc2')], p('semi2'), p('fine2'), mixer(p('mix2') * 0.5))
      if (p('sub') > 0) osc('sine', -12, 0, mixer(p('sub') * 0.7))
      if (p('noise') > 0) {
        const n = ctx.createBufferSource()
        n.buffer = noiseBuffer(ctx)
        n.loop = true
        n.connect(mixer(p('noise') * 0.5))
        n.start(when)
        sources.push(n)
      }

      const env = ctx.createConstantSource()
      env.offset.value = 0
      env.connect(filter.detune)
      env.start(when)
      sources.push(env)

      const releaseTime = p('r')
      const ampEnv = new Envelope(amp.gain, when, velocity * velocity * 0.75 + velocity * 0.25, p('a'), p('d'), p('s'), releaseTime)
      const filterEnv = new Envelope(env.offset, when, p('fenv') * 100 * (0.5 + velocity / 2), p('fa'), p('fd'), p('fs'), releaseTime)

      const stopAll = (t: number) => sources.forEach((s) => s.stop(t))
      sources[0].onended = () => {
        for (const [from, to] of shared) from.disconnect(to)
        lfoCut.disconnect(filter.detune)
        for (const s of sources) if (s instanceof OscillatorNode) lfoPitch.disconnect(s.detune)
        gate.disconnect()
      }

      const voice: Voice = {
        release(t) {
          ampEnv.release(t)
          filterEnv.release(t)
          stopAll(Math.max(t, when) + releaseTime * 2 + 0.05)
        },
        kill(t) {
          gate.gain.setTargetAtTime(0, Math.max(t, when), 0.003)
          stopAll(Math.max(t, when) + 0.03)
        },
      }
      last = { pitch, voice }
      return voice
    },
    dispose() {
      for (const s of [cutoff, resonance, lfo]) s.stop()
      output.disconnect()
    },
  }
  return node
}

function createDrums(ctx: BaseAudioContext, initial: Device): InstrumentNode {
  let device = initial
  const output = ctx.createGain()
  const choke = new Map<number, Voice>()
  const loadKit = () => {
    const file = recordedKit(Math.round(paramValue(device, 'kit')))
    if (file) recorded.request(file)
  }
  loadKit()
  /** The sound of a pad in the chosen kit, and how loud to play it. */
  const sound = (pitch: number): { buffer: AudioBuffer; gain: number } | null => {
    const kit = Math.round(paramValue(device, 'kit'))
    const file = recordedKit(kit)
    if (file) {
      const bank = recorded.get(file)
      const keyed = (key: number) => bank?.regions.find((r) => r.k[0] === key)
      const region = keyed(pitch) ?? keyed(nearestPad(pitch))
      return bank && region ? { buffer: bank.buffers[region.s], gain: region.g } : null
    }
    const buffer = drumBuffer(ctx, kit, nearestPad(pitch))
    return buffer && { buffer, gain: 1 }
  }
  return {
    output,
    update(next) {
      device = next
      loadKit()
    },
    set(param, value, when) {
      if (param === 'vol') glideTo(output.gain, dbToLin(value), when)
    },
    noteOn(pitch, velocity, when, own) {
      const pad = (id: string) => own?.locks?.[id] ?? padValue(device, pitch, id)
      const sample = device.pads?.[pitch]
      const loaded = sample && bufferCache.get(sample.bufferId)
      const hit = loaded ? { buffer: loaded, gain: 1 } : sound(pitch)
      if (!hit) return SILENT
      const { buffer } = hit

      const source = ctx.createBufferSource()
      source.buffer = buffer
      const rate = Math.pow(2, pad('tune') / 12)
      source.playbackRate.value = rate
      drawBend(source.detune, own, when)
      const gain = ctx.createGain()
      const level = hit.gain * velocity * velocity * dbToLin(pad('vol'))
      gain.gain.setValueAtTime(level, when)
      const length = buffer.duration / rate
      const decay = pad('decay')
      if (decay < 1) gain.gain.setTargetAtTime(0, when + 0.005, Math.max(0.004, (length * decay) / 4))
      const pan = ctx.createStereoPanner()
      pan.pan.value = pad('pan')
      source.connect(gain).connect(pan).connect(output)
      source.start(when)
      source.onended = () => pan.disconnect()

      const voice: Voice = {
        release() {}, // drums ring out regardless of note length
        kill(t) {
          gain.gain.cancelScheduledValues(t)
          gain.gain.setTargetAtTime(0, t, 0.004)
          source.stop(t + 0.04)
        },
      }
      const group = PADS.find((p) => p.pitch === nearestPad(pitch))?.choke
      if (group) {
        choke.get(group)?.kill(when)
        choke.set(group, voice)
      }
      return voice
    },
    dispose() {
      output.disconnect()
    },
  }
}

/** The recording for a note. Where several fit equally, they take turns. */
function pickZone(zones: Zone[] | undefined, pitch: number, velocity: number, turns: Map<string, number>): Zone | undefined {
  if (!zones?.length) return undefined
  const fits = (key: number) => zones.filter((z) => key >= z.lo && key <= z.hi && velocity >= z.velLo - 1e-6 && velocity <= z.velHi + 1e-6)
  let found = fits(pitch)
  // Outside what was recorded: the closest one, stretched.
  if (!found.length) {
    const near = [...zones].sort((a, b) => Math.abs(a.root - pitch) - Math.abs(b.root - pitch) || Math.abs(a.velHi - velocity) - Math.abs(b.velHi - velocity))[0]
    found = [near]
  }
  const key = found.map((z) => z.bufferId).join()
  const turn = turns.get(key) ?? 0
  turns.set(key, turn + 1)
  return found[turn % found.length]
}

function createSampler(ctx: BaseAudioContext, initial: Device): InstrumentNode {
  let device = initial
  let count = 0
  const turns = new Map<string, number>()
  const output = ctx.createGain()
  const filter = ctx.createBiquadFilter()
  filter.type = 'lowpass'
  filter.connect(output)
  return {
    output,
    update(next) {
      device = next
    },
    set(param, value, when) {
      if (param === 'cutoff') glideTo(filter.frequency, value, when)
      else if (param === 'res') glideTo(filter.Q, value, when)
      else if (param === 'vol') glideTo(output.gain, dbToLin(value), when)
    },
    noteOn(pitch, velocity, when, own) {
      const p = (id: string) => own?.locks?.[id] ?? paramValue(device, id)
      count++
      const zone = pickZone(device.zones, pitch, velocity, turns)
      const id = zone?.bufferId ?? device.bufferId
      const original = id && !(device.zones?.length && !zone) ? bufferCache.get(id) : undefined
      if (!original) return SILENT
      const mode = p('loop')
      const play = p('play')
      const root = zone?.root ?? p('root')
      let start = Math.min(p('start'), p('end') - 0.001) * original.duration
      let end = p('end') * original.duration
      let rate = Math.pow(2, (pitch - root) / 12)
      if (play === 2) {
        // Slices sit on the keyboard from C1 up, at their own pitch.
        const slice = sliceAt(original, start, end, Math.round(p('slices')), p('sliceBy') === 1, pitch - 36)
        if (!slice) return SILENT
        ;[start, end] = slice
        rate = 1
      } else if (p('rand') > 0) start += (end - start) * p('rand') * 0.5 * ((count * 0.618034) % 1) // spread evenly, and the same in an export
      const reverse = p('reverse') === 1

      if (play === 1 || play === 3) {
        const sample = shelve(ctx, `sample:${id}`, () => ({ rate: original.sampleRate, channels: Array.from({ length: original.numberOfChannels }, (_, ch) => original.getChannelData(ch)) }))
        const stretch = play === 1
        return workletVoice(ctx, 'grain-voice', {
          sample, begin: start * original.sampleRate, end: end * original.sampleRate, reverse, rate, velocity, seed: count * 7 + pitch, loop: mode === 2, oneShot: mode === 0,
          bend: own?.bend, speed: p('speed'), size: p('grain'), density: stretch ? 2 : p('density'), spray: stretch ? 0.02 : p('spray'), width: stretch ? 0 : p('gwidth'), a: p('a'), d: p('d'), s: p('s'), r: p('r'),
        }, when, filter)
      }

      let buffer = original
      if (reverse) {
        buffer = reversed(ctx, original)
        ;[start, end] = [original.duration - end, original.duration - start]
      }
      if (mode === 2 && p('xfade') > 0) {
        const faded = loopFaded(ctx, buffer, start, end, p('xfade'))
        buffer = faded.buffer
        end = faded.end
      }
      const source = ctx.createBufferSource()
      source.buffer = buffer
      source.playbackRate.value = rate
      drawBend(source.detune, own, when)
      const amp = ctx.createGain()
      amp.gain.value = 0
      const env = new Envelope(amp.gain, when, velocity, p('a'), p('d'), p('s'), p('r'))
      source.connect(amp).connect(filter)
      if (mode === 2) {
        source.loop = true
        source.loopStart = start
        source.loopEnd = end
        source.start(when, start)
      } else {
        source.start(when, start, end - start)
        // Fade the very end so a sample cut mid-wave doesn't click.
        amp.gain.setTargetAtTime(0, when + Math.max(0.002, (end - start) / rate - 0.006), 0.002)
      }
      source.onended = () => amp.disconnect()
      return {
        release(t) {
          if (mode === 0 || (mode !== 2 && t >= when + (end - start) / rate - 0.006)) return
          env.release(t)
          source.stop(t + p('r') * 2 + 0.05)
        },
        kill(t) {
          amp.gain.cancelScheduledValues(t)
          amp.gain.setTargetAtTime(0, t, 0.003)
          source.stop(t + 0.03)
        },
      }
    },
    dispose() {
      filter.disconnect()
      output.disconnect()
    },
  }
}

/** Fall of 100 dB in `t` seconds, as the time constant of an exponential. */
const fallTc = (t: number) => Math.max(0.004, (t * 20) / (Math.LN10 * 100))

function createRecorded(ctx: BaseAudioContext, initial: Device): InstrumentNode {
  let device = initial
  const output = ctx.createGain()
  const tone = ctx.createBiquadFilter()
  tone.type = 'lowpass'
  tone.connect(output)
  const chosen = () => RECORDED[Math.round(paramValue(device, 'inst'))] as (typeof RECORDED)[number] | undefined
  const fetchIt = () => {
    const sound = chosen()
    if (sound) recorded.request(sound.file)
  }
  fetchIt()

  function play(region: Region, buffer: AudioBuffer, pitch: number, level: number, bright: number, when: number, own?: NoteOwn): Voice {
    const [bankAttack, hold, decay, sustain, release] = region.env
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.playbackRate.value = Math.pow(2, (pitch - region.root) / 12)
    drawBend(source.detune, own, when)
    if (region.loop) {
      source.loop = true
      source.loopStart = region.loop[0]
      source.loopEnd = region.loop[1]
    }
    const amp = ctx.createGain()
    const gate = ctx.createGain()
    const peak = region.g * level
    const attack = Math.max(0.001, bankAttack, paramValue(device, 'a'))
    amp.gain.setValueAtTime(0, when)
    amp.gain.linearRampToValueAtTime(peak, when + attack)
    if (sustain > 0 && peak > 0) {
      amp.gain.setValueAtTime(peak, when + attack + hold)
      amp.gain.exponentialRampToValueAtTime(peak * Math.pow(10, -sustain / 20), when + attack + hold + Math.max(0.005, (decay * sustain) / 100))
    }
    let last: AudioNode = source
    const cutoff = Math.min(region.fc ?? 20000, 20000) * bright
    if (cutoff < 15000) {
      const filter = ctx.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.value = cutoff
      filter.Q.value = -3
      last = last.connect(filter)
    }
    last = last.connect(amp).connect(gate)
    if (region.pan) {
      const pan = ctx.createStereoPanner()
      pan.pan.value = region.pan
      last = last.connect(pan)
    }
    last.connect(tone)
    const exit = last
    source.onended = () => exit.disconnect()
    source.start(when)
    const end = (t: number, tc: number) => {
      const at = Math.max(t, when + 0.003)
      gate.gain.cancelScheduledValues(at)
      gate.gain.setTargetAtTime(0, at, tc)
      source.stop(at + tc * 8)
    }
    return { release: (t) => end(t, fallTc(release * paramValue(device, 'r'))), kill: (t) => end(t, 0.004) }
  }

  return {
    output,
    update(next) {
      device = next
      fetchIt()
    },
    set(param, value, when) {
      if (param === 'tone') glideTo(tone.frequency, value, when)
      else if (param === 'vol') glideTo(output.gain, dbToLin(value), when)
    },
    noteOn(pitch, velocity, when, own) {
      const sound = chosen()
      const bank = sound && recorded.get(sound.file)
      if (!bank) return SILENT
      const { trim } = sound
      // Soft notes are quieter and duller. Dynamics at 0 plays everything at one level.
      const v = 0.8 + (velocity - 0.8) * paramValue(device, 'dyn')
      const level = (v * v * 0.75 + v * 0.25) * dbToLin(trim)
      const bright = Math.pow(2, -2 * (1 - v))
      const voices = regionsFor(bank, pitch, v).map((r) => play(r, bank.buffers[r.s], pitch, level, bright, when, own))
      return { release: (t) => voices.forEach((x) => x.release(t)), kill: (t) => voices.forEach((x) => x.kill(t)) }
    },
    dispose() {
      tone.disconnect()
      output.disconnect()
    },
  }
}

/** Recordings a set of devices needs before an offline render, which can't wait for downloads. */
export async function loadRecordings(devices: (Device | undefined)[]): Promise<void> {
  const files = devices.flatMap((d) => (d && recordedFile(d)) ?? [])
  await Promise.all([...new Set(files)].map((f) => recorded.load(f)))
}

export function createInstrument(ctx: BaseAudioContext, device: Device): InstrumentNode {
  if (device.type === 'drums') return createDrums(ctx, device)
  if (device.type === 'sampler') return createSampler(ctx, device)
  if (device.type === 'recorded') return createRecorded(ctx, device)
  if (device.type === 'wave') return createWave(ctx, device)
  if (device.type === 'kick') return createKick(ctx, device)
  return createSynth(ctx, device)
}
