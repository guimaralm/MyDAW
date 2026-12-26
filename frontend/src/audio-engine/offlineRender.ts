import { clipEnd } from '../lib/clipOps'
import type { ProjectData } from '../types/project'
import { loadRecordings } from './devices/instruments'
import { MixGraph } from './graph'
import { MASTER_LATENCY, createMasterChain, loadWorklets } from './masterChain'
import { applyAutomation, scheduleArrangement } from './sequencer'
import { warpCache } from './warpCache'

export interface RenderMasteringSettings {
  eqLowDb: number
  eqMidDb: number
  eqHighDb: number
  compressorThreshold: number
  compressorRatio: number
  limiterCeilingDb: number
  masterGainDb: number
}

export interface RenderOptions {
  /** Timeline seconds; defaults to the whole song. */
  from?: number
  to?: number
  /** Render only this track (through its own effects and sends), without the mastering chain. */
  soloTrackId?: string
  /** The same for several tracks together. */
  soloTrackIds?: string[]
  /** Leave out the soloed tracks' own effects and sends, to hear the bare sound. */
  bypassEffects?: boolean
  /** End exactly at `to` instead of letting reverb and release tails ring out. */
  cutTail?: boolean
  /** Skip the mastering chain (stems, bouncing a track in place). */
  dry?: boolean
}

const SAMPLE_RATE = 44100
const AUTOMATION_STEP = 0.02
/** Room for what the effects hold back, cut off again after rendering. */
const MAX_LATENCY = 0.5
const WINDOW = 2
const WINDOW_LEAD = 0.25

/**
 * Renders the arrangement offline, as fast as possible rather than in realtime, through the
 * same graph and sequencer as live playback so the export matches what was heard.
 */
export async function renderMix(
  project: ProjectData,
  mastering: RenderMasteringSettings,
  options: RenderOptions = {},
): Promise<AudioBuffer> {
  const only = options.soloTrackIds ?? (options.soloTrackId ? [options.soloTrackId] : null)
  const solo = only && new Set(only)
  const p: ProjectData = solo
    ? { ...project, tracks: project.tracks.map((t) => {
        const chosen = solo.has(t.id)
        return { ...t, soloed: chosen, muted: chosen ? false : t.muted, ...(chosen && options.bypassEffects && { devices: [], sends: {} }) }
      }) }
    : project
  const from = options.from ?? 0
  const to = options.to ?? p.clips.reduce((max, c) => Math.max(max, clipEnd(c)), 0)
  const duration = to - from
  if (duration <= 0) throw new Error('There is nothing in the arrangement to export')

  // A solo render still needs whatever keys its compressors.
  const heard = p.tracks.filter((t) => !solo || solo.has(t.id) || p.tracks.some((o) => o.devices.some((d) => d.sidechainTrackId === t.id)))
  await Promise.all([warpCache.ensure(p.clips), loadRecordings(heard.map((t) => t.instrument))])

  // Effects and instruments ring on after the last clip; plain audio only needs a safety margin
  // for the limiter's lookahead.
  const rings = p.masterDevices.length > 0 || p.tracks.some((t) => t.devices.length > 0 || t.instrument)
  const tail = options.cutTail ? 0 : rings ? 6 : 0.2
  const ctx = new OfflineAudioContext({
    numberOfChannels: 2,
    length: Math.ceil((duration + tail + MAX_LATENCY) * SAMPLE_RATE),
    sampleRate: SAMPLE_RATE,
  })

  let destination: AudioNode = ctx.destination
  if (solo || options.dry) await loadWorklets(ctx)
  else {
    const chain = await createMasterChain(ctx)
    const masterGain = ctx.createGain()
    masterGain.gain.value = Math.pow(10, (mastering.masterGainDb ?? 0) / 20)
    masterGain.connect(chain.input)
    chain.eqLow.gain.value = mastering.eqLowDb
    chain.eqMid.gain.value = mastering.eqMidDb
    chain.eqHigh.gain.value = mastering.eqHighDb
    chain.compressor.threshold.value = mastering.compressorThreshold
    chain.compressor.ratio.value = mastering.compressorRatio
    chain.limiter.port.postMessage({ ceilingDb: mastering.limiterCeilingDb })
    destination = masterGain
  }

  const graph = new MixGraph(ctx, destination)
  graph.sync(p, 0)
  applyAutomation(graph, p, from, 0)
  if (p.automation.length) {
    for (let t = AUTOMATION_STEP; t < duration; t += AUTOMATION_STEP) applyAutomation(graph, p, from + t, t)
  }
  // Skipping silent tracks saves most of the work when exporting stems one by one.
  const anySolo = p.tracks.some((t) => t.soloed)
  const silent = new Set(p.tracks.filter((t) => t.muted || (anySolo && !t.soloed)).map((t) => t.id))
  const keys = new Set(p.tracks.flatMap((t) => t.devices).concat(p.masterDevices).map((d) => d.sidechainTrackId))
  const schedule = (a: number, b: number) =>
    scheduleArrangement(ctx, graph, p, from + a, from + b, a, {
      fresh: a === 0,
      skip: (id) => silent.has(id) && !keys.has(id),
    })
  // Every note costs CPU from the moment it exists, not from when it sounds, so a long song is
  // fed in pieces. Where the browser can't pause a render (Firefox) it all goes in up front.
  const canPause = typeof ctx.suspend === 'function'
  const first = canPause ? Math.min(WINDOW, duration) : duration
  schedule(0, first)
  if (canPause) {
    for (let a = first; a < duration; a += WINDOW) {
      const b = Math.min(duration, a + WINDOW)
      void ctx.suspend(a - WINDOW_LEAD).then(() => {
        schedule(a, b)
        return ctx.resume()
      })
    }
  }

  const late = graph.latency + (destination === ctx.destination ? 0 : MASTER_LATENCY)
  const rendered = shifted(await ctx.startRendering(), Math.round(Math.min(MAX_LATENCY, late) * SAMPLE_RATE), Math.ceil((duration + tail) * SAMPLE_RATE))
  return options.cutTail || !rings ? rendered : trimSilence(rendered, duration)
}

function shifted(buffer: AudioBuffer, skip: number, length: number): AudioBuffer {
  const out = new AudioBuffer({ numberOfChannels: 2, length, sampleRate: buffer.sampleRate })
  for (const ch of [0, 1]) out.copyToChannel(buffer.getChannelData(ch).subarray(skip, skip + length) as Float32Array<ArrayBuffer>, ch)
  return out
}

/** Drop the inaudible end of the tail, never cutting into the arrangement itself. */
function trimSilence(buffer: AudioBuffer, keepSeconds: number): AudioBuffer {
  const channels = [buffer.getChannelData(0), buffer.getChannelData(1)]
  const min = Math.ceil(keepSeconds * buffer.sampleRate)
  let end = buffer.length
  while (end > min && channels.every((c) => Math.abs(c[end - 1]) < 1e-4)) end--
  const out = new AudioBuffer({ numberOfChannels: 2, length: Math.max(1, end), sampleRate: buffer.sampleRate })
  channels.forEach((c, ch) => out.copyToChannel(c.subarray(0, end) as Float32Array<ArrayBuffer>, ch))
  return out
}
