import { chainOf } from '../lib/racks'
import type { AutomationLane, Device, ProjectData, Track } from '../types/project'
import { createEffect, type EffectNode } from './devices/effects'
import { createInstrument, glideTo, type InstrumentNode } from './devices/instruments'
import { deviceDef, paramValue } from './devices/params'

export type Snapshot = ProjectData

const DEFAULT_CHANNEL: GainOptions = { channelCount: 2, channelCountMode: 'explicit' }

export const automationKey = (trackId: string, target: string): string => `${trackId}|${target}`
export const automatedKeys = (lanes: AutomationLane[]): Set<string> =>
  new Set(lanes.filter((l) => l.points.length > 0).map((l) => automationKey(l.trackId, l.target)))

/** Remembers what each parameter was last set to, so syncing only touches what changed. */
class Applied {
  private values = new Map<string, number>()
  changed(key: string, value: number): boolean {
    if (this.values.get(key) === value) return false
    this.values.set(key, value)
    return true
  }
}

/** A row of effects between two fixed points, rewired only when its shape changes. */
class DeviceChain {
  readonly input: GainNode
  readonly output: GainNode
  private ctx: BaseAudioContext
  private nodes = new Map<string, { node: EffectNode; applied: Applied; key?: AudioNode }>()
  private shape: string | null = null

  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx
    this.input = new GainNode(ctx, DEFAULT_CHANNEL)
    this.output = new GainNode(ctx, DEFAULT_CHANNEL)
  }

  /** Seconds the effects that are on hold the sound back. */
  latencyOf(devices: Device[]): number {
    return this.rowLatency(devices, chainOf(devices))
  }

  get(id: string): EffectNode | undefined {
    return this.nodes.get(id)?.node
  }

  set(id: string, param: string, value: number, when: number): void {
    const entry = this.nodes.get(id)
    if (entry?.applied.changed(param, value)) entry.node.set(param, value, when)
  }

  sync(devices: Device[], bpm: number, when: number, isAutomated: (target: string) => boolean): void {
    for (const [id, { node }] of this.nodes) {
      if (devices.some((d) => d.id === id)) continue
      node.output.disconnect()
      node.dispose()
      this.nodes.delete(id)
    }
    for (const d of devices) {
      let entry = this.nodes.get(d.id)
      if (!entry) {
        entry = { node: createEffect(this.ctx, d), applied: new Applied() }
        this.nodes.set(d.id, entry)
      }
      if (entry.applied.changed('$bpm', bpm)) entry.node.setBpm?.(bpm, when)
      entry.node.update?.(d)
      for (const def of deviceDef(d.type).params) {
        if (!isAutomated(`dev:${d.id}:${def.id}`)) this.set(d.id, def.id, paramValue(d, def.id), when)
      }
    }
    this.align(devices)
    const shape = devices.map((d) => `${d.id}${d.on ? '' : '-'}${d.rack ? `>${d.rack}/${d.chain}` : ''}`).join()
    if (shape === this.shape) return
    this.shape = shape
    this.input.disconnect()
    for (const { node } of this.nodes.values()) {
      node.output.disconnect()
      node.rack?.split.disconnect()
    }
    this.wire(devices, this.input, chainOf(devices), this.output)
  }

  private wire(all: Device[], from: AudioNode, row: Device[], to: AudioNode): void {
    let prev = from
    for (const d of row) {
      if (!d.on) continue
      const { node } = this.nodes.get(d.id)!
      prev.connect(node.input)
      prev = node.output
      if (!node.rack) continue
      const { split, ends } = node.rack
      ends.forEach((end, i) => {
        const inside = chainOf(all, d.id, i + 1)
        // An empty chain is not in use; one whose effects are all off lets the sound through.
        if (inside.length) this.wire(all, split, inside, end)
      })
    }
    prev.connect(to)
  }

  /** Within each rack, everything waits for its slowest chain. */
  private align(devices: Device[]): void {
    for (const d of devices) {
      const rack = this.nodes.get(d.id)?.node.rack
      if (!rack) continue
      const late = rack.ends.map((_, i) => this.rowLatency(devices, chainOf(devices, d.id, i + 1)))
      const slowest = Math.max(...late)
      rack.align(slowest, late.map((own) => slowest - own))
    }
  }
  private rowLatency(all: Device[], row: Device[]): number {
    return row.reduce((sum, d) => {
      const node = d.on ? this.nodes.get(d.id)?.node : undefined
      return sum + (node?.rack ? Math.max(...node.rack.ends.map((_, i) => this.rowLatency(all, chainOf(all, d.id, i + 1)))) : (node?.latency ?? 0))
    }, 0)
  }

  /** Point each compressor's key input at the right source; done after all channels exist. */
  syncSidechains(devices: Device[], tapOf: (trackId: string) => AudioNode | undefined): void {
    for (const d of devices) {
      const entry = this.nodes.get(d.id)
      if (!entry?.node.sidechain) continue
      const tap = d.sidechainTrackId ? tapOf(d.sidechainTrackId) : undefined
      if (tap === entry.key) continue
      if (entry.key) unplug(entry.key, entry.node.sidechain)
      tap?.connect(entry.node.sidechain)
      entry.key = tap
      entry.node.setKeyed?.(!!tap)
    }
  }

  dispose(): void {
    for (const { node, key } of this.nodes.values()) {
      if (key && node.sidechain) unplug(key, node.sidechain)
      node.dispose()
    }
    this.input.disconnect()
    this.output.disconnect()
  }
}

