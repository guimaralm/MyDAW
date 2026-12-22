import { useEffect, useRef } from 'react'

/** Run a callback every frame while mounted. For moving things without re-rendering React. */
export function useAnimationFrame(callback: () => void): void {
  const ref = useRef(callback)
  useEffect(() => {
    ref.current = callback
  })
  useEffect(() => {
    let id = 0
    const loop = () => {
      ref.current()
      id = requestAnimationFrame(loop)
    }
    id = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(id)
  }, [])
}
