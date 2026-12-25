import { useRef, useState } from 'react'
import {
  exportMidi, exportMix, exportStems, play, save, seek, stop, toggleLoop, togglePlay, toggleRecord,
} from '../../actions'
import { audioEngine } from '../../audio-engine/AudioEngine'
import { useRecordedStore } from '../../audio-engine/devices/recorded'
import { useWarpStore } from '../../audio-engine/warpCache'
import { GRID_OPTIONS, formatBars, formatTime, noteName, parseTime } from '../../lib/music'
import { SCALES } from '../../lib/scales'
import { useAnimationFrame } from '../../lib/useAnimationFrame'
import { redo, undo, useProjectStore } from '../../stores/projectStore'
import { setUi, toast, useUiStore } from '../../stores/uiStore'
import { connectMidiInputs } from '../../useKeyboard'
import { Button, ToolbarDivider } from '../ui/Button'
import { AssistantButton } from './AssistantButton'
import { Icon } from '../ui/Icon'
import { NumberBox } from '../ui/NumberBox'
import { Select } from '../ui/Select'

const ROOTS = Array.from({ length: 12 }, (_, i) => ({ value: i, label: noteName(i).replace(/-?\d+$/, '') }))

function TapTempo() {
  const taps = useRef<number[]>([])
  return (
    <Button
      variant="ghost"
      size="sm"
      title="Tap along to set the tempo"
      onClick={() => {
        const now = performance.now()
        if (now - (taps.current.at(-1) ?? 0) > 2000) taps.current = []
        taps.current = [...taps.current.slice(-7), now]
        const t = taps.current
        if (t.length >= 3) useProjectStore.getState().setBpm(Math.round(60000 / ((now - t[0]) / (t.length - 1))))
      }}
    >
      Tap
    </Button>
  )
}

/** bars.beats plus an editable m:ss clock, written straight to the DOM while playing. */
function Clock() {
  const { bpm, beatsPerBar } = useProjectStore()
  const bars = useRef<HTMLSpanElement>(null)
  const time = useRef<HTMLButtonElement>(null)
  const [draft, setDraft] = useState<string | null>(null)
  useAnimationFrame(() => {
    const t = audioEngine.getCurrentTime()
    if (bars.current) bars.current.textContent = formatBars(t, bpm, beatsPerBar)
    if (time.current) time.current.textContent = `${formatTime(t)}.${Math.floor((t % 1) * 10)}`
  })
  const commit = () => {
    const t = parseTime(draft ?? '')
    if (t !== null) seek(t)
    setDraft(null)
  }
  return (
    <div className="flex items-center gap-2 rounded-lg bg-[var(--bg-app)] px-3 py-1.5">
      <span ref={bars} data-testid="position" className="tnum w-14 text-[13px] font-medium">1.1.1</span>
      {draft === null ? (
        <button ref={time} type="button" className="tnum w-11 max-[1180px]:hidden text-left text-[11px] text-[var(--text-dim)] hover:text-[var(--text)]" title="Click to type a time" onClick={() => setDraft(formatTime(audioEngine.getCurrentTime()))}>0:00.0</button>
      ) : (
        <input
          autoFocus
          value={draft}
          aria-label="Go to time (m:ss)"
          onFocus={(e) => e.target.select()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Enter') commit()
            if (e.key === 'Escape') setDraft(null)
          }}
          className="tnum w-11 bg-transparent text-[11px] outline outline-1 outline-[var(--accent)]"
        />
      )}
    </div>
  )
}

function useHistory() {
  const [past, setPast] = useState(false)
  const [future, setFuture] = useState(false)
  useAnimationFrame(() => {
    const h = useProjectStore.temporal.getState()
    if (h.pastStates.length > 0 !== past) setPast(!past)
    if (h.futureStates.length > 0 !== future) setFuture(!future)
  })
  return { past, future }
}

