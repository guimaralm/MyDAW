import type { ProjectData } from '../types/project'

export interface Box { left: number; top: number; right: number; bottom: number }
export type Target = Element | Box | null

/** The project a lesson works on, and how things stood when the current step began. */
export interface Stage {
  /** Track ids by the name the lesson gave them. */
  tracks: Record<string, string>
  before: ProjectData
  /** For steps with more than one part, such as "off and on again". Cleared at every step. */
  memo: Record<string, boolean>
}

export interface Step {
  title: string
  text: string
  /** Get the right panels on screen. Runs when the step begins and before "Do it for me". */
  prepare?: (s: Stage) => void
  /** What to point at. Empty when it is out of sight. */
  target?: (s: Stage) => Target[]
  /** Something bigger to keep in view, such as the meters next to a knob. */
  avoid?: () => Element | null
  /** Left out when there is nothing to do but read or listen: the card then has a Next button. */
  isDone?: (s: Stage) => boolean
  doIt?: (s: Stage) => void
  /** Said for a moment before moving on. */
  praise?: string
}

export interface Lesson {
  id: string
  title: string
  summary: string
  minutes: number
  /** The project to practise on. */
  build: () => ProjectData | Promise<ProjectData>
  steps: Step[]
  /** What to take away, on the closing card. */
  remember: string[]
  /** Put back whatever the lesson switched on. */
  cleanup?: () => void
}
