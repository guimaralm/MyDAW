import { useEffect, useRef, useState } from 'react'
import { Button } from '../components/ui/Button'
import { useAnimationFrame } from '../lib/useAnimationFrame'
import { useMasteringStore } from '../stores/masteringStore'
import { useProjectStore } from '../stores/projectStore'
import { toast, useUiStore } from '../stores/uiStore'
import { lessonAfter } from './lessons'
import { endTutorial, goToStep, isIntact, startLesson, useTutorialStore } from './store'
import type { Box, Target } from './types'

const PRAISE_MS = 1600
const MAX_RINGS = 6
const GAP = 14
const EDGE = 12

const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))

/** The part of an element that is on screen, or null when it is scrolled out of its panel. */
function visibleBox(el: NonNullable<Target>): Box | null {
  if (!(el instanceof Element)) return el
  const r = el.getBoundingClientRect()
  const box = { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (getComputedStyle(p).overflow === 'visible') continue
    const c = p.getBoundingClientRect()
    box.left = Math.max(box.left, c.left)
    box.top = Math.max(box.top, c.top)
    box.right = Math.min(box.right, c.right)
    box.bottom = Math.min(box.bottom, c.bottom)
  }
  return box.right - box.left > 3 && box.bottom - box.top > 3 ? box : null
}

/** Beside what it talks about, without covering it. */
function placeCard(card: DOMRect, target: Box | null): { x: number; y: number } {
  const maxX = window.innerWidth - card.width - EDGE
  const maxY = window.innerHeight - card.height - EDGE
  const fit = (x: number, y: number) => ({ x: Math.max(EDGE, Math.min(maxX, x)), y: Math.max(EDGE, Math.min(maxY, y)) })
  if (!target) return fit(maxX, maxY)
  const midX = Math.min((target.left + target.right) / 2, target.left + 240) - card.width / 2
  const spots = [
    fit(target.right + GAP, target.top), fit(midX, target.top - card.height - GAP), fit(midX, target.bottom + GAP),
    fit(target.left - card.width - GAP, target.top), fit(maxX, maxY), fit(maxX, EDGE),
  ]
  const covered = spots.map((s) => overlap({ left: s.x, top: s.y, right: s.x + card.width, bottom: s.y + card.height }, target))
  return spots[covered.indexOf(Math.min(...covered))]
}