export function ControlBar({ onProjects, onShortcuts, onAssistant, onLearn }: { onProjects: () => void; onShortcuts: () => void; onAssistant: () => void; onLearn: () => void }) {
  const { bpm, beatsPerBar, swing, scale, setBpm, edit } = useProjectStore()
  const ui = useUiStore()
  const pending = useWarpStore((s) => s.pending)
  const loading = useRecordedStore((s) => s.loading)
  const { past, future } = useHistory()
  const [exporting, setExporting] = useState('')

  async function run(label: string, job: () => void | Promise<void>) {
    setExporting(label)
    // Let the label paint before a render hogs the thread.
    await new Promise((r) => setTimeout(r, 30))
    await job()
    setExporting('')
  }
  async function handleSave() {
    if (!ui.project) return onProjects()
    await save()
    toast('Saved')
  }

  return (
    <header className="flex shrink-0 flex-col border-b border-[var(--border)] bg-[var(--bg-panel)]">
      <div className="flex h-12 items-center gap-1.5 overflow-x-auto px-3">
        <Button variant="ghost" onClick={onProjects} title="Projects" className="max-w-[180px]">
          <span className="truncate font-semibold text-[var(--text)]">{ui.project?.name ?? 'MyDAW'}</span>
        </Button>
        <Button variant="ghost" size="sm" onClick={() => void handleSave()} title="Save (⌘S)">Save</Button>
        <ToolbarDivider className="max-[1180px]:hidden" />
        <Button variant="ghost" size="sm" disabled={!past} onClick={undo} title="Undo (⌘Z)" aria-label="Undo"><Icon name="undo" /></Button>
        <Button variant="ghost" size="sm" disabled={!future} onClick={redo} title="Redo (⇧⌘Z)" aria-label="Redo"><Icon name="redo" /></Button>
        <ToolbarDivider className="max-[1180px]:hidden" />

        <NumberBox value={bpm} min={20} max={400} digits={Number.isInteger(bpm) ? 0 : 2} title="Tempo (drag, or click to type)" className="w-14" onChange={setBpm} />

        <div className="mx-auto flex items-center gap-1.5 px-2">
          <Button variant="ghost" onClick={() => (ui.isPlaying ? seek(0) : stop())} title="Back to start (Home)" aria-label="Back to start"><Icon name="start" /></Button>
          <Button variant="primary" onClick={togglePlay} title="Play / pause (Space)" aria-label={ui.isPlaying ? 'Pause' : 'Play'} className="w-8 !rounded-full !px-0"><Icon name={ui.isPlaying ? 'pause' : 'play'} /></Button>
          <Button variant="ghost" onClick={stop} title="Stop" aria-label="Stop"><Icon name="stop" /></Button>
          <Button
            variant="ghost"
            onClick={() => void toggleRecord()}
            title="Record (R)"
            aria-label="Record"
            aria-pressed={ui.isRecording}
            className={ui.isRecording ? 'animate-pulse !px-2.5 !bg-[var(--danger)] !text-white' : '!px-2.5 !text-[var(--danger)]'}
          >
            <Icon name="record" />
          </Button>
          <Button variant="ghost" active={ui.loop.enabled} onClick={toggleLoop} title="Loop (⌘L)">Loop</Button>
          <Clock />
          {ui.session.overridden.length > 0 && (
            <Button size="sm" onClick={() => { audioEngine.backToArrangement(); if (!audioEngine.isPlaying()) play() }} title="Session clips are playing instead of the arrangement. Click to return to it." variant="primary">
              Back to Arrangement
            </Button>
          )}
        </div>

        <div className="flex rounded-lg bg-[var(--bg-app)] p-0.5" role="tablist" title="Switch view (Tab)">
          {(['session', 'arrangement'] as const).map((v) => (
            <button key={v} type="button" role="tab" aria-selected={ui.view === v} onClick={() => setUi({ view: v })} className={`rounded-md px-2.5 py-1 text-[11px] capitalize ${ui.view === v ? 'bg-[var(--bg-raised-hover)] text-[var(--text)]' : 'text-[var(--text-dim)]'}`}>
              {v}
            </button>
          ))}
        </div>
        <Button size="sm" variant="ghost" active={ui.masteringOpen} onClick={() => setUi({ masteringOpen: !ui.masteringOpen })}>Mastering</Button>
        <AssistantButton onClick={onAssistant} />
        <Select
          value=""
          title="Export"
          className="w-[92px] shrink-0 font-medium !text-[var(--text)] hover:!bg-[var(--bg-raised-hover)]"
          options={[
            { value: '', label: exporting || 'Export' }, { value: 'wav', label: 'Mix as WAV' }, { value: 'mp3', label: 'Mix as MP3' },
            { value: 'stems', label: 'One WAV per track' }, { value: 'midi', label: 'MIDI file' },
          ]}
          onChange={(what) => {
            if (exporting || !what) return
            if (what === 'midi') exportMidi()
            else void run('Rendering…', () => (what === 'stems' ? exportStems() : exportMix(what as 'wav' | 'mp3')))
          }}
        />
        <Button variant="ghost" size="sm" onClick={onLearn} title="Tutorials for everything, from a first beat to a finished master">Learn</Button>
        <Button variant="ghost" size="sm" onClick={onShortcuts} title="Keyboard & mouse" aria-label="Keyboard and mouse help">?</Button>
      </div>

      <div className="flex h-9 items-center gap-1.5 overflow-x-auto border-t border-[var(--border)] px-3 text-[11px] text-[var(--text-dim)]">
        <Button size="sm" variant="ghost" active={ui.browserOpen} onClick={() => setUi({ browserOpen: !ui.browserOpen })}>Browser</Button>
        <ToolbarDivider />
        <TapTempo />
        <Select value={beatsPerBar} title="Beats per bar" options={[2, 3, 4, 5, 6, 7].map((n) => ({ value: n, label: `${n}/4` }))} onChange={(n) => edit(() => ({ beatsPerBar: n }))} />
        <Button size="sm" variant="ghost" active={ui.metronome} onClick={() => setUi({ metronome: !ui.metronome })} title="Metronome; also counts in before recording">Click</Button>
        <ToolbarDivider />
        <Button size="sm" variant="ghost" active={ui.snap} onClick={() => setUi({ snap: !ui.snap })} title="Snap to the grid">Snap</Button>
        <Select value={ui.grid} title="Grid size" options={[{ value: 0, label: 'Auto grid' }, ...GRID_OPTIONS.map((g) => ({ value: g.beats, label: g.label }))]} onChange={(grid) => setUi({ grid })} />
        <ToolbarDivider />
        <span>Swing</span>
        <NumberBox value={swing} min={50} max={75} unit="%" title="Swing: 50% is straight" className="w-14" onChange={(v) => edit(() => ({ swing: Math.round(v) }))} />
        <span className="pl-1">Scale</span>
        <Select value={scale.root} title="Root note" options={ROOTS} onChange={(root) => edit((p) => ({ scale: { ...p.scale, root } }))} />
        <Select value={scale.name} title="Scale highlighted in the piano roll" options={Object.keys(SCALES).map((n) => ({ value: n, label: n }))} onChange={(name) => edit((p) => ({ scale: { ...p.scale, name } }))} />
        <ToolbarDivider />
        <span>Launch on</span>
        <Select
          value={ui.launchQuantize}
          title="When Session clips start"
          options={[{ value: 0, label: 'Now' }, { value: 0.5, label: '1/8' }, { value: 1, label: '1/4' }, { value: -1, label: '1 Bar' }, { value: beatsPerBar * 2, label: '2 Bars' }, { value: beatsPerBar * 4, label: '4 Bars' }]}
          onChange={(launchQuantize) => setUi({ launchQuantize })}
        />
        <div className="ml-auto flex items-center gap-1.5">
          {loading.length > 0 && <span className="animate-pulse whitespace-nowrap text-[var(--text)]">Loading {loading.length > 1 ? `${loading.length} instruments` : loading[0]}…</span>}
          {pending > 0 && <span className="animate-pulse whitespace-nowrap text-[var(--text)]">Warping {pending}…</span>}
          <Button size="sm" variant="ghost" active={ui.typingKeyboard} onClick={() => setUi({ typingKeyboard: !ui.typingKeyboard })} title="Play notes with the letter keys (M). Z / X change octave.">
            Keys {ui.typingKeyboard ? `C${ui.octave}` : ''}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void connectMidiInputs()} title="Use a MIDI keyboard">MIDI in</Button>
        </div>
      </div>
    </header>
  )
}
