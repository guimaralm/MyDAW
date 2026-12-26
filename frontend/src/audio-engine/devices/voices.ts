import { dbToLin } from '../../lib/music'
import type { Device } from '../../types/project'
import { cleanImpulse } from './impulses'
import { glideTo, withLocks, drawBend, type InstrumentNode, type NoteOwn, type Voice } from './instruments'
import { deviceDef, paramValue, SYNC_BEATS } from './params'
import { table, TABLES } from './wavetables'

/** Instruments that run in public/worklets/voice-processors.js: one worklet node per note. */

const shelves = new WeakMap<BaseAudioContext, Set<string>>()
/** Hand something big to the audio thread once, for every note to share. */
export function shelve(ctx: BaseAudioContext, key: string, data: () => unknown): string {
  const known = shelves.get(ctx) ?? new Set()
  shelves.set(ctx, known)
  if (!known.has(key)) {
    known.add(key)
    new AudioWorkletNode(ctx, 'shelf', { processorOptions: { key, data: data() } })
  }
  return key
}

/** A note playing on the audio thread. Times are in the context's clock. */
export function workletVoice(ctx: BaseAudioContext, name: string, { bend, ...processorOptions }: Record<string, unknown>, when: number, output: AudioNode, controls?: AudioNode, onEnd?: () => void): Voice {
  const node = new AudioWorkletNode(ctx, name, {
    numberOfInputs: controls ? 1 : 0, outputChannelCount: [2], processorOptions: { ...processorOptions, at: when },
    ...(controls && { channelCount: 18, channelCountMode: 'explicit' as const, channelInterpretation: 'discrete' as const }),
  })
  controls?.connect(node)
  drawBend(node.parameters.get('bend'), { bend: bend as NoteOwn['bend'] }, when, 1)
  node.connect(output)
  const gate = node.parameters.get('gate')!
  node.port.onmessage = () => {
    controls?.disconnect(node)
    node.disconnect()
    node.port.onmessage = null
    onEnd?.()
  }
  return {
    release: (t) => void gate.setValueAtTime(0, Math.max(t, when + 0.002)),
    kill: (t) => {
      const at = Math.max(t, when)
      gate.cancelScheduledValues(at)
      gate.setValueAtTime(-1, at)
    },
  }
}

const values = (device: Device) => Object.fromEntries(deviceDef(device.type).params.map((p) => [p.id, paramValue(device, p.id)]))

/** Order of the live controls. Must match LIVE in voice-processors.js. */
const LIVE = ['posA', 'posB', 'levelA', 'levelB', 'fm', 'ring', 'sub', 'noise', 'cutoff', 'res', 'drive', 'bcut', 'l1rate', 'l2rate', 'm1amt', 'm2amt', 'm3amt', 'm4amt']

