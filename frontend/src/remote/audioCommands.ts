import { barSeconds, masteringSettings } from '../actions'
import { renderMix, type RenderOptions } from '../audio-engine/offlineRender'
import { analyse, bandPowers, masking, type Analysis } from '../lib/analysis'
import { clipEnd } from '../lib/clipOps'
import { projectData } from '../stores/projectStore'
import type { Track } from '../types/project'
import { findTrack, project, round, songEnd, toBar, toSeconds, type Args } from './lookup'
import { audioMedia, picture } from './media'

/** How an assistant listens: sound it can hear, a picture it can look at, and measurements. */

const MAX_SECONDS = 90

function range(a: Args, bars = 4): { from: number; to: number; bars: [number, number] } {
  if (!project().clips.length) throw new Error('The arrangement is empty, so there is nothing to hear. Session clips are not included.')
  const from = toSeconds(a.start_bar ?? 1)
  if (from >= songEnd()) throw new Error(`There is nothing there; the song ends at bar ${toBar(songEnd())}.`)
  const to = Math.min(songEnd(), from + (a.bars ?? bars) * barSeconds())
  if (to - from > MAX_SECONDS) throw new Error(`At most ${MAX_SECONDS} seconds at a time, which is ${Math.floor(MAX_SECONDS / barSeconds())} bars here.`)
  return { from, to, bars: [toBar(from), toBar(to)] }
}
const channelsOf = (b: AudioBuffer) => [b.getChannelData(0), b.getChannelData(b.numberOfChannels - 1)]
export function report(b: AudioBuffer) {
  const m: Analysis = analyse(channelsOf(b), b.sampleRate)
  if (m.peakDb < -90) return { silent: true as const }
  return {
    lufs: round(m.lufs, 1), short_term_lufs: round(m.shortTermLufs, 1), range_lu: round(m.rangeLu, 1), peak_db: round(m.peakDb, 1), true_peak_db: round(m.truePeakDb, 1), crest_db: round(m.crestDb, 1),
    stereo_correlation: round(m.correlation), ...(m.monoLossDb < -1 && { mono_loss_db: round(m.monoLossDb, 1) }),
    low_pct: m.low, mid_pct: m.mid, high_pct: m.high, spectrum_db: Object.fromEntries(Object.entries(m.spectrum).map(([k, v]) => [k, round(v, 1)])),
    hits_per_second: round(m.hitsPerSecond, 1), ...(m.attackDb && { attack_db: round(m.attackDb, 1) }), ...(m.fundamentalHz && { fundamental_hz: round(m.fundamentalHz, 1) }),
  }
}
const isHeard = (t: Track, from: number, to: number) => t.kind !== 'return' && project().clips.some((c) => c.trackId === t.id && !c.muted && c.timelineStart < to && clipEnd(c) > from)
const render = (r: { from: number; to: number }, options: RenderOptions) =>
  renderMix(projectData(project()), masteringSettings(), { from: r.from, to: r.to, cutTail: true, ...options })

/** Sound, one picture and the numbers, as asked for. */
async function present(sounds: { name: string; buffer: AudioBuffer }[], r: ReturnType<typeof range>, a: Args) {
  return {
    bars: r.bars,
    measured: Object.fromEntries(sounds.map((s) => [s.name, report(s.buffer)])),
    media: [
      ...(await audioMedia(sounds, a.format ?? 'mp3')),
      ...(a.picture === false ? [] : await Promise.all(sounds.slice(0, 2).map((s) => picture(s.name, s.buffer, r.bars[0], barSeconds())))),
    ],
  }
}

export const AUDIO_COMMANDS: Record<string, (a: Args) => unknown> = {
  async render_preview(a) {
    const tracks = [...(a.tracks ?? []), ...(a.track ? [a.track] : [])].map(findTrack)
    if (!tracks.length) throw new Error('Say which track, or tracks to hear together.')
    const r = range(a)
    const silent = tracks.filter((t) => !isHeard(t, r.from, r.to))
    if (silent.length === tracks.length) throw new Error(`Nothing plays on ${silent.map((t) => t.name).join(', ')} in those bars.`)
    const name = tracks.map((t) => t.name).join(' + ')
    const options = { soloTrackIds: tracks.map((t) => t.id), dry: true }
    const which = a.effects ?? 'on'
    const sounds = []
    if (which !== 'off') sounds.push({ name, buffer: await render(r, options) })
    if (which !== 'on') sounds.push({ name: `${name} without effects`, buffer: await render(r, { ...options, bypassEffects: true }) })
    return present(sounds, r, a)
  },

  async render_master(a) {
    const r = range(a, 8)
    const sounds = [{ name: 'Master', buffer: await render(r, {}) }]
    if (a.compare_unmastered) sounds.push({ name: 'Before mastering', buffer: await render(r, { dry: true }) })
    return present(sounds, r, a)
  },

  async render_stems(a) {
    const r = range(a)
    const tracks = (a.tracks ? (a.tracks as string[]).map(findTrack) : project().tracks).filter((t) => isHeard(t, r.from, r.to))
    if (!tracks.length) throw new Error('None of those tracks plays in those bars.')
    const sounds = []
    for (const t of tracks) sounds.push({ name: t.name, buffer: await render(r, { soloTrackId: t.id, dry: true }) })
    return present(sounds, r, { picture: false, ...a })
  },

  async analyze_mix(a) {
    const r = range(a, Math.max(1, songEnd() / barSeconds()))
    const master = report(await render(r, {}))
    const tracks: Record<string, unknown>[] = []
    const spectra: { name: string; bands: number[] }[] = []
    let sum = 0
    if (a.per_track !== false) {
      for (const t of project().tracks.filter((x) => isHeard(x, r.from, r.to))) {
        const buffer = await render(r, { soloTrackId: t.id, dry: true })
        const [l, right] = channelsOf(buffer)
        if (!t.muted) {
          const mono = l.map((v, i) => (v + right[i]) / 2)
          spectra.push({ name: t.name, bands: bandPowers(mono, buffer.sampleRate) })
          sum += spectra.at(-1)!.bands[1]
        }
        tracks.push({ track: t.name, ...(t.muted && { muted: true }), ...report(buffer) })
      }
    }
    const fights = masking(spectra)
    // Tracks added together should give at least roughly their summed power in the bass.
    const together = spectra.length > 1 ? await bassTogether(r) : 0
    const lost = sum > 1e-8 && together > 0 ? 10 * Math.log10(together / sum) : 0
    return {
      bars: r.bars, master, ...(tracks.length && { tracks }), ...(fights.length && { masking: fights }),
      ...(lost < -2 && { bass_cancellation_db: round(lost, 1) }),
      note: 'Tracks are measured alone, after their effects and fader, before mastering. masking: bands where two tracks are both strong and within 6 dB; give one of them the room. bass_cancellation_db: kick and bass partly cancel at 40-80 Hz; retune, move or shorten one.',
    }
  },
}

async function bassTogether(r: { from: number; to: number }): Promise<number> {
  const b = await render(r, { dry: true })
  const [l, right] = channelsOf(b)
  return bandPowers(l.map((v, i) => (v + right[i]) / 2), b.sampleRate)[1]
}
