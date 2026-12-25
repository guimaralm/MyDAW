import { masteringSettings } from './actions'
import { renderMix } from './audio-engine/offlineRender'
import { measure, type Loudness } from './lib/loudness'
import { balance, busiest, dressProject, planParts, type Role, type Style, type Tidied } from './lib/polish'
import { useMasteringStore } from './stores/masteringStore'
import { projectData, useProjectStore } from './stores/projectStore'
import type { ProjectData } from './types/project'

type Mastering = ReturnType<typeof masteringSettings>
const FLAT: Mastering = { eqLowDb: 0, eqMidDb: 0, eqHighDb: 0, compressorThreshold: -22, compressorRatio: 2, limiterCeilingDb: -1.5, masterGainDb: 0 }
const MAX_GAIN_DB = 20
const loudnessOf = (b: AudioBuffer): Loudness => measure([b.getChannelData(0), b.getChannelData(1)], b.sampleRate)

export interface PolishResult {
  before: { mastering: Mastering; lufs: number }
  after: { mastering: Mastering; lufs: number }
  tidied: Tidied
  sounds: { track: string; sound: string }[]
  /** Where the measured, fullest part of the song is, for listening. */
  from: number
}

/**
 * Restyle, mix and master the open project. The project changes once, at the end, so it is one
 * undo step and a failure on the way leaves it untouched.
 */
export async function polish(style: Style, roles: Record<string, Role> = {}, onProgress: (text: string) => void = () => {}): Promise<PolishResult> {
  const original = projectData(useProjectStore.getState())
  const parts = planParts(original, style, roles)
  const span = busiest(original, 4)
  if (!parts.length || !span) throw new Error('There is no music in the arrangement yet. Session clips don’t count: add them to the arrangement first.')
  const oldMastering = masteringSettings()
  const before = loudnessOf(await renderMix(original, oldMastering, { ...span, cutTail: true })).lufs

  onProgress('Choosing sounds and cleaning up notes…')
  const { project: dressed, tidied } = dressProject(original, parts, style)
  onProgress(`Listening to ${parts.length === 1 ? 'the track' : `${parts.length} tracks`} one by one…`)
  const measured: Record<string, number> = {}
  // Renders run on threads of their own; a few at a time keeps big songs from exhausting memory.
  const queue = [...parts]
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let part = queue.shift(); part; part = queue.shift()) {
      const own = busiest(dressed, 4, part.trackId)
      if (own) measured[part.trackId] = loudnessOf(await renderMix(dressed, FLAT, { ...own, soloTrackId: part.trackId, dry: true, cutTail: true })).lufs
    }
  }))
  const mixed: ProjectData = balance(dressed, parts, measured)

  onProgress('Mastering…')
  let mastering = { ...FLAT }
  let now = loudnessOf(await renderMix(mixed, mastering, { ...span, cutTail: true }))
  if (now.high < 2) mastering.eqHighDb = 2.5
  else if (now.high < 5) mastering.eqHighDb = 1.5
  if (now.low > 75) mastering.eqLowDb = -2
  else if (now.low < 20) mastering.eqLowDb = 1.5
  for (let pass = 0; pass < 4 && (pass === 0 || Math.abs(style.lufs - now.lufs) > 0.5); pass++) {
    const gain = mastering.masterGainDb + (style.lufs - now.lufs)
    mastering = { ...mastering, masterGainDb: Math.round(Math.max(-MAX_GAIN_DB, Math.min(MAX_GAIN_DB, gain)) * 10) / 10 }
    now = loudnessOf(await renderMix(mixed, mastering, { ...span, cutTail: true }))
  }

  const current = projectData(useProjectStore.getState())
  if ((Object.keys(current) as (keyof ProjectData)[]).some((k) => current[k] !== original[k])) throw new Error('The song was changed while this was working, so nothing was applied. Try again.')
  useProjectStore.getState().edit(() => ({ tracks: mixed.tracks, clips: mixed.clips, sessionClips: mixed.sessionClips, automation: mixed.automation }))
  useMasteringStore.setState(mastering)
  const name = (id: string) => mixed.tracks.find((t) => t.id === id)!.name
  return {
    before: { mastering: oldMastering, lufs: before }, after: { mastering, lufs: now.lufs }, tidied, from: span.from,
    sounds: parts.flatMap((x) => (x.sound ? [{ track: name(x.trackId), sound: x.sound.name }] : [])),
  }
}
