const PATHS = {
  undo: <path d="M6 3 3 6l3 3M3 6h6a4 4 0 0 1 0 8H7" />,
  redo: <path d="m10 3 3 3-3 3M13 6H7a4 4 0 0 0 0 8h2" />,
  start: <><path d="M4 3.5v9" /><path d="M12.5 3.5v9L6 8z" fill="currentColor" /></>,
  play: <path d="M5 3v10l8-5z" fill="currentColor" />,
  pause: <path d="M5.5 3.5v9M10.5 3.5v9" strokeWidth="2.6" />,
  stop: <rect x="4" y="4" width="8" height="8" rx="1" fill="currentColor" />,
  record: <circle cx="8" cy="8" r="4.5" fill="currentColor" />,
  close: <path d="m4 4 8 8M12 4l-8 8" />,
  assistant: <><path d="M7 2.5 8.4 6.1 12 7.5 8.4 8.9 7 12.5 5.6 8.9 2 7.5 5.6 6.1z" fill="currentColor" /><path d="M12.5 10.5v3M11 12h3" /></>,
  polish: <path d="M3 13 9.5 6.5M8 5l3 3M12.5 2v3M11 3.5h3M4 3v2M3 4h2M13 10v2M12 11h2" />,
  chevron: <path d="m6 4 4 4-4 4" />,
}

export function Icon({ name, size = 16, className = '' }: { name: keyof typeof PATHS; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={`shrink-0 ${className}`}>
      {PATHS[name]}
    </svg>
  )
}
