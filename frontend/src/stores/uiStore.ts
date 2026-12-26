import { create } from 'zustand'
import type { LoopRegion, SessionStatus } from '../audio-engine/AudioEngine'
import type { Clip } from '../types/project'

export interface TimeSelection {
  trackIds: string[]
  start: number
  end: number
}

export interface MenuItem {
  label: string
  onClick: () => void
  danger?: boolean
  shortcut?: string
}

interface UiState {
  view: 'arrangement' | 'session'
  detail: 'clip' | 'devices' | null
  browserOpen: boolean
  masteringOpen: boolean
  /** Hearing the mix without the mastering chain, to compare. */
  masteringBypassed: boolean
  /** A track id, or 'master'. */
  selectedTrackId: string | null
  selectedClipId: string | null
  selection: TimeSelection | null
  /** Where the arrangement playhead was last put by hand; Paste and new clips go here. */
  loop: LoopRegion
  /** Grid size in beats, or 0 to follow the zoom. -1 is one bar. */
  grid: number
  snap: boolean
  follow: boolean
  metronome: boolean
  /** Launch quantization in beats; -1 is one bar. */
  launchQuantize: number
  /** Letter keys play notes instead of triggering shortcuts. */
  typingKeyboard: boolean
  octave: number
  isPlaying: boolean
  isRecording: boolean
  session: SessionStatus
  clipboard: { clips: Clip[]; length: number } | null
  /** Automation lane shown per track. */
  automationOpen: Record<string, string>
  menu: { x: number; y: number; items: MenuItem[] } | null
  /** A one-line message; errors stay until dismissed. */
  toast: { text: string; error?: boolean } | null
  project: { id: string; name: string } | null
  /** Names the open song for assistants, saved or not. Becomes the project's id when it is saved. */
  songId: string
  savedAt: number | null
}

export const useUiStore = create<UiState>(() => ({
  view: 'arrangement',
  detail: null,
  browserOpen: true,
  masteringOpen: false,
  masteringBypassed: false,
  selectedTrackId: null,
  selectedClipId: null,
  selection: null,
  loop: { enabled: false, start: 0, end: 0 },
  grid: 0,
  snap: true,
  follow: true,
  metronome: false,
  launchQuantize: -1,
  typingKeyboard: false,
  octave: 3,
  isPlaying: false,
  isRecording: false,
  session: { playing: {}, queued: {}, overridden: [] },
  clipboard: null,
  automationOpen: {},
  menu: null,
  toast: null,
  project: null,
  songId: crypto.randomUUID(),
  savedAt: null,
}))

export const setUi = useUiStore.setState

let toastTimer = 0
export function toast(text: string, error = false): void {
  window.clearTimeout(toastTimer)
  setUi({ toast: { text, error } })
  if (!error) toastTimer = window.setTimeout(() => setUi({ toast: null }), 3500)
}
