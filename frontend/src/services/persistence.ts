import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { bufferIdsOf, upgradeProject } from '../lib/project'
import type { Clip, ProjectData, Track } from '../types/project'

export interface MasteringSettings {
  eqLowDb: number
  eqMidDb: number
  eqHighDb: number
  compressorThreshold: number
  compressorRatio: number
  limiterCeilingDb: number
  /** Absent in projects saved before the master gain control existed. */
  masterGainDb?: number
}

export interface ProjectRecord {
  id: string
  name: string
  savedAt: number
  tracks: Track[]
  clips: Clip[]
  mastering: MasteringSettings
  bufferIds: string[]
  /** The whole project. Absent in saves from before instruments and the Session existed. */
  data?: ProjectData
  /** Working copies and earlier versions: the project they belong to, and the save they build on. */
  of?: { id: string; name: string | null; savedAt: number | null }
}

/**
 * Besides the projects people name, the store holds each tab's working copy and earlier versions.
 * Neither shows in the project list. A bare "autosave" is from when all tabs shared one.
 */
const WORKING = 'autosave'
const VERSION = 'version:'
export const workingId = (tab: string): string => `${WORKING}:${tab}`
const tabOf = (id: string) => id.slice(WORKING.length + 1)
const isWorking = (id: string) => id === WORKING || id.startsWith(`${WORKING}:`)
const isNamed = (id: string) => !isWorking(id) && !id.startsWith(VERSION)
const KEEP_VERSIONS = 20

interface StoredBuffer {
  channels: Float32Array<ArrayBuffer>[]
  sampleRate: number
  length: number
  numberOfChannels: number
}

interface MyDawDb extends DBSchema {
  projects: { key: string; value: ProjectRecord }
  blobs: { key: string; value: StoredBuffer }
}

const DB_NAME = 'mydaw-projects'
const DB_VERSION = 1

let dbPromise: Promise<IDBPDatabase<MyDawDb>> | null = null

function getDb(): Promise<IDBPDatabase<MyDawDb>> {
  if (!dbPromise) {
    dbPromise = openDB<MyDawDb>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' })
        if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs')
      },
    })
  }
  return dbPromise
}

export async function saveProject(
  id: string,
  name: string,
  data: ProjectData,
  mastering: MasteringSettings,
  getBuffer: (id: string) => AudioBuffer | undefined,
  of?: ProjectRecord['of'],
): Promise<number> {
  const db = await getDb()
  const bufferIds = bufferIdsOf(data)
  const savedAt = Date.now()
  // Audio never changes once imported, so only write what isn't stored yet: re-saving a project
  // with four stems would otherwise rewrite hundreds of megabytes each time.
  const stored = new Set(await db.getAllKeys('blobs'))
  const tx = db.transaction(['projects', 'blobs'], 'readwrite')
  await tx.objectStore('projects').put({ id, name, savedAt, tracks: data.tracks, clips: data.clips, mastering, bufferIds, data, of })
  for (const bufferId of bufferIds) {
    const buffer = stored.has(bufferId) ? undefined : getBuffer(bufferId)
    if (!buffer) continue
    const channels: Float32Array<ArrayBuffer>[] = []
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) channels.push(buffer.getChannelData(ch).slice())
    await tx.objectStore('blobs').put(
      { channels, sampleRate: buffer.sampleRate, length: buffer.length, numberOfChannels: buffer.numberOfChannels },
      bufferId,
    )
  }
  await tx.done
  return savedAt
}

/** When a project was last saved, or null if it isn't there. */
export const savedAtOf = async (id: string): Promise<number | null> => (await (await getDb()).get('projects', id))?.savedAt ?? null

/** Keep what is stored under `id` as an earlier version, before something writes over it. */
export async function keepVersion(id: string): Promise<void> {
  const db = await getDb()
  const record = await db.get('projects', id)
  if (!record) return
  await db.put('projects', { ...record, id: `${VERSION}${crypto.randomUUID()}`, of: record.of ?? { id, name: record.name, savedAt: record.savedAt } })
  await pruneVersions()
}
export const newVersionId = (): string => `${VERSION}${crypto.randomUUID()}`

export async function pruneVersions(): Promise<void> {
  const db = await getDb()
  const old = (await db.getAll('projects')).filter((p) => p.id.startsWith(VERSION)).sort((a, b) => b.savedAt - a.savedAt).slice(KEEP_VERSIONS)
  for (const p of old) await db.delete('projects', p.id)
  if (old.length) await removeUnusedAudio()
}

/** Earlier versions, and the last state of tabs that are gone. Newest first. */
export async function listVersions(liveTabs: Set<string>, me: string): Promise<ProjectRecord[]> {
  const all = await (await getDb()).getAll('projects')
  return all.filter((p) => !isNamed(p.id) && p.id !== workingId(me) && !(isWorking(p.id) && liveTabs.has(tabOf(p.id)))).sort((a, b) => b.savedAt - a.savedAt)
}

/**
 * The working copy this tab should pick up: its own after a reload, otherwise the latest one,
 * unless that belongs to another open tab ("elsewhere").
 */
export async function findWorkingCopy(liveTabs: Set<string>, me: string): Promise<string | 'elsewhere' | null> {
  const copies = (await (await getDb()).getAll('projects')).filter((p) => isWorking(p.id)).sort((a, b) => b.savedAt - a.savedAt)
  if (copies.some((p) => p.id === workingId(me))) return workingId(me)
  if (!copies.length) return null
  return liveTabs.has(tabOf(copies[0].id)) ? 'elsewhere' : copies[0].id
}

/** Stop calling something a working copy once another tab has taken it over. */
export async function dropWorkingCopy(id: string): Promise<void> {
  if (isWorking(id)) await (await getDb()).delete('projects', id)
}

export async function listProjects(): Promise<ProjectRecord[]> {
  const db = await getDb()
  const all = await db.getAll('projects')
  return all.filter((p) => isNamed(p.id)).sort((a, b) => b.savedAt - a.savedAt)
}

export async function loadProject(
  id: string,
): Promise<{ record: ProjectRecord; data: ProjectData; buffers: Map<string, AudioBuffer>; missing: string[] } | null> {
  const db = await getDb()
  const record = await db.get('projects', id)
  if (!record) return null

  const data = upgradeProject(record.data ?? record)
  const buffers = new Map<string, AudioBuffer>()
  const missing: string[] = []
  for (const bufferId of record.bufferIds) {
    const stored = await db.get('blobs', bufferId)
    if (!stored) {
      missing.push(bufferId)
      continue
    }
    const audioBuffer = new AudioBuffer(stored)
    stored.channels.forEach((c, ch) => audioBuffer.copyToChannel(c, ch))
    buffers.set(bufferId, audioBuffer)
  }
  return { record, data, buffers, missing }
}

export async function deleteProject(id: string): Promise<void> {
  const db = await getDb()
  await db.delete('projects', id)
  await removeUnusedAudio()
}

/** Delete stored audio that no project refers to. Projects can share audio, so check them all. */
export async function removeUnusedAudio(): Promise<void> {
  const db = await getDb()
  const tx = db.transaction(['projects', 'blobs'], 'readwrite')
  const used = new Set((await tx.objectStore('projects').getAll()).flatMap((p) => p.bufferIds))
  for (const key of await tx.objectStore('blobs').getAllKeys()) {
    if (!used.has(key)) await tx.objectStore('blobs').delete(key)
  }
  await tx.done
}
