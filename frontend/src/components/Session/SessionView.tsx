import { useRef, useState } from 'react'
import {
  addAudioTrack, addMidiTrack, addReturnTrack, createSessionClip, importFiles, launchClip, launchScene,
  sessionClipToArrangement, stopAllClips, stopTrack,
} from '../../actions'
import { audioEngine } from '../../audio-engine/AudioEngine'
import { makeDevice } from '../../audio-engine/devices/presets'
import type { ParamDef } from '../../audio-engine/devices/params'
import { faderToNorm, formatDb, normToFader } from '../../lib/automationTargets'
import { uid } from '../../lib/clipOps'
import { placeDevice } from '../../lib/deviceActions'
import { droppedFiles, getDragDevice, isDroppable } from '../../lib/drag'
import { trackTone } from '../../lib/stemColors'
import { useAnimationFrame } from '../../lib/useAnimationFrame'
import { useMasteringStore } from '../../stores/masteringStore'
import { startCoalescedDrag, useProjectStore } from '../../stores/projectStore'
import { setUi, useUiStore, type MenuItem } from '../../stores/uiStore'
import type { Scene, SessionClip, Track } from '../../types/project'
import { Button } from '../ui/Button'
import { EditableText } from '../ui/EditableText'
import { Knob } from '../ui/Knob'
import { Range } from '../ui/Range'
import { Icon } from '../ui/Icon'
import { Meter } from '../ui/Meter'
import { TrackToggles, trackMenu } from '../Timeline/TrackHeader'

const COL = 118
const SLOT = 30
const PAN: ParamDef = { id: 'pan', label: 'Pan', min: -1, max: 1, def: 0 }

