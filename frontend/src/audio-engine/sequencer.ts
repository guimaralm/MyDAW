import { automationValueAt, clipEnd, dice, occurrences } from '../lib/clipOps'
import type { Clip, MidiContent } from '../types/project'
import type { Voice } from './devices/instruments'
import type { Channel, MixGraph, Snapshot } from './graph'
import { warpCache } from './warpCache'

/** Turning a stretch of timeline into scheduled Web Audio events. Shared by live playback and export. */

export interface ActiveAudio {
  clip: Clip
  source: AudioBufferSourceNode
  stop(when: number): void
}

export interface ActiveVoice {
  trackId: string
  voice: Voice
  end: number
}

/**
 * Play a clip's audio from `into` seconds past its left edge, at audio-clock time `when`.
 * With `loop`, the clip's whole content repeats until stopped (Session clips).
 */
export function startAudio(ctx: BaseAudioContext, channel: Channel, clip: Clip, into: number, when: number, loop = false): ActiveAudio | null {
  const audio = warpCache.resolve(clip)
  if (!audio) return null
  const { buffer, rate } = audio
  const remaining = clip.duration - into
  if (remaining <= 0) return null

  const envelope = ctx.createGain()
  const gate = ctx.createGain()
  const peak = Math.pow(10, clip.gainDb / 20)
  if (loop) envelope.gain.value = peak
  else applyClipEnvelope(envelope.gain, when, into, remaining, clip, peak)

  const source = ctx.createBufferSource()
  source.buffer = buffer
  source.playbackRate.value = rate
  source.connect(envelope).connect(gate).connect(channel.input)
  source.onended = () => gate.disconnect()
  if (loop) {
    source.loop = true
    source.loopStart = clip.bufferOffset * rate
    source.loopEnd = Math.min(buffer.duration, (clip.bufferOffset + clip.duration) * rate)
    source.start(when, (clip.bufferOffset + into) * rate)
  } else {
    source.start(when, (clip.bufferOffset + into) * rate, remaining * rate)
  }
  return {
    clip,
    source,
    stop(at) {
      // A few milliseconds of fade so stopping mid-wave doesn't click.
      gate.gain.setTargetAtTime(0, at, 0.0015)
      source.stop(at + 0.01)
    },
  }
}

/**
 * Schedules the clip's fade-in/fade-out gain envelope, accounting for playback starting
 * partway through the clip (e.g. after a seek) rather than always from the clip's own start.
 */
export function applyClipEnvelope(
  gainParam: AudioParam,
  when: number,
  clipRelativeStart: number,
  playDuration: number,
  clip: Clip,
  peakGain = 1,
): void {
  const fadeIn = Math.max(0, clip.fadeIn)
  const fadeOut = Math.max(0, clip.fadeOut)
  const clipEndRelative = clipRelativeStart + playDuration

  if (fadeIn > 0 && clipRelativeStart < fadeIn) {
    gainParam.setValueAtTime((clipRelativeStart / fadeIn) * peakGain, when)
    gainParam.linearRampToValueAtTime(peakGain, when + (fadeIn - clipRelativeStart))
  } else {
    gainParam.setValueAtTime(peakGain, when)
  }

  const fadeOutStart = clip.duration - fadeOut
  if (fadeOut > 0 && clipEndRelative > fadeOutStart) {
    const into = Math.max(0, clipRelativeStart - fadeOutStart)
    const startTime = when + Math.max(0, fadeOutStart - clipRelativeStart)
    gainParam.setValueAtTime(peakGain * (1 - into / fadeOut), startTime)
    gainParam.linearRampToValueAtTime(0, when + playDuration)
  }
}

/** How late a note at this absolute beat plays: only every second sixteenth swings. */
export function swingDelayBeats(beat: number, swing: number): number {
  const six = beat * 4
  const index = Math.round(six)
  return index % 2 !== 0 && Math.abs(six - index) < 0.15 ? (swing / 50 - 1) * 0.25 : 0
}

interface NoteWindow {
  /** Seconds from the clip's left edge. */
  from: number
  to: number
  /** Audio-clock time that `from` corresponds to. */
  when: number
  /** The clip's length in seconds (Infinity for a looping Session clip). */
  length: number
  /** Absolute beat of the clip's left edge, for swing. */
  originBeat: number
  /** Also start notes already under way at `from`. */
  chase: boolean
  /** Notes are cut here at the latest, in seconds from the clip's left edge. */
  limit: number
}

