import { useEffect, useRef, useState } from 'react'
import { bufferCache } from '../../audio-engine/bufferCache'
import { computeCompositePeaks, normalizationScale } from '../../audio-engine/waveformPeaks'
import { play, seek, togglePlay } from '../../actions'
import { audioEngine } from '../../audio-engine/AudioEngine'
import { formatTime, parseTime } from '../../lib/music'
import { useAnimationFrame } from '../../lib/useAnimationFrame'
import { useProjectStore } from '../../stores/projectStore'
import { useUiStore } from '../../stores/uiStore'
import { Dialog } from '../Shell/Dialog'
import { Button } from '../ui/Button'

interface CropModalProps {
  onClose: () => void
}

const WAVE_W = 720
const WAVE_H = 140

export function CropModal({ onClose }: CropModalProps) {
  const clips = useProjectStore((s) => s.clips)
  const isPlaying = useUiStore((s) => s.isPlaying)
  const [duration] = useState(() => audioEngine.getDuration())
  const playheadRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const [start, setStart] = useState(0)
  const [end, setEnd] = useState(duration)
  const [startText, setStartText] = useState(formatTime(0))

  const pps = WAVE_W / Math.max(0.001, duration)

  useEffect(() => {
    setStartText(formatTime(start))
  }, [start])

  // Draw the whole-song composite waveform once.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const dpr = window.devicePixelRatio || 1
    canvas.width = WAVE_W * dpr
    canvas.height = WAVE_H * dpr
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.scale(dpr, dpr)
    ctx.clearRect(0, 0, WAVE_W, WAVE_H)
    const peaks = computeCompositePeaks(clips, duration, WAVE_W, (id) => bufferCache.get(id))
    const scale = normalizationScale(peaks.peak)
    ctx.fillStyle = '#c084fc'
    const mid = WAVE_H / 2
    const half = mid - 8
    for (let x = 0; x < WAVE_W; x++) {
      const hi = Math.max(-1, Math.min(1, peaks.max[x] * scale))
      const lo = Math.max(-1, Math.min(1, peaks.min[x] * scale))
      const top = mid - hi * half
      const bottom = mid - lo * half
      ctx.fillRect(x, top, 1, Math.max(1, bottom - top))
    }
  }, [clips, duration])

  function beginHandleDrag(e: React.PointerEvent, which: 'start' | 'end') {
    e.preventDefault()
    e.stopPropagation()
    function onMove(ev: PointerEvent) {
      const rect = trackRef.current!.getBoundingClientRect()
      const t = Math.max(0, Math.min(duration, (ev.clientX - rect.left) / pps))
      if (which === 'start') setStart(Math.min(t, end - 0.05))
      else setEnd(Math.max(t, start + 0.05))
    }
    function onUp() {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  function commitStartText() {
    const parsed = parseTime(startText)
    if (parsed !== null) setStart(Math.max(0, Math.min(parsed, end - 0.05)))
    else setStartText(formatTime(start))
  }

  const startPx = start * pps
  const endPx = end * pps
  useAnimationFrame(() => {
    const x = Math.max(0, Math.min(WAVE_W, audioEngine.getCurrentTime() * pps))
    if (playheadRef.current) playheadRef.current.style.transform = `translateX(${x}px)`
  })

  return (
    <Dialog title="Crop song" onClose={onClose} width="max-w-[762px]">
      <div className="flex flex-col gap-4">
        <div ref={trackRef} className="relative select-none" style={{ width: WAVE_W, height: WAVE_H }}>
          <canvas ref={canvasRef} style={{ width: WAVE_W, height: WAVE_H, display: 'block' }} className="rounded bg-[var(--bg-app)]" />
          <div className="pointer-events-none absolute top-0 h-full bg-black/60" style={{ left: 0, width: startPx }} />
          <div className="pointer-events-none absolute top-0 h-full bg-black/60" style={{ left: endPx, width: WAVE_W - endPx }} />
          {(['start', 'end'] as const).map((which) => (
            <div
              key={which}
              onPointerDown={(e) => beginHandleDrag(e, which)}
              className="absolute top-0 h-full w-3 -translate-x-1/2 cursor-ew-resize"
              style={{ left: which === 'start' ? startPx : endPx }}
              title={which === 'start' ? 'Start' : 'End'}
            >
              <div className="mx-auto h-full w-1 bg-[var(--accent)]" />
            </div>
          ))}
          <div ref={playheadRef} className="pointer-events-none absolute left-0 top-0 h-full w-px bg-white" />
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-dim)]">
          <Button
            onClick={() => {
              if (isPlaying) togglePlay()
              else {
                seek(start)
                play()
              }
            }}
          >
            {isPlaying ? 'Pause' : 'Play from the new start'}
          </Button>
          <label className="flex items-center gap-1.5">
            Start
            <input
              value={startText}
              onChange={(e) => setStartText(e.target.value)}
              onBlur={commitStartText}
              onKeyDown={(e) => e.key === 'Enter' && commitStartText()}
              className="tnum w-16 rounded-md bg-[var(--bg-app)] px-1.5 py-1 text-center text-[var(--text)] focus:outline focus:outline-1 focus:outline-[var(--accent)]"
              title="Start (m:ss)"
            />
          </label>
          <span className="tnum">End {formatTime(end)}, {formatTime(end - start)} long</span>
          <div className="ml-auto flex gap-2">
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button
              variant="primary"
              onClick={() => {
                useProjectStore.getState().cropSong(start, end)
                seek(0)
                onClose()
              }}
            >
              Crop
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  )
}
