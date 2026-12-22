interface MiniButtonProps {
  on: boolean
  onClick: () => void
  title: string
  color: string
  /** Text colour when on; dark text for light colours. */
  dark?: boolean
  children: React.ReactNode
}

/** The small square M / S / ● toggles on every track. */
export function MiniButton({ on, onClick, title, color, dark, children }: MiniButtonProps) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={on}
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
      onPointerDown={(e) => e.stopPropagation()}
      className={`grid h-[20px] w-[20px] shrink-0 place-items-center rounded text-[10px] font-semibold transition-colors ${
        on ? '' : 'bg-[var(--bg-raised)] text-[var(--text-dim)] hover:text-[var(--text)]'
      }`}
      style={on ? { background: color, color: dark ? '#14100e' : '#fff' } : undefined}
    >
      {children}
    </button>
  )
}