/** Disconnect one cable. If the source's track was removed first, the cable is already gone. */
function unplug(from: AudioNode, to: AudioNode): void {
  try {
    from.disconnect(to)
  } catch {
    // InvalidAccessError: not connected, which is what we wanted.
  }
}

/** source → [tap] → effects → fader → pan → mute → master, with sends taken after the mute. */
export class Channel {
  /** Clips and the instrument connect here. Also the sidechain tap: pre-effects, so it can't feed back. */
  readonly input: GainNode
  readonly chain: DeviceChain
  /** Waits for the slowest track, so that all of them arrive together. */
  readonly align: DelayNode
  readonly fader: GainNode
  readonly pan: StereoPannerNode
  readonly mute: GainNode
  readonly analyser: AnalyserNode
  instrument: InstrumentNode | null = null
  private instrumentKey = ''
  private instrumentApplied = new Applied()
  private sends = new Map<string, GainNode>()
  private applied = new Applied()
  private ctx: BaseAudioContext

  constructor(ctx: BaseAudioContext, destination: AudioNode) {
    this.ctx = ctx
    this.input = new GainNode(ctx, DEFAULT_CHANNEL)
    this.chain = new DeviceChain(ctx)
    this.align = new DelayNode(ctx, { ...DEFAULT_CHANNEL, maxDelayTime: 1 })
    this.fader = ctx.createGain()
    this.pan = ctx.createStereoPanner()
    this.mute = ctx.createGain()
    this.analyser = ctx.createAnalyser()
    this.analyser.fftSize = 1024
    this.input.connect(this.chain.input)
    this.chain.output.connect(this.align).connect(this.fader).connect(this.pan).connect(this.mute).connect(destination)
    this.mute.connect(this.analyser)
  }

  setTarget(target: string, value: number, when: number): void {
    if (target.startsWith('dev:')) {
      const [, id, param] = target.split(':')
      if (this.instrumentKey.startsWith(id)) {
        if (this.instrumentApplied.changed(param, value)) this.instrument?.set(param, value, when)
      } else this.chain.set(id, param, value, when)
      return
    }
    if (!this.applied.changed(target, value)) return
    if (target === 'volume') glideTo(this.fader.gain, value, when)
    else if (target === 'pan') glideTo(this.pan.pan, value, when)
    else if (target.startsWith('send:')) {
      const send = this.sends.get(target.slice(5))
      if (send) glideTo(send.gain, value, when)
    }
  }

  sync(track: Track, silenced: boolean, bpm: number, when: number, isAutomated: (target: string) => boolean): void {
    this.syncInstrument(track.instrument, bpm, when, isAutomated)
    this.chain.sync(track.devices, bpm, when, isAutomated)
    if (this.applied.changed('$silenced', silenced ? 1 : 0)) glideTo(this.mute.gain, silenced ? 0 : 1, when, 0.005)
    if (!isAutomated('volume')) this.setTarget('volume', track.volume, when)
    if (!isAutomated('pan')) this.setTarget('pan', track.pan, when)
  }

