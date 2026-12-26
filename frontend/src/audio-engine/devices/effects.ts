import type { Device, EffectType } from '../../types/project'
import { dbToLin } from '../../lib/music'
import { impulseFor } from './impulses'
import { glideTo } from './instruments'
import { SYNC_BEATS, paramDef, paramValue } from './params'

export interface EffectNode {
  input: AudioNode
  output: AudioNode
  set(param: string, value: number, when: number): void
  setBpm?(bpm: number, when: number): void
  /** The device changed in a way its parameters don't show, such as its sample. */
  update?(device: Device): void
  /** Compressor: where the ducking signal goes. */
  sidechain?: AudioNode
  setKeyed?(keyed: boolean): void
  getReductionDb?(): number
  /** Seconds the sound comes out late, for the mixer to make up. */
  latency?: number
  /** Parallel rack: where its chains start and end, and how long each, and the dry sound, must wait. */
  rack?: { split: AudioNode; ends: AudioNode[]; align(dry: number, chains: number[]): void }
  dispose(): void
}

/** How late the browser's oversampled wave shaper is, in samples. They differ, so it is measured. */
let shaperDelay: Promise<void> | null = null
let shaperSamples = 0
export function measureShaper(): Promise<void> {
  shaperDelay ??= (async () => {
    const ctx = new OfflineAudioContext(1, 2048, 44100)
    const shaper = ctx.createWaveShaper()
    shaper.curve = Float32Array.from([-1, 0, 1])
    shaper.oversample = '4x'
    const click = ctx.createBufferSource()
    click.buffer = ctx.createBuffer(1, 1, 44100)
    click.buffer.getChannelData(0)[0] = 1
    click.connect(shaper).connect(ctx.destination)
    click.start()
    const heard = (await ctx.startRendering()).getChannelData(0)
    shaperSamples = heard.reduce((best, v, i) => (Math.abs(v) > Math.abs(heard[best]) ? i : best), 0)
  })()
  return shaperDelay
}

type Setters = Record<string, (v: number, when: number) => void>

const STEREO: AudioWorkletNodeOptions = {
  outputChannelCount: [2],
  channelCount: 2,
  channelCountMode: 'explicit',
}

/** Dry and wet paths around an effect, with an equal-power-ish blend on one knob. */
function dryWet(ctx: BaseAudioContext) {
  const input = ctx.createGain()
  const output = ctx.createGain()
  const dry = ctx.createGain()
  const wet = ctx.createGain()
  input.connect(dry).connect(output)
  wet.connect(output)
  return {
    input,
    output,
    wet,
    mix(v: number, when: number) {
      glideTo(dry.gain, Math.cos((v * Math.PI) / 2), when)
      glideTo(wet.gain, Math.sin((v * Math.PI) / 2), when)
    },
  }
}

/** Plain crossfade, for effects whose wet signal is correlated with the dry one. */
/** `latency`: how late the effect is, so the dry side waits for it instead of combing against it. */
function blend(ctx: BaseAudioContext, latency = 0) {
  const d = dryWet(ctx)
  const dry = ctx.createGain()
  const input = ctx.createGain()
  if (latency) input.connect(dry).connect(new DelayNode(ctx, { maxDelayTime: 1, delayTime: latency })).connect(d.output)
  else input.connect(dry).connect(d.output)
  return {
    input,
    output: d.output,
    wet: d.wet,
    mix(v: number, when: number) {
      glideTo(dry.gain, 1 - v, when)
      glideTo(d.wet.gain, v, when)
    },
  }
}

function impulse(ctx: BaseAudioContext, decay: number, damp: number): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * decay))
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate)
  let seed = 77
  let energy = 0
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch)
    let y = 0
    for (let i = 0; i < length; i++) {
      seed = (seed * 1664525 + 1013904223) | 0
      const x = i / length
      // The tail darkens as it dies, like air absorbing treble.
      const open = 1 - damp * (0.55 + 0.42 * x)
      y += (seed / 2147483648 - y) * open
      data[i] = y * Math.exp(-6.9 * x) * Math.min(1, i / (ctx.sampleRate * 0.004))
      energy += data[i] * data[i]
    }
  }
  // Constant energy: a longer or darker room changes character, not loudness.
  const scale = 1 / Math.sqrt(energy / 2 || 1)
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch)
    for (let i = 0; i < length; i++) data[i] *= scale
  }
  return buffer
}