function Progress({ trackId }: { trackId: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useAnimationFrame(() => {
    if (ref.current) ref.current.style.width = `${audioEngine.sessionProgress(trackId) * 100}%`
  })
  return <div ref={ref} className="pointer-events-none absolute bottom-0 left-0 h-[3px] bg-black/70" />
}

function Slot({ track, scene, clip }: { track: Track; scene: Scene; clip?: SessionClip }) {
  const { session, selectedClipId, isPlaying } = useUiStore()
  const [over, setOver] = useState(false)
  const color = trackTone(track)
  const playing = !!clip && session.playing[track.id] === clip.id && isPlaying
  const queued = !!clip && session.queued[track.id] === clip.id

  const drop = {
    onDragOver: (e: React.DragEvent) => {
      if (!isDroppable(e) && !e.dataTransfer.types.includes('application/x-mydaw-slot')) return
      e.preventDefault()
      e.stopPropagation()
      setOver(true)
    },
    onDragLeave: () => setOver(false),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
      setOver(false)
      const device = getDragDevice(e)
      if (device) return placeDevice(device, track.id)
      const moved = e.dataTransfer.getData('application/x-mydaw-slot')
      if (moved) return moveSlot(moved, track, scene.id, e.altKey)
      void droppedFiles(e).then((files) => importFiles(files, { trackId: track.id, sceneId: scene.id }))
    },
  }

  if (!clip) {
    return (
      <div {...drop} className={`group border-b border-[var(--border)] ${over ? 'bg-[var(--accent-soft)]' : ''}`} style={{ height: SLOT }}>
        <button
          type="button"
          aria-label={track.kind === 'midi' ? `New clip in ${track.name}, ${scene.name}` : `Stop ${track.name}`}
          className="flex h-full w-full items-center px-2 text-[10px] text-[var(--text-faint)] opacity-60 hover:bg-[var(--bg-raised)] hover:opacity-100"
          onClick={() => stopTrack(track.id)}
          onDoubleClick={() => createSessionClip(track.id, scene.id)}
          title={track.kind === 'midi' ? 'Click to stop the track, double-click to create a clip' : 'Click to stop the track, or drop audio here'}
        >
          <span className="h-2 w-2 bg-[var(--border-strong)]" />
        </button>
      </div>
    )
  }

  const menu: MenuItem[] = [
    { label: 'Edit', onClick: () => setUi({ selectedClipId: clip.id, selectedTrackId: track.id, detail: 'clip' }) },
    {
      label: 'Duplicate to next free slot',
      onClick: () => useProjectStore.getState().edit((p) => {
        const free = p.scenes.find((s) => !p.sessionClips.some((c) => c.trackId === track.id && c.sceneId === s.id))
        const target = free ?? { id: uid(), name: `${p.scenes.length + 1}` }
        return { scenes: free ? p.scenes : [...p.scenes, target], sessionClips: [...p.sessionClips, { ...clip, id: uid(), sceneId: target.id }] }
      }),
    },
    { label: 'Copy to arrangement at playhead', onClick: () => sessionClipToArrangement(clip.id) },
    { label: clip.loop ? 'Play once' : 'Loop', onClick: () => useProjectStore.getState().updateClip(clip.id, { loop: !clip.loop }) },
    { label: 'Delete clip', danger: true, onClick: () => useProjectStore.getState().removeSessionClip(clip.id) },
  ]
  return (
    <div {...drop} className="border-b border-[var(--border)] p-[2px]" style={{ height: SLOT }}>
      <div
        data-slot={clip.id}
        draggable
        onDragStart={(e) => e.dataTransfer.setData('application/x-mydaw-slot', clip.id)}
        onContextMenu={(e) => {
          e.preventDefault()
          setUi({ menu: { x: e.clientX, y: e.clientY, items: menu } })
        }}
        className={`relative flex h-full items-center overflow-hidden rounded-md ${selectedClipId === clip.id ? 'outline outline-2 -outline-offset-2 outline-white ring-2 ring-inset ring-black' : ''} ${clip.muted ? 'opacity-50' : ''}`}
        style={{ background: over ? 'var(--accent)' : color }}
      >
        <button
          type="button"
          aria-label={`Launch ${clip.name ?? track.name}`}
          onClick={() => launchClip(clip)}
          className={`grid h-full w-6 shrink-0 place-items-center text-[10px] hover:bg-black/25 ${queued ? 'animate-pulse bg-black/40 text-white' : playing ? 'bg-black/50 text-white' : 'text-black/80'}`}
        >
          <Icon name="play" size={12} />
        </button>
        <button
          type="button"
          onClick={() => setUi({ selectedClipId: clip.id, selectedTrackId: track.id })}
          onDoubleClick={() => setUi({ selectedClipId: clip.id, selectedTrackId: track.id, detail: 'clip' })}
          className="h-full min-w-0 flex-1 truncate text-left text-[11px] font-medium text-black/85"
          title="Click to select, double-click to edit"
        >
          {clip.name ?? track.name}
        </button>
        {playing && <Progress trackId={track.id} />}
      </div>
    </div>
  )
}

function moveSlot(clipId: string, track: Track, sceneId: string, copy: boolean) {
  useProjectStore.getState().edit((p) => {
    const clip = p.sessionClips.find((c) => c.id === clipId)
    if (!clip || track.kind !== (clip.midi ? 'midi' : 'audio') || (clip.trackId === track.id && clip.sceneId === sceneId)) return {}
    const placed = { ...clip, id: copy ? uid() : clip.id, trackId: track.id, sceneId }
    const rest = p.sessionClips.filter((c) => !(c.trackId === track.id && c.sceneId === sceneId) && (copy || c.id !== clipId))
    return { sessionClips: [...rest, placed] }
  })
}

function Fader({ value, onChange, meterId, label }: { value: number; onChange: (v: number) => void; meterId: string; label: string }) {
  return (
    <div className="flex h-[132px] justify-center gap-2">
      <Range
        vertical
        min={0}
        max={1}
        step={0.002}
        value={faderToNorm(value)}
        aria-label={label}
        title="Double-click for 0 dB"
        onPointerDown={startCoalescedDrag}
        onChange={(e) => onChange(normToFader(Number(e.target.value)))}
        onDoubleClick={() => onChange(1)}
        className="h-full w-5"
      />
      <Meter trackId={meterId} vertical className="h-full w-2.5" />
    </div>
  )
}