export function createWave(ctx: BaseAudioContext, initial: Device): InstrumentNode {
  let device = initial
  let bpm = 120
  let count = 0
  const output = ctx.createGain()
  // One signal per control, shared by all notes: knobs and automation reach notes already sounding.
  const merger = ctx.createChannelMerger(LIVE.length)
  const controls = new Map(LIVE.map((id, i) => {
    const c = ctx.createConstantSource()
    c.channelCount = 1
    c.offset.value = paramValue(device, id)
    c.connect(merger, 0, i)
    c.start()
    return [id, c]
  }))
  let last: { pitch: number; voice: Voice } | null = null
  const tables = () => (['tableA', 'tableB'] as const).map((id) => {
    const index = Math.min(TABLES.length - 1, Math.round(paramValue(device, id)))
    return shelve(ctx, `table:${index}`, () => table(index))
  })
  tables()
  /** Synced LFOs take their speed from the song. */
  const applyRates = (when: number) => {
    for (const n of [1, 2]) {
      const sync = Math.round(paramValue(device, `l${n}sync`))
      if (sync > 0) glideTo(controls.get(`l${n}rate`)!.offset, bpm / 60 / SYNC_BEATS[sync - 1], when)
    }
  }
  return {
    output,
    update(next) {
      device = next
      tables()
      applyRates(ctx.currentTime)
    },
    setBpm(v, when) {
      bpm = v
      applyRates(when)
    },
    set(param, value, when) {
      if (param === 'vol') return glideTo(output.gain, dbToLin(value), when)
      const lfo = /^l([12])rate$/.exec(param)
      if (lfo && paramValue(device, `l${lfo[1]}sync`) > 0) return
      const control = controls.get(param)
      if (control) glideTo(control.offset, value, when)
      else if (/^l[12]sync$/.test(param)) {
        if (value === 0) glideTo(controls.get(param.replace('sync', 'rate'))!.offset, paramValue(device, param.replace('sync', 'rate')), when)
        else applyRates(when)
      }
    },
    noteOn(pitch, velocity, when, own) {
      const mono = paramValue(device, 'mono') === 1
      const from = mono && paramValue(device, 'glide') > 0 && last ? last.pitch : null
      if (mono) last?.voice.kill(when)
      const [tableA, tableB] = tables()
      const voice = workletVoice(ctx, 'wave-voice', { params: values(withLocks(device, own)), locked: Object.keys(own?.locks ?? {}), bend: own?.bend, pitch, velocity, from, tableA, tableB, seed: ++count * 31 + pitch }, when, output, merger)
      last = { pitch, voice }
      return voice
    },
    dispose() {
      for (const c of controls.values()) c.stop()
      merger.disconnect()
      output.disconnect()
    },
  }
}

export function createKick(ctx: BaseAudioContext, initial: Device): InstrumentNode {
  let device = initial
  const output = ctx.createGain()
  const kick = ctx.createGain()
  kick.connect(output)
  // Rumble: the kick through a dark room, distorted, and pushed aside by the next kick.
  const send = ctx.createGain()
  const room = ctx.createConvolver()
  room.normalize = false
  const low = ctx.createBiquadFilter()
  low.type = 'lowpass'
  const low2 = ctx.createBiquadFilter()
  low2.type = 'lowpass'
  const cut = ctx.createBiquadFilter()
  cut.type = 'highpass'
  cut.frequency.value = 28
  const push = ctx.createGain()
  const shaper = ctx.createWaveShaper()
  shaper.oversample = '4x'
  shaper.curve = Float32Array.from({ length: 2049 }, (_, i) => Math.tanh((i / 1024 - 1) * 3))
  const duck = ctx.createGain()
  const level = ctx.createGain()
  level.gain.value = 0
  let tail = -1
  const apply = () => {
    const decay = paramValue(device, 'rdecay')
    if (decay !== tail) room.buffer = cleanImpulse(ctx, (tail = decay))
  }
  let wired = false
  const wire = () => {
    if (wired || paramValue(device, 'rumble') <= 0) return
    wired = true
    apply()
    kick.connect(send).connect(room).connect(low).connect(low2).connect(push).connect(shaper).connect(cut).connect(duck).connect(level).connect(output)
  }
  wire()
  let last: Voice | null = null
  return {
    output,
    update(next) {
      device = next
      wire()
      if (wired) apply()
    },
    set(param, value, when) {
      if (param === 'vol') glideTo(output.gain, dbToLin(value), when)
      else if (param === 'rumble') glideTo(level.gain, value * value * 0.9, when)
      else if (param === 'rtone') {
        glideTo(low.frequency, value, when)
        glideTo(low2.frequency, value * 1.4, when)
      } else if (param === 'rdrive') glideTo(push.gain, dbToLin(value), when)
    },
    noteOn(pitch, velocity, when, own) {
      last?.kill(when)
      last = workletVoice(ctx, 'kick-voice', { params: values(withLocks(device, own)), bend: own?.bend, pitch, velocity: velocity * velocity * 0.6 + velocity * 0.4 }, when, kick)
      if (wired) {
        const d = paramValue(device, 'rduck')
        duck.gain.setTargetAtTime(0, when, 0.002)
        duck.gain.setTargetAtTime(1, when + 0.02 + d * 0.5, 0.012 + d * 0.35)
      }
      return last
    },
    dispose() {
      output.disconnect()
      kick.disconnect()
      level.disconnect()
    },
  }
}

