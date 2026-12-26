import { useState } from 'react'
import { trackPointer } from '../../lib/drag'
import { clamp } from '../../lib/music'
import { useProjectStore } from '../../stores/projectStore'
import { setUi, useUiStore } from '../../stores/uiStore'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { EditableText } from '../ui/EditableText'
import { AudioClipEditor } from './AudioClipEditor'
import { DeviceChain } from './DeviceChain'
import { NoteEditor } from './NoteEditor'

/** Bottom panel: the selected clip's contents, or the selected track's instrument and effects. */
export function DetailPanel() {
  const { detail, selectedClipId, selectedTrackId } = useUiStore()
  const { tracks, updateClip } = useProjectStore()
  const clip = useProjectStore((s) => s.clips.find((c) => c.id === selectedClipId) ?? s.sessionClips.find((c) => c.id === selectedClipId))
  const [height, setHeight] = useState(290)
  if (!detail) return null

  const isMaster = selectedTrackId === 'master'
  const clipTrack = clip && tracks.find((t) => t.id === clip.trackId)
  const track = tracks.find((t) => t.id === selectedTrackId) ?? null
  const shown = detail === 'clip' && clip && clipTrack ? 'clip' : 'devices'

  return (
    <section className="relative flex shrink-0 flex-col border-t border-[var(--border)] bg-[var(--bg-panel)]" style={{ height, maxHeight: '60vh' }}>
      <div
        className="absolute -top-1 z-40 h-2 w-full cursor-ns-resize"
        title="Drag to resize"
        onPointerDown={(e) => trackPointer((ev) => setHeight(clamp(height + e.clientY - ev.clientY, 170, 700)))}
      />
      <div className="flex h-8 shrink-0 items-center gap-1.5 border-b border-[var(--border)] px-2">
        <Button size="sm" variant="ghost" active={shown === 'clip'} disabled={!clip} onClick={() => setUi({ detail: 'clip' })}>Clip</Button>
        <Button size="sm" variant="ghost" active={shown === 'devices'} onClick={() => setUi({ detail: 'devices' })}>Devices</Button>
        <span className="min-w-0 pl-2 text-xs text-[var(--text-dim)]">
          {shown === 'clip' && clip && clipTrack ? (
            <EditableText value={clip.name ?? clipTrack.name} onChange={(name) => updateClip(clip.id, { name })} />
          ) : isMaster ? 'Master' : (track?.name ?? '')}
        </span>
        <button type="button" aria-label="Close panel" title="Close" className="ml-auto px-2 text-[var(--text-faint)] hover:text-[var(--text)]" onClick={() => setUi({ detail: null })}><Icon name="close" size={14} /></button>
      </div>
      {shown === 'clip' && clip && clipTrack ? (
        clip.midi ? <NoteEditor key={clip.id} clip={clip} track={clipTrack} /> : <AudioClipEditor key={clip.id} clip={clip} track={clipTrack} />
      ) : track || isMaster ? (
        <DeviceChain track={isMaster ? null : track} />
      ) : (
        <p className="grid flex-1 place-items-center text-xs text-[var(--text-faint)]">Select a track to see its instrument and effects</p>
      )}
    </section>
  )
}
