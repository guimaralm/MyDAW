import { useRef, useState } from 'react'
import { automationValueAt, bendLine, uid } from '../../lib/clipOps'
import type { AutomationTarget } from '../../lib/automationTargets'
import { trackPointer } from '../../lib/drag'
import { useProjectStore } from '../../stores/projectStore'
import type { AutomationPoint, Track } from '../../types/project'

interface Props {
  track: Track
  target: AutomationTarget
  pps: number
  width: number
  height: number
  color: string
  snap: (t: number) => number
}

const PAD = 6

/** Breakpoint envelope. Click to add a point, drag to move it, double-click to remove it, Alt-drag a line to bend it. */
export function AutomationLaneView({ track, target, pps, width, height, color, snap }: Props) {
  const ref = useRef<SVGSVGElement>(null)
  const lane = useProjectStore((s) => s.automation.find((l) => l.trackId === track.id && l.target === target.target))
  const setAutomation = useProjectStore((s) => s.setAutomation)
  const [draft, setDraft] = useState<{ points: AutomationPoint[]; active: string } | null>(null)
  const points = draft?.points ?? lane?.points ?? []

  const y = (v: number) => PAD + (1 - Math.max(0, Math.min(1, target.toLane(v)))) * (height - PAD * 2)
  const at = (e: { clientX: number; clientY: number; metaKey: boolean; ctrlKey: boolean }) => {
    const rect = ref.current!.getBoundingClientRect()
    const t = Math.max(0, (e.clientX - rect.left) / pps)
    const n = 1 - (e.clientY - rect.top - PAD) / (height - PAD * 2)
    return { t: e.metaKey || e.ctrlKey ? t : snap(t), v: target.fromLane(Math.max(0, Math.min(1, n))) }
  }

  function drag(e: React.PointerEvent, id: string, start: AutomationPoint[]) {
    e.stopPropagation()
    let current = start
    setDraft({ points: start, active: id })
    trackPointer(
      (ev) => {
        const p = at(ev)
        current = start.map((q) => (q.id === id ? { ...q, ...p } : q)).sort((a, b) => a.t - b.t)
        setDraft({ points: current, active: id })
      },
      () => {
        setAutomation(track.id, target.target, current)
        setDraft(null)
      },
    )
  }

  function bend(e: React.PointerEvent) {
    const t = (e.clientX - ref.current!.getBoundingClientRect().left) / pps
    const i = points.findIndex((p, n) => p.t <= t && points[n + 1]?.t > t)
    if (i < 0) return
    const [a, b] = [points[i], points[i + 1]]
    const upward = y(b.v) < y(a.v) ? 1 : -1
    let current = points
    trackPointer(
      (ev) => {
        const curve = Math.max(-1, Math.min(1, (a.curve ?? 0) + (upward * (ev.clientY - e.clientY)) / 60))
        current = points.map((p) => (p.id === a.id ? { ...p, curve: Math.abs(curve) < 0.04 ? undefined : curve } : p))
        setDraft({ points: current, active: '' })
      },
      () => {
        if (current !== points) setAutomation(track.id, target.target, current)
        setDraft(null)
      },
    )
  }

  function handlePointerDown(e: React.PointerEvent) {
    if (e.button !== 0) return
    if (e.altKey) return bend(e)
    const id = uid()
    const p = at(e)
    // Clicking on the line keeps its height, so adding a corner doesn't change the sound yet.
    const onLine = lane && points.length ? automationValueAt(lane, p.t) : null
    const rect = ref.current!.getBoundingClientRect()
    if (onLine !== null && Math.abs(y(onLine) - (e.clientY - rect.top)) < 7) p.v = onLine
    drag(e, id, [...points, { id, ...p }].sort((a, b) => a.t - b.t))
  }

  const line = points.length
    ? `0,${y(points[0].v)} ${points.flatMap((p, i) => {
        const next = points[i + 1]
        const steps = next && p.curve ? 24 : 1
        return Array.from({ length: steps }, (_, k) => `${(p.t + ((next?.t ?? p.t) - p.t) * (k / steps)) * pps},${y(next ? p.v + (next.v - p.v) * bendLine(k / steps, p.curve) : p.v)}`)
      }).join(' ')} ${width},${y(points[points.length - 1].v)}`
    : `0,${y(target.current)} ${width},${y(target.current)}`
  const active = draft && points.find((p) => p.id === draft.active)

  return (
    <svg ref={ref} width={width} height={height} className="block cursor-crosshair" onPointerDown={handlePointerDown} data-automation={target.target}>
      <title>Click to add a point. Alt-drag a line to bend it</title>
      <polyline points={line} fill="none" stroke={color} strokeWidth="1.5" strokeDasharray={points.length ? undefined : '4 4'} opacity={points.length ? 1 : 0.5} />
      {points.map((p) => (
        <circle
          key={p.id}
          cx={p.t * pps}
          cy={y(p.v)}
          r={4}
          fill="var(--bg-lane)"
          stroke={color}
          strokeWidth="2"
          className="cursor-move hover:fill-white"
          onPointerDown={(e) => e.button === 0 && drag(e, p.id, points)}
          onDoubleClick={(e) => {
            e.stopPropagation()
            setAutomation(track.id, target.target, points.filter((q) => q.id !== p.id))
          }}
        >
          <title>{target.format(p.v)} — double-click to remove</title>
        </circle>
      ))}
      {active && (
        <text x={active.t * pps + 9} y={Math.max(12, y(active.v) - 7)} fontSize="11" fill="var(--text)">
          {target.format(active.v)}
        </text>
      )}
    </svg>
  )
}
