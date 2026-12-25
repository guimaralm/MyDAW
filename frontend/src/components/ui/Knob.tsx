import { fromNorm, formatParam, toNorm, type ParamDef } from '../../audio-engine/devices/params'
import { trackPointer } from '../../lib/drag'
import { startCoalescedDrag } from '../../stores/projectStore'

interface KnobProps {
  def: ParamDef
  value: number
  onChange: (value: number) => void
  color?: string
  size?: number
  automated?: boolean
  hideLabel?: boolean
  onContextMenu?: (e: React.MouseEvent) => void
}

const START = -135
const SWEEP = 270

function arc(from: number, to: number, r: number): string {
  const point = (deg: number) => {
    const a = ((deg - 90) * Math.PI) / 180
    return `${16 + r * Math.cos(a)} ${16 + r * Math.sin(a)}`
  }
  return `M ${point(from)} A ${r} ${r} 0 ${Math.abs(to - from) > 180 ? 1 : 0} ${to > from ? 1 : 0} ${point(to)}`
}

/** Drag up/down to turn, Shift for fine, double-click to reset, arrows when focused. */
export function Knob({ def, value, onChange, color = 'var(--accent)', size = 30, automated, hideLabel, onContextMenu }: KnobProps) {
  const norm = toNorm(def, value)
  const integer = !!def.options || (def.fixed && !def.log && def.max - def.min > 4 && def.unit !== '%' && def.unit !== 's')
  const commit = (n: number) => {
    const v = fromNorm(def, n)
    onChange(integer ? Math.round(v) : v)
  }

  function handlePointerDown(e: React.PointerEvent) {
    if (e.button !== 0) return
    e.stopPropagation()
    startCoalescedDrag()
    let at = norm
    let last = e.clientY
    trackPointer((ev) => {
      at = Math.max(0, Math.min(1, at + (last - ev.clientY) / (ev.shiftKey ? 900 : 160)))
      last = ev.clientY
      commit(at)
    })
  }
  function handleKey(e: React.KeyboardEvent) {
    const dir = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -1 : 0
    if (!dir) return
    e.preventDefault()
    e.stopPropagation()
    if (integer) onChange(Math.max(def.min, Math.min(def.max, Math.round(value) + dir)))
    else commit(norm + dir * (e.shiftKey ? 0.005 : 0.02))
  }

  // Bipolar controls fill from the centre, so "no change" looks like nothing.
  const origin = def.min < 0 && def.max > 0 && !def.log ? toNorm(def, 0) : 0
  const angle = START + SWEEP * norm
  const from = START + SWEEP * origin
  const text = formatParam(def, value)
  return (
    <div className="flex w-[52px] shrink-0 select-none flex-col items-center" onContextMenu={onContextMenu}>
      {!hideLabel && <span className="relative max-w-full truncate text-[10px] text-[var(--text-dim)]">{def.label}</span>}
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        role="slider"
        tabIndex={0}
        aria-label={def.label}
        aria-valuemin={def.min}
        aria-valuemax={def.max}
        aria-valuenow={value}
        aria-valuetext={text}
        className="cursor-ns-resize rounded-full focus-visible:outline focus-visible:outline-1 focus-visible:outline-[var(--accent)]"
        style={{ touchAction: 'none' }}
        onPointerDown={handlePointerDown}
        onDoubleClick={() => onChange(def.def)}
        onKeyDown={handleKey}
      >
        <title>{`${def.label}: ${text} — drag to change, double-click to reset`}</title>
        <path d={arc(START, START + SWEEP, 13)} stroke="var(--border-strong)" strokeWidth="2.5" fill="none" strokeLinecap="round" />
        {Math.abs(angle - from) > 1 && <path d={arc(from, angle, 13)} stroke={color} strokeWidth="2.5" fill="none" strokeLinecap="round" />}
        <circle cx="16" cy="16" r="9" fill="var(--bg-raised-hover)" />
        <line x1="16" y1="14" x2="16" y2="7.5" stroke="var(--text)" strokeWidth="2" strokeLinecap="round" transform={`rotate(${angle} 16 16)`} />
        {automated && <circle cx="28" cy="4" r="3" fill="var(--danger)" />}
      </svg>
      <span className="tnum max-w-full truncate text-[10px] text-[var(--text-faint)]">{text}</span>
    </div>
  )
}
