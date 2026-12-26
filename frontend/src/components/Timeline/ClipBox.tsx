import { memo, useRef, useState } from 'react'
import { trackPointer } from '../../lib/drag'
import { startCoalescedDrag, useProjectStore } from '../../stores/projectStore'
import { setUi } from '../../stores/uiStore'
import type { Clip } from '../../types/project'
import { ClipCanvas } from './ClipCanvas'

interface ClipBoxProps {
  clip: Clip
  bpm: number
  pps: number
  height: number
  selected: boolean
  color: string
  label: string
  viewLeft: number
  viewRight: number
  snap: (time: number, exceptClipId?: string) => number
  /** Which track is at this height on screen, if it can take this clip. */
  trackAt: (clientY: number, clip: Clip) => { id: string; offset: number } | null
  onBodyPointerDown: (e: React.PointerEvent, clip: Clip) => void
  onContextMenu: (e: React.MouseEvent, clip: Clip) => void
}

const EDGE_PX = 7
const TITLE_H = 16
type Drag = { mode: 'trimL' | 'trimR' | 'move'; dx: number; dy: number }

function ClipBoxImpl({
  clip, bpm, pps, height, selected, color, label, viewLeft, viewRight, snap, trackAt, onBodyPointerDown, onContextMenu,
}: ClipBoxProps) {
  const boxRef = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const { trimClipLeft, trimClipRight, moveClip, updateClip } = useProjectStore.getState()
  const end = clip.timelineStart + clip.duration

  function select() {
    setUi({ selectedClipId: clip.id, selectedTrackId: clip.trackId, selection: null })
  }

  function begin(e: React.PointerEvent, mode: Drag['mode']) {
    e.stopPropagation()
    select()
    const x0 = e.clientX
    let result: (() => void) | null = null
    trackPointer(
      (ev) => {
        const dSec = (ev.clientX - x0) / pps
        if (Math.abs(ev.clientX - x0) < 3 && mode !== 'move') return
        const free = ev.metaKey || ev.ctrlKey // hold to ignore the grid
        if (mode === 'trimL') {
          const t = free ? clip.timelineStart + dSec : snap(clip.timelineStart + dSec, clip.id)
          setDrag({ mode, dx: (t - clip.timelineStart) * pps, dy: 0 })
          result = () => trimClipLeft(clip.id, t)
        } else if (mode === 'trimR') {
          const t = free ? end + dSec : snap(end + dSec, clip.id)
          setDrag({ mode, dx: (t - end) * pps, dy: 0 })
          result = () => trimClipRight(clip.id, t)
        } else {
          const target = trackAt(ev.clientY, clip)
          if (Math.abs(ev.clientX - x0) < 3 && (!target || target.id === clip.trackId)) {
            setDrag(null)
            result = null
            return
          }
          let t = Math.max(0, clip.timelineStart + dSec)
          if (!free) {
            // Either edge may catch the grid; use whichever is closer.
            const a = snap(t, clip.id)
            const b = snap(t + clip.duration, clip.id) - clip.duration
            t = Math.max(0, Math.abs(a - t) <= Math.abs(b - t) || b === t ? a : b)
          }
          setDrag({ mode, dx: (t - clip.timelineStart) * pps, dy: target?.offset ?? 0 })
          result = () => moveClip(clip.id, t, target?.id)
        }
      },
      () => {
        setDrag(null)
        result?.()
      },
    )
  }

  function beginFade(e: React.PointerEvent, side: 'in' | 'out') {
    e.stopPropagation()
    startCoalescedDrag()
    trackPointer((ev) => {
      const rect = boxRef.current?.getBoundingClientRect()
      if (!rect) return
      const at = Math.max(0, Math.min(clip.duration, (ev.clientX - rect.left) / pps))
      updateClip(clip.id, side === 'in' ? { fadeIn: at } : { fadeOut: clip.duration - at })
    })
  }

  let left = clip.timelineStart * pps
  let width = clip.duration * pps
  if (drag?.mode === 'move') left += drag.dx
  if (drag?.mode === 'trimL') {
    left += drag.dx
    width -= drag.dx
  }
  if (drag?.mode === 'trimR') width += drag.dx
  width = Math.max(2, width)

  const fadeInPx = Math.min(width, clip.fadeIn * pps)
  const fadeOutPx = Math.min(width, clip.fadeOut * pps)
  const body = height - TITLE_H - 2

  return (
    <div
      ref={boxRef}
      data-clip={clip.id}
      onContextMenu={(e) => onContextMenu(e, clip)}
      onDoubleClick={(e) => {
        e.stopPropagation()
        select()
        setUi({ detail: 'clip' })
      }}
      className={`group/clip absolute top-0 overflow-hidden rounded-md border ${
        selected ? 'z-[5] border-white' : 'border-black/50'
      } ${drag?.mode === 'move' ? 'z-20 opacity-80 shadow-xl' : ''}`}
      style={{
        left, width, height,
        transform: drag?.dy ? `translateY(${drag.dy}px)` : undefined,
        background: `color-mix(in srgb, ${clip.muted ? '#3d3d3d' : color} 15%, var(--bg-app))`,
      }}
    >
      <div
        onPointerDown={(e) => e.button === 0 && begin(e, 'move')}
        className="flex cursor-grab items-center gap-1 overflow-hidden whitespace-nowrap px-1.5 text-[10px] font-medium leading-none text-black/85 active:cursor-grabbing"
        style={{ height: TITLE_H, background: clip.muted ? '#5c5c5c' : selected ? '#fff' : color }}
        title="Drag to move, also to other tracks"
      >
        {clip.warpBpm && <span title="Warped to the project tempo">≈</span>}
        <span className="sticky left-1">{label}</span>
      </div>

      <div
        className="relative cursor-text"
        style={{ height: body }}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          if (e.altKey) begin(e, 'move')
          else onBodyPointerDown(e, clip)
        }}
      >
        <ClipCanvas clip={clip} bpm={bpm} color={color} pps={pps} height={body} viewLeft={viewLeft - left} viewRight={viewRight - left} />
        {!clip.midi && (fadeInPx > 1 || fadeOutPx > 1) && (
          <svg className="pointer-events-none absolute inset-0" width="100%" height="100%">
            {fadeInPx > 1 && <polygon points={`0,${body} 0,0 ${fadeInPx},0`} fill="rgba(0,0,0,0.6)" />}
            {fadeOutPx > 1 && <polygon points={`${width - fadeOutPx},0 ${width},0 ${width},${body}`} fill="rgba(0,0,0,0.6)" />}
          </svg>
        )}
        {/* Fade handles only on hover — at rest they read as stray dots on the waveform. */}
        {!clip.midi && !clip.muted && width > 40 && (
          <>
            <div
              onPointerDown={(e) => beginFade(e, 'in')}
              className="absolute top-0.5 z-10 h-2.5 w-2.5 -translate-x-1/2 cursor-ew-resize rounded-full bg-white opacity-0 group-hover/clip:opacity-100"
              style={{ left: Math.max(12, fadeInPx) }}
              title="Fade in"
            />
            <div
              onPointerDown={(e) => beginFade(e, 'out')}
              className="absolute top-0.5 z-10 h-2.5 w-2.5 -translate-x-1/2 cursor-ew-resize rounded-full bg-white opacity-0 group-hover/clip:opacity-100"
              style={{ left: Math.min(width - 12, width - fadeOutPx) }}
              title="Fade out"
            />
          </>
        )}
        {clip.muted && (
          <span className="pointer-events-none absolute inset-0 grid place-items-center text-[10px] text-[var(--text-dim)]">Silenced</span>
        )}
      </div>

      <div className="absolute left-0 top-0 h-full cursor-ew-resize" style={{ width: Math.min(EDGE_PX, width / 4) }} onPointerDown={(e) => e.button === 0 && begin(e, 'trimL')} />
      <div className="absolute right-0 top-0 h-full cursor-ew-resize" style={{ width: Math.min(EDGE_PX, width / 4) }} onPointerDown={(e) => e.button === 0 && begin(e, 'trimR')} />
    </div>
  )
}

export const ClipBox = memo(ClipBoxImpl)
