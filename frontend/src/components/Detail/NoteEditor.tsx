import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { audioEngine } from '../../audio-engine/AudioEngine'
import { PADS } from '../../audio-engine/devices/drumKits'
import { mod, quantizeNotes, uid } from '../../lib/clipOps'
import { trackPointer } from '../../lib/drag'
import { adaptiveGrid, clamp, isBlackKey, noteName } from '../../lib/music'
import { inScale } from '../../lib/scales'
import { useAnimationFrame } from '../../lib/useAnimationFrame'
import { trackTone } from '../../lib/stemColors'
import { useProjectStore } from '../../stores/projectStore'
import { useUiStore } from '../../stores/uiStore'
import type { Clip, Note, SessionClip, Track } from '../../types/project'
import { Button } from '../ui/Button'
import { NumberBox } from '../ui/NumberBox'

const KEY_W = 56
const ROW_H = 14
const RULER_H = 18
const VEL_H = 52
const TOP = 108
const BOTTOM = 12

const isSession = (c: Clip): c is SessionClip => 'sceneId' in c

/** Beat inside the clip's content that is sounding right now, or null. */
function contentBeat(clip: Clip, bpm: number): number | null {
  if (!clip.midi || !audioEngine.isPlaying()) return null
  const { offsetBeats, lengthBeats } = clip.midi
  if (isSession(clip)) {
    if (useUiStore.getState().session.playing[clip.trackId] !== clip.id) return null
    return mod((audioEngine.sessionProgress(clip.trackId) * clip.duration * bpm) / 60 + offsetBeats, lengthBeats)
  }
  const t = audioEngine.getCurrentTime() - clip.timelineStart
  return t < 0 || t > clip.duration ? null : mod((t * bpm) / 60 + offsetBeats, lengthBeats)
}

type Rect = { x0: number; y0: number; x1: number; y1: number }

