import { deviceDef, formatParam, type ParamDef } from '../audio-engine/devices/params'
import type { ProjectData, Track } from '../types/project'
import { dbToLin, linToDb } from './music'

export interface AutomationTarget {
  target: string
  label: string
  /** Position 0..1 on the lane for a stored value, and back. */
  toLane: (v: number) => number
  fromLane: (n: number) => number
  format: (v: number) => string
  current: number
}

const FADER_TOP = 6
/** Fader travel: dB, with the bottom meaning silence. */
export const faderToNorm = (lin: number): number => (linToDb(lin) + 60) / (60 + FADER_TOP)
export const normToFader = (n: number): number => dbToLin(n * (60 + FADER_TOP) - 60)
export const formatDb = (lin: number): string => (linToDb(lin) <= -60 ? '−∞' : linToDb(lin).toFixed(1))

export function automationTargets(track: Track, p: ProjectData): AutomationTarget[] {
  const level = (target: string, label: string, current: number): AutomationTarget => ({
    target, label, current, toLane: faderToNorm, fromLane: normToFader, format: (v) => `${formatDb(v)} dB`,
  })
  const out: AutomationTarget[] = [
    level('volume', 'Volume', track.volume),
    {
      target: 'pan', label: 'Pan', current: track.pan,
      toLane: (v) => (v + 1) / 2, fromLane: (n) => n * 2 - 1,
      format: (v) => (Math.abs(v) < 0.01 ? 'C' : `${Math.round(Math.abs(v) * 50)}${v < 0 ? 'L' : 'R'}`),
    },
  ]
  if (track.kind !== 'return') {
    for (const r of p.tracks) if (r.kind === 'return') out.push(level(`send:${r.id}`, `Send ${r.name}`, track.sends[r.id] ?? 0))
  }
  for (const d of [...(track.instrument ? [track.instrument] : []), ...track.devices]) {
    const def = deviceDef(d.type)
    for (const param of def.params) {
      if (param.fixed || param.options) continue
      out.push({
        target: `dev:${d.id}:${param.id}`,
        label: `${def.name} · ${param.group ? `${param.group} ` : ''}${param.label}`,
        current: d.params[param.id] ?? param.def,
        ...paramScale(param),
      })
    }
  }
  return out
}

function paramScale(def: ParamDef) {
  const log = def.log
  return {
    toLane: (v: number) => (log ? Math.log(v / def.min) / Math.log(def.max / def.min) : (v - def.min) / (def.max - def.min)),
    fromLane: (n: number) => (log ? def.min * Math.pow(def.max / def.min, n) : def.min + n * (def.max - def.min)),
    format: (v: number) => formatParam(def, v),
  }
}
