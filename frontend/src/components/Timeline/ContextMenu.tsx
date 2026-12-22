import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { setUi, useUiStore } from '../../stores/uiStore'

const close = () => setUi({ menu: null })

/** Floating menu, shared by everything with a right-click. Closes on outside click or Escape. */
export function ContextMenu() {
  const menu = useUiStore((s) => s.menu)
  const ref = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState({ left: 0, top: 0 })

  // Keep it on screen when opened near an edge.
  useLayoutEffect(() => {
    if (!menu || !ref.current) return
    const { offsetWidth: w, offsetHeight: h } = ref.current
    setPosition({ left: Math.max(4, Math.min(menu.x, window.innerWidth - w - 8)), top: Math.max(4, Math.min(menu.y, window.innerHeight - h - 8)) })
    ref.current.focus()
  }, [menu])

  useEffect(() => {
    if (!menu) return
    const outside = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && close()
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('blur', close)
    }
  }, [menu])

  if (!menu) return null
  return (
    <div
      ref={ref}
      role="menu"
      tabIndex={-1}
      onKeyDown={(e) => {
        const items = [...ref.current!.querySelectorAll('button')]
        const at = items.indexOf(document.activeElement as HTMLButtonElement)
        if (e.key === 'Escape') close()
        else if (e.key === 'ArrowDown') items[(at + 1) % items.length].focus()
        else if (e.key === 'ArrowUp') items[(at - 1 + items.length) % items.length].focus()
        else return
        e.preventDefault()
        e.stopPropagation()
      }}
      className="fixed z-[60] min-w-52 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-raised)] p-1 shadow-2xl outline-none"
      style={position}
    >
      {menu.items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          onClick={() => {
            close()
            item.onClick()
          }}
          className={`flex w-full items-center justify-between gap-6 rounded-md px-2.5 py-1 text-left text-xs hover:bg-[var(--accent)] hover:text-white focus:bg-[var(--accent)] focus:text-white focus:outline-none ${item.danger ? 'text-[var(--danger)]' : ''}`}
        >
          {item.label}
          {item.shortcut && <span className="text-[10px] opacity-60">{item.shortcut}</span>}
        </button>
      ))}
    </div>
  )
}
