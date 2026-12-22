import { useEffect, useRef, useState } from 'react'
import { clipToSampler, enableWarp, matchProjectTempo } from '../../actions'
import { bufferCache } from '../../audio-engine/bufferCache'
import type { ParamDef } from '../../audio-engine/devices/params'
import { guessLoopBpm } from '../../lib/music'
import { trackColor } from '../../lib/stemColors'
import { useProjectStore } from '../../stores/projectStore'
import type { Clip, SessionClip, Track } from '../../types/project'
import { Button } from '../ui/Button'
import { Knob } from '../ui/Knob'
import { NumberBox } from '../ui/NumberBox'
import { ClipCanvas } from '../Timeline/ClipCanvas'

const GAIN: ParamDef = { id: 'gain', label: 'Gain', min: -24, max: 24, def: 0, unit: 'dB' }
const TRANSPOSE: ParamDef = { id: 'semi', label: 'Transpose', min: -24, max: 24, def: 0, unit: 'st', fixed: true }
const FADE: ParamDef = { id: 'fade', label: 'Fade in', min: 0, max: 8, def: 0, unit: 's' }

export function AudioClipEditor({ clip, track }: { clip: Clip; track: Track }) {
  const { bpm, beatsPerBar, updateClip, setWarp } = useProjectStore()
  const boxRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 800, height: 150 })
  const buffer = bufferCache.get(clip.bufferId)
  const session = 'sceneId' in clip ? (clip as SessionClip) : null

  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const observer = new ResizeObserver(() => setSize({ width: el.clientWidth, height: el.clientHeight }))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return (
    <div className="flex min-h-0 min-w-0 flex-1 gap-3 p-3">
      <div className="flex w-[300px] shrink-0 flex-col gap-2 overflow-y-auto">
        <div className="flex">
          <Knob def={GAIN} value={clip.gainDb} onChange={(gainDb) => updateClip(clip.id, { gainDb })} />
          <Knob def={TRANSPOSE} value={clip.semitones ?? 0} onChange={(v) => updateClip(clip.id, { semitones: Math.round(v) })} />
          {!session && (
            <>
              <Knob def={FADE} value={clip.fadeIn} onChange={(v) => updateClip(clip.id, { fadeIn: Math.min(v, clip.duration) })} />
              <Knob def={{ ...FADE, label: 'Fade out' }} value={clip.fadeOut} onChange={(v) => updateClip(clip.id, { fadeOut: Math.min(v, clip.duration) })} />
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            active={!!clip.warpBpm}
            onClick={() => (clip.warpBpm ? setWarp(clip.id, null) : void enableWarp(clip.id))}
            title="Follow the project tempo without changing pitch"
          >
            Warp
          </Button>
          {clip.warpBpm && (
            <>
              <NumberBox value={clip.warpBpm} min={40} max={300} digits={2} step={0.5} unit=" BPM" className="w-24" title="Tempo of the original audio" onChange={(v) => setWarp(clip.id, v)} />
              <Button size="sm" onClick={() => setWarp(clip.id, clip.warpBpm! * 2)} title="The clip is really twice as fast">×2</Button>
              <Button size="sm" onClick={() => setWarp(clip.id, clip.warpBpm! / 2)} title="The clip is really half as fast">÷2</Button>
            </>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {!session && <Button size="sm" onClick={() => void matchProjectTempo(clip.id)} title="Detect this song's tempo and use it for the project">Set project tempo</Button>}
          {buffer && buffer.duration < 30 && !clip.warpBpm && (
            <Button size="sm" onClick={() => setWarp(clip.id, guessLoopBpm(buffer.duration, bpm, beatsPerBar))}>Fit as loop</Button>
          )}
          <Button size="sm" onClick={() => clipToSampler(clip.id)}>To sampler</Button>
          {session && <Button size="sm" active={session.loop} onClick={() => updateClip(clip.id, { loop: !session.loop })}>Loop</Button>}
          <Button size="sm" active={clip.muted} onClick={() => updateClip(clip.id, { muted: !clip.muted })}>Mute</Button>
        </div>
      </div>
      <div ref={boxRef} className="relative min-w-0 flex-1 overflow-hidden rounded-md border border-[var(--border)] bg-[var(--bg-app)]">
        <ClipCanvas clip={clip} bpm={bpm} color={track.color ?? trackColor(track.name)} pps={size.width / clip.duration} height={size.height} viewLeft={0} viewRight={size.width} />
        {!buffer && <p className="grid h-full place-items-center text-xs text-[var(--danger)]">The audio for this clip is missing</p>}
      </div>
    </div>
  )
}