function shaperCurve(kind: number): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(4097)
  for (let i = 0; i < curve.length; i++) {
    const x = ((i / 2048) - 1) * 4 // the shaper sees ±4, so drive has room before the table ends
    curve[i] = kind === 3 ? (x > 0 ? 1 - Math.exp(-x * 1.2) : Math.tanh(x * 0.75)) : kind === 4 ? Math.sign(x) * Math.max(0, 1 - Math.exp(-(Math.abs(x) - 0.08) * 2.5)) : kind === 1 ? Math.max(-1, Math.min(1, x)) : kind === 2 ? Math.sin((x * Math.PI) / 2) : Math.tanh(x)
  }
  return curve
}

function build(ctx: BaseAudioContext, device: Device): Omit<EffectNode, 'set'> & { setters: Setters; setBpm?: EffectNode['setBpm'] } {
  const type = device.type as EffectType
  const sources: AudioScheduledSourceNode[] = []
  const dispose = () => sources.forEach((s) => s.stop())
  const biquad = (t: BiquadFilterType, freq = 1000, q = 0.707) => {
    const f = ctx.createBiquadFilter()
    f.type = t
    f.frequency.value = freq
    f.Q.value = q
    return f
  }
  const osc = () => {
    const o = ctx.createOscillator()
    o.start()
    sources.push(o)
    return o
  }
  const to = (param: AudioParam, map = (v: number) => v) => (v: number, when: number) => glideTo(param, map(v), when)

  /** One processor between dry and wet, its knobs being the processor's parameters. */
  const worklet = (name: string, params: string[], more: Setters = {}, shape: typeof blend = blend, latency = 0) => {
    const b = shape(ctx, latency)
    const node = new AudioWorkletNode(ctx, name, STEREO)
    const out = ctx.createGain()
    b.input.connect(node).connect(out).connect(b.wet)
    let reduction = 0
    node.port.onmessage = (e: MessageEvent<{ reductionDb: number }>) => (reduction = e.data.reductionDb)
    return {
      input: b.input, output: b.output, node, latency, getReductionDb: () => reduction,
      dispose: () => {
        node.disconnect()
        node.port.close()
      },
      // The processors smooth what needs it.
      setters: { ...Object.fromEntries(params.map((id) => [id, (v: number, when: number) => void node.parameters.get(id)!.setValueAtTime(v, Math.max(0, when))])), out: to(out.gain, dbToLin), mix: b.mix, ...more } as Setters,
    }
  }

  switch (type) {
    case 'multidist':
      return worklet('multi-distortion', ['type', 'lo', 'hi', 'dLow', 'dMid', 'dHigh', 'gLow', 'gMid', 'gHigh'], {}, blend, 18 / ctx.sampleRate)
    case 'multicomp':
      return worklet('multi-compressor', ['lo', 'hi', 'tLow', 'tMid', 'tHigh', 'ratio', 'up', 'attack', 'release', 'gLow', 'gMid', 'gHigh'])
    case 'tape':
      return worklet('tape', ['drive', 'wow', 'flutter', 'age', 'bump', 'hiss'], {}, blend, 0.0065)
    case 'granular':
      return worklet('grains', ['size', 'density', 'pitch', 'random', 'spray', 'delay', 'reverse', 'spread', 'feedback', 'freeze'], {}, dryWet)
    case 'shifter':
      return worklet('shifter', ['mode', 'hz', 'feedback', 'spread'])
    case 'resonator':
      return worklet('resonators', ['note', 'chord', 'decay', 'tone', 'width'], {}, dryWet)
    case 'transient':
      return worklet('transients', ['attack', 'sustain', 'speed'])
    case 'stutter': {
      const node = new AudioWorkletNode(ctx, 'repeat', STEREO)
      const at = (id: string, map = (v: number) => v) => (v: number, when: number) => void node.parameters.get(id)!.setValueAtTime(map(v), Math.max(0, when))
      let beats = 0.25
      let bpm = 120
      const retime = (when: number) => at('length')(Math.min(4, (beats * 60) / bpm), when)
      return {
        input: node, output: node, dispose: () => node.port.close(),
        setBpm(v, when) { bpm = v; retime(when) },
        setters: { hold: at('hold'), gate: at('gate'), fall: at('fall'), fade: at('fade'), reverse: at('reverse'), time: (v, when) => { beats = SYNC_BEATS[v]; retime(when) } },
      }
    }
    case 'convolution': {
      const b = dryWet(ctx)
      const pre = ctx.createDelay(0.5)
      const low = biquad('highpass', 120, 0.5)
      const high = biquad('lowpass', 14000, 0.5)
      const conv = ctx.createConvolver()
      conv.normalize = false
      b.input.connect(pre).connect(low).connect(conv).connect(high).connect(b.wet)
      let current = device
      let timer = 0
      let shown = ''
      const load = () => {
        const p = (id: string) => paramValue(current, id)
        const want = [current.bufferId, p('space'), p('size'), p('length'), p('reverse')].join()
        if (want === shown) return
        shown = want
        conv.buffer = impulseFor(ctx, current, { space: Math.round(p('space')), size: p('size'), length: p('length'), reverse: p('reverse') === 1 })
      }
      load()
      return {
        input: b.input, output: b.output, dispose: () => window.clearTimeout(timer),
        update(next) {
          current = next
          window.clearTimeout(timer)
          if (ctx instanceof OfflineAudioContext) load()
          else timer = window.setTimeout(load, 120)
        },
        setters: { pre: to(pre.delayTime), low: to(low.frequency), high: to(high.frequency), mix: b.mix },
      }
    }
    case 'eq': {
      const hp = biquad('highpass')
      const ls = biquad('lowshelf')
      const p1 = biquad('peaking')
      const p2 = biquad('peaking')
      const hs = biquad('highshelf')
      const lp = biquad('lowpass')
      hp.connect(ls).connect(p1).connect(p2).connect(hs).connect(lp)
      return {
        input: hp, output: lp, dispose,
        setters: {
          hp: to(hp.frequency), lsF: to(ls.frequency), lsG: to(ls.gain),
          p1F: to(p1.frequency), p1G: to(p1.gain), p1Q: to(p1.Q),
          p2F: to(p2.frequency), p2G: to(p2.gain), p2Q: to(p2.Q),
          hsF: to(hs.frequency), hsG: to(hs.gain), lp: to(lp.frequency),
        },
      }
    }
    case 'compressor': {
      const b = blend(ctx)
      const comp = new AudioWorkletNode(ctx, 'sidechain-compressor', { ...STEREO, numberOfInputs: 2 })
      const makeup = ctx.createGain()
      const key = ctx.createGain()
      key.connect(comp, 0, 1)
      b.input.connect(comp, 0, 0)
      comp.connect(makeup).connect(b.wet)
      let reduction = 0
      comp.port.onmessage = (e: MessageEvent<{ reductionDb: number }>) => (reduction = e.data.reductionDb)
      const p = (name: string) => comp.parameters.get(name)!
      return {
        input: b.input, output: b.output, sidechain: key,
        setKeyed: (on) => (p('keyed').value = on ? 1 : 0),
        getReductionDb: () => reduction,
        dispose: () => comp.port.close(),
        setters: {
          threshold: to(p('threshold')), ratio: to(p('ratio')), attack: to(p('attack')),
          release: to(p('release')), knee: to(p('knee')), makeup: to(makeup.gain, dbToLin), mix: b.mix,
        },
      }
    }
    case 'filter': {
      // Two poles in series for a steeper, more obviously "filtered" sweep.
      const f1 = biquad('lowpass')
      const f2 = biquad('lowpass')
      const lfo = osc()
      const depth = ctx.createGain()
      lfo.connect(depth)
      depth.connect(f1.detune)
      depth.connect(f2.detune)
      f1.connect(f2)
      let beats = 4
      let bpm = 120
      const retune = (when: number) => glideTo(lfo.frequency, bpm / 60 / beats, when)
      return {
        input: f1, output: f2, dispose,
        setBpm(v, when) { bpm = v; retune(when) },
        setters: {
          type: (v) => (f1.type = f2.type = (['lowpass', 'highpass', 'bandpass', 'notch'] as const)[v]),
          freq: (v, w) => { glideTo(f1.frequency, v, w); glideTo(f2.frequency, v, w) },
          res: to(f2.Q),
          lfoAmt: to(depth.gain, (v) => v * 100),
          lfoRate: (v, w) => { beats = SYNC_BEATS[v]; retune(w) },
        },
      }
    }
    case 'saturator': {
      const latency = shaperSamples / ctx.sampleRate
      const b = blend(ctx, latency)
      const drive = ctx.createGain()
      const shaper = ctx.createWaveShaper()
      const out = ctx.createGain()
      shaper.oversample = '4x'
      b.input.connect(drive).connect(shaper).connect(out).connect(b.wet)
      return {
        input: b.input, output: b.output, dispose, latency,
        setters: {
          curve: (v) => (shaper.curve = shaperCurve(v)),
          drive: to(drive.gain, (v) => dbToLin(v) / 4),
          out: to(out.gain, dbToLin),
          mix: b.mix,
        },
      }
    }
    case 'delay': {
      const b = dryWet(ctx)
      const left = ctx.createDelay(9)
      const right = ctx.createDelay(9)
      const tone = biquad('lowpass', 5000, 0.3)
      const lowCut = biquad('highpass', 120, 0.3)
      const fbL = ctx.createGain()
      const fbR = ctx.createGain()
      const cross = ctx.createGain() // left -> right (ping-pong)
      const crossBack = ctx.createGain()
      const feedR = ctx.createGain() // dry input into the right line (stereo mode)
      const merge = ctx.createChannelMerger(2)
      const split = ctx.createChannelSplitter(2)
      const mono = ctx.createGain()
      const straightL = ctx.createGain()
      b.input.connect(tone).connect(lowCut)
      lowCut.connect(split)
      split.connect(straightL, 0).connect(left)
      split.connect(feedR, 1).connect(right)
      mono.channelCount = 1
      mono.channelCountMode = 'explicit'
      lowCut.connect(mono).connect(left)
      left.connect(fbL).connect(left)
      right.connect(fbR).connect(right)
      left.connect(cross).connect(right)
      right.connect(crossBack).connect(left)
      left.connect(merge, 0, 0)
      right.connect(merge, 0, 1)
      merge.connect(b.wet)
      let feedback = 0
      let pingpong = 1
      let beats = 0.75
      let bpm = 120
      const route = (w: number) => {
        glideTo(fbL.gain, pingpong ? 0 : feedback, w)
        glideTo(fbR.gain, pingpong ? 0 : feedback, w)
        glideTo(cross.gain, pingpong ? Math.max(feedback, 0.0001) : 0, w)
        glideTo(crossBack.gain, pingpong ? feedback : 0, w)
        glideTo(mono.gain, pingpong ? 1 : 0, w)
        glideTo(straightL.gain, pingpong ? 0 : 1, w)
        glideTo(feedR.gain, pingpong ? 0 : 1, w)
      }
      const retime = (w: number) => {
        glideTo(left.delayTime, Math.min(9, (beats * 60) / bpm), w, 0.05)
        glideTo(right.delayTime, Math.min(9, (beats * 60) / bpm), w, 0.05)
      }
      return {
        input: b.input, output: b.output, dispose,
        setBpm(v, w) { bpm = v; retime(w) },
        setters: {
          time: (v, w) => { beats = SYNC_BEATS[v]; retime(w) },
          feedback: (v, w) => { feedback = v; route(w) },
          mode: (v, w) => { pingpong = v; route(w) },
          tone: to(tone.frequency),
          mix: b.mix,
        },
      }
    }
    case 'reverb': {
      const b = dryWet(ctx)
      const pre = ctx.createDelay(0.5)
      const low = biquad('highpass', 180, 0.5)
      const conv = ctx.createConvolver()
      conv.normalize = false
      b.input.connect(pre).connect(low).connect(conv).connect(b.wet)
      let decay = 2.4
      let damp = 0.5
      let timer = 0
      const regenerate = () => (conv.buffer = impulse(ctx, decay, damp))
      // Generating a tail takes a few ms, so while a knob is turning only do it when it rests.
      const later = () => {
        window.clearTimeout(timer)
        if (!conv.buffer || ctx instanceof OfflineAudioContext) regenerate()
        else timer = window.setTimeout(regenerate, 120)
      }
      return {
        input: b.input, output: b.output,
        dispose: () => window.clearTimeout(timer),
        setters: {
          decay: (v) => { decay = v; later() },
          damp: (v) => { damp = v; later() },
          pre: to(pre.delayTime),
          low: to(low.frequency),
          mix: b.mix,
        },
      }
    }
    case 'chorus': {
      const b = blend(ctx)
      const lfo = osc()
      const merge = ctx.createChannelMerger(2)
      const depths: GainNode[] = []
      const split = ctx.createChannelSplitter(2)
      const stereo = ctx.createGain()
      stereo.channelCount = 2
      stereo.channelCountMode = 'explicit'
      b.input.connect(stereo).connect(split)
      for (const [ch, sign] of [[0, 1], [1, -1]] as const) {
        const d = ctx.createDelay(0.05)
        d.delayTime.value = 0.014 + ch * 0.003
        const g = ctx.createGain()
        g.gain.value = 0
        lfo.connect(g)
        const flip = ctx.createGain()
        flip.gain.value = sign
        g.connect(flip).connect(d.delayTime)
        split.connect(d, ch)
        d.connect(merge, 0, ch)
        depths.push(g)
      }
      merge.connect(b.wet)
      return {
        input: b.input, output: b.output, dispose,
        setters: {
          rate: to(lfo.frequency),
          depth: (v, w) => depths.forEach((g) => glideTo(g.gain, v * 0.008, w)),
          mix: b.mix,
        },
      }
    }
    case 'phaser': {
      const b = blend(ctx)
      const lfo = osc()
      const depth = ctx.createGain()
      lfo.connect(depth)
      const stages = [0.5, 0.8, 1.3, 2, 3, 4.6].map((ratio) => ({ ratio, f: biquad('allpass', 900 * ratio, 0.6) }))
      let prev: AudioNode = b.input
      for (const { f } of stages) {
        depth.connect(f.detune)
        prev = prev.connect(f)
      }
      prev.connect(b.wet)
      return {
        input: b.input, output: b.output, dispose,
        setters: {
          rate: to(lfo.frequency),
          depth: to(depth.gain, (v) => v * 100),
          freq: (v, w) => stages.forEach(({ f, ratio }) => glideTo(f.frequency, Math.min(20000, v * ratio), w)),
          mix: b.mix,
        },
      }
    }
    case 'tremolo': {
      const input = ctx.createGain()
      const vca = ctx.createGain()
      const pan = ctx.createStereoPanner()
      input.connect(vca).connect(pan)
      const lfo = osc()
      const smooth = biquad('lowpass', 60, 0.5) // rounds the edges of a square gate
      const toVca = ctx.createGain()
      const toPan = ctx.createGain()
      lfo.connect(smooth)
      smooth.connect(toVca).connect(vca.gain)
      smooth.connect(toPan).connect(pan.pan)
      let amount = 0.8
      let panning = 0
      let beats = 0.5
      let bpm = 120
      const apply = (w: number) => {
        glideTo(vca.gain, panning ? 1 : 1 - amount / 2, w)
        glideTo(toVca.gain, panning ? 0 : amount / 2, w)
        glideTo(toPan.gain, panning ? amount : 0, w)
      }
      const retune = (w: number) => glideTo(lfo.frequency, bpm / 60 / beats, w)
      return {
        input, output: pan, dispose,
        setBpm(v, w) { bpm = v; retune(w) },
        setters: {
          rate: (v, w) => { beats = SYNC_BEATS[v]; retune(w) },
          amount: (v, w) => { amount = v; apply(w) },
          mode: (v, w) => { panning = v; apply(w) },
          shape: (v) => (lfo.type = (['sine', 'triangle', 'sawtooth', 'square'] as const)[v]),
        },
      }
    }
    case 'crusher': {
      const b = blend(ctx)
      const node = new AudioWorkletNode(ctx, 'crusher', STEREO)
      b.input.connect(node).connect(b.wet)
      return {
        input: b.input, output: b.output, dispose,
        setters: { bits: to(node.parameters.get('bits')!), down: to(node.parameters.get('down')!), mix: b.mix },
      }
    }
    case 'rack': {
      const input = new GainNode(ctx, { channelCount: 2, channelCountMode: 'explicit' })
      const split = ctx.createGain()
      const output = ctx.createGain()
      const dry = ctx.createGain()
      const wait = () => new DelayNode(ctx, { maxDelayTime: 1 })
      const dryWait = wait()
      input.connect(split)
      input.connect(dry).connect(dryWait).connect(output)
      const level = (v: number) => (v <= -60 ? 0 : dbToLin(v))
      const lanes = [1, 2, 3, 4].map((n) => {
        const end = new GainNode(ctx, { channelCount: 2, channelCountMode: 'explicit' })
        const [gain, pan, late] = [ctx.createGain(), ctx.createStereoPanner(), wait()]
        end.connect(gain).connect(pan).connect(late).connect(output)
        let [vol, muted] = [0, 0]
        const apply = (w: number) => glideTo(gain.gain, muted ? 0 : level(vol), w)
        return { end, late, setters: { [`vol${n}`]: (v, w) => { vol = v; apply(w) }, [`mute${n}`]: (v, w) => { muted = v; apply(w) }, [`pan${n}`]: to(pan.pan) } as Setters }
      })
      return {
        input, output, dispose: () => { input.disconnect(); split.disconnect() },
        rack: {
          split, ends: lanes.map((l) => l.end),
          align: (d, chains) => { dryWait.delayTime.value = d; lanes.forEach((l, i) => (l.late.delayTime.value = chains[i])) },
        },
        setters: { dry: to(dry.gain, level), out: to(output.gain, dbToLin), ...Object.assign({}, ...lanes.map((l) => l.setters)) },
      }
    }
    case 'utility': {
      // Mid/side: each output is own*(1+w)/2 + other*(1-w)/2.
      const input = ctx.createGain()
      input.channelCount = 2
      input.channelCountMode = 'explicit'
      const split = ctx.createChannelSplitter(2)
      const merge = ctx.createChannelMerger(2)
      const own = [ctx.createGain(), ctx.createGain()]
      const other = [ctx.createGain(), ctx.createGain()]
      input.connect(split)
      for (const ch of [0, 1]) {
        split.connect(own[ch], ch).connect(merge, 0, ch)
        split.connect(other[ch], ch).connect(merge, 0, 1 - ch)
      }
      return {
        input, output: merge, dispose,
        setters: {
          gain: to(input.gain, dbToLin),
          width: (v, w) => {
            own.forEach((g) => glideTo(g.gain, (1 + v) / 2, w))
            other.forEach((g) => glideTo(g.gain, (1 - v) / 2, w))
          },
        },
      }
    }
    case 'limiter': {
      const input = ctx.createGain()
      const node = new AudioWorkletNode(ctx, 'limiter-processor', STEREO)
      input.connect(node)
      let reduction = 0
      node.port.onmessage = (e: MessageEvent<{ reductionDb: number }>) => (reduction = e.data.reductionDb)
      return {
        input, output: node, latency: Math.round(0.005 * ctx.sampleRate) / ctx.sampleRate,
        getReductionDb: () => reduction,
        dispose: () => node.port.close(),
        setters: { gain: to(input.gain, dbToLin), ceiling: (v) => node.port.postMessage({ ceilingDb: v }) },
      }
    }
  }
}