export function scheduleNotes(channel: Channel, midi: MidiContent, gainDb: number, p: Pick<Snapshot, 'bpm' | 'swing'>, w: NoteWindow): ActiveVoice[] {
  const instrument = channel.instrument
  if (!instrument) return []
  const bps = p.bpm / 60
  const level = Math.pow(10, gainDb / 40)
  const out: ActiveVoice[] = []
  // Positions reached by different sums can differ in the last digit; without the slack, a note
  // exactly on the start position would be skipped.
  const from = w.from * bps - (w.chase ? 1e-4 : 0)
  const notes = occurrences(midi, w.length * bps, from, w.to * bps, w.chase)
  notes.sort((a, b) => a.at - b.at) // mono instruments need notes in order
  for (const { note, at, length, round } of notes) {
    if (note.chance !== undefined && note.chance < 1 && dice(`${note.id}|${round}`) >= note.chance) continue
    const { velocity: loose = 0, timing = 0 } = midi.vary ?? {}
    // Late only: a note can't start before the window it was found in.
    const drift = timing ? dice(`t${note.id}|${round}`) * (timing / 1000) * bps : 0
    const delay = swingDelayBeats(w.originBeat + at, p.swing) + drift
    const velocity = Math.max(0.03, Math.min(1, note.velocity * level * (loose ? 1 + (dice(`v${note.id}|${round}`) * 2 - 1) * loose : 1)))
    const start = Math.max(w.when, w.when + (at + delay) / bps - w.from)
    const end = Math.min(at + length + delay, w.limit * bps)
    const stop = Math.max(start + 0.005, w.when + end / bps - w.from)
    const voice = instrument.noteOn(note.pitch, velocity, start, !note.bend?.length && !note.locks ? undefined : {
      locks: note.locks, bend: note.bend?.map((b) => [b.at / bps, b.semitones]),
    })
    voice.release(stop)
    out.push({ trackId: '', voice, end: stop })
  }
  return out
}

/** Apply every automation lane at one timeline position. */
export function applyAutomation(graph: MixGraph, p: Snapshot, position: number, when: number): void {
  for (const lane of p.automation) {
    const v = automationValueAt(lane, position)
    if (v !== null) graph.setTarget(lane.trackId, lane.target, v, when)
  }
}

export interface RangeOptions {
  /** First range after a start, seek or loop jump: pick up clips already under way. */
  fresh: boolean
  /** Tracks to leave alone (a Session clip has taken over). */
  skip?: (trackId: string) => boolean
  /** Timeline position nothing may ring past (loop end). */
  limit?: number
}

export function scheduleArrangement(
  ctx: BaseAudioContext,
  graph: MixGraph,
  p: Snapshot,
  from: number,
  to: number,
  when: number,
  opts: RangeOptions,
): { audio: ActiveAudio[]; voices: ActiveVoice[] } {
  const audio: ActiveAudio[] = []
  const voices: ActiveVoice[] = []
  // A frozen track plays from its recording, unless something still ducks from it.
  const frozen = new Set(p.tracks.flatMap((t) => (t.freezes && p.tracks.some((o) => o.id === t.freezes && o.muted && !o.soloed) ? [t.freezes] : [])))
  if (frozen.size) for (const t of p.tracks) for (const d of t.devices) if (d.sidechainTrackId) frozen.delete(d.sidechainTrackId)
  for (const clip of p.clips) {
    if (frozen.has(clip.trackId)) continue
    if (clip.muted || clip.timelineStart >= to || clipEnd(clip) <= from + 1e-6) continue
    const channel = graph.channels.get(clip.trackId)
    if (!channel || opts.skip?.(clip.trackId)) continue
    if (clip.midi) {
      const found = scheduleNotes(channel, clip.midi, clip.gainDb, p, {
        from: from - clip.timelineStart,
        to: to - clip.timelineStart,
        when,
        length: clip.duration,
        originBeat: (clip.timelineStart * p.bpm) / 60,
        chase: opts.fresh,
        limit: (opts.limit ?? Infinity) - clip.timelineStart,
      })
      for (const v of found) voices.push({ ...v, trackId: clip.trackId })
    } else if (clip.timelineStart >= from || opts.fresh) {
      const into = Math.max(0, from - clip.timelineStart)
      const started = startAudio(ctx, channel, clip, into, when + Math.max(0, clip.timelineStart - from))
      if (started) audio.push(started)
    }
  }
  return { audio, voices }
}
