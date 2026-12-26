import { useEffect, useRef } from 'react'
import { bufferCache } from '../../audio-engine/bufferCache'
import { computePeaks, normalizationScale } from '../../audio-engine/waveformPeaks'
import { occurrences } from '../../lib/clipOps'
import type { Clip } from '../../types/project'

const TILE = 512

interface ClipCanvasProps {
  clip: Clip
  bpm: number
  color: string
  pps: number
  height: number
  /** Visible part of the clip, in pixels from its left edge. */
  viewLeft: number
  viewRight: number
}

/**
 * The picture inside a clip: waveform or notes. Only the part on screen is drawn, because a
 * whole song at editing zoom is wider than any canvas a browser allows.
 */
export function ClipCanvas({ clip, bpm, color, pps, height, viewLeft, viewRight }: ClipCanvasProps) {
  const ref = useRef<HTMLCanvasElement>(null)
  const full = Math.max(1, clip.duration * pps)
  // Snap to tiles so scrolling redraws now and then, not every frame.
  const left = Math.max(0, Math.floor(viewLeft / TILE) * TILE)
  const right = Math.min(full, Math.ceil(viewRight / TILE) * TILE)
  const width = Math.max(0, Math.ceil(right - left))
  const { bufferId, bufferOffset, duration, muted, midi, stretch = 1 } = clip

  useEffect(() => {
    const canvas = ref.current
    if (!canvas || width <= 0) return
    const dpr = window.devicePixelRatio || 1
    canvas.width = width * dpr
    canvas.height = height * dpr
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.scale(dpr, dpr)
    ctx.clearRect(0, 0, width, height)
    ctx.fillStyle = muted ? '#5c5c5c' : color
    ctx.globalAlpha = muted ? 0.5 : 0.95

    if (midi) {
      const beats = (duration * bpm) / 60
      const ppb = (pps * 60) / bpm
      const pitches = midi.notes.map((n) => n.pitch)
      const low = Math.min(...pitches, 127)
      const high = Math.max(...pitches, 0)
      const span = Math.max(8, high - low + 1)
      const base = low - (span - (high - low + 1)) / 2
      const row = (height - 8) / span
      const from = left / ppb
      for (const { note, at, length } of occurrences(midi, beats, from, (left + width) / ppb, true)) {
        ctx.globalAlpha = (muted ? 0.4 : 0.55) + note.velocity * 0.4
        ctx.fillRect(at * ppb - left, 4 + (span - 1 - (note.pitch - base)) * row, Math.max(2, length * ppb - 1), Math.max(2, row - 0.5))
      }
      // Notches where the content repeats.
      ctx.globalAlpha = 0.5
      for (let b = midi.lengthBeats - midi.offsetBeats; b < beats - 1e-3; b += midi.lengthBeats) {
        const x = b * ppb - left
        if (x > 0 && x < width && midi.lengthBeats * ppb > 6) ctx.fillRect(x, 0, 1, 5)
      }
      return
    }

    const buffer = bufferCache.get(bufferId)
    if (!buffer) return
    // Separated stems peak far below full scale, so raw amplitude draws as a flat line.
    // Normalizing to the clip's own peak is what makes the audio readable.
    const scale = normalizationScale(computePeaks(buffer, bufferOffset / stretch, duration / stretch, 1).peak)
    const start = (bufferOffset + left / pps) / stretch
    const peaks = computePeaks(buffer, start, width / pps / stretch, width)
    const mid = height / 2
    const half = Math.max(2, mid - 3)
    for (let x = 0; x < width; x++) {
      const top = mid - Math.min(1, peaks.max[x] * scale) * half
      const bottom = mid - Math.max(-1, peaks.min[x] * scale) * half
      ctx.fillRect(x, top, 1, Math.max(1, bottom - top))
    }
  }, [bufferId, bufferOffset, duration, muted, midi, stretch, bpm, color, pps, height, left, width])

  if (width <= 0) return null
  return <canvas ref={ref} className="pointer-events-none absolute" style={{ left, width, height, bottom: 0 }} />
}
