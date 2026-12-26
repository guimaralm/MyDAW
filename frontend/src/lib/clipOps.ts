import type { AutomationLane, Clip, MidiContent, Note } from '../types/project'

export const MIN_CLIP_DURATION = 0.02

export const uid = (): string => crypto.randomUUID()
export const mod = (a: number, n: number): number => ((a % n) + n) % n
export const clipEnd = (c: Clip): number => c.timelineStart + c.duration

/** The part of a clip between two absolute times, as a clip of its own. Fades survive only at surviving edges. */
export function sliceClip<T extends Clip>(clip: T, from: number, to: number, bpm: number, id: string): T {
  const start = Math.max(from, clip.timelineStart)
  const end = Math.min(to, clipEnd(clip))
  const cut = start - clip.timelineStart
  return {
    ...clip,
    id,
    timelineStart: start,
    duration: end - start,
    bufferOffset: clip.midi ? 0 : clip.bufferOffset + cut,
    midi: clip.midi && shiftContent(clip.midi, (cut * bpm) / 60),
    fadeIn: cut === 0 ? clip.fadeIn : 0,
    fadeOut: end === clipEnd(clip) ? clip.fadeOut : 0,
  }
}

function shiftContent(midi: MidiContent, beats: number): MidiContent {
  return { ...midi, offsetBeats: mod(midi.offsetBeats + beats, midi.lengthBeats) }
}

/** Split every clip on the given tracks (all tracks when null) that crosses `t`. */
export function splitAt(clips: Clip[], trackIds: string[] | null, t: number, bpm: number): Clip[] {
  return clips.flatMap((c) => {
    if (trackIds && !trackIds.includes(c.trackId)) return [c]
    if (t - c.timelineStart < MIN_CLIP_DURATION || clipEnd(c) - t < MIN_CLIP_DURATION) return [c]
    return [sliceClip(c, -Infinity, t, bpm, c.id), sliceClip(c, t, Infinity, bpm, uid())]
  })
}

/** Cut the range [a,b] out of the given tracks, returning what was inside and what is left. */
export function carve(
  clips: Clip[],
  trackIds: string[],
  a: number,
  b: number,
  bpm: number,
): { inside: Clip[]; outside: Clip[] } {
  const inside: Clip[] = []
  const outside: Clip[] = []
  for (const c of clips) {
    if (!trackIds.includes(c.trackId) || clipEnd(c) <= a || c.timelineStart >= b) {
      outside.push(c)
      continue
    }
    const hasLeft = a - c.timelineStart >= MIN_CLIP_DURATION
    const hasRight = clipEnd(c) - b >= MIN_CLIP_DURATION
    if (hasLeft) outside.push(sliceClip(c, -Infinity, a, bpm, c.id))
    inside.push(sliceClip(c, hasLeft ? a : -Infinity, hasRight ? b : Infinity, bpm, uid()))
    if (hasRight) outside.push(sliceClip(c, b, Infinity, bpm, uid()))
  }
  return { inside, outside }
}

export function overlapsAny(clips: Clip[], trackId: string, start: number, end: number, exceptId?: string): boolean {
  const eps = 1e-4
  return clips.some(
    (c) => c.id !== exceptId && c.trackId === trackId && c.timelineStart < end - eps && start < clipEnd(c) - eps,
  )
}

/** Whether a clip's length is musical (scales with the tempo) rather than fixed in seconds. */
export const followsTempo = (c: Clip): boolean => !!c.midi || !!c.warpBpm

/**
 * Re-time a clip for a new tempo. MIDI and warped audio keep their place in bars; plain audio
 * keeps its place in seconds, so setting the tempo to match a song never moves the song.
 */
export function retimeClip<T extends Clip>(c: T, oldBpm: number, newBpm: number): T {
  if (!followsTempo(c)) return c
  const k = oldBpm / newBpm
  return {
    ...c,
    timelineStart: c.timelineStart * k,
    duration: c.duration * k,
    bufferOffset: c.bufferOffset * k,
    fadeIn: c.fadeIn * k,
    fadeOut: c.fadeOut * k,
    stretch: c.warpBpm ? c.warpBpm / newBpm : c.stretch,
  }
}

/** Turn warping on (source tempo known) or off (null), keeping the same audio inside the clip. */
export function warpClip<T extends Clip>(c: T, sourceBpm: number | null, projectBpm: number): T {
  const stretch = sourceBpm ? sourceBpm / projectBpm : 1
  const k = stretch / (c.stretch ?? 1)
  return {
    ...c,
    warpBpm: sourceBpm ?? undefined,
    stretch,
    duration: c.duration * k,
    bufferOffset: c.bufferOffset * k,
    fadeIn: c.fadeIn * k,
    fadeOut: c.fadeOut * k,
  }
}

export interface Occurrence {
  note: Note
  /** Beats from the clip's left edge. */
  at: number
  length: number
  /** Which time round the content this is. */
  round: number
}

/**
 * Notes of a (looping) MIDI clip starting within [from, to) beats of its left edge. With `chase`,
 * notes already sounding at `from` are included too, shortened, so pads don't vanish after a seek.
 */
export function occurrences(
  midi: MidiContent,
  clipBeats: number,
  from: number,
  to: number,
  chase = false,
): Occurrence[] {
  const out: Occurrence[] = []
  const { lengthBeats: len, offsetBeats: offset } = midi
  if (len <= 0) return out
  for (const note of midi.notes) {
    if (note.start >= len || note.start < 0) continue
    const first = note.start - offset
    const noteLen = Math.min(note.length, len - note.start)
    const searchFrom = chase ? from - noteLen : from
    for (let k = Math.ceil((searchFrom - first) / len - 1e-6); ; k++) {
      const at = first + k * len
      if (at >= to || at >= clipBeats - 1e-6) break
      const end = Math.min(at + noteLen, clipBeats)
      if (at < from || at < 0) {
        const begin = Math.max(from, 0)
        if (chase && end - begin > 0.02) out.push({ note, at: begin, length: end - begin, round: k })
        continue
      }
      out.push({ note, at, length: end - at, round: k })
    }
  }
  return out
}

/** Where a bent line is, 0..1, at `x` of the way. */
export const bendLine = (x: number, curve = 0): number =>
  Math.abs(curve) < 0.01 ? x : (Math.exp(curve * 5 * x) - 1) / (Math.exp(curve * 5) - 1)

/** Interpolates an automation lane; holds the first/last value outside its points. */
export function automationValueAt(lane: AutomationLane, t: number): number | null {
  const p = lane.points
  if (p.length === 0) return null
  if (t <= p[0].t) return p[0].v
  for (let i = 1; i < p.length; i++) {
    if (t < p[i].t) {
      const span = p[i].t - p[i - 1].t
      return span <= 0 ? p[i].v : p[i - 1].v + (p[i].v - p[i - 1].v) * bendLine((t - p[i - 1].t) / span, p[i - 1].curve)
    }
  }
  return p[p.length - 1].v
}

/** A number from 0 to 1 that is always the same for the same text, so an export repeats what was heard. */
export function dice(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  h = Math.imul(h ^ (h >>> 15), 2246822507)
  h = Math.imul(h ^ (h >>> 13), 3266489909)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** Move note starts (and optionally ends) to the nearest grid line. `strength` 1 = fully on the grid. */
export function quantizeNotes(notes: Note[], ids: Set<string>, grid: number, strength = 1): Note[] {
  return notes.map((n) => {
    if (ids.size && !ids.has(n.id)) return n
    const target = Math.round(n.start / grid) * grid
    return { ...n, start: Math.max(0, n.start + (target - n.start) * strength) }
  })
}
