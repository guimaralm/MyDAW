import { afterEach, expect, it, vi } from 'vitest'
import { audioEngine } from '../audio-engine/AudioEngine'
import { projectData, useProjectStore } from '../stores/projectStore'
import { setUi, useUiStore } from '../stores/uiStore'
import { LESSONS } from '../tutorial/lessons'
import { endTutorial, goToStep, startLesson, useTutorialStore } from '../tutorial/store'

vi.hoisted(() => {
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('document', { querySelector: () => null, querySelectorAll: () => [] })
})
vi.mock('../audio-engine/offlineRender', () => ({
  renderMix: async (_p: unknown, _m: unknown, { from, to }: { from: number; to: number }) => ({ duration: to - from, sampleRate: 44100, numberOfChannels: 2, length: 1 }),
}))
vi.mock('../audio-engine/AudioEngine', async (original) => {
  const { audioEngine, ...rest } = await original<typeof import('../audio-engine/AudioEngine')>()
  audioEngine.play = () => {}
  return { ...rest, audioEngine }
})
afterEach(() => endTutorial())
const stage = () => useTutorialStore.getState().stage!

it.each(LESSONS.map((l) => [l.title, l] as const))('"%s" can be finished with "Do it for me", and no step is over before it starts', async (_title, lesson) => {
  vi.stubGlobal('confirm', () => true)
  // Stand in for the parts of the engine that need a sound card.
  audioEngine.launch = (requests) => {
    const playing = { ...useUiStore.getState().session.playing }
    for (const r of requests) if (r.clipId) playing[r.trackId] = r.clipId
    else delete playing[r.trackId]
    setUi({ session: { playing, queued: {}, overridden: [] }, isPlaying: true })
  }
  audioEngine.startRecording = () => {}
  audioEngine.finishRecording = () => {
    const { sessionClips } = useProjectStore.getState()
    return { from: 0, to: 4, notes: [], audio: null, launches: sessionClips.slice(0, 1).map((clip) => ({ trackId: clip.trackId, clip, start: 0, end: 4 })) }
  }
  setUi({ session: { playing: {}, queued: {}, overridden: [] } })

  expect(await startLesson(lesson)).toBe(true)
  lesson.steps.forEach((step, i) => {
    if (step.isDone) {
      expect(step.isDone(stage()), `${step.title} at the start`).toBe(false)
      step.prepare?.(stage())
      step.doIt!(stage())
      expect(step.isDone(stage()), `${step.title} once done`).toBe(true)
      expect(step.praise, step.title).toBeTruthy()
    }
    goToStep(i + 1)
  })
  expect(useTutorialStore.getState().finished).toContain(lesson.id)
})

it('asks before replacing music, and leaves it alone if the answer is no', async () => {
  await startLesson(LESSONS[1])
  endTutorial()
  const before = projectData(useProjectStore.getState())
  vi.stubGlobal('confirm', () => false)
  expect(await startLesson(LESSONS[0])).toBe(false)
  expect(projectData(useProjectStore.getState())).toEqual(before)
})
