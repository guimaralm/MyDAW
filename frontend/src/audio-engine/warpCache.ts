import { create } from 'zustand'
import { stretchBuffer } from '../services/analysis'
import type { Clip } from '../types/project'
import { bufferCache } from './bufferCache'

/** How many warped versions are still being computed, for the "Warping…" indicator. */
export const useWarpStore = create<{ pending: number }>(() => ({ pending: 0 }))

const ready = new Map<string, AudioBuffer>()
const inFlight = new Map<string, Promise<void>>()
const listeners = new Set<() => void>()
const MAX_READY = 24 // whole songs, warped: tens of MB each

const stretchOf = (c: Clip) => c.stretch ?? 1
const semisOf = (c: Clip) => c.semitones ?? 0
const isWarped = (c: Clip) => !c.midi && (Math.abs(stretchOf(c) - 1) > 1e-6 || semisOf(c) !== 0)
const keyOf = (c: Clip) => `${c.bufferId}|${stretchOf(c).toFixed(6)}|${semisOf(c)}`

export interface ResolvedAudio {
  buffer: AudioBuffer
  /** Playback rate to use, and the buffer seconds that one timeline second takes up. */
  rate: number
}

function render(clip: Clip): Promise<void> {
  const key = keyOf(clip)
  const existing = inFlight.get(key)
  if (existing) return existing
  const source = bufferCache.get(clip.bufferId)
  if (!source || ready.has(key)) return Promise.resolve()
  useWarpStore.setState((s) => ({ pending: s.pending + 1 }))
  const job = stretchBuffer(source, stretchOf(clip), semisOf(clip))
    .then((buffer) => {
      ready.set(key, buffer)
      if (ready.size > MAX_READY) ready.delete(ready.keys().next().value!)
      listeners.forEach((l) => l())
    })
    .finally(() => {
      inFlight.delete(key)
      useWarpStore.setState((s) => ({ pending: s.pending - 1 }))
    })
  inFlight.set(key, job)
  return job
}

export const warpCache = {
  /**
   * What to play for a clip right now. Until the warped version is ready this falls back to
   * playing the original faster or slower: in time, but with the pitch shifted like a record.
   */
  resolve(clip: Clip): ResolvedAudio | null {
    const source = bufferCache.get(clip.bufferId)
    if (!source) return null
    if (!isWarped(clip)) return { buffer: source, rate: 1 }
    const warped = ready.get(keyOf(clip))
    if (warped) return { buffer: warped, rate: 1 }
    return { buffer: source, rate: 1 / stretchOf(clip) }
  },
  isReady: (clip: Clip): boolean => !isWarped(clip) || ready.has(keyOf(clip)),
  request(clips: Clip[]): void {
    for (const c of clips) if (isWarped(c)) render(c).catch((e) => console.error('Warp failed', e))
  },
  /** Resolves once every clip can be played at its true pitch (needed before exporting). */
  async ensure(clips: Clip[]): Promise<void> {
    await Promise.all(clips.filter(isWarped).map(render))
  },
  onReady(listener: () => void): () => void {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
}
