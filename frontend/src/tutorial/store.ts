import { create } from 'zustand'
import { openProjectData } from '../actions'
import { audioEngine } from '../audio-engine/AudioEngine'
import { clipEnd } from '../lib/clipOps'
import { projectData, useProjectStore } from '../stores/projectStore'
import { setUi, toast } from '../stores/uiStore'
import { trackById } from './kit'
import type { Lesson, Stage } from './types'

const FINISHED = 'mydaw.lessons'
const readFinished = (): string[] => {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(FINISHED) ?? '[]')
    return Array.isArray(ids) ? ids : []
  } catch {
    return []
  }
}

interface TutorialState {
  /** Null when none is running. */
  lesson: Lesson | null
  /** lesson.steps.length on the closing card. */
  step: number
  stage: Stage | null
  /** Changes with every start, so views can begin afresh. */
  run: number
  finished: string[]
}
export const useTutorialStore = create<TutorialState>(() => ({ lesson: null, step: 0, stage: null, run: 0, finished: readFinished() }))
const state = useTutorialStore.getState

/** Every track the lesson needs is still there. */
export const isIntact = (stage: Stage): boolean => Object.values(stage.tracks).every(trackById)

export function endTutorial(): void {
  state().lesson?.cleanup?.()
  useTutorialStore.setState({ lesson: null, stage: null, step: 0 })
}

export function goToStep(step: number): void {
  const { lesson, stage, finished } = state()
  if (!lesson || !stage) return
  if (!isIntact(stage)) return endTutorial()
  const next: Stage = { ...stage, before: projectData(useProjectStore.getState()), memo: {} }
  lesson.steps[step]?.prepare?.(next)
  if (step >= lesson.steps.length) {
    lesson.cleanup?.()
    const all = [...new Set([...finished, lesson.id])]
    try {
      localStorage.setItem(FINISHED, JSON.stringify(all))
    } catch {
      // Private browsing: the tick just won't be there next time.
    }
    useTutorialStore.setState({ finished: all })
  }
  useTutorialStore.setState({ step, stage: next })
}

/** Opens the lesson's own project, after asking if there is music to lose. */
export async function startLesson(lesson: Lesson): Promise<boolean> {
  const { clips, sessionClips } = useProjectStore.getState()
  // Straight from one lesson to the next, the open project is only practice.
  if (!state().lesson && (clips.length || sessionClips.length) && !window.confirm('A tutorial opens its own practice project. Unsaved changes to this one will be lost.')) return false
  endTutorial()
  let data
  try {
    data = await lesson.build()
  } catch (e) {
    toast(`Couldn't prepare the tutorial: ${e instanceof Error ? e.message : String(e)}`, true)
    return false
  }
  openProjectData(data)
  const end = Math.max(0, ...data.clips.map(clipEnd))
  audioEngine.seek(0)
  setUi({
    view: 'arrangement', browserOpen: true, masteringOpen: false, masteringBypassed: false, snap: true, grid: 0,
    metronome: false, typingKeyboard: false, loop: { enabled: end > 0, start: 0, end },
  })
  const stage: Stage = { tracks: Object.fromEntries(data.tracks.map((t) => [t.name, t.id])), before: data, memo: {} }
  useTutorialStore.setState((s) => ({ lesson, stage, step: 0, run: s.run + 1 }))
  goToStep(0)
  return true
}