export function PianoRoll({ clip, track }: { clip: Clip; track: Track }) {
  const { bpm, beatsPerBar, scale, setNotes } = useProjectStore()
  const { grid, snap } = useUiStore()
  const midi = clip.midi!
  const [draft, setDraft] = useState<Note[] | null>(null)
  const [picked, setSelected] = useState<Set<string>>(new Set())
  const [marquee, setMarquee] = useState<Rect | null>(null)
  const [zoom, setZoom] = useState(1)
  /** What the bars at the bottom show. */
  const [lane, setLane] = useState<'velocity' | 'chance'>('velocity')
  const laneValue = (n: Note) => (lane === 'chance' ? (n.chance ?? 1) : n.velocity)
  const [width, setWidth] = useState(900)
  const scrollRef = useRef<HTMLDivElement>(null)
  const headRef = useRef<HTMLDivElement>(null)
  const lastLength = useRef(0.25)

  const notes = draft ?? midi.notes
  // Undo can take selected notes away; forget those rather than act on nothing.
  const selected = new Set(notes.filter((n) => picked.has(n.id)).map((n) => n.id))
  const ppb = Math.max(4, ((width - KEY_W - 12) / midi.lengthBeats) * zoom)
  const step = grid === 0 ? Math.min(1, Math.max(0.25, adaptiveGrid(ppb, beatsPerBar))) : grid < 0 ? beatsPerBar : grid
  const contentWidth = midi.lengthBeats * ppb
  const rowsHeight = (TOP - BOTTOM + 1) * ROW_H
  const isDrums = track.instrument?.type === 'drums'
  const commit = (next: Note[]) => setNotes(clip.id, next)

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const observer = new ResizeObserver(() => setWidth(el.clientWidth))
    observer.observe(el)
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      e.stopPropagation()
      setZoom((z) => clamp(z * Math.exp(-e.deltaY * 0.004), 1, 32))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      observer.disconnect()
      el.removeEventListener('wheel', onWheel)
    }
  }, [])

  // Open on the notes, not on some empty octave.
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const pitches = midi.notes.map((n) => n.pitch)
    const centre = pitches.length ? (Math.min(...pitches) + Math.max(...pitches)) / 2 : isDrums ? 43 : 60
    el.scrollTop = (TOP - centre) * ROW_H - (el.clientHeight - VEL_H - RULER_H) / 2
    // Only when another clip is opened; following every edit would make the view jump.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clip.id])

  useAnimationFrame(() => {
    const head = headRef.current
    if (!head) return
    const beat = contentBeat(clip, bpm)
    head.style.display = beat === null ? 'none' : 'block'
    if (beat !== null) head.style.transform = `translateX(${KEY_W + beat * ppb}px)`
  })

  const at = (e: { clientX: number; clientY: number }) => {
    const el = scrollRef.current!
    const rect = el.getBoundingClientRect()
    return {
      beat: (e.clientX - rect.left + el.scrollLeft - KEY_W) / ppb,
      pitch: clamp(TOP - Math.floor((e.clientY - rect.top + el.scrollTop - RULER_H) / ROW_H), BOTTOM, TOP),
    }
  }
  const toGrid = (beat: number, free: boolean, mode: 'round' | 'floor' = 'round') =>
    !snap || free ? beat : Math[mode](beat / step + (mode === 'floor' ? 1e-6 : 0)) * step

  function drawNote(e: React.PointerEvent) {
    const p = at(e)
    if (p.beat < 0 || p.beat >= midi.lengthBeats) return
    const start = Math.max(0, toGrid(p.beat, e.metaKey || e.ctrlKey, 'floor'))
    const note: Note = { id: uid(), pitch: p.pitch, start, length: Math.max(step, lastLength.current), velocity: 0.8 }
    let current = [...midi.notes, note]
    setDraft(current)
    setSelected(new Set([note.id]))
    audioEngine.audition(track.id, note.pitch)
    const x0 = e.clientX
    trackPointer(
      (ev) => {
        if (Math.abs(ev.clientX - x0) < 4) return
        const end = toGrid(at(ev).beat, ev.metaKey || ev.ctrlKey)
        note.length = Math.max(snap ? step : 0.05, end - start)
        current = [...midi.notes, { ...note }]
        setDraft(current)
      },
      () => {
        lastLength.current = note.length
        commit(current)
        setDraft(null)
      },
    )
  }

  function select(e: React.PointerEvent) {
    const from = at(e)
    const base = e.shiftKey ? selected : new Set<string>()
    trackPointer(
      (ev) => {
        const to = at(ev)
        const [b0, b1] = [from.beat, to.beat].sort((a, b) => a - b)
        const [p0, p1] = [from.pitch, to.pitch].sort((a, b) => a - b)
        setMarquee({ x0: b0 * ppb, x1: b1 * ppb, y0: (TOP - p1) * ROW_H, y1: (TOP - p0 + 1) * ROW_H })
        setSelected(new Set([...base, ...midi.notes.filter((n) => n.start < b1 && n.start + n.length > b0 && n.pitch >= p0 && n.pitch <= p1).map((n) => n.id)]))
      },
      () => setMarquee(null),
    )
  }

  function dragNote(e: React.PointerEvent, note: Note, resize: boolean) {
    e.stopPropagation()
    if (e.button !== 0) return
    scrollRef.current?.focus()
    let ids = selected
    if (e.shiftKey) {
      ids = new Set(selected)
      if (!ids.delete(note.id)) ids.add(note.id)
      setSelected(ids)
      return
    }
    if (!ids.has(note.id)) ids = new Set([note.id])
    setSelected(ids)
    audioEngine.audition(track.id, note.pitch, note.velocity)
    const from = at(e)
    const copy = e.altKey
    const moving = midi.notes.filter((n) => ids.has(n.id))
    const minStart = Math.min(...moving.map((n) => n.start))
    let lastPitch = note.pitch
    let result: Note[] | null = null
    trackPointer(
      (ev) => {
        const to = at(ev)
        const free = ev.metaKey || ev.ctrlKey
        if (!result && Math.abs(ev.clientX - e.clientX) < 3 && to.pitch === from.pitch) return
        let change: (n: Note) => Note
        if (resize) {
          const end = toGrid(note.start + note.length + to.beat - from.beat, free)
          const delta = Math.max(snap && !free ? step : 0.05, end - note.start) - note.length
          change = (n) => ({ ...n, length: Math.max(0.05, n.length + delta) })
        } else {
          const dBeat = Math.max(-minStart, toGrid(note.start + to.beat - from.beat, free) - note.start)
          const dPitch = to.pitch - from.pitch
          change = (n) => ({ ...n, start: n.start + dBeat, pitch: clamp(n.pitch + dPitch, 0, 127) })
          if (note.pitch + dPitch !== lastPitch) {
            lastPitch = note.pitch + dPitch
            audioEngine.audition(track.id, lastPitch, note.velocity)
          }
        }
        const moved = moving.map((n) => change(copy ? { ...n, id: `${n.id}+` } : n))
        result = copy && !resize ? [...midi.notes, ...moved] : midi.notes.map((n) => moved.find((m) => m.id.replace('+', '') === n.id) ?? n)
        setDraft(result)
      },
      () => {
        if (result) {
          if (resize) lastLength.current = result.find((n) => n.id === note.id)?.length ?? lastLength.current
          commit(result.map((n) => (n.id.endsWith('+') ? { ...n, id: uid() } : n)))
        }
        setDraft(null)
      },
    )
  }

  function dragVelocity(e: React.PointerEvent) {
    if (e.button !== 0) return
    const box = e.currentTarget.getBoundingClientRect()
    let current = midi.notes
    const apply = (ev: { clientX: number; clientY: number }) => {
      const beat = at(ev).beat
      const value = clamp(1 - (ev.clientY - box.top - 4) / (VEL_H - 8), 0.05, 1)
      const patch = lane === 'chance' ? { chance: value > 0.97 ? undefined : value } : { velocity: value }
      const near = midi.notes.filter((n) => Math.abs(n.start - beat) * ppb < 7)
      const picked = near.some((n) => selected.has(n.id)) ? near.filter((n) => selected.has(n.id)) : near
      const ids = new Set(picked.map((n) => n.id))
      current = current.map((n) => (ids.has(n.id) ? { ...n, ...patch } : n))
      setDraft(current)
    }
    apply(e)
    trackPointer(apply, () => {
      if (current !== midi.notes) commit(current)
      setDraft(null)
    })
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    const mine = selected.size > 0
    const patch = (fn: (n: Note) => Note) => commit(midi.notes.map((n) => (selected.has(n.id) ? fn(n) : n)))
    const cmd = e.metaKey || e.ctrlKey
    let handled = true
    if (cmd && e.key.toLowerCase() === 'a') setSelected(new Set(midi.notes.map((n) => n.id)))
    else if (cmd && e.key.toLowerCase() === 'u') commit(quantizeNotes(midi.notes, selected, step))
    else if (cmd && e.key.toLowerCase() === 'd' && mine) {
      const source = midi.notes.filter((n) => selected.has(n.id))
      const from = Math.min(...source.map((n) => n.start))
      const span = Math.max(step, Math.ceil((Math.max(...source.map((n) => n.start + n.length)) - from) / step - 1e-6) * step)
      const copies = source.map((n) => ({ ...n, id: uid(), start: n.start + span })).filter((n) => n.start < midi.lengthBeats)
      commit([...midi.notes, ...copies])
      setSelected(new Set(copies.map((n) => n.id)))
    } else if (e.key === 'Backspace' || e.key === 'Delete') {
      // Handled even with no notes selected: falling through would delete the whole clip.
      if (mine) commit(midi.notes.filter((n) => !selected.has(n.id)))
      setSelected(new Set())
    } else if (e.key === 'Escape' && mine) setSelected(new Set())
    else if (e.key === 'ArrowUp' && mine) patch((n) => ({ ...n, pitch: clamp(n.pitch + (e.shiftKey ? 12 : 1), 0, 127) }))
    else if (e.key === 'ArrowDown' && mine) patch((n) => ({ ...n, pitch: clamp(n.pitch - (e.shiftKey ? 12 : 1), 0, 127) }))
    else if (e.key === 'ArrowLeft' && mine) patch((n) => ({ ...n, start: Math.max(0, n.start - step) }))
    else if (e.key === 'ArrowRight' && mine) patch((n) => ({ ...n, start: n.start + step }))
    else handled = false
    if (handled) {
      e.preventDefault()
      e.stopPropagation()
    }
  }

  const tone = trackTone(track)
  const rows = []
  for (let pitch = TOP; pitch >= BOTTOM; pitch--) {
    const lit = !isDrums && scale.name !== 'Chromatic' && inScale(pitch, scale)
    const isRoot = !isDrums && mod(pitch, 12) === scale.root && scale.name !== 'Chromatic'
    rows.push(
      <div
        key={pitch}
        className="absolute left-0 border-b border-black/40"
        style={{
          top: RULER_H + (TOP - pitch) * ROW_H, height: ROW_H, width: KEY_W + contentWidth,
          background: isRoot ? '#262626' : lit ? '#1a1a1a' : isBlackKey(pitch) ? '#0f0f0f' : '#151515',
        }}
      />,
    )
  }
  const keys = []
  for (let pitch = TOP; pitch >= BOTTOM; pitch--) {
    const pad = isDrums ? PADS.find((p) => p.pitch === pitch)?.name : undefined
    const label = pad ?? (mod(pitch, 12) === 0 ? noteName(pitch) : '')
    keys.push(
      <button
        key={pitch}
        type="button"
        tabIndex={-1}
        aria-label={noteName(pitch)}
        title={noteName(pitch)}
        onPointerDown={() => {
          audioEngine.noteOn(track.id, pitch)
          trackPointer(() => {}, () => audioEngine.noteOff(track.id, pitch))
        }}
        className={`absolute left-0 w-full truncate border-b border-black/30 pr-1 text-right text-[9px] leading-[13px] ${
          isBlackKey(pitch) ? 'bg-[#1f1f1f] text-[#a6a6a6] hover:bg-[#3d3d3d]' : 'bg-[#d6d6d6] text-[#303030] hover:bg-white'
        }`}
        style={{ top: (TOP - pitch) * ROW_H, height: ROW_H }}
      >
        {label}
      </button>,
    )
  }
  const bars = Math.ceil(midi.lengthBeats / beatsPerBar)
  const lines = `linear-gradient(90deg, #444 1px, transparent 1px), linear-gradient(90deg, #2c2c2c 1px, transparent 1px)${step < 1 ? ', linear-gradient(90deg, #1f1f1f 1px, transparent 1px)' : ''}`
  const lineSizes = `${beatsPerBar * ppb}px 100%, ${ppb}px 100%${step < 1 ? `, ${step * ppb}px 100%` : ''}`

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div
        ref={scrollRef}
        data-testid="piano-roll"
        tabIndex={0}
        onKeyDown={handleKeyDown}
        className="relative min-h-0 flex-1 overflow-auto bg-[var(--bg-app)] outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--accent)]/40"
      >
        <div className="relative" style={{ width: KEY_W + contentWidth + 12, height: RULER_H + rowsHeight + VEL_H }}>
          {rows}
          <div
            className="absolute cursor-crosshair"
            style={{ left: KEY_W, top: RULER_H, width: contentWidth, height: rowsHeight, backgroundImage: lines, backgroundSize: lineSizes }}
            onPointerDown={(e) => {
              if (e.button !== 0) return
              scrollRef.current?.focus()
              if (e.shiftKey) select(e)
              else if (selected.size > 1) setSelected(new Set())
              else drawNote(e)
            }}
          >
            {notes.map((n) => (
              <div
                key={n.id}
                data-note={n.pitch}
                onPointerDown={(e) => dragNote(e, n, false)}
                onDoubleClick={() => commit(midi.notes.filter((m) => m.id !== n.id))}
                onContextMenu={(e) => {
                  e.preventDefault()
                  commit(midi.notes.filter((m) => m.id !== n.id))
                }}
                title={`${isDrums ? (PADS.find((p) => p.pitch === n.pitch)?.name ?? noteName(n.pitch)) : noteName(n.pitch)} · velocity ${Math.round(n.velocity * 127)}${n.chance !== undefined ? ` · plays ${Math.round(n.chance * 100)}% of the time` : ''}${n.bend?.length ? ' · bends' : ''}${n.locks ? ` · own ${Object.keys(n.locks).join(', ')}` : ''} — double-click to delete`}
                className={`absolute cursor-grab overflow-hidden rounded-[2px] border text-[9px] leading-[11px] text-black/80 ${
                  selected.has(n.id) ? 'z-10 border-white' : 'border-black/50'
                } ${n.start >= midi.lengthBeats ? 'opacity-30' : ''}`}
                style={{
                  left: n.start * ppb, top: (TOP - n.pitch) * ROW_H, height: ROW_H - 1, width: Math.max(4, n.length * ppb - 1),
                  ...(n.chance !== undefined && { borderStyle: 'dashed', borderColor: '#fff9' }),
                  background: `color-mix(in srgb, ${selected.has(n.id) ? '#fff' : tone} ${45 + n.velocity * 55}%, #111)`,
                }}
              >
                {n.length * ppb > 26 && !isDrums && <span className="pl-1">{noteName(n.pitch)}</span>}
                <div className="absolute right-0 top-0 h-full w-1.5 cursor-ew-resize" onPointerDown={(e) => dragNote(e, n, true)} />
              </div>
            ))}
            {marquee && (
              <div
                className="pointer-events-none absolute z-20 border border-[var(--accent)] bg-[var(--accent)]/15"
                style={{ left: marquee.x0, top: marquee.y0, width: marquee.x1 - marquee.x0, height: marquee.y1 - marquee.y0 }}
              />
            )}
          </div>
          <div className="sticky left-0 z-20" style={{ width: KEY_W, height: 0 }}>
            <div className="absolute" style={{ top: RULER_H, width: KEY_W, height: rowsHeight }}>{keys}</div>
          </div>
          <div className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--bg-panel)]" style={{ height: RULER_H }}>
            {Array.from({ length: bars }, (_, i) => (
              <span key={i} className="tnum absolute top-0.5 border-l border-[var(--border-strong)] pl-1 text-[10px] text-[var(--text-dim)]" style={{ left: KEY_W + i * beatsPerBar * ppb }}>
                {i + 1}
              </span>
            ))}
          </div>
          {/* A spacer, not a margin: a sticky box can't travel into its own margin. */}
          <div style={{ height: rowsHeight }} />
          <div
            className="sticky bottom-0 z-20 cursor-ns-resize border-t border-[var(--border-strong)] bg-[var(--bg-panel)]"
            style={{ height: VEL_H }}
            onPointerDown={dragVelocity}
            title={lane === 'chance' ? 'How likely each note is to play: drag the bars' : 'Velocity: drag the bars'}
          >
            {notes.map((n) => (
              <div key={n.id} className="pointer-events-none absolute bottom-0" style={{ left: KEY_W + n.start * ppb, height: 4 + laneValue(n) * (VEL_H - 10) }}>
                <div className="absolute -left-[3px] top-0 h-[7px] w-[7px] rounded-full" style={{ background: selected.has(n.id) ? '#fff' : tone }} />
                <div className="h-full w-px" style={{ background: selected.has(n.id) ? '#fff' : tone }} />
              </div>
            ))}
            <button
              type="button"
              title="Switch between velocity and chance"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setLane(lane === 'chance' ? 'velocity' : 'chance')}
              className="sticky left-1 top-1 cursor-pointer text-[9px] text-[var(--text-dim)] hover:text-[var(--text)]"
            >
              {lane === 'chance' ? 'Chance' : 'Velocity'} ⇅
            </button>
          </div>
          <div ref={headRef} className="pointer-events-none absolute left-0 top-0 z-[25] hidden h-full w-px bg-white/90" />
        </div>
      </div>
    </div>
  )
}

