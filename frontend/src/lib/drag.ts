import { toast } from '../stores/uiStore'
import { downloadSound } from './onlineSounds'
import { sampleFile } from './samples'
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

/** A sound from the online search, on its way to a track or a pad. */
const SOUND_MIME = 'application/x-mydaw-sound'
type DragSound = { url: string; name: string } | { sample: string }
export const setDragSound = (e: React.DragEvent, sound: DragSound): void => {
  e.dataTransfer.setData(SOUND_MIME, JSON.stringify(sound))
  e.dataTransfer.effectAllowed = 'copy'
}
/** Files dropped from the computer, or the library or online sound being dragged. Call it during the drop event. */
export async function droppedFiles(e: React.DragEvent): Promise<File[]> {
  const files = Array.from(e.dataTransfer.files)
  const raw = e.dataTransfer.getData(SOUND_MIME)
  if (!raw) return files
  try {
    const sound = JSON.parse(raw) as DragSound
    return [await ('sample' in sound ? sampleFile(sound.sample) : downloadSound(sound))]
  } catch (error) {
    toast((error as Error).message, true)
    return []
  }
}
export const hasFiles = (e: React.DragEvent): boolean => e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes(SOUND_MIME)
export const isDroppable = (e: React.DragEvent): boolean => hasFiles(e) || e.dataTransfer.types.includes(MIME)
