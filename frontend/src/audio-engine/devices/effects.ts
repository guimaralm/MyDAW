import type { Device, EffectType } from '../../types/project'
import { dbToLin } from '../../lib/music'
import { glideTo } from './instruments'
import { SYNC_BEATS, paramValue } from './params'

export interface EffectNode {
  input: AudioNode
  output: AudioNode
  set(param: string, value: number, when: number): void
  setBpm?(bpm: number, when: number): void
  /** Compressor: where the ducking signal goes. */
  sidechain?: AudioNode
  setKeyed?(keyed: boolean): void
  getReductionDb?(): number
  dispose(): void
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
function blend(ctx: BaseAudioContext) {
  const d = dryWet(ctx)
  const dry = ctx.createGain()
  const input = ctx.createGain()
  input.connect(dry).connect(d.output)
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
    curve[i] = kind === 1 ? Math.max(-1, Math.min(1, x)) : kind === 2 ? Math.sin((x * Math.PI) / 2) : Math.tanh(x)
  }
  return curve
}

function build(ctx: BaseAudioContext, type: EffectType): Omit<EffectNode, 'set'> & { setters: Setters; setBpm?: EffectNode['setBpm'] } {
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

  switch (type) {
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
      const b = blend(ctx)
      const drive = ctx.createGain()
      const shaper = ctx.createWaveShaper()
      const out = ctx.createGain()
      shaper.oversample = '2x'
      b.input.connect(drive).connect(shaper).connect(out).connect(b.wet)
      return {
        input: b.input, output: b.output, dispose,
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
        input, output: node,
        getReductionDb: () => reduction,
        dispose: () => node.port.close(),
        setters: { gain: to(input.gain, dbToLin), ceiling: (v) => node.port.postMessage({ ceilingDb: v }) },
      }
    }
  }
}

export function createEffect(ctx: BaseAudioContext, device: Device): EffectNode {
  const { setters, ...node } = build(ctx, device.type as EffectType)
  // The first values are set before anything else so the effect never sounds half-configured.
  for (const id of Object.keys(setters)) setters[id](paramValue(device, id), 0)
  return {
    ...node,
    set(param, value, when) {
      setters[param]?.(value, when)
    },
  }
}
