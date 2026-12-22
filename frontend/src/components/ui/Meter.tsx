import { useRef } from 'react'
import { audioEngine } from '../../audio-engine/AudioEngine'
import { useAnimationFrame } from '../../lib/useAnimationFrame'
import { faderToNorm } from '../../lib/automationTargets'

/** Peak meter on the same dB scale as the faders. Falls slowly, holds red for a moment on clipping. */
export function Meter({ trackId, vertical = false, className = '' }: { trackId: string; vertical?: boolean; className?: string }) {
  const bar = useRef<HTMLDivElement>(null)
  const level = useRef(0)
  const clipped = useRef(0)
  useAnimationFrame(() => {
    const peak = audioEngine.getLevel(trackId)
    level.current = Math.max(Math.min(1, Math.max(0, faderToNorm(peak))), level.current - 0.012)
    if (peak >= 1) clipped.current = performance.now()
    if (!bar.current) return
    const hidden = `${(1 - level.current) * 100}%`
    bar.current.style.clipPath = vertical ? `inset(${hidden} 0 0 0)` : `inset(0 ${hidden} 0 0)`
    bar.current.style.filter = performance.now() - clipped.current < 800 ? 'hue-rotate(-100deg) saturate(3)' : ''
  })
  return (
    <div className={`overflow-hidden rounded-sm bg-[var(--bg-app)] ${className}`} aria-hidden>
      <div
        ref={bar}
        className="h-full w-full"
        style={{
          background: `linear-gradient(${vertical ? '0deg' : '90deg'}, #3ecf8e 0%, #3ecf8e 70%, #f5d142 82%, #f0616d 96%)`,
          clipPath: vertical ? 'inset(100% 0 0 0)' : 'inset(0 100% 0 0)',
        }}
      />
    </div>
  )
}
