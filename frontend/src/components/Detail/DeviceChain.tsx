import { useRef, useState } from 'react'
import { loadSample } from '../../actions'
import { audioEngine } from '../../audio-engine/AudioEngine'
import { bufferCache } from '../../audio-engine/bufferCache'
import { PADS } from '../../audio-engine/devices/drumKits'
import {
  EFFECT_DEFS, deviceDef, isInstrument, padValue, paramValue, type ParamDef,
} from '../../audio-engine/devices/params'
import { makeDevice, presetsFor } from '../../audio-engine/devices/presets'
import { computePeaks } from '../../audio-engine/waveformPeaks'
import { loadRackPreset, placeDevice } from '../../lib/deviceActions'
import { droppedFiles, getDragDevice, hasFiles, isDroppable } from '../../lib/drag'
import { CHAINS, RACK_PRESETS, chainOf, rehouse, wrapInRack } from '../../lib/racks'
import { useAnimationFrame } from '../../lib/useAnimationFrame'
import { useProjectStore } from '../../stores/projectStore'
import { setUi } from '../../stores/uiStore'
import type { Device, EffectType, Track } from '../../types/project'
import { Icon } from '../ui/Icon'
import { Knob } from '../ui/Knob'
import { MiniButton } from '../ui/MiniButton'
import { RECORDED } from '../../audio-engine/devices/recorded'
import { Select } from '../ui/Select'
import { EqGraph } from './EqGraph'

const PAD_PARAMS: ParamDef[] = [
  { id: 'vol', label: 'Volume', min: -36, max: 12, def: 0, unit: 'dB' },
  { id: 'tune', label: 'Tune', min: -24, max: 24, def: 0, unit: 'st', fixed: true },
  { id: 'decay', label: 'Decay', min: 0.05, max: 2, def: 1, unit: '%' },
  { id: 'pan', label: 'Pan', min: -1, max: 1, def: 0 },
]

function pickFile(onFile: (file: File) => void) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'audio/*'
  input.onchange = () => input.files?.[0] && onFile(input.files[0])
  input.click()
}

