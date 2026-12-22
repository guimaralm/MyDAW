import type { EffectType, InstrumentType } from '../types/project'

/** Follow the pointer from a pointerdown until it is released. */
export function trackPointer(onMove: (e: PointerEvent) => void, onUp?: (e: PointerEvent) => void): void {
  const up = (e: PointerEvent) => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', up)
    onUp?.(e)
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', up)
}

/** What the browser panel puts on the drag clipboard. */
export interface DragDevice {
  type: EffectType | InstrumentType
  params: Record<string, number>
  name: string
}
const MIME = 'application/x-mydaw-device'

export const setDragDevice = (e: React.DragEvent, device: DragDevice): void => {
  e.dataTransfer.setData(MIME, JSON.stringify(device))
  e.dataTransfer.effectAllowed = 'copy'
}
export const getDragDevice = (e: React.DragEvent): DragDevice | null => {
  const raw = e.dataTransfer.getData(MIME)
  return raw ? (JSON.parse(raw) as DragDevice) : null
}
export const isDroppable = (e: React.DragEvent): boolean =>
  e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes(MIME)