function Strip({ track, returns }: { track: Track; returns: Track[] }) {
  const { updateTrack, setSend } = useProjectStore.getState()
  return (
    <div data-strip={track.id} className="flex flex-col items-center gap-2 px-1 py-2">
      {track.kind !== 'return' && (
        <div className="flex flex-wrap justify-center">
          {returns.map((r) => (
            <Knob
              key={r.id}
              size={24}
              def={{ id: r.id, label: r.name, min: 0, max: 1, def: 0, unit: '%' }}
              value={track.sends[r.id] ?? 0}
              onChange={(v) => setSend(track.id, r.id, v)}
            />
          ))}
        </div>
      )}
      <Knob size={24} def={PAN} value={track.pan} onChange={(pan) => updateTrack(track.id, { pan })} />
      <Fader value={track.volume} meterId={track.id} label={`${track.name} volume`} onChange={(volume) => updateTrack(track.id, { volume })} />
      <span className="tnum text-[10px] text-[var(--text-dim)]">{formatDb(track.volume)} dB</span>
      <div className="flex gap-1"><TrackToggles track={track} /></div>
    </div>
  )
}

/** Clips as a grid to jam with, plus the mixer. Rows are scenes; everything launches in time. */
export function SessionView() {
  const { tracks, scenes, sessionClips, edit, updateTrack } = useProjectStore()
  const { selectedTrackId, session } = useUiStore()
  const { masterGainDb, setMasterGainDb } = useMasteringStore()
  const lanes = tracks.filter((t) => t.kind !== 'return')
  const returns = tracks.filter((t) => t.kind === 'return')

  const head = (track: Track) => {
    const color = trackTone(track)
    return (
      <div
        onClick={() => setUi({ selectedTrackId: track.id })}
        onDoubleClick={() => setUi({ selectedTrackId: track.id, detail: 'devices' })}
        onContextMenu={(e) => {
          e.preventDefault()
          setUi({ selectedTrackId: track.id, menu: { x: e.clientX, y: e.clientY, items: trackMenu(track) } })
        }}
        className={`sticky top-0 z-10 flex h-8 cursor-default items-center border-b border-[var(--border)] px-2 text-[11px] font-semibold ${selectedTrackId === track.id ? 'bg-[var(--bg-raised-hover)]' : 'bg-[var(--bg-panel)] text-[var(--text-dim)]'}`}
        style={{ boxShadow: `inset 0 2px ${color}` }}
      >
        <EditableText value={track.name} onChange={(name) => updateTrack(track.id, { name })} className="flex-1" />
      </div>
    )
  }

  return (
    <div
      data-testid="session"
      className="flex min-h-0 min-w-0 flex-1 overflow-auto bg-[var(--bg-lane)]"
      onDragOver={(e) => isDroppable(e) && e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        const device = getDragDevice(e)
        if (device) placeDevice(device, null)
        else if (scenes[0]) void droppedFiles(e).then((files) => importFiles(files, { sceneId: scenes[0].id }))
      }}
    >
      {lanes.map((track) => (
        <div key={track.id} className={`flex shrink-0 flex-col border-r border-[var(--border)] ${selectedTrackId === track.id ? 'bg-[var(--bg-panel)]' : ''}`} style={{ width: COL, minHeight: 'max-content' }}>
          {head(track)}
          {scenes.map((scene) => (
            <Slot key={scene.id} track={track} scene={scene} clip={sessionClips.find((c) => c.trackId === track.id && c.sceneId === scene.id)} />
          ))}
          <button
            type="button"
            className={`h-6 text-[10px] text-[var(--text-dim)] hover:bg-[var(--bg-raised)] ${session.queued[track.id] === null ? 'animate-pulse' : ''}`}
            onClick={() => stopTrack(track.id)}
            title="Stop this track's clip"
          >
            ■ Stop
          </button>
          <div className="mt-auto border-t border-[var(--border)]"><Strip track={track} returns={returns} /></div>
        </div>
      ))}

      <div className="flex w-[136px] shrink-0 flex-col items-stretch gap-1.5 p-2">
        <Button size="sm" onClick={() => addMidiTrack(makeDevice('synth'))}>+ MIDI track</Button>
        <Button size="sm" onClick={() => addMidiTrack(makeDevice('drums'))}>+ Drum track</Button>
        <Button size="sm" onClick={addAudioTrack}>+ Audio track</Button>
        <Button size="sm" onClick={addReturnTrack}>+ Return</Button>
      </div>

      <div className="ml-auto flex shrink-0">
        {returns.map((track) => (
          <div key={track.id} className="flex flex-col border-l border-[var(--border)]" style={{ width: 92, minHeight: 'max-content' }}>
            {head(track)}
            <div className="mt-auto border-t border-[var(--border)]"><Strip track={track} returns={returns} /></div>
          </div>
        ))}
        <div className="flex flex-col border-l border-[var(--border)] bg-[var(--bg-panel)]" style={{ width: 128, minHeight: 'max-content' }}>
          <button
            type="button"
            onClick={() => setUi({ selectedTrackId: 'master' })}
            onDoubleClick={() => setUi({ selectedTrackId: 'master', detail: 'devices' })}
            className={`sticky top-0 z-10 h-8 shrink-0 border-b border-[var(--border)] px-2 text-left text-[11px] font-semibold ${selectedTrackId === 'master' ? 'bg-[var(--bg-raised-hover)]' : 'bg-[var(--bg-panel)] text-[var(--text-dim)]'}`}
          >
            Master
          </button>
          {scenes.map((scene, i) => (
            <div
              key={scene.id}
              className="flex items-center gap-1 border-b border-[var(--border)] pr-1"
              style={{ height: SLOT }}
              onContextMenu={(e) => {
                e.preventDefault()
                setUi({ menu: { x: e.clientX, y: e.clientY, items: [
                  {
                    label: 'Duplicate scene',
                    onClick: () => edit((p) => {
                      const copy = { id: uid(), name: `${scene.name} copy` }
                      return {
                        scenes: [...p.scenes.slice(0, i + 1), copy, ...p.scenes.slice(i + 1)],
                        sessionClips: [...p.sessionClips, ...p.sessionClips.filter((c) => c.sceneId === scene.id).map((c) => ({ ...c, id: uid(), sceneId: copy.id }))],
                      }
                    }),
                  },
                  { label: 'Delete scene', danger: true, onClick: () => edit((p) => ({ scenes: p.scenes.filter((s) => s.id !== scene.id), sessionClips: p.sessionClips.filter((c) => c.sceneId !== scene.id) })) },
                ] } })
              }}
            >
              <button type="button" aria-label={`Launch scene ${scene.name}`} title="Launch the whole row" onClick={() => launchScene(scene.id)} className="grid h-full w-7 place-items-center text-[10px] text-[var(--text-dim)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"><Icon name="play" size={12} /></button>
              <EditableText value={scene.name} className="flex-1 text-[11px]" onChange={(name) => edit((p) => ({ scenes: p.scenes.map((s) => (s.id === scene.id ? { ...s, name } : s)) }))} />
            </div>
          ))}
          <div className="flex h-6">
            <button type="button" className="flex-1 text-[10px] text-[var(--text-dim)] hover:bg-[var(--bg-raised)]" onClick={stopAllClips}>■ Stop all</button>
            <button type="button" className="px-2 text-[10px] text-[var(--text-dim)] hover:bg-[var(--bg-raised)]" onClick={() => edit((p) => ({ scenes: [...p.scenes, { id: uid(), name: `${p.scenes.length + 1}` }] }))}>+ Scene</button>
          </div>
          <div className="mt-auto flex flex-col items-center gap-2 border-t border-[var(--border)] py-2">
            <Fader value={Math.pow(10, masterGainDb / 20)} meterId="master" label="Master volume" onChange={(v) => setMasterGainDb(Math.max(-24, Number(formatDb(v).replace('−∞', '-24'))))} />
            <span className="tnum text-[10px] text-[var(--text-dim)]">{masterGainDb.toFixed(1)} dB</span>
          </div>
        </div>
      </div>
    </div>
  )
}
