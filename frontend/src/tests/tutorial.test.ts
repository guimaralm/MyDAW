import { expect, it, vi } from 'vitest'
import { projectData, useProjectStore } from '../stores/projectStore'
import { STEPS } from '../tutorial/steps'
import { goToStep, startTutorial, useTutorialStore } from '../tutorial/store'

vi.hoisted(() => {
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('document', { querySelector: () => null })
})
vi.mock('../audio-engine/AudioEngine', async (original) => {
  const { audioEngine, ...rest } = await original<typeof import('../audio-engine/AudioEngine')>()
  audioEngine.play = () => {}
  return { ...rest, audioEngine }
})

it('can be finished with "Do it for me", and no step is over before it starts', () => {
  startTutorial()
  STEPS.forEach((step, i) => {
    const lesson = () => useTutorialStore.getState().lesson!
    expect(step.isDone(lesson()), `${step.title} at the start`).toBe(false)
    step.prepare?.(lesson())
    step.doIt(lesson())
    expect(step.isDone(lesson()), `${step.title} once done`).toBe(true)
    goToStep(i + 1)
  })
  expect(useProjectStore.getState().clips).toHaveLength(2)
})

it("asks before replacing music, and leaves it alone if the answer is no", () => {
  const before = projectData(useProjectStore.getState())
  vi.stubGlobal('confirm', () => false)
  expect(startTutorial()).toBe(false)
  expect(projectData(useProjectStore.getState())).toEqual(before)
})
