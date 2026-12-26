import { memo } from 'react'
import { bounceTrack, freezeTrack, unfreezeTrack } from '../../actions'
import { automationTargets, faderToNorm, formatDb, normToFader } from '../../lib/automationTargets'
import { TRACK_COLORS, describeTrack, trackTone } from '../../lib/stemColors'
import { projectData, startCoalescedDrag, useProjectStore } from '../../stores/projectStore'
import { setUi, toast, useUiStore, type MenuItem } from '../../stores/uiStore'
import type { Track } from '../../types/project'
import { EditableText } from '../ui/EditableText'
import { Icon } from '../ui/Icon'
import { Meter } from '../ui/Meter'
import { MiniButton } from '../ui/MiniButton'
import { Range } from '../ui/Range'
import { Select } from '../ui/Select'

export function trackMenu(track: Track): MenuItem[] {
  const s = useProjectStore.getState()
  const index = s.tracks.findIndex((t) => t.id === track.id)
  const items: MenuItem[] = []
  if (track.kind !== 'return') {
    items.push(
      { label: 'Duplicate track', onClick: () => s.duplicateTrack(track.id) },
      { label: 'Move up', onClick: () => s.moveTrack(track.id, index - 1) },
      { label: 'Move down', onClick: () => s.moveTrack(track.id, index + 1) },
      { label: 'Bounce to audio', onClick: () => void bounceTrack(track.id) },
      ...(track.freezes || s.tracks.some((t) => t.freezes === track.id)
        ? [{ label: 'Unfreeze', onClick: () => unfreezeTrack(track.freezes ?? track.id) }]
        : [{ label: 'Freeze', onClick: () => void freezeTrack(track.id).catch((e: Error) => toast(e.message, true)) }]),
    )
  }
  const color = track.color ?? describeTrack(track.name).color
  items.push(
    { label: 'Next shade', onClick: () => s.updateTrack(track.id, { color: TRACK_COLORS[(TRACK_COLORS.indexOf(color) + 1) % TRACK_COLORS.length] }) },
    { label: 'Delete track', onClick: () => s.removeTrack(track.id), danger: true },
  )
  return items
}

/** Mute / solo / arm, shared by the arrangement headers and the Session mixer. */
export function TrackToggles({ track }: { track: Track }) {
  const update = useProjectStore((s) => s.updateTrack)
  return (
    <>
      <MiniButton on={track.muted} title="Mute" onClick={() => update(track.id, { muted: !track.muted })}>
        M
      </MiniButton>
      {track.kind !== 'return' && (
        <>
          <MiniButton on={track.soloed} title="Solo" onClick={() => update(track.id, { soloed: !track.soloed })}>
            S
          </MiniButton>
          <MiniButton
            on={track.armed}
            title={track.kind === 'midi' ? 'Arm to record notes' : 'Arm to record the microphone'}
            danger
            onClick={() => update(track.id, { armed: !track.armed })}
          >
            ●
          </MiniButton>
        </>
      )}
    </>
  )
}

function TrackHeaderImpl({ track, silenced, height, automationHeight }: { track: Track; silenced: boolean; height: number; automationHeight: number }) {
  const described = describeTrack(track.name)
  const color = trackTone(track)
  const selected = useUiStore((s) => s.selectedTrackId === track.id)
  const target = useUiStore((s) => s.automationOpen[track.id])
  const { updateTrack, removeAutomation } = useProjectStore.getState()
  const targets = target ? automationTargets(track, projectData(useProjectStore.getState())) : []
  const hasPoints = useProjectStore((s) => s.automation.some((l) => l.trackId === track.id && l.target === target && l.points.length > 0))

  const setTarget = (value: string | null) =>
    setUi((s) => {
      const automationOpen = { ...s.automationOpen }
      if (value) automationOpen[track.id] = value
      else delete automationOpen[track.id]
      return { automationOpen }
    })

  return (
    <div
      data-track-header={track.id}
      onPointerDown={() => setUi({ selectedTrackId: track.id })}
      onDoubleClick={() => setUi({ selectedTrackId: track.id, detail: 'devices' })}
      onContextMenu={(e) => {
        e.preventDefault()
        setUi({ selectedTrackId: track.id, menu: { x: e.clientX, y: e.clientY, items: trackMenu(track) } })
      }}
      className={`relative border-b border-r border-[var(--border)] ${selected ? 'bg-[var(--bg-raised)]' : 'bg-[var(--bg-panel)]'}`}
      style={{ height: height + automationHeight }}
    >
      {/* A spine ties the lane header to its clips. */}
      <div className="absolute left-0 top-0 h-full w-[3px]" style={{ background: color }} />
      <div className={`flex flex-col justify-center gap-1.5 pl-3 pr-2 ${silenced ? 'opacity-55' : ''}`} style={{ height }}>
        <div className="flex items-center gap-1">
          <EditableText
            value={track.name}
            onChange={(name) => updateTrack(track.id, { name })}
            className="flex-1 text-xs font-medium"
            title={`${track.name} — double-click to rename, right-click for more`}
          >
            {described.title}
          </EditableText>
          <TrackToggles track={track} />
        </div>
        <div className="flex items-center gap-1.5">
          <Range
            min={0}
            max={1}
            step={0.002}
            value={faderToNorm(track.volume)}
            onPointerDown={(e) => {
              e.stopPropagation()
              startCoalescedDrag()
            }}
            onChange={(e) => updateTrack(track.id, { volume: normToFader(Number(e.target.value)) })}
            onDoubleClick={(e) => {
              e.stopPropagation()
              updateTrack(track.id, { volume: 1 })
            }}
            className="w-full"
            aria-label={`${track.name} volume`}
            title="Volume (double-click for 0 dB)"
          />
          <span className="tnum w-8 shrink-0 text-right text-[10px] text-[var(--text-dim)]">{formatDb(track.volume)}</span>
          <MiniButton on={!!target} title="Show automation" onClick={() => setTarget(target ? null : 'volume')}>
            A
          </MiniButton>
        </div>
        <Meter trackId={track.id} className="h-[3px]" />
      </div>
      {target && (
        <div className="flex items-center gap-1 border-t border-[var(--border)] pl-3 pr-2" style={{ height: automationHeight }}>
          <Select
            value={target}
            title="Automated parameter"
            className="flex-1"
            options={targets.map((t) => ({ value: t.target, label: t.label }))}
            onChange={setTarget}
          />
          {hasPoints && (
            <button
              type="button"
              title="Clear this automation"
              aria-label="Clear this automation"
              className="px-1 text-[var(--text-faint)] hover:text-[var(--danger)]"
              onClick={() => removeAutomation(track.id, target)}
            >
              <Icon name="close" size={12} />
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export const TrackHeader = memo(TrackHeaderImpl)
