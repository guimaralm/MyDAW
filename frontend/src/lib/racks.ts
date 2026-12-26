import { makeDevice } from '../audio-engine/devices/presets'
import type { Device, EffectType } from '../types/project'

/**
 * Parallel chains. A rack is a device like any other; the effects inside it stay in the track's one
 * flat list and say which rack and chain they belong to. Among neighbours, list order is signal order.
 */
export const CHAINS = [1, 2, 3, 4] as const

const rackOf = (devices: Device[], d: Device): string | undefined => (d.rack && devices.some((r) => r.id === d.rack && r.type === 'rack') ? d.rack : undefined)
/** The effects in one chain, or, without a rack, the ones directly on the track. */
export const chainOf = (devices: Device[], rack?: string, chain = 1): Device[] =>
  devices.filter((d) => (rack ? rackOf(devices, d) === rack && (d.chain ?? 1) === chain : !rackOf(devices, d)))
export const siblings = (devices: Device[], d: Device): Device[] => chainOf(devices, rackOf(devices, d), d.chain ?? 1)

/** Insert at a place among its neighbours; at the end if none is given. */
export function insertDevice(devices: Device[], device: Device, index?: number): Device[] {
  const next = index === undefined ? undefined : siblings([...devices, device], device).filter((d) => d !== device)[index]
  const at = next ? devices.indexOf(next) : devices.length
  return [...devices.slice(0, at), device, ...devices.slice(at)]
}

/** Change its place among its neighbours; everything else stays put. */
export function reorderDevice(devices: Device[], id: string, toIndex: number): Device[] {
  const device = devices.find((d) => d.id === id)
  if (!device) return devices
  const row = siblings(devices, device)
  const moved = row.filter((d) => d !== device)
  moved.splice(toIndex, 0, device)
  return devices.map((d) => (row.includes(d) ? moved[row.indexOf(d)] : d))
}

/** Into a chain of a rack, or out of it to just after the rack. */
export function rehouse(devices: Device[], id: string, to: { rack: string; chain: number } | null): Device[] {
  const device = devices.find((d) => d.id === id)
  if (!device || device.type === 'rack') return devices
  const old = rackOf(devices, device)
  const rest = devices.filter((d) => d !== device)
  if (to) return [...rest, { ...device, ...to }]
  if (!old) return devices
  const after = rest.findIndex((d) => d.id === old) + 1
  return [...rest.slice(0, after), { ...device, rack: undefined, chain: undefined }, ...rest.slice(after)]
}

/** Put a rack where the effect is, with the effect in its first chain. */
export function wrapInRack(devices: Device[], id: string): Device[] {
  const device = devices.find((d) => d.id === id)
  if (!device || device.type === 'rack' || rackOf(devices, device)) return devices
  // Dry and effect add up, so the effect starts out underneath.
  const rack = makeDevice('rack', { vol1: -9 })
  return devices.flatMap((d) => (d === device ? [rack, { ...d, rack: rack.id, chain: 1 }] : [d]))
}

/** A device and, for a rack, everything in it. */
export const withContents = (devices: Device[], id: string): string[] => [id, ...devices.filter((d) => d.rack === id).map((d) => d.id)]

/** New ids for a copied chain, racks and contents still together. */
export function copyDevices(devices: Device[], newId: () => string): Device[] {
  const ids = new Map(devices.map((d) => [d.id, newId()]))
  return devices.map((d) => ({ ...d, id: ids.get(d.id)!, ...(d.rack && { rack: ids.get(d.rack) }) }))
}

type Part = [EffectType, Record<string, number>]
export const RACK_PRESETS: { name: string; params: Record<string, number>; chains: Part[][] }[] = [
  { name: 'New York Drums', params: { vol1: -7 }, chains: [[['compressor', { threshold: -38, ratio: 12, attack: 0.002, release: 0.09, makeup: 10 }], ['eq', { lsF: 110, lsG: 4, hsG: 4 }]]] },
  { name: 'Parallel Dirt', params: { vol1: -15 }, chains: [[['multidist', { type: 4, dLow: 6, dMid: 28, dHigh: 20 }], ['eq', { hp: 150, lp: 7000 }]]] },
  { name: 'Bright Air', params: { vol1: -20 }, chains: [[['eq', { hp: 2000 }], ['saturator', { drive: 18 }], ['eq', { hp: 2000, hsG: 4 }]]] },
  { name: 'Three Rooms', params: { vol1: -10, vol2: -14, vol3: -16, pan1: -0.4, pan2: 0.4 }, chains: [[['convolution', { mix: 1, space: 0 }]], [['delay', { mix: 1 }]], [['convolution', { mix: 1, space: 4 }], ['saturator', { drive: 10 }]]] },
]
/** What a preset puts inside a rack. */
export const rackContents = (name: string, rack: string): Device[] =>
  RACK_PRESETS.find((p) => p.name === name)?.chains.flatMap((parts, i) => parts.map(([type, params]) => ({ ...makeDevice(type, params), rack, chain: i + 1 }))) ?? []
