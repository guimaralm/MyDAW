import { useState } from 'react'

/** Text that turns into a field on double-click. */
export function EditableText({ value, onChange, className = '', title, children }: {
  value: string
  onChange: (value: string) => void
  className?: string
  title?: string
  children?: React.ReactNode
}) {
  const [draft, setDraft] = useState<string | null>(null)
  if (draft === null) {
    return (
      <span className={`truncate ${className}`} title={title ?? `${value} — double-click to rename`} onDoubleClick={(e) => { e.stopPropagation(); setDraft(value) }}>
        {children ?? value}
      </span>
    )
  }
  const commit = () => {
    if (draft.trim()) onChange(draft.trim())
    setDraft(null)
  }
  return (
    <input
      autoFocus
      value={draft}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') commit()
        if (e.key === 'Escape') setDraft(null)
      }}
      className={`min-w-0 rounded bg-[var(--bg-app)] px-1 text-[var(--text)] outline outline-1 outline-[var(--accent)] ${className}`}
    />
  )
}
