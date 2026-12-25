/** Native select, styled to sit next to the buttons. */
export function Select<T extends string | number>({ value, options, onChange, title, className = '' }: {
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
  title: string
  className?: string
}) {
  return (
    <select
      value={value}
      title={title}
      aria-label={title}
      onChange={(e) => onChange(options[e.target.selectedIndex].value)}
      onPointerDown={(e) => e.stopPropagation()}
      className={`select h-7 min-w-12 truncate rounded-lg bg-[var(--bg-raised)] pl-2.5 pr-5 text-[11px] text-[var(--text-dim)] hover:text-[var(--text)] focus:outline focus:outline-1 focus:outline-[var(--accent)] ${className}`}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  )
}
