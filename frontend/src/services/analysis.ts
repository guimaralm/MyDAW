import type { AnalysisRequest } from '../workers/analysis.worker'

let worker: Worker | null = null
let nextId = 1
const waiting = new Map<number, { resolve: (v: never) => void; reject: (e: Error) => void }>()

type Payload<T> = T extends unknown ? Omit<T, 'id'> : never

function call<T>(request: Payload<AnalysisRequest>): Promise<T> {
  if (!worker) {
    worker = new Worker(new URL('../workers/analysis.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<{ id: number; result: never }>) => {
      waiting.get(e.data.id)?.resolve(e.data.result)
      waiting.delete(e.data.id)
    }
    worker.onerror = (e) => {
      for (const w of waiting.values()) w.reject(new Error(e.message || 'Audio analysis failed'))
      waiting.clear()
      worker = null
    }
  }
  const id = nextId++
  return new Promise<T>((resolve, reject) => {
    waiting.set(id, { resolve: resolve as (v: never) => void, reject })
    worker!.postMessage({ ...request, id })
  })
}

const channelsOf = (buffer: AudioBuffer): Float32Array[] =>
  Array.from({ length: buffer.numberOfChannels }, (_, ch) => buffer.getChannelData(ch))

export async function stretchBuffer(buffer: AudioBuffer, stretch: number, semitones: number): Promise<AudioBuffer> {
  const channels = await call<Float32Array<ArrayBuffer>[]>({ kind: 'stretch', channels: channelsOf(buffer), stretch, semitones })
  const out = new AudioBuffer({
    numberOfChannels: channels.length,
    length: channels[0].length,
    sampleRate: buffer.sampleRate,
  })
  channels.forEach((c, ch) => out.copyToChannel(c, ch))
  return out
}

export function detectTempo(buffer: AudioBuffer): Promise<{ bpm: number; firstBeat: number } | null> {
  return call({ kind: 'tempo', channels: channelsOf(buffer), sampleRate: buffer.sampleRate })
}
