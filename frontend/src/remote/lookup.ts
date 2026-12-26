import { barSeconds } from '../actions'
import { clipEnd } from '../lib/clipOps'
import { useProjectStore } from '../stores/projectStore'
import { useUiStore } from '../stores/uiStore'
import type { Clip, SessionClip, Track } from '../types/project'

/** Shared by the assistant's commands: finding things by name or id, and counting in bars from 1. */
export type Args = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any


export const project = useProjectStore.getState
export const ui = useUiStore.getState
export const short = (id: string) => id.slice(0, 8)
export const round = (v: number, digits = 2) => Number(v.toFixed(digits))
export const toSeconds = (bar: number) => (bar - 1) * barSeconds()
export const toBar = (seconds: number) => round(seconds / barSeconds() + 1, 3)

export function pick<T extends { id: string; name?: string }>(what: string, items: T[], ref: string): T {
  const byId = items.filter((i) => i.id === ref || (ref.length >= 8 && i.id.startsWith(ref)))
  if (byId.length === 1) return byId[0]
  const named = items.filter((i) => i.name?.toLowerCase() === ref.toLowerCase())
  if (named.length === 1) return named[0]
  if (named.length > 1) throw new Error(`${named.length} ${what}s are called "${ref}". Use an id: ${named.map((i) => short(i.id)).join(', ')}.`)
  throw new Error(`No ${what} "${ref}". There ${items.length ? `is: ${items.map((i) => `${i.name ?? ''} (${short(i.id)})`).join(', ')}` : 'are none'}.`)
}
export const findTrack = (ref: string): Track => pick('track', project().tracks, ref)
export function findClip(ref: string): Clip | SessionClip {
  const s = project()
  const found = [...s.clips, ...s.sessionClips].filter((c) => c.id === ref || (ref.length >= 8 && c.id.startsWith(ref)))
  if (found.length !== 1) throw new Error(`No clip "${ref}". Clips are named by id; get_project lists them.`)
  return found[0]
}
export const inSession = (c: Clip | SessionClip): c is SessionClip => 'sceneId' in c

export const songEnd = () => project().clips.reduce((max, c) => Math.max(max, clipEnd(c)), 0)

