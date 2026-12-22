import { useMemo } from 'react'
import { paramDef, paramValue } from '../../audio-engine/devices/params'
import { trackPointer } from '../../lib/drag'
import { clamp } from '../../lib/music'
import { startCoalescedDrag } from '../../stores/projectStore'
import type { Device } from '../../types/project'

const W = 260
const H = 110
const LO = 20
const HI = 20000
const DB = 20
const N = 130
const freqs = Float32Array.from({ length: N }, (_, i) => LO * Math.pow(HI / LO, i / (N - 1)))
const x = (f: number) => (Math.log(f / LO) / Math.log(HI / LO)) * W
const y = (db: number) => H / 2 - (db / DB) * (H / 2)

let probe: OfflineAudioContext | null = null

/** The real curve, asked of the browser's own filters, with a dot per band to drag. */
export function EqGraph({ device, onChange }: { device: Device; onChange: (params: Record<string, number>) => void }) {
  const { params } = device
  const path = useMemo(() => {
    const v = (id: string) => params[id] ?? paramDef('eq', id)!.def
    probe ??= new OfflineAudioContext(1, 1, 44100)
    const total = new Float32Array(N)
    const mag = new Float32Array(N)
    const phase = new Float32Array(N)
    const add = (type: BiquadFilterType, f: number, gain = 0, q = 0.707) => {
      const node = probe!.createBiquadFilter()
      node.type = type
      node.frequency.value = Math.min(f, 22000)
      node.gain.value = gain
      node.Q.value = q
      node.getFrequencyResponse(freqs, mag, phase)
      for (let i = 0; i < N; i++) total[i] += 20 * Math.log10(Math.max(1e-5, mag[i]))
    }
    add('highpass', v('hp'))
    add('lowshelf', v('lsF'), v('lsG'))
    add('peaking', v('p1F'), v('p1G'), v('p1Q'))
    add('peaking', v('p2F'), v('p2G'), v('p2Q'))
    add('highshelf', v('hsF'), v('hsG'))
    add('lowpass', v('lp'))
    return Array.from(total, (db, i) => `${i ? 'L' : 'M'}${x(freqs[i]).toFixed(1)} ${clamp(y(db), -5, H + 5).toFixed(1)}`).join('')
  }, [params])

  const bands = [
    { f: 'hp', g: null, label: 'Low cut' }, { f: 'lsF', g: 'lsG', label: 'Low' }, { f: 'p1F', g: 'p1G', label: 'Mid 1' },
    { f: 'p2F', g: 'p2G', label: 'Mid 2' }, { f: 'hsF', g: 'hsG', label: 'High' }, { f: 'lp', g: null, label: 'High cut' },
  ]
  return (
    <svg width={W} height={H} className="shrink-0 rounded bg-[var(--bg-app)]">
      {[100, 1000, 10000].map((f) => <line key={f} x1={x(f)} x2={x(f)} y1={0} y2={H} stroke="var(--border)" />)}
      <line x1={0} x2={W} y1={H / 2} y2={H / 2} stroke="var(--border-strong)" />
      <path d={`${path}L${W} ${H}L0 ${H}Z`} fill="var(--accent)" opacity="0.12" />
      <path d={path} fill="none" stroke="var(--accent)" strokeWidth="1.5" />
      {bands.map((b, i) => (
        <g
          key={b.f}
          className="cursor-move"
          onPointerDown={(e) => {
            e.stopPropagation()
            startCoalescedDrag()
            const box = e.currentTarget.ownerSVGElement!.getBoundingClientRect()
            const def = paramDef('eq', b.f)!
            trackPointer((ev) => {
              const f = LO * Math.pow(HI / LO, clamp((ev.clientX - box.left) / W, 0, 1))
              const next: Record<string, number> = { [b.f]: clamp(f, def.min, def.max) }
              if (b.g) next[b.g] = clamp(((H / 2 - (ev.clientY - box.top)) / (H / 2)) * DB, -18, 18)
              onChange(next)
            })
          }}
          onDoubleClick={() => onChange(b.g ? { [b.g]: 0 } : { [b.f]: paramDef('eq', b.f)!.def })}
        >
          <circle cx={clamp(x(paramValue(device, b.f)), 6, W - 6)} cy={b.g ? y(paramValue(device, b.g)) : H / 2} r="6" fill="var(--bg-raised)" stroke="var(--accent)" />
          <text x={clamp(x(paramValue(device, b.f)), 6, W - 6)} y={(b.g ? y(paramValue(device, b.g)) : H / 2) + 3} fontSize="8" textAnchor="middle" fill="var(--text)">{i + 1}</text>
          <title>{b.label} — drag, double-click to reset</title>
        </g>
      ))}
    </svg>
  )
}
