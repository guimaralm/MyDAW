/** Native select, styled to sit next to the buttons. */
export function Select<T extends string | number>({ value, options, onChange, title, className = '' }: {
  value: T
  options: { value: T; label: string; group?: string }[]
  onChange: (value: T) => void
  title: string
  className?: string
}) {
  return (
    <select
      value={value}
      title={title}
      aria-label={title}
      onChange={(e) => onChange(options.find((o) => String(o.value) === e.target.value)!.value)}
      onPointerDown={(e) => e.stopPropagation()}
      className={`select h-7 min-w-12 truncate rounded-lg bg-[var(--bg-raised)] pl-2.5 pr-5 text-[11px] text-[var(--text-dim)] hover:text-[var(--text)] focus:outline focus:outline-1 focus:outline-[var(--accent)] ${className}`}
    >
      {[...new Set(options.map((o) => o.group))].map((group) => {
        const items = options.filter((o) => o.group === group).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)
        return group ? <optgroup key={group} label={group}>{items}</optgroup> : items
      })}
    </select>
  )
}