  private syncInstrument(device: Device | undefined, bpm: number, when: number, isAutomated: (target: string) => boolean): void {
    const key = device ? `${device.id}|${device.type}` : ''
    if (key !== this.instrumentKey) {
      this.instrument?.dispose()
      this.instrument = device ? createInstrument(this.ctx, device) : null
      this.instrument?.output.connect(this.input)
      this.instrumentKey = key
      this.instrumentApplied = new Applied()
    }
    if (!device || !this.instrument) return
    this.instrument.update(device)
    if (this.instrumentApplied.changed('$bpm', bpm)) this.instrument.setBpm?.(bpm, when)
    for (const def of deviceDef(device.type).params) {
      const value = paramValue(device, def.id)
      if (!isAutomated(`dev:${device.id}:${def.id}`) && this.instrumentApplied.changed(def.id, value)) {
        this.instrument.set(def.id, value, when)
      }
    }
  }

  syncSends(track: Track, returns: Map<string, Channel>, when: number, isAutomated: (target: string) => boolean): void {
    for (const [id, node] of this.sends) {
      if (returns.has(id)) continue
      node.disconnect()
      this.sends.delete(id)
    }
    for (const [id, channel] of returns) {
      if (!this.sends.has(id)) {
        const send = this.ctx.createGain()
        send.gain.value = 0
        this.mute.connect(send).connect(channel.input)
        this.sends.set(id, send)
      }
      if (!isAutomated(`send:${id}`)) this.setTarget(`send:${id}`, track.sends[id] ?? 0, when)
    }
  }

  dispose(): void {
    this.instrument?.dispose()
    this.chain.dispose()
    for (const s of this.sends.values()) s.disconnect()
    for (const n of [this.input, this.align, this.fader, this.pan, this.mute]) n.disconnect()
  }
}

/**
 * The whole mixer as Web Audio nodes, kept in step with the project by `sync`. The live engine
 * and the exporter build it from the same code, which is what makes an export sound like the
 * session it came from.
 */
export class MixGraph {
  readonly channels = new Map<string, Channel>()
  readonly masterChain: DeviceChain
  /** Seconds from a note's time to when it leaves the mixer. */
  latency = 0
  private ctx: BaseAudioContext

  constructor(ctx: BaseAudioContext, destination: AudioNode) {
    this.ctx = ctx
    this.masterChain = new DeviceChain(ctx)
    this.masterChain.output.connect(destination)
  }

  sync(p: Snapshot, when: number): void {
    const automated = automatedKeys(p.automation)
    const checker = (trackId: string) => (target: string) => automated.has(automationKey(trackId, target))

    for (const [id, channel] of this.channels) {
      if (p.tracks.some((t) => t.id === id)) continue
      channel.dispose()
      this.channels.delete(id)
    }
    const anySolo = p.tracks.some((t) => t.soloed && t.kind !== 'return')
    for (const t of p.tracks) {
      let channel = this.channels.get(t.id)
      if (!channel) {
        channel = new Channel(this.ctx, this.masterChain.input)
        this.channels.set(t.id, channel)
      }
      const silenced = t.muted || (anySolo && !t.soloed && t.kind !== 'return')
      channel.sync(t, silenced, p.bpm, when, checker(t.id))
    }
    const returns = new Map(p.tracks.filter((t) => t.kind === 'return').map((t) => [t.id, this.channels.get(t.id)!]))
    const tapOf = (id: string) => this.channels.get(id)?.input
    for (const t of p.tracks) {
      const channel = this.channels.get(t.id)!
      if (t.kind !== 'return') channel.syncSends(t, returns, when, checker(t.id))
      channel.chain.syncSidechains(t.devices, tapOf)
    }
    this.masterChain.sync(p.masterDevices, p.bpm, when, checker('master'))
    this.masterChain.syncSidechains(p.masterDevices, tapOf)

    const late = new Map(p.tracks.filter((t) => t.kind !== 'return').map((t) => [t.id, this.channels.get(t.id)!.chain.latencyOf(t.devices)]))
    const slowest = Math.max(0, ...late.values())
    for (const [id, own] of late) this.channels.get(id)!.align.delayTime.value = slowest - own
    this.latency = slowest + this.masterChain.latencyOf(p.masterDevices)
  }

  setTarget(trackId: string, target: string, value: number, when: number): void {
    if (trackId !== 'master') this.channels.get(trackId)?.setTarget(target, value, when)
    else if (target.startsWith('dev:')) {
      const [, id, param] = target.split(':')
      this.masterChain.set(id, param, value, when)
    }
  }
}
