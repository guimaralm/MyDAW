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
}

/** The working copy, kept up to date as you go and never shown in the project list. */
export const AUTOSAVE_ID = 'autosave'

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
): Promise<void> {
  const db = await getDb()
  const bufferIds = bufferIdsOf(data)
  // Audio never changes once imported, so only write what isn't stored yet: re-saving a project
  // with four stems would otherwise rewrite hundreds of megabytes each time.
  const stored = new Set(await db.getAllKeys('blobs'))
  const tx = db.transaction(['projects', 'blobs'], 'readwrite')
  await tx.objectStore('projects').put({ id, name, savedAt: Date.now(), tracks: data.tracks, clips: data.clips, mastering, bufferIds, data })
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
}

export async function listProjects(): Promise<ProjectRecord[]> {
  const db = await getDb()
  const all = await db.getAll('projects')
  return all.filter((p) => p.id !== AUTOSAVE_ID).sort((a, b) => b.savedAt - a.savedAt)
}

export async function loadProject(
  id: string,
): Promise<{ record: ProjectRecord; data: ProjectData; buffers: Map<string, AudioBuffer> } | null> {
  const db = await getDb()
  const record = await db.get('projects', id)
  if (!record) return null

  const buffers = new Map<string, AudioBuffer>()
  for (const bufferId of record.bufferIds) {
    const stored = await db.get('blobs', bufferId)
    if (!stored) continue
    const audioBuffer = new AudioBuffer(stored)
    stored.channels.forEach((c, ch) => audioBuffer.copyToChannel(c, ch))
    buffers.set(bufferId, audioBuffer)
  }
  return { record, data: upgradeProject(record.data ?? record), buffers }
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
