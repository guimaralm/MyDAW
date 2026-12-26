import { stretchChannels } from '../lib/stretch'
import { detectTempo } from '../lib/tempo'

export type AnalysisRequest =
  | { id: number; kind: 'stretch'; channels: Float32Array[]; stretch: number; semitones: number }
  | { id: number; kind: 'tempo'; channels: Float32Array[]; sampleRate: number }

const post = self as unknown as { postMessage(message: unknown, transfer?: Transferable[]): void }

self.onmessage = (event: MessageEvent<AnalysisRequest>) => {
  const req = event.data
  if (req.kind === 'stretch') {
    const channels = stretchChannels(req.channels, req.stretch, req.semitones)
    post.postMessage({ id: req.id, result: channels }, channels.map((c) => c.buffer))
    return
  }
  const mono = new Float32Array(req.channels[0].length)
  for (const c of req.channels) for (let i = 0; i < mono.length; i++) mono[i] += c[i] / req.channels.length
  post.postMessage({ id: req.id, result: detectTempo(mono, req.sampleRate) })
}
