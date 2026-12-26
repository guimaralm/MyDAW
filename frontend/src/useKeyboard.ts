import { useEffect } from 'react'
import {
  copySelection, deleteSelection, duplicateSelection, paste, save, seek, stop, toggleLoop, togglePlay, toggleRecord,
} from './actions'
import { audioEngine } from './audio-engine/AudioEngine'
import { clipEnd } from './lib/clipOps'
import { redo, undo, useProjectStore } from './stores/projectStore'
import { setUi, toast, useUiStore } from './stores/uiStore'

/** Physical keys, so the piano layout is the same on every keyboard language. */
const PIANO = ['KeyA', 'KeyW', 'KeyS', 'KeyE', 'KeyD', 'KeyF', 'KeyT', 'KeyG', 'KeyY', 'KeyH', 'KeyU', 'KeyJ', 'KeyK', 'KeyO', 'KeyL', 'KeyP']

/** Notes go to every armed MIDI track, or to the selected one if none is armed. */
function noteTargets(): string[] {
  const { tracks } = useProjectStore.getState()
  const midi = tracks.filter((t) => t.kind === 'midi')
  const armed = midi.filter((t) => t.armed)
  if (armed.length) return armed.map((t) => t.id)
  const selected = midi.find((t) => t.id === useUiStore.getState().selectedTrackId)
  return selected ? [selected.id] : []
}

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && !!target.closest('input:not([type=range]):not([readonly]), textarea, select, [contenteditable=true]')

export function useKeyboard(openProjects: () => void): void {
  useEffect(() => {
    const down = new Map<string, { trackId: string; pitch: number }[]>()

    function onKeyDown(e: KeyboardEvent) {
      if (isTyping(e.target) || document.querySelector('[role=dialog]')) return
      const ui = useUiStore.getState()
      const s = useProjectStore.getState()
      const cmd = e.metaKey || e.ctrlKey
      const key = e.key.toLowerCase()

      if (ui.typingKeyboard && !cmd && !e.altKey) {
        const step = PIANO.indexOf(e.code)
        if (step >= 0) {
          e.preventDefault()
          if (e.repeat || down.has(e.code)) return
          const pitch = (ui.octave + 2) * 12 + step
          const targets = noteTargets()
          if (!targets.length) toast('Select a MIDI track to play it')
          down.set(e.code, targets.map((trackId) => ({ trackId, pitch })))
          for (const id of targets) audioEngine.noteOn(id, pitch, e.shiftKey ? 1 : 0.8)
          return
        }
        if (e.code === 'KeyZ' || e.code === 'KeyX') {
          setUi({ octave: Math.max(-1, Math.min(7, ui.octave + (e.code === 'KeyX' ? 1 : -1))) })
          return
        }
      }

      const run = (action: () => void) => {
        e.preventDefault()
        action()
      }
      if (cmd) {
        if (key === 'z') run(e.shiftKey ? redo : undo)
        else if (key === 'y') run(redo)
        else if (key === 's') run(() => (ui.project ? void save().then(() => toast('Saved')) : openProjects()))
        else if (key === 'd') {
          run(() => {
            if (e.shiftKey && ui.selection) s.rangeToNewTracks(ui.selection.trackIds, ui.selection.start, ui.selection.end, true)
            else duplicateSelection()
          })
        } else if (key === 'e') run(() => s.splitAllAt(audioEngine.getCurrentTime()))
        else if (key === 'l') run(toggleLoop)
        else if (key === 'c') run(copySelection)
        else if (key === 'x') run(() => { copySelection(); deleteSelection() })
        else if (key === 'v') run(paste)
        else if (key === 'a' && ui.view === 'arrangement') {
          run(() => setUi({ selection: { trackIds: s.tracks.filter((t) => t.kind !== 'return').map((t) => t.id), start: 0, end: Math.max(0, ...s.clips.map(clipEnd)) } }))
        }
        return
      }
      if (e.key === ' ') run(() => !e.repeat && togglePlay())
      else if (e.key === 'Home') run(() => (ui.isPlaying ? seek(0) : stop()))
      else if (e.key === 'Tab') run(() => setUi({ view: ui.view === 'session' ? 'arrangement' : 'session' }))
      else if (e.key === 'Backspace' || e.key === 'Delete') run(deleteSelection)
      else if (e.key === 'Escape') run(() => setUi({ selection: null, selectedClipId: null, menu: null }))
      else if (key === 'r' && !e.repeat) run(() => void toggleRecord())
      else if (key === 'm' && !e.repeat) run(() => setUi({ typingKeyboard: !ui.typingKeyboard }))
    }
    function onKeyUp(e: KeyboardEvent) {
      for (const n of down.get(e.code) ?? []) audioEngine.noteOff(n.trackId, n.pitch)
      down.delete(e.code)
    }
    // Keyup never arrives if the window loses focus mid-note.
    function onBlur() {
      down.clear()
      audioEngine.allNotesOff()
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [openProjects])
}

let access: MIDIAccess | null = null
const sounding = new Map<number, string[]>()

function onMidiMessage(e: MIDIMessageEvent): void {
  if (!e.data) return
  const [status, pitch, velocity] = e.data
  const kind = status & 0xf0
  if (kind === 0x90 && velocity > 0) {
    const targets = noteTargets()
    sounding.set(pitch, targets)
    for (const id of targets) audioEngine.noteOn(id, pitch, velocity / 127)
  } else if (kind === 0x80 || kind === 0x90) {
    for (const id of sounding.get(pitch) ?? []) audioEngine.noteOff(id, pitch)
    sounding.delete(pitch)
  }
}

/** Asks for permission, so only call it from a click. */
export async function connectMidiInputs(): Promise<void> {
  if (!navigator.requestMIDIAccess) {
    toast("This browser can't use MIDI keyboards; try Chrome, Edge or Firefox", true)
    return
  }
  try {
    access ??= await navigator.requestMIDIAccess()
  } catch {
    toast('MIDI access was blocked. Allow it in the site settings and try again', true)
    return
  }
  const listen = () => access!.inputs.forEach((input) => (input.onmidimessage = onMidiMessage))
  listen()
  access.onstatechange = listen
  const names = [...access.inputs.values()].map((i) => i.name).filter(Boolean)
  toast(names.length ? `Listening to ${names.join(', ')}` : 'Ready: plug in a MIDI keyboard')
}