/** A lesson that points at the real controls and moves on when you have really done each step. */
export function Tutorial({ onLearn }: { onLearn: () => void }) {
  const { step: index, lesson, stage } = useTutorialStore()
  const [opening, setOpening] = useState(false)
  // Any change to the project, the master or the screen may be the one the step is waiting for.
  useProjectStore()
  useMasteringStore()
  useUiStore()
  const card = useRef<HTMLDivElement>(null)
  const rings = useRef<(HTMLDivElement | null)[]>([])
  const seen = useRef<Target>(null)

  const gone = !!stage && !isIntact(stage)
  const step = lesson?.steps[index]
  const done = !!(step?.isDone && stage && !gone && step.isDone(stage))

  useEffect(() => {
    if (!gone) return
    endTutorial()
    toast('The tutorial ended because one of its tracks is gone')
  }, [gone])
  useEffect(() => {
    if (!done) return
    const timer = window.setTimeout(() => goToStep(index + 1), PRAISE_MS)
    return () => window.clearTimeout(timer)
  }, [done, index, lesson])

  // Panels scroll, zoom and resize under us, so follow the target instead of measuring it once.
  useAnimationFrame(() => {
    if (!card.current) return
    const elements = step?.target && stage && !gone && !done ? step.target(stage).filter((e) => e !== null).slice(0, MAX_RINGS) : []
    if (elements[0] instanceof Element && elements[0] !== seen.current) {
      // The meters beside a control matter too, but the control itself wins.
      for (const el of [step?.avoid?.(), elements[0]]) el?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
    seen.current = elements[0] ?? null
    const boxes = elements.map(visibleBox)
    rings.current.forEach((ring, i) => {
      if (!ring) return
      const box = boxes[i]
      ring.style.display = box ? 'block' : 'none'
      if (!box) return
      ring.style.transform = `translate(${box.left - 3}px, ${box.top - 3}px)`
      ring.style.width = `${box.right - box.left + 6}px`
      ring.style.height = `${box.bottom - box.top + 6}px`
    })
    // Hold still through the praise: the next step says where to go.
    if (done && card.current.style.transform) return
    const shown = boxes.filter((b) => b !== null)
    const whole = shown.length ? {
      left: Math.min(...shown.map((b) => b.left)), top: Math.min(...shown.map((b) => b.top)),
      right: Math.max(...shown.map((b) => b.right)), bottom: Math.max(...shown.map((b) => b.bottom)),
    } : null
    const keepClear = step?.avoid?.()
    const { x, y } = placeCard(card.current.getBoundingClientRect(), (keepClear && visibleBox(keepClear)) ?? whole)
    card.current.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`
  })

  if (!lesson || !stage || gone) return null
  const next = lessonAfter(lesson)
  return (
    <>
      {Array.from({ length: MAX_RINGS }, (_, i) => (
        <div
          key={i}
          ref={(el) => { rings.current[i] = el }}
          aria-hidden
          data-testid="tutorial-ring"
          className="tutorial-ring pointer-events-none fixed left-0 top-0 z-[45] hidden rounded-md border-2 border-[var(--accent-hover)]"
        />
      ))}
      <div
        ref={card}
        role="region"
        aria-label="Tutorial"
        className="fixed left-0 top-0 z-[46] w-72 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-panel)] p-4 shadow-2xl transition-transform duration-200 motion-reduce:transition-none"
        // A focused button would take the space bar, which should play.
        onClick={(e) => e.detail > 0 && (document.activeElement as HTMLElement | null)?.blur()}
      >
        {step ? (
          <>
            <p className="mb-1.5 text-[10px] text-[var(--text-faint)]">{lesson.title}</p>
            <div className="mb-2 flex items-center gap-1" role="img" aria-label={`Step ${index + 1} of ${lesson.steps.length}`}>
              {lesson.steps.map((s, i) => <span key={s.title} className={`h-1 flex-1 rounded-full ${i < index || (i === index && done) ? 'bg-[var(--accent)]' : i === index ? 'bg-[var(--accent)]/45' : 'bg-[var(--border-strong)]'}`} />)}
            </div>
            <div aria-live="polite">
              <h2 className="text-[13px] font-semibold">{step.title}</h2>
              <p className={`mt-1 text-xs leading-relaxed ${done ? 'text-[var(--text)]' : 'text-[var(--text-dim)]'}`}>{done ? `✓ ${step.praise}` : step.text}</p>
            </div>
            <div className="mt-3 flex items-center justify-between">
              <Button size="sm" variant="ghost" className="-ml-2" onClick={endTutorial}>End tutorial</Button>
              {step.isDone ? (
                <Button
                  size="sm"
                  disabled={done}
                  onClick={() => {
                    step.prepare?.(stage)
                    step.doIt?.(stage)
                  }}
                >
                  Do it for me
                </Button>
              ) : (
                <Button size="sm" variant="primary" onClick={() => goToStep(index + 1)}>Next</Button>
              )}
            </div>
          </>
        ) : (
          <>
            <p className="mb-1 text-[11px] text-[var(--text)]">✓ {lesson.title}</p>
            <h2 className="text-[13px] font-semibold">What to remember</h2>
            <ul className="mt-2 flex list-disc flex-col gap-1 pl-4 text-xs leading-relaxed text-[var(--text-dim)]">
              {lesson.remember.map((line) => <li key={line}>{line}</li>)}
            </ul>
            {next && (
              <Button
                size="sm"
                variant="primary"
                className="mt-3 w-full"
                disabled={opening}
                onClick={async () => {
                  setOpening(true)
                  await startLesson(next)
                  setOpening(false)
                }}
              >
                {opening ? 'Preparing…' : `Next: ${next.title}`}
              </Button>
            )}
            <div className="mt-2 flex items-center justify-between">
              <Button size="sm" variant="ghost" className="-ml-2" onClick={onLearn}>All tutorials</Button>
              <Button size="sm" variant="ghost" className="-mr-2" onClick={endTutorial}>Keep this project</Button>
            </div>
          </>
        )}
      </div>
    </>
  )
}
