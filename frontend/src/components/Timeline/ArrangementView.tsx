import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  addAudioTrack, addMidiTrack, barSeconds, clipToSampler, clipToSession, copySelection, createMidiClip, deleteSelection,
  duplicateSelection, enableWarp, importFiles, matchProjectTempo, seek, separateClip, togglePlay,
} from '../../actions'
import { audioEngine } from '../../audio-engine/AudioEngine'
import { makeDevice } from '../../audio-engine/devices/presets'
import { automationTargets } from '../../lib/automationTargets'
import { clipEnd } from '../../lib/clipOps'
import { placeDevice } from '../../lib/deviceActions'
import { droppedFiles, getDragDevice, isDroppable, trackPointer } from '../../lib/drag'
import { adaptiveGrid, formatBars } from '../../lib/music'
import { describeTrack, trackTone } from '../../lib/stemColors'
import { useAnimationFrame } from '../../lib/useAnimationFrame'
import { projectData, useProjectStore } from '../../stores/projectStore'
import { setUi, useUiStore, type MenuItem } from '../../stores/uiStore'
import type { Clip, Track } from '../../types/project'
import { Button, ToolbarDivider } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { AutomationLaneView } from './AutomationLaneView'
import { ClipBox } from './ClipBox'
import { TrackHeader } from './TrackHeader'

const LANE_H = 78
const RETURN_H = 62
const AUTOMATION_H = 64
const RULER_H = 34
const LOOP_H = 13
const HEADER_W = 216
const MIN_PPS = 1.5
const MAX_PPS = 800

function Ruler({ bpm, beatsPerBar, pps, viewLeft, viewRight }: { bpm: number; beatsPerBar: number; pps: number; viewLeft: number; viewRight: number }) {
  const ppb = (pps * 60) / bpm
  const perBar = ppb * beatsPerBar
  const every = [1, 2, 4, 8, 16, 32, 64].find((n) => n * perBar >= 44) ?? 128
  const showBeats = perBar / beatsPerBar >= 34
  const step = showBeats ? ppb : every * perBar
  const marks = []
  for (let i = Math.max(0, Math.floor(viewLeft / step)); i * step < viewRight; i++) {
    const beat = showBeats ? i % beatsPerBar : 0
    const bar = showBeats ? Math.floor(i / beatsPerBar) : i * every
    marks.push(
      <div key={i} className="absolute bottom-0 border-l border-[var(--border-strong)] pl-1" style={{ left: i * step, height: beat ? 7 : RULER_H - LOOP_H }}>
        <span className="tnum block whitespace-nowrap text-[10px] leading-[14px] text-[var(--text-dim)]" hidden={beat > 0 && ppb < 60}>
          {beat ? `${bar + 1}.${beat + 1}` : bar + 1}
        </span>
      </div>,
    )
  }
  return <>{marks}</>
}

