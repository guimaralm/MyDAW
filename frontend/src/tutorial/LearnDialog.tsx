import { useState } from 'react'
import { Dialog } from '../components/Shell/Dialog'
import { COURSES } from './lessons'
import { startLesson, useTutorialStore } from './store'
import type { Lesson } from './types'

/** Every tutorial, in the order that makes sense to take them. */
export function LearnDialog({ onClose }: { onClose: () => void }) {
  const finished = useTutorialStore((s) => s.finished)
  const [opening, setOpening] = useState<string | null>(null)

  async function start(lesson: Lesson) {
    if (opening) return
    setOpening(lesson.id)
    if (await startLesson(lesson)) onClose()
    else setOpening(null)
  }

  return (
    <Dialog title="Learn" onClose={onClose} width="max-w-3xl">
      <p className="mb-4 text-xs text-[var(--text-dim)]">Each tutorial opens a small project and has you work on it with the real controls. Take them in order, or go straight to what you need.</p>
      {COURSES.map((course) => (
        <section key={course.title} className="mb-5 last:mb-0">
          <h3 className="mb-2 text-xs font-semibold text-[var(--text-dim)]">{course.title}</h3>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {course.lessons.map((lesson) => {
              const done = finished.includes(lesson.id)
              return (
                <button
                  key={lesson.id}
                  type="button"
                  disabled={!!opening}
                  onClick={() => void start(lesson)}
                  className="flex flex-col rounded-xl border border-[var(--border)] p-3 text-left hover:border-[var(--border-strong)] hover:bg-[var(--bg-raised)] disabled:opacity-60"
                >
                  <span className="flex w-full items-baseline justify-between gap-2">
                    <span className="text-[13px] font-medium">{lesson.title}</span>
                    <span className={`shrink-0 text-[10px] ${done ? 'text-[var(--text)]' : 'text-[var(--text-faint)]'}`}>
                      {opening === lesson.id ? 'Preparing…' : done ? '✓ Done' : `${lesson.minutes} min`}
                    </span>
                  </span>
                  <span className="mt-1 block text-[11px] leading-snug text-[var(--text-dim)]">{lesson.summary}</span>
                </button>
              )
            })}
          </div>
        </section>
      ))}
    </Dialog>
  )
}