/** Drum sequencer: click cycles on → accent → off, dragging paints the same thing across steps. */
export function StepGrid({ clip, track }: { clip: Clip; track: Track }) {
  const { beatsPerBar, bpm, setNotes } = useProjectStore()
  const midi = clip.midi!
  const [draft, setDraft] = useState<Note[] | null>(null)
  const headRef = useRef<HTMLDivElement>(null)
  const notes = draft ?? midi.notes
  const steps = Math.round(midi.lengthBeats * 4)
  const CELL = steps > 32 ? 22 : 28
  const used = new Set(midi.notes.map((n) => n.pitch))
  const extra = [...used].filter((p) => !PADS.some((pad) => pad.pitch === p)).map((pitch) => ({ pitch, name: noteName(pitch) }))
  const pads = [...PADS, ...extra]

  const byCell = new Map<string, Note>()
  for (const n of notes) byCell.set(`${n.pitch}:${Math.round(n.start * 4)}`, n)

  useAnimationFrame(() => {
    const beat = contentBeat(clip, bpm)
    if (!headRef.current) return
    headRef.current.style.display = beat === null ? 'none' : 'block'
    if (beat !== null) headRef.current.style.transform = `translateX(${Math.floor(beat * 4) * CELL}px)`
  })

  function paint(e: React.PointerEvent, pitch: number, step: number) {
    if (e.button !== 0) return
    const existing = byCell.get(`${pitch}:${step}`)
    // The state this first click lands on is what the rest of the stroke paints.
    const velocity = !existing ? 0.78 : existing.velocity < 0.95 ? 1 : null
    if (velocity !== null) audioEngine.audition(track.id, pitch, velocity)
    let current = midi.notes
    const seen = new Set<string>()
    const put = (p: number, s: number) => {
      const key = `${p}:${s}`
      if (seen.has(key) || s < 0 || s >= steps) return
      seen.add(key)
      current = current.filter((n) => !(n.pitch === p && Math.round(n.start * 4) === s))
      if (velocity !== null) current = [...current, { id: uid(), pitch: p, start: s / 4, length: 0.25, velocity }]
      setDraft(current)
    }
    put(pitch, step)
    trackPointer(
      (ev) => {
        const cell = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-step]')
        if (cell && Number(cell.dataset.pitch) === pitch) put(pitch, Number(cell.dataset.step))
      },
      () => {
        setNotes(clip.id, current)
        setDraft(null)
      },
    )
  }

  return (
    <div data-testid="step-grid" className="min-h-0 flex-1 overflow-auto bg-[var(--bg-app)] p-2">
      <div className="relative" style={{ width: 96 + steps * CELL }}>
        <div ref={headRef} className="pointer-events-none absolute top-0 hidden h-full rounded bg-white/10" style={{ left: 96, width: CELL }} />
        {pads.map((pad) => (
          <div key={pad.pitch} className="flex items-center" style={{ height: 24 }}>
            <button
              type="button"
              onPointerDown={() => audioEngine.audition(track.id, pad.pitch)}
              className={`w-[92px] shrink-0 truncate pr-2 text-right text-[11px] hover:text-[var(--text)] ${used.has(pad.pitch) ? 'text-[var(--text)]' : 'text-[var(--text-faint)]'}`}
            >
              {pad.name}
            </button>
            {Array.from({ length: steps }, (_, i) => {
              const note = byCell.get(`${pad.pitch}:${i}`)
              const beat = Math.floor(i / 4)
              return (
                <button
                  key={i}
                  type="button"
                  data-step={i}
                  data-pitch={pad.pitch}
                  aria-label={`${pad.name} step ${i + 1}${note ? (note.velocity >= 0.95 ? ', accent' : ', on') : ''}`}
                  onPointerDown={(e) => paint(e, pad.pitch, i)}
                  className="grid h-full place-items-center"
                  style={{ width: CELL, marginLeft: i % (beatsPerBar * 4) === 0 ? 0 : undefined }}
                >
                  <span
                    className="block h-[18px] rounded-[3px]"
                    style={{
                      width: CELL - 4,
                      background: note
                        ? `color-mix(in srgb, ${trackTone(track)} ${note.velocity >= 0.95 ? 100 : 50 + note.velocity * 32}%, ${note.velocity >= 0.95 ? '#fff 25%' : '#111'})`
                        : beat % 2 ? '#1d1d1d' : '#2a2a2a',
                    }}
                  />
                </button>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}

/** Notes editor with its toolbar; drums open as a step grid and can switch to the piano roll. */
export function NoteEditor({ clip, track }: { clip: Clip; track: Track }) {
  const isDrums = track.instrument?.type === 'drums'
  const [asNotes, setAsNotes] = useState(false)
  const { beatsPerBar, setMidiLength, setNotes, updateClip } = useProjectStore()
  const midi = clip.midi!
  const grid = useUiStore((s) => s.grid)
  const steps = isDrums && !asNotes

  function doubleLength() {
    const len = midi.lengthBeats
    const copies = midi.notes.filter((n) => n.start < len).map((n) => ({ ...n, id: uid(), start: n.start + len }))
    useProjectStore.getState().edit((p) => {
      const patch = <T extends Clip>(c: T): T => {
        if (c.id !== clip.id) return c
        const unlooped = c.duration <= (len * 60) / p.bpm + 1e-3
        return { ...c, duration: unlooped ? c.duration * 2 : c.duration, midi: { ...midi, lengthBeats: len * 2, notes: [...midi.notes, ...copies] } }
      }
      return { clips: p.clips.map(patch), sessionClips: p.sessionClips.map(patch) }
    })
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1.5 overflow-x-auto border-b border-[var(--border)] px-2">
        {isDrums && (
          <>
            <Button size="sm" active={steps} onClick={() => setAsNotes(false)}>Steps</Button>
            <Button size="sm" active={!steps} onClick={() => setAsNotes(true)}>Notes</Button>
          </>
        )}
        <span className="pl-1 text-[11px] text-[var(--text-dim)]">Length</span>
        <NumberBox
          value={midi.lengthBeats / beatsPerBar}
          min={0.25}
          max={64}
          step={0.25}
          digits={Number.isInteger(midi.lengthBeats / beatsPerBar) ? 0 : 2}
          unit=" bar"
          className="w-16"
          title="Length of the pattern before it repeats"
          onChange={(bars) => setMidiLength(clip.id, Math.max(0.25, Math.round(bars * beatsPerBar * 4) / 4))}
        />
        <Button size="sm" onClick={doubleLength} title="Double the length and copy the notes">×2</Button>
        <Button size="sm" onClick={() => setNotes(clip.id, quantizeNotes(midi.notes, new Set(), grid > 0 ? grid : 0.25))} title="Move every note to the grid (⌘U in the piano roll for the selected ones)">
          Quantize
        </Button>
        <Button size="sm" onClick={() => setNotes(clip.id, midi.notes.map((n) => ({ ...n, start: Math.max(0, n.start + (Math.random() - 0.5) * 0.03), velocity: clamp(n.velocity + (Math.random() - 0.5) * 0.2, 0.05, 1) })))} title="Loosen timing and velocity a little">
          Humanize
        </Button>
        <Button size="sm" onClick={() => setNotes(clip.id, [])}>Clear</Button>
        <Button size="sm" active={clip.muted} onClick={() => updateClip(clip.id, { muted: !clip.muted })}>Mute</Button>
        <span className="ml-auto whitespace-nowrap pl-3 text-[11px] text-[var(--text-faint)]">
          {steps ? 'Click: on, accent, off. Drag to paint.' : 'Click to add, drag to stretch, Shift-drag to select, double-click to delete'}
        </span>
      </div>
      {steps ? <StepGrid clip={clip} track={track} /> : <PianoRoll clip={clip} track={track} />}
    </div>
  )
}
