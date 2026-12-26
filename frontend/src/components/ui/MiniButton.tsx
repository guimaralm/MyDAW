interface MiniButtonProps {
  on: boolean
  onClick: () => void
  title: string
  /** Lights up red instead of white: for arming, which leads to recording. */
  danger?: boolean
  children: React.ReactNode
}

/** The small square M / S / ● toggles on every track. */
export function MiniButton({ on, onClick, title, danger, children }: MiniButtonProps) {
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
      className={`grid h-[20px] w-[20px] shrink-0 place-items-center rounded-md text-[10px] font-semibold transition-colors ${
        !on ? 'bg-[var(--bg-raised)] text-[var(--text-dim)] hover:text-[var(--text)]' : danger ? 'bg-[var(--danger)] text-white' : 'bg-[var(--accent)] text-[var(--on-accent)]'
      }`}
    >
      {children}
    </button>
  )
}
