import { audioEngine } from '../audio-engine/AudioEngine'
import { bufferCache } from '../audio-engine/bufferCache'
import { audioBufferToWavBlob } from '../services/exportEncoders'
import { useProjectStore } from '../stores/projectStore'
import { uid } from './clipOps'
import { downloadSound, foundSound } from './onlineSounds'
import { bufferIdsOf } from './project'
import { LIBRARY, LIBRARY_LICENCE, cook } from './sampleLibrary'

/** One place to get a sound by its id, wherever it comes from: the library, an online search, or this project. */
export interface Sample {
  id: string
  name: string
  buffer: AudioBuffer
  /** Under this id the sound can be used in clips and devices. */
  bufferId: string
  bpm?: number
  key?: string
  root?: number
  licence: string
}

/** Sounds made or brought in during this visit. Only what a project uses is saved with it. */
const takes = new Map<string, Omit<Sample, 'buffer'>>()
const loaded = new Map<string, string>()

export function keepSample(name: string, buffer: AudioBuffer, more: { bpm?: number; key?: string; licence?: string } = {}): Sample {
  const bufferId = uid()
  bufferCache.set(bufferId, buffer)
  const id = `take-${bufferId.slice(0, 8)}`
  const sample = { id, name, bufferId, licence: 'Made in this project', ...more }
  takes.set(id, sample)
  return { ...sample, buffer }
}
export const myTakes = () => [...takes.values()]

function store(id: string, buffer: AudioBuffer): string {
  const known = loaded.get(id)
  if (known && bufferCache.get(known)) return known
  const bufferId = uid()
  bufferCache.set(bufferId, buffer)
  loaded.set(id, bufferId)
  return bufferId
}

export async function getSample(id: string): Promise<Sample> {
  const recipe = LIBRARY.find((s) => s.id === id)
  if (recipe) {
    const buffer = await cook(recipe)
    return { id, name: recipe.name, buffer, bufferId: store(id, buffer), bpm: recipe.bpm, key: recipe.key, root: recipe.root, licence: LIBRARY_LICENCE }
  }
  const take = takes.get(id)
  const kept = take && bufferCache.get(take.bufferId)
  if (kept) return { ...take, buffer: kept }
  const online = foundSound(id)
  if (online) {
    const had = loaded.get(id)
    const buffer = (had && bufferCache.get(had)) || (await audioEngine.decode(await (await downloadSound(online)).arrayBuffer()))
    return { id, name: online.name, buffer, bufferId: store(id, buffer), licence: `CC0 by ${online.by}: ${online.page}` }
  }
  // A sound already in the project, by the start of its own id.
  const wanted = id.replace(/^take-/, '')
  const own = wanted.length >= 8 && [...bufferIdsOf(useProjectStore.getState())].find((b) => b.startsWith(wanted))
  const buffer = own && bufferCache.get(own)
  if (buffer) return { id, name: 'Sample', buffer, bufferId: own, licence: 'From this project' }
  throw new Error(`No sample "${id}". Ids come from search_samples, import_sample, or the tools that make samples; a sample no track used is gone after a reload.`)
}

export async function sampleFile(id: string): Promise<File> {
  const s = await getSample(id)
  return new File([audioBufferToWavBlob(s.buffer)], `${s.name}.wav`, { type: 'audio/wav' })
}
