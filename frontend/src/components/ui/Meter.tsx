import { useRef } from 'react'
import { audioEngine } from '../../audio-engine/AudioEngine'
import { useAnimationFrame } from '../../lib/useAnimationFrame'
import { faderToNorm } from '../../lib/automationTargets'

/** Peak meter on the same dB scale as the faders. Falls slowly, holds red for a moment on clipping. */
export function Meter({ trackId, vertical = false, className = '' }: { trackId: string; vertical?: boolean; className?: string }) {
  const bar = useRef<HTMLDivElement>(null)
  const level = useRef(0)
  const clipped = useRef(0)
  const fill = `linear-gradient(${vertical ? '0deg' : '90deg'}, #6e6e6e, #b4b4b4 70%, #fff 92%)`
  useAnimationFrame(() => {
    const peak = audioEngine.getLevel(trackId)
    level.current = Math.max(Math.min(1, Math.max(0, faderToNorm(peak))), level.current - 0.012)
    if (peak >= 1) clipped.current = performance.now()
    if (!bar.current) return
    const hidden = `${(1 - level.current) * 100}%`
    bar.current.style.clipPath = vertical ? `inset(${hidden} 0 0 0)` : `inset(0 ${hidden} 0 0)`
    bar.current.style.background = performance.now() - clipped.current < 800 ? 'var(--danger)' : fill
  })
  return (
    <div className={`overflow-hidden rounded-full bg-[var(--bg-app)] ${className}`} aria-hidden>
      <div
        ref={bar}
        className="h-full w-full"
        style={{
          background: fill,
          clipPath: vertical ? 'inset(100% 0 0 0)' : 'inset(0 100% 0 0)',
        }}
      />
    </div>
  )
}