/** Lets an effect work on the middle or the sides only: what both channels share, or how they differ. */
function placed(ctx: BaseAudioContext, inner: { input: AudioNode; output: AudioNode }): { input: AudioNode; output: AudioNode; set: (where: number) => void } {
  const input = new GainNode(ctx, { channelCount: 2, channelCountMode: 'explicit' })
  const output = new GainNode(ctx, { channelCount: 2, channelCountMode: 'explicit' })
  let parts: AudioNode[] = []
  let now = -1
  return {
    input, output,
    set(where) {
      if (where === now) return
      now = where
      input.disconnect()
      inner.output.disconnect()
      parts.forEach((n) => n.disconnect())
      parts = []
      if (where === 0) {
        input.connect(inner.input)
        inner.output.connect(output)
        return
      }
      const gain = (v: number) => {
        const g = new GainNode(ctx, { gain: v, channelCount: 1, channelCountMode: 'explicit' })
        parts.push(g)
        return g
      }
      const split = ctx.createChannelSplitter(2)
      const mid = gain(1)
      const side = gain(1)
      input.connect(split)
      split.connect(gain(0.5), 0).connect(mid)
      split.connect(gain(0.5), 1).connect(mid)
      split.connect(gain(0.5), 0).connect(side)
      split.connect(gain(-0.5), 1).connect(side)
      const [worked, other] = where === 1 ? [mid, side] : [side, mid]
      worked.connect(inner.input)
      const back = gain(1)
      inner.output.connect(back)
      const [m, s] = where === 1 ? [back, other] : [other, back]
      const merge = ctx.createChannelMerger(2)
      m.connect(merge, 0, 0)
      m.connect(merge, 0, 1)
      s.connect(merge, 0, 0)
      s.connect(gain(-1)).connect(merge, 0, 1)
      merge.connect(output)
      parts.push(split, merge)
    },
  }
}

export function createEffect(ctx: BaseAudioContext, device: Device): EffectNode {
  const { setters, ...node } = build(ctx, device)
  if (paramDef(device.type, 'ms')) {
    const place = placed(ctx, { input: node.input, output: node.output })
    node.input = place.input
    node.output = place.output
    setters.ms = place.set
  }
  // The first values are set before anything else so the effect never sounds half-configured.
  for (const id of Object.keys(setters)) if (paramDef(device.type, id)) setters[id](paramValue(device, id), 0)
  return {
    ...node,
    set(param, value, when) {
      setters[param]?.(value, when)
    },
  }
}
