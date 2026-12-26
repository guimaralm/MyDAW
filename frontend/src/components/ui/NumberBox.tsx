import { useLayoutEffect, useRef, useState } from 'react'
import { trackPointer } from '../../lib/drag'
import { startCoalescedDrag } from '../../stores/projectStore'

interface NumberBoxProps {
  value: number
  min: number
  max: number
  /** Change per pixel dragged. */
  step?: number
  digits?: number
  unit?: string
  title: string
  className?: string
  onChange: (value: number) => void
}

/** A number you can drag up and down, or click and type over. */
export function NumberBox({ value, min, max, step = 1, digits = 0, unit = '', title, className = '', onChange }: NumberBoxProps) {
  const ref = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState<string | null>(null)
  const editing = draft !== null
  // Before the next keystroke can arrive, so typing always replaces the whole number.
  useLayoutEffect(() => {
    if (editing) ref.current?.select()
  }, [editing])
  const text = `${value.toFixed(digits)}${unit}`
  const clamp = (v: number) => Math.max(min, Math.min(max, Number(v.toFixed(Math.max(digits, 2)))))

  function commit() {
    const v = Number.parseFloat((draft ?? '').replace(',', '.'))
    if (!Number.isNaN(v)) onChange(clamp(v))
    setDraft(null)
  }
  return (
    <input
      ref={ref}
      value={draft ?? text}
      readOnly={!editing}
      title={title}
      aria-label={title}
      onPointerDown={(e) => {
        if (editing || e.button !== 0) return
        const startY = e.clientY
        let moved = false
        const el = e.currentTarget
        startCoalescedDrag()
        trackPointer(
          (ev) => {
            if (Math.abs(ev.clientY - startY) > 3) moved = true
            if (moved) onChange(clamp(value + Math.round(startY - ev.clientY) * step * (ev.shiftKey ? 0.1 : 1)))
          },
          () => {
            if (moved) el.blur()
            else setDraft(value.toFixed(digits))
          },
        )
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => editing && commit()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') setDraft(null)
      }}
      className={`tnum cursor-ns-resize rounded-lg bg-[var(--bg-app)] px-2 py-1 text-right text-xs text-[var(--text)] focus:outline focus:outline-1 focus:outline-[var(--accent)] ${className}`}
      style={{ touchAction: 'none' }}
    />
  )
}