function DrumPads({ device, owner }: { device: Device; owner: string }) {
  const [pad, setPad] = useState(36)
  const { setParam, updateDevice } = useProjectStore.getState()
  const custom = device.pads?.[pad]
  return (
    <div className="flex gap-3">
      <div className="grid grid-cols-4 gap-1">
        {/* Lowest pads at the bottom, the way hardware pads are laid out. */}
        {[12, 13, 14, 15, 8, 9, 10, 11, 4, 5, 6, 7, 0, 1, 2, 3].map((i) => {
          const p = PADS[i]
          const sample = device.pads?.[p.pitch]
          return (
            <button
              key={p.pitch}
              type="button"
              onPointerDown={() => {
                setPad(p.pitch)
                audioEngine.audition(owner, p.pitch, 0.9)
              }}
              onDragOver={(e) => hasFiles(e) && e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                e.stopPropagation()
                setPad(p.pitch)
                void droppedFiles(e).then(([file]) => file && loadSample(owner, file, p.pitch))
              }}
              className={`h-[33px] w-[62px] truncate rounded-md px-1 text-[10px] ${
                pad === p.pitch ? 'bg-[var(--accent-soft)] text-[var(--text)] ring-1 ring-inset ring-[var(--accent)]' : 'bg-[var(--bg-raised-hover)] text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
              title={sample ? sample.name : `${p.name} — drop an audio file to replace it`}
            >
              {sample?.name ?? p.name}
            </button>
          )
        })}
      </div>
      <div className="flex w-[108px] flex-col items-center gap-1">
        <div className="flex flex-wrap">
          {PAD_PARAMS.map((def) => (
            <Knob key={def.id} def={def} value={padValue(device, pad, def.id)} onChange={(v) => setParam(owner, device.id, `${pad}.${def.id}`, v)} />
          ))}
        </div>
        <button
          type="button"
          className="text-[10px] text-[var(--text-dim)] underline-offset-2 hover:text-[var(--text)] hover:underline"
          onClick={() => {
            if (!custom) pickFile((f) => void loadSample(owner, f, pad))
            else {
              const pads = { ...device.pads }
              delete pads[pad]
              updateDevice(owner, device.id, { pads })
            }
          }}
        >
          {custom ? 'Remove sample' : 'Load sample…'}
        </button>
      </div>
    </div>
  )
}

function SampleView({ device, owner, empty = 'Drop a sample here' }: { device: Device; owner: string; empty?: string }) {
  const buffer = device.bufferId ? bufferCache.get(device.bufferId) : undefined
  const W = 190
  const H = 74
  let path = ''
  if (buffer) {
    const p = computePeaks(buffer, 0, buffer.duration, W)
    for (let i = 0; i < W; i++) path += `M${i} ${H / 2 - (p.max[i] / (p.peak || 1)) * 34}V${H / 2 - (p.min[i] / (p.peak || 1)) * 34 + 0.5}`
  }
  const start = paramValue(device, 'start') * W
  const end = paramValue(device, 'end') * W
  return (
    <button
      type="button"
      onClick={() => pickFile((f) => void loadSample(owner, f, undefined, device.id))}
      onDragOver={(e) => hasFiles(e) && e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        e.stopPropagation()
        void droppedFiles(e).then(([file]) => file && loadSample(owner, file, undefined, device.id))
      }}
      className="flex shrink-0 flex-col items-start gap-1"
      title="Click or drop a file to change the sample"
    >
      <svg width={W} height={H} className="rounded bg-[var(--bg-app)]">
        <path d={path} stroke="var(--accent)" />
        <rect x={0} width={start} height={H} fill="#000" opacity="0.6" />
        <rect x={end} width={W - end} height={H} fill="#000" opacity="0.6" />
        {!buffer && <text x={W / 2} y={H / 2 + 4} textAnchor="middle" fontSize="11" fill="var(--text-dim)">{empty}</text>}
      </svg>
      <span className="max-w-[190px] truncate text-[10px] text-[var(--text-dim)]">{device.sampleName ?? (device.type === 'convolution' ? 'Built-in space' : device.zones?.length ? `${device.zones.length} samples by key and velocity` : 'No sample')}</span>
    </button>
  )
}

function DeviceReduction({ owner, id }: { owner: string; id: string }) {
  const bar = useRef<HTMLDivElement>(null)
  useAnimationFrame(() => {
    if (bar.current) bar.current.style.height = `${Math.min(100, (-audioEngine.getDeviceReductionDb(owner, id) / 24) * 100)}%`
  })
  return (
    <div className="flex h-full flex-col items-center gap-1" title="Gain reduction">
      <div className="h-[92px] w-2 overflow-hidden rounded-sm bg-[var(--bg-app)]">
        <div ref={bar} className="w-full bg-[var(--accent)]" />
      </div>
      <span className="text-[9px] text-[var(--text-faint)]">GR</span>
    </div>
  )
}

function DeviceCard({ device, owner, index, count }: { device: Device; owner: string; index: number; count: number }) {
  const def = deviceDef(device.type)
  const { tracks, automation, updateDevice, setParam, removeDevice, moveDevice, editDevices } = useProjectStore()
  const instrument = isInstrument(device.type)
  const groups = [...new Set(def.params.map((p) => p.group ?? ''))]
  const lanes = new Set(automation.filter((l) => l.trackId === owner && l.points.length).map((l) => l.target))
  const presets = presetsFor(device.type)

  const control = (p: ParamDef) =>
    p.options ? (
      <label key={p.id} className={`flex ${p.id === 'inst' ? 'w-[150px]' : 'w-[74px]'} flex-col items-center gap-1 text-[10px] text-[var(--text-dim)]`}>
        {p.label}
        <Select
          value={Math.round(paramValue(device, p.id))}
          title={p.label}
          className="w-full !bg-[var(--bg-panel)]"
          options={p.options.map((label, value) => ({ value, label, ...(p.id === 'inst' && { group: RECORDED[value].group }) }))}
          onChange={(v) => setParam(owner, device.id, p.id, v)}
        />
      </label>
    ) : (
      <Knob
        key={p.id}
        def={p}
        value={paramValue(device, p.id)}
        automated={lanes.has(`dev:${device.id}:${p.id}`)}
        onChange={(v) => setParam(owner, device.id, p.id, v)}
        onContextMenu={(e) => {
          e.preventDefault()
          setUi({
            menu: {
              x: e.clientX,
              y: e.clientY,
              items: [
                { label: 'Reset', onClick: () => setParam(owner, device.id, p.id, p.def) },
                ...(p.fixed || owner === 'master'
                  ? []
                  : [{
                      label: 'Show automation',
                      onClick: () => setUi((s) => ({ view: 'arrangement', automationOpen: { ...s.automationOpen, [owner]: `dev:${device.id}:${p.id}` } })),
                    }]),
              ],
            },
          })
        }}
      />
    )

  return (
    <section
      data-device={device.type}
      className={`flex h-full shrink-0 flex-col rounded-xl border border-[var(--border)] bg-[var(--bg-raised)] ${device.on ? '' : 'opacity-50'}`}
    >
      <header
        className="flex h-8 shrink-0 items-center gap-2 rounded-t-xl px-2.5"
        onContextMenu={(e) => {
          if (instrument || device.type === 'rack') return
          e.preventDefault()
          const { rack } = device
          setUi({ menu: { x: e.clientX, y: e.clientY, items: rack
            ? [
                ...CHAINS.filter((n) => n !== (device.chain ?? 1)).map((chain) => ({ label: `Move to chain ${chain}`, onClick: () => editDevices(owner, (list) => rehouse(list, device.id, { rack, chain })) })),
                { label: 'Take out of the rack', onClick: () => editDevices(owner, (list) => rehouse(list, device.id, null)) },
              ]
            : [{ label: 'Run in parallel', onClick: () => editDevices(owner, (list) => wrapInRack(list, device.id)) }] } })
        }}
      >
        <button
          type="button"
          role="switch"
          aria-checked={device.on}
          aria-label={`${def.name} on`}
          title={device.on ? 'Turn off' : 'Turn on'}
          onClick={() => updateDevice(owner, device.id, { on: !device.on })}
          className="h-2.5 w-2.5 rounded-full border border-[var(--border-strong)]"
          style={{ background: device.on ? 'var(--accent)' : 'transparent' }}
        />
        <h3 className="whitespace-nowrap text-[11px] font-semibold" title={instrument ? def.hint : `${def.hint}. Right-click to run it in parallel`}>{def.name}</h3>
        {presets.length > 0 && (
          <Select
            value=""
            title="Load a preset"
            className="ml-1 h-6 max-w-[100px]"
            options={[{ value: '', label: 'Presets' }, ...presets.map((p) => ({ value: p.name, label: p.name }))]}
            onChange={(name) => {
              const preset = presets.find((p) => p.name === name)
              if (preset) updateDevice(owner, device.id, { params: { ...preset.params } })
            }}
          />
        )}
        <div className="ml-auto flex items-center text-[11px] text-[var(--text-faint)]">
          {!instrument && index > 0 && <button type="button" aria-label="Move left" title="Move left" className="px-1 hover:text-[var(--text)]" onClick={() => moveDevice(owner, device.id, index - 1)}>‹</button>}
          {!instrument && index < count - 1 && <button type="button" aria-label="Move right" title="Move right" className="px-1 hover:text-[var(--text)]" onClick={() => moveDevice(owner, device.id, index + 1)}>›</button>}
          {!instrument && <button type="button" aria-label={`Remove ${def.name}`} title="Remove" className="px-1 hover:text-[var(--danger)]" onClick={() => removeDevice(owner, device.id)}><Icon name="close" size={12} /></button>}
        </div>
      </header>
      <div className="flex min-h-0 flex-1 gap-3 overflow-y-auto p-2">
        {device.type === 'drums' && <DrumPads device={device} owner={owner} />}
        {device.type === 'sampler' && <SampleView device={device} owner={owner} />}
        {device.type === 'convolution' && (
          <div className="flex flex-col gap-1">
            <SampleView device={device} owner={owner} empty="Drop a recording to use its space" />
            {device.bufferId && <button type="button" className="text-left text-[10px] text-[var(--text-dim)] underline-offset-2 hover:text-[var(--text)] hover:underline" onClick={() => updateDevice(owner, device.id, { bufferId: undefined, sampleName: undefined })}>Back to the built-in space</button>}
          </div>
        )}
        {device.type === 'eq' && <EqGraph owner={owner} device={device} onChange={(patch) => updateDevice(owner, device.id, { params: { ...device.params, ...patch } })} />}
        {groups.map((g) => {
          const params = def.params.filter((p) => (p.group ?? '') === g)
          const columns = Math.ceil(params.length / 2)
          return (
            <div key={g} className="flex flex-col gap-1">
              {g && <h4 className="text-[9px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">{g}</h4>}
              <div className="grid justify-items-center gap-x-1 gap-y-1.5" style={{ gridTemplateColumns: `repeat(${columns}, auto)` }}>{params.map(control)}</div>
            </div>
          )
        })}
        {device.type === 'compressor' && (
          <>
            <label className="flex w-[96px] flex-col gap-1 text-[10px] text-[var(--text-dim)]">
              Sidechain
              <Select
                value={device.sidechainTrackId ?? ''}
                title="Duck when this track plays"
                options={[{ value: '', label: 'Off' }, ...tracks.filter((t) => t.id !== owner && t.kind !== 'return').map((t) => ({ value: t.id, label: t.name }))]}
                onChange={(id) => updateDevice(owner, device.id, { sidechainTrackId: id || undefined })}
              />
            </label>
            <DeviceReduction owner={owner} id={device.id} />
          </>
        )}
        {(device.type === 'limiter' || device.type === 'multicomp') && <DeviceReduction owner={owner} id={device.id} />}
      </div>
    </section>
  )
}

const EFFECT_OPTIONS = Object.values(EFFECT_DEFS).map((d) => ({ value: d.type as string, label: d.name }))

/** Side-by-side chains: pick one on the left to see and change its effects. */
function RackCard({ device, owner, devices, index, count }: { device: Device; owner: string; devices: Device[]; index: number; count: number }) {
  const { setParam, updateDevice, addDevice, removeDevice, moveDevice, automation } = useProjectStore()
  const [open, setOpen] = useState(1)
  const inside = chainOf(devices, device.id, open)
  const def = deviceDef('rack')
  const add = (type: EffectType, params: Record<string, number> = {}, chain = open) => {
    if (type === 'rack') return
    addDevice(owner, { ...makeDevice(type, params), rack: device.id, chain })
    setOpen(chain)
  }
  const drop = (chain: number) => ({
    onDragOver: (e: React.DragEvent) => isDroppable(e) && !hasFiles(e) && (e.preventDefault(), e.stopPropagation()),
    onDrop: (e: React.DragEvent) => {
      const d = getDragDevice(e)
      if (!d || isInstrument(d.type)) return
      e.preventDefault()
      e.stopPropagation()
      add(d.type as EffectType, d.params, chain)
    },
  })
  const knob = (id: string, label?: string) => {
    const p = def.params.find((x) => x.id === id)!
    return (
      <Knob
        def={label ? { ...p, label } : p} value={paramValue(device, id)} onChange={(v) => setParam(owner, device.id, id, v)}
        automated={automation.some((l) => l.trackId === owner && l.target === `dev:${device.id}:${id}` && l.points.length > 0)}
        onContextMenu={(e) => {
          e.preventDefault()
          setUi({ menu: { x: e.clientX, y: e.clientY, items: [
            { label: 'Reset', onClick: () => setParam(owner, device.id, id, p.def) },
            ...(owner === 'master' ? [] : [{ label: 'Show automation', onClick: () => setUi((s) => ({ view: 'arrangement' as const, automationOpen: { ...s.automationOpen, [owner]: `dev:${device.id}:${id}` } })) }]),
          ] } })
        }}
      />
    )
  }
  return (
    <section data-device="rack" className={`flex h-full shrink-0 flex-col rounded-xl border border-[var(--border-strong)] bg-[var(--bg-panel)] ${device.on ? '' : 'opacity-50'}`}>
      <header className="flex h-8 shrink-0 items-center gap-2 px-2.5">
        <button type="button" role="switch" aria-checked={device.on} aria-label="Parallel Rack on" title={device.on ? 'Turn off' : 'Turn on'} onClick={() => updateDevice(owner, device.id, { on: !device.on })} className="h-2.5 w-2.5 rounded-full border border-[var(--border-strong)]" style={{ background: device.on ? 'var(--accent)' : 'transparent' }} />
        <h3 className="whitespace-nowrap text-[11px] font-semibold" title={def.hint}>{def.name}</h3>
        <Select value="" title="Load a preset" className="ml-1 h-6 max-w-[100px]" options={[{ value: '', label: 'Presets' }, ...RACK_PRESETS.map((p) => ({ value: p.name, label: p.name }))]} onChange={(name) => { if (name) { loadRackPreset(owner, device.id, name); setOpen(1) } }} />
        <div className="ml-auto flex items-center text-[11px] text-[var(--text-faint)]">
          {index > 0 && <button type="button" aria-label="Move left" title="Move left" className="px-1 hover:text-[var(--text)]" onClick={() => moveDevice(owner, device.id, index - 1)}>‹</button>}
          {index < count - 1 && <button type="button" aria-label="Move right" title="Move right" className="px-1 hover:text-[var(--text)]" onClick={() => moveDevice(owner, device.id, index + 1)}>›</button>}
          <button type="button" aria-label="Remove Parallel Rack" title="Remove, with the effects inside" className="px-1 hover:text-[var(--danger)]" onClick={() => removeDevice(owner, device.id)}><Icon name="close" size={12} /></button>
        </div>
      </header>
      <div className="flex min-h-0 flex-1 gap-2 p-2 pt-0">
        <div className="flex w-[196px] shrink-0 flex-col gap-1 overflow-y-auto">
          {CHAINS.map((n) => {
            const row = chainOf(devices, device.id, n)
            const muted = paramValue(device, `mute${n}`) > 0
            return (
              <div key={n} data-chain={n} {...drop(n)} className={`flex min-h-7 flex-1 items-center gap-1 rounded-md pr-1.5 ${open === n ? 'bg-[var(--bg-raised-hover)]' : 'bg-[var(--bg-raised)]'}`}>
                <button type="button" aria-pressed={open === n} onClick={() => setOpen(n)} title={row.length ? row.map((d) => deviceDef(d.type).name).join(' → ') : 'Empty: makes no sound'} className="flex h-full min-w-0 flex-1 items-center gap-2 pl-2 text-left text-[11px]">
                  <span className="text-[var(--text-faint)]">{n}</span>
                  <span className={`truncate ${row.length && !muted ? 'text-[var(--text)]' : 'text-[var(--text-faint)]'}`}>{row.length ? row.map((d) => deviceDef(d.type).name).join(', ') : 'Empty'}</span>
                </button>
                {row.length > 0 && <MiniButton on={muted} title={`Mute chain ${n}`} onClick={() => setParam(owner, device.id, `mute${n}`, muted ? 0 : 1)}>M</MiniButton>}
              </div>
            )
          })}
        </div>
        <div className="grid shrink-0 grid-cols-2 content-start justify-items-center gap-x-1 gap-y-1.5">
          {knob(`vol${open}`, `Chain ${open}`)}{knob(`pan${open}`)}{knob('dry')}{knob('out')}
        </div>
        <div {...drop(open)} data-testid="rack-chain" className="flex min-h-0 gap-2">
          {inside.map((d, i) => <DeviceCard key={d.id} device={d} owner={owner} index={i} count={inside.length} />)}
          <div className="flex w-[130px] shrink-0 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--border-strong)] px-2 text-center text-[11px] text-[var(--text-faint)]">
            Chain {open}
            <Select value="" title={`Add an effect to chain ${open}`} className="w-full" options={[{ value: '', label: '+ Add effect' }, ...EFFECT_OPTIONS.filter((o) => o.value !== 'rack')]} onChange={(type) => type && add(type as EffectType)} />
          </div>
        </div>
      </div>
    </section>
  )
}

export function DeviceChain({ track }: { track: Track | null }) {
  const { masterDevices, addDevice } = useProjectStore()
  const owner = track?.id ?? 'master'
  const devices = track?.devices ?? masterDevices
  const row = chainOf(devices)
  return (
    <div
      data-testid="device-chain"
      className="flex min-h-0 flex-1 gap-2 overflow-x-auto p-2"
      onDragOver={(e) => isDroppable(e) && e.preventDefault()}
      onDrop={(e) => {
        const device = getDragDevice(e)
        if (!device) return
        e.preventDefault()
        e.stopPropagation()
        if (track) placeDevice(device, track.id)
        else if (!isInstrument(device.type)) addDevice('master', makeDevice(device.type, device.params))
      }}
    >
      {track?.instrument && <DeviceCard key={track.instrument.id} device={track.instrument} owner={owner} index={0} count={0} />}
      {row.map((d, i) => (d.type === 'rack' ? <RackCard key={d.id} device={d} owner={owner} devices={devices} index={i} count={row.length} /> : <DeviceCard key={d.id} device={d} owner={owner} index={i} count={row.length} />))}
      <div className="flex w-[150px] shrink-0 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--border-strong)] px-3 text-center text-[11px] text-[var(--text-faint)]">
        Drop effects here
        <Select
          value=""
          title="Add an effect"
          className="w-full"
          options={[{ value: '', label: '+ Add effect' }, ...EFFECT_OPTIONS]}
          onChange={(type) => type && addDevice(owner, makeDevice(type as EffectType))}
        />
      </div>
    </div>
  )
}
