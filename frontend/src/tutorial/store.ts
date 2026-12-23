import { create } from 'zustand'
import { newProject } from '../actions'
import { useProjectStore } from '../stores/projectStore'
import { setUi } from '../stores/uiStore'
import { STEPS, trackOf, type Lesson } from './steps'

interface TutorialState {
  /** Null when it isn't running; STEPS.length on the closing card. */
  step: number | null
  lesson: Lesson | null
}
export const useTutorialStore = create<TutorialState>(() => ({ step: null, lesson: null }))

export const endTutorial = (): void => useTutorialStore.setState({ step: null, lesson: null })

export function goToStep(step: number): void {
  const { lesson } = useTutorialStore.getState()
  const synth = lesson && trackOf(lesson.synth)
  if (!synth) return endTutorial()
  const next = { ...lesson, before: synth }
  STEPS[step]?.prepare?.(next)
  useTutorialStore.setState({ step, lesson: next })
}

/** Opens a fresh project to practise in, after asking if there is music to lose. */
export function startTutorial(): boolean {
  const { clips, sessionClips } = useProjectStore.getState()
  if ((clips.length || sessionClips.length) && !window.confirm('The tutorial starts a new project. Unsaved changes to this one will be lost.')) return false
  newProject()
  setUi({ view: 'arrangement', masteringOpen: false })
  const [drums, synth] = useProjectStore.getState().tracks
  useTutorialStore.setState({ lesson: { drums: drums.id, synth: synth.id, before: synth } })
  goToStep(0)
  return true
}