export function ArrangementView({ onCropAll, onPolish }: { onCropAll: () => void; onPolish: () => void }) {
  const { tracks, clips, bpm, beatsPerBar } = useProjectStore()
  const { selectedClipId, selection, loop, snap: snapOn, grid, follow, automationOpen, isPlaying, isRecording } = useUiStore()
  const [pps, setPps] = useState(48)
  const [view, setView] = useState({ left: 0, width: 1400 })
  const [dropAt, setDropAt] = useState<{ top: number; height: number; x: number } | null>(null)
  const importRef = useRef<HTMLInputElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const playheadRef = useRef<HTMLDivElement>(null)
  const recordRef = useRef<HTMLDivElement>(null)
  const zoomAnchor = useRef<{ time: number; cursorX: number } | null>(null)

  const duration = clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0)
  const bar = (60 / bpm) * beatsPerBar
  const lanesWidth = Math.max(view.width, (duration + bar * 16) * pps)
  const anySolo = tracks.some((t) => t.soloed && t.kind !== 'return')
  const gridBeats = grid === 0 ? adaptiveGrid((pps * 60) / bpm, beatsPerBar) : grid < 0 ? beatsPerBar : grid
  const gridSeconds = (gridBeats * 60) / bpm

  const rows: { track: Track; top: number; height: number; automation: number }[] = []
  let contentHeight = 0
  for (const track of tracks) {
    const height = track.kind === 'return' ? RETURN_H : LANE_H
    const automation = automationOpen[track.id] ? AUTOMATION_H : 0
    rows.push({ track, top: contentHeight, height, automation })
    contentHeight += height + automation
  }

  // --- Viewport ------------------------------------------------------------------------------

  const measure = () => {
    const el = scrollRef.current
    if (el) setView({ left: el.scrollLeft, width: el.clientWidth - HEADER_W })
  }
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    // React registers wheel listeners as passive, and zooming has to stop the page from scrolling.
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const cursorX = e.clientX - el.getBoundingClientRect().left
      setPps((p) => {
        const next = Math.max(MIN_PPS, Math.min(MAX_PPS, p * Math.exp(-e.deltaY * 0.004)))
        zoomAnchor.current = { time: (el.scrollLeft + cursorX - HEADER_W) / p, cursorX }
        return next
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      observer.disconnect()
      el.removeEventListener('wheel', onWheel)
    }
  }, [])

  // After zooming, pin the time that was under the cursor back under the cursor.
  useLayoutEffect(() => {
    if (!zoomAnchor.current || !scrollRef.current) return
    const { time, cursorX } = zoomAnchor.current
    scrollRef.current.scrollLeft = time * pps + HEADER_W - cursorX
    zoomAnchor.current = null
    measure()
  }, [pps])

  // Open on the whole song. An empty project keeps a zoom that's comfortable for writing.
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (el && duration > 0) setPps(Math.max(MIN_PPS, Math.min(48, (el.clientWidth - HEADER_W - 40) / duration)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function zoomBy(factor: number) {
    const el = scrollRef.current
    if (!el) return
    const cursorX = HEADER_W + (el.clientWidth - HEADER_W) / 2
    zoomAnchor.current = { time: (el.scrollLeft + cursorX - HEADER_W) / pps, cursorX }
    setPps((p) => Math.max(MIN_PPS, Math.min(MAX_PPS, p * factor)))
  }
  function zoomToFit() {
    const el = scrollRef.current
    if (!el || duration <= 0) return
    zoomAnchor.current = { time: 0, cursorX: HEADER_W }
    setPps(Math.max(MIN_PPS, Math.min(MAX_PPS, (el.clientWidth - HEADER_W - 40) / duration)))
  }

  const recordFrom = useRef(0)
  useAnimationFrame(() => {
    const t = audioEngine.getCurrentTime()
    if (playheadRef.current) playheadRef.current.style.transform = `translateX(${HEADER_W + t * pps}px)`
    const recording = audioEngine.isRecording()
    if (!recording) recordFrom.current = t
    if (recordRef.current) {
      recordRef.current.style.display = recording ? 'block' : 'none'
      recordRef.current.style.left = `${HEADER_W + recordFrom.current * pps}px`
      recordRef.current.style.width = `${Math.max(0, t - recordFrom.current) * pps}px`
    }
    const el = scrollRef.current
    if (follow && isPlaying && el) {
      const x = t * pps
      const width = el.clientWidth - HEADER_W
      if (x < el.scrollLeft || x > el.scrollLeft + width - 40) el.scrollLeft = Math.max(0, x - 60)
    }
  })

  // --- Coordinates ---------------------------------------------------------------------------

  function timeAt(clientX: number): number {
    const el = scrollRef.current!
    return Math.max(0, (clientX - el.getBoundingClientRect().left + el.scrollLeft - HEADER_W) / pps)
  }
  function rowAt(clientY: number) {
    const el = scrollRef.current!
    const y = clientY - el.getBoundingClientRect().top + el.scrollTop - RULER_H
    return rows.find((r) => y >= r.top && y < r.top + r.height + r.automation) ?? null
  }

  /** Nearest grid line, clip edge or playhead, when within a few pixels. */
  function snap(time: number, exceptClipId?: string): number {
    if (!snapOn) return Math.max(0, time)
    const onGrid = Math.round(time / gridSeconds) * gridSeconds
    let best = Math.abs(onGrid - time) * pps < Math.max(10, (gridSeconds * pps) / 2) ? onGrid : time
    let dist = 7 / pps
    const candidates = [audioEngine.getCurrentTime()]
    for (const c of clips) if (c.id !== exceptClipId) candidates.push(c.timelineStart, clipEnd(c))
    for (const c of candidates) {
      if (Math.abs(c - time) < dist) {
        dist = Math.abs(c - time)
        best = c
      }
    }
    return Math.max(0, best)
  }

  function trackAt(clientY: number, clip: Clip) {
    const row = rowAt(clientY)
    if (!row || row.track.kind !== (clip.midi ? 'midi' : 'audio')) return null
    return { id: row.track.id, offset: row.top - rows.find((r) => r.track.id === clip.trackId)!.top }
  }

  // --- Pointer -------------------------------------------------------------------------------

  /** Drag across lanes to select time; a plain click places the playhead. */
  function beginSelect(e: React.PointerEvent, clip?: Clip) {
    if (e.button !== 0) return
    e.stopPropagation()
    const startRow = rowAt(e.clientY)
    if (!startRow) return
    const x0 = e.clientX
    const t0 = timeAt(x0)
    if (e.shiftKey) {
      beginLoop(t0)
      return
    }
    let dragged = false
    trackPointer(
      (ev) => {
        if (!dragged && Math.abs(ev.clientX - x0) < 4) return
        dragged = true
        const a = snap(t0)
        const b = snap(timeAt(ev.clientX))
        const row = rowAt(ev.clientY) ?? startRow
        const [i, j] = [rows.indexOf(startRow), rows.indexOf(row)].sort((x, y) => x - y)
        const trackIds = rows.slice(i, j + 1).filter((r) => r.track.kind !== 'return').map((r) => r.track.id)
        setUi({
          selection: a === b || !trackIds.length ? null : { trackIds, start: Math.min(a, b), end: Math.max(a, b) },
          selectedTrackId: startRow.track.id,
          selectedClipId: clip?.id ?? null,
        })
      },
      () => {
        if (dragged) return
        seek(t0)
        setUi({ selection: null, selectedClipId: clip?.id ?? null, selectedTrackId: startRow.track.id })
      },
    )
  }

  function beginLoop(t0: number) {
    const a = snap(t0)
    trackPointer((ev) => {
      const b = snap(timeAt(ev.clientX))
      if (a !== b) setUi({ loop: { enabled: true, start: Math.min(a, b), end: Math.max(a, b) } })
    })
  }
  function dragLoop(e: React.PointerEvent, part: 'start' | 'end' | 'move') {
    e.stopPropagation()
    const x0 = e.clientX
    trackPointer((ev) => {
      const d = (ev.clientX - x0) / pps
      if (part === 'start') setUi({ loop: { ...loop, start: Math.min(snap(loop.start + d), loop.end - 0.05) } })
      else if (part === 'end') setUi({ loop: { ...loop, end: Math.max(snap(loop.end + d), loop.start + 0.05) } })
      else {
        const start = snap(loop.start + d)
        setUi({ loop: { ...loop, start, end: start + loop.end - loop.start } })
      }
    })
  }

  /** The ruler scrubs: playback pauses under the finger and picks up where it is let go. */
  function scrub(e: React.PointerEvent) {
    if (e.button !== 0) return
    e.stopPropagation()
    if (e.shiftKey) {
      beginLoop(timeAt(e.clientX))
      return
    }
    const resume = audioEngine.isPlaying() && !isRecording
    let paused = false
    seek(timeAt(e.clientX))
    trackPointer(
      (ev) => {
        if (resume && !paused) {
          paused = true
          togglePlay()
        }
        if (!isRecording) seek(timeAt(ev.clientX))
      },
      () => {
        if (paused) togglePlay()
      },
    )
  }

  // --- Drop ----------------------------------------------------------------------------------

  function handleDragOver(e: React.DragEvent) {
    if (!isDroppable(e)) return
    e.preventDefault()
    const row = rowAt(e.clientY)
    setDropAt({ top: RULER_H + (row?.top ?? contentHeight), height: row?.height ?? LANE_H, x: snap(timeAt(e.clientX)) })
  }
  function handleDrop(e: React.DragEvent) {
    e.preventDefault()
    e.stopPropagation()
    setDropAt(null)
    const row = rowAt(e.clientY)
    const device = getDragDevice(e)
    if (device) {
      placeDevice(device, row?.track.id ?? null)
      return
    }
    const overHeader = e.clientX - scrollRef.current!.getBoundingClientRect().left < HEADER_W
    const target = { trackId: row?.track.id, at: overHeader ? 0 : snap(timeAt(e.clientX)) }
    void droppedFiles(e).then((files) => importFiles(files, target))
  }

  // --- Context menu --------------------------------------------------------------------------

  function openClipMenu(e: React.MouseEvent, clip: Clip) {
    e.preventDefault()
    e.stopPropagation()
    const s = useProjectStore.getState()
    const time = timeAt(e.clientX)
    const inSelection = selection && selection.trackIds.includes(clip.trackId) && time >= selection.start && time <= selection.end
    const items: MenuItem[] = []
    if (inSelection) {
      const { trackIds, start, end } = selection
      const done = () => setUi({ selection: null })
      items.push(
        { label: 'Duplicate selection', shortcut: '⌘D', onClick: duplicateSelection },
        { label: 'Copy selection to new track', shortcut: '⇧⌘D', onClick: () => s.rangeToNewTracks(trackIds, start, end, true) },
        { label: 'Move selection to new track', onClick: () => { s.rangeToNewTracks(trackIds, start, end, false); done() } },
        { label: 'Loop selection', shortcut: '⌘L', onClick: () => setUi({ loop: { enabled: true, start, end } }) },
        { label: 'Crop song to selection', onClick: () => { s.cropSong(start, end); done() } },
        { label: 'Silence selection', onClick: () => { s.silenceRange(trackIds, start, end); done() } },
        { label: 'Delete selection', shortcut: '⌫', danger: true, onClick: deleteSelection },
      )
      if (!clip.midi) items.push({ label: 'Selection to sampler', onClick: () => clipToSampler(clip.id, { start, end }) })
    }
    const playhead = audioEngine.getCurrentTime()
    items.push(
      { label: `Move clip to playhead (${formatBars(playhead, bpm, beatsPerBar)})`, onClick: () => s.moveClip(clip.id, playhead) },
      { label: 'Split here', onClick: () => s.splitClip(clip.id, snap(time)) },
      { label: 'Duplicate clip', shortcut: '⌘D', onClick: () => s.duplicateClip(clip.id) },
      { label: 'Copy clip', shortcut: '⌘C', onClick: () => { setUi({ selection: null, selectedClipId: clip.id }); copySelection() } },
      { label: 'Move clip to new track', onClick: () => s.clipToNewTrack(clip.id) },
      { label: 'Add to Session', onClick: () => clipToSession(clip.id) },
    )
    if (!clip.midi) {
      items.push(
        { label: 'Set project tempo from this', onClick: () => void matchProjectTempo(clip.id) },
        clip.warpBpm
          ? { label: 'Stop following project tempo', onClick: () => s.setWarp(clip.id, null) }
          : { label: 'Warp to project tempo', onClick: () => void enableWarp(clip.id) },
      )
      items.push({ label: 'Split into stems', onClick: () => void separateClip(clip.id) })
      if (!inSelection) items.push({ label: 'Clip to sampler', onClick: () => clipToSampler(clip.id) })
    }
    items.push(
      { label: clip.muted ? 'Unmute clip' : 'Silence clip', onClick: () => s.updateClip(clip.id, { muted: !clip.muted }) },
      { label: 'Delete clip', danger: true, onClick: () => s.removeClips([clip.id]) },
    )
    setUi({ menu: { x: e.clientX, y: e.clientY, items }, ...(inSelection ? {} : { selectedClipId: clip.id, selectedTrackId: clip.trackId }) })
  }

  const viewLeft = view.left
  const viewRight = view.left + view.width
  const gridPx = gridSeconds * pps
  const barPx = bar * pps
  const gridLines = {
    backgroundImage: `linear-gradient(90deg, var(--grid-bar) 1px, transparent 1px)${gridPx >= 6 ? ', linear-gradient(90deg, var(--grid-line) 1px, transparent 1px)' : ''}`,
    backgroundSize: `${Math.max(barPx, gridPx)}px 100%${gridPx >= 6 ? `, ${gridPx}px 100%` : ''}`,
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-1.5 overflow-x-auto border-b border-[var(--border)] bg-[var(--bg-panel)] px-3">
        <Button variant="ghost" size="sm" onClick={() => addMidiTrack(makeDevice('synth'))} title="New MIDI track with a synth">+ MIDI</Button>
        <Button variant="ghost" size="sm" onClick={() => addMidiTrack(makeDevice('drums'))} title="New MIDI track with a drum rack">+ Drums</Button>
        <Button variant="ghost" size="sm" onClick={addAudioTrack} title="New audio track">+ Audio</Button>
        <Button variant="ghost" size="sm" onClick={() => importRef.current?.click()} title="Bring in audio, MIDI or a .zip of loops. You can also drop files on a track.">Import…</Button>
        <input
          ref={importRef}
          type="file"
          multiple
          accept="audio/*,.mid,.midi,.zip"
          className="hidden"
          onChange={(e) => {
            void importFiles(Array.from(e.target.files ?? []))
            e.target.value = ''
          }}
        />
        <ToolbarDivider />
        <Button variant="ghost" size="sm" onClick={() => useProjectStore.getState().splitAllAt(audioEngine.getCurrentTime())} title="Split every track at the playhead (⌘E)">
          Cut at playhead
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={!selection}
          onClick={() => {
            if (!selection) return
            useProjectStore.getState().cropSong(selection.start, selection.end)
            setUi({ selection: null })
          }}
          title="Crop the song to the selection"
        >
          Crop
        </Button>
        <Button variant="ghost" size="sm" onClick={onCropAll} disabled={!clips.length} title="Trim the start and end of the whole song">Crop all song</Button>
        <Button size="sm" variant="danger" disabled={!selection && !selectedClipId} onClick={deleteSelection} title="Delete the selection or clip (⌫)">
          Delete
        </Button>
        <div className="ml-auto flex items-center gap-1.5">
          <Button size="sm" disabled={!clips.length} onClick={onPolish} title="Make it sound good: pick sounds, clean up the notes, mix and master" aria-label="Make it sound good">
            <span className="flex items-center gap-1.5"><Icon name="polish" size={14} /><span className="max-[1180px]:hidden">Make it sound good</span></span>
          </Button>
          <Button variant="ghost" size="sm" active={follow} onClick={() => setUi({ follow: !follow })} title="Keep the playhead in view">Follow</Button>
          <ToolbarDivider />
          <Button variant="ghost" size="sm" onClick={() => zoomBy(1 / 1.4)} title="Zoom out" aria-label="Zoom out">−</Button>
          <Button variant="ghost" size="sm" onClick={zoomToFit} title="Fit the whole song">Fit</Button>
          <Button variant="ghost" size="sm" onClick={() => zoomBy(1.4)} title="Zoom in" aria-label="Zoom in">+</Button>
        </div>
      </div>

      {/* One scroller for both axes: headers stick left, ruler sticks top. */}
      <div
        ref={scrollRef}
        data-testid="arrangement"
        className="relative min-h-0 flex-1 overflow-auto bg-[var(--bg-lane)]"
        onScroll={measure}
        onDragOver={handleDragOver}
        onDragLeave={() => setDropAt(null)}
        onDrop={handleDrop}
      >
        <div className="relative" style={{ width: HEADER_W + lanesWidth, minHeight: '100%', height: RULER_H + contentHeight + 60 }}>
          <div className="sticky top-0 z-30 flex" style={{ height: RULER_H }}>
            <div className="sticky left-0 z-40 shrink-0 border-b border-r border-[var(--border)] bg-[var(--bg-panel)]" style={{ width: HEADER_W }} />
            <div className="relative cursor-col-resize border-b border-[var(--border)] bg-[var(--bg-panel)]" style={{ width: lanesWidth }} onPointerDown={scrub}>
              <Ruler bpm={bpm} beatsPerBar={beatsPerBar} pps={pps} viewLeft={viewLeft} viewRight={viewRight} />
              <div
                className="absolute left-0 top-0 w-full cursor-crosshair bg-[var(--bg-app)]"
                style={{ height: LOOP_H }}
                title="Drag to set the loop"
                onPointerDown={(e) => {
                  e.stopPropagation()
                  beginLoop(timeAt(e.clientX))
                }}
              />
              {loop.end > loop.start && (
                <div
                  className="absolute top-[2px] cursor-grab rounded-sm"
                  style={{ left: loop.start * pps, width: (loop.end - loop.start) * pps, height: LOOP_H - 4, background: loop.enabled ? 'var(--accent)' : 'var(--border-strong)' }}
                  onPointerDown={(e) => dragLoop(e, 'move')}
                  onDoubleClick={() => setUi({ loop: { ...loop, enabled: !loop.enabled } })}
                  title="Loop: drag to move, drag the ends to resize"
                >
                  <div className="absolute -left-1 top-0 h-full w-2 cursor-ew-resize rounded-sm border border-black bg-white" onPointerDown={(e) => dragLoop(e, 'start')} />
                  <div className="absolute -right-1 top-0 h-full w-2 cursor-ew-resize rounded-sm border border-black bg-white" onPointerDown={(e) => dragLoop(e, 'end')} />
                </div>
              )}
            </div>
          </div>

          {rows.map(({ track, height, automation }) => {
            const silenced = track.muted || (anySolo && !track.soloed && track.kind !== 'return')
            const described = describeTrack(track.name)
            const color = trackTone(track)
            const target = automation ? automationTargets(track, projectData(useProjectStore.getState())).find((t) => t.target === automationOpen[track.id]) : undefined
            return (
              <div key={track.id} className="flex">
                <div className="sticky left-0 z-20 shrink-0" style={{ width: HEADER_W }}>
                  <TrackHeader track={track} silenced={silenced} height={height} automationHeight={automation} />
                </div>
                <div style={{ width: lanesWidth }}>
                  <div
                    data-lane={track.id}
                    className={`relative border-b border-[var(--border)] ${silenced ? 'opacity-45' : ''} ${track.kind === 'return' ? 'bg-[var(--bg-app)]' : ''}`}
                    style={{ height, ...(track.kind === 'return' ? {} : gridLines) }}
                    onPointerDown={(e) => beginSelect(e)}
                    onDoubleClick={(e) => track.kind === 'midi' && createMidiClip(track.id, timeAt(e.clientX))}
                    title={track.kind === 'midi' && !clips.some((c) => c.trackId === track.id) ? 'Double-click to create a clip' : undefined}
                  >
                    {clips
                      .filter((c) => c.trackId === track.id)
                      .map((clip) => (
                        <ClipBox
                          key={clip.id}
                          clip={clip}
                          bpm={bpm}
                          pps={pps}
                          height={height - 1}
                          selected={clip.id === selectedClipId}
                          color={color}
                          label={clip.name ?? described.title}
                          viewLeft={viewLeft}
                          viewRight={viewRight}
                          snap={snap}
                          trackAt={trackAt}
                          onBodyPointerDown={beginSelect}
                          onContextMenu={openClipMenu}
                        />
                      ))}
                    {selection?.trackIds.includes(track.id) && (
                      <div
                        className="pointer-events-none absolute top-0 z-10 h-full border-x border-white/70 bg-white/20"
                        style={{ left: selection.start * pps, width: (selection.end - selection.start) * pps }}
                      />
                    )}
                  </div>
                  {target && (
                    <div className="border-b border-[var(--border)] bg-[var(--bg-app)]">
                      <AutomationLaneView track={track} target={target} pps={pps} width={lanesWidth} height={automation - 1} color={color} snap={snap} />
                    </div>
                  )}
                </div>
              </div>
            )
          })}

          {loop.enabled && loop.end > loop.start && (
            <div
              className="pointer-events-none absolute z-[4] border-x border-[var(--accent)]/40 bg-[var(--accent)]/[0.03]"
              style={{ left: HEADER_W + loop.start * pps, width: (loop.end - loop.start) * pps, top: RULER_H, height: contentHeight }}
            />
          )}
          <div ref={recordRef} className="pointer-events-none absolute z-[6] hidden bg-[var(--danger)]/20" style={{ top: RULER_H, height: contentHeight }} />
          {dropAt && (
            <div
              className="pointer-events-none absolute z-[16] border-l-2 border-[var(--accent)] bg-[var(--accent)]/15"
              style={{ left: HEADER_W + dropAt.x * pps, right: 0, top: dropAt.top, height: dropAt.height }}
            />
          )}
          {/* Above clips, below the sticky lane headers. */}
          <div ref={playheadRef} data-testid="playhead" className="pointer-events-none absolute left-0 top-0 z-[31] w-px" style={{ height: RULER_H + contentHeight, clipPath: 'none' }}>
            <div className="absolute bottom-0 left-0 w-px bg-white/90" style={{ top: LOOP_H }} />
            <div className="absolute -left-[5px] border-x-[5px] border-t-[7px] border-x-transparent border-t-white" style={{ top: LOOP_H }} />
          </div>
          {!tracks.some((t) => t.kind !== 'return') && (
            <p className="pointer-events-none absolute left-1/2 top-1/2 text-xs text-[var(--text-faint)]">Drop audio or MIDI here</p>
          )}
        </div>
      </div>
      {duration > 0 && <span className="sr-only">{`Song length ${(duration / barSeconds()).toFixed(0)} bars`}</span>}
    </div>
  )
}
