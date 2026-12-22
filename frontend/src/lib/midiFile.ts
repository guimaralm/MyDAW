/** Standard MIDI File reading and writing. */

export interface MidiFileNote {
  pitch: number
  /** Beats. */
  start: number
  length: number
  /** 0..1 */
  velocity: number
  channel: number
}

export interface MidiFileTrack {
  name: string
  notes: MidiFileNote[]
  /** General MIDI program of the first program change, if any. */
  program: number | null
  isDrums: boolean
}

export interface ParsedMidi {
  bpm: number | null
  beatsPerBar: number | null
  /** End of the longest track, in beats. Often longer than the last note. */
  lengthBeats: number
  tracks: MidiFileTrack[]
}

export function parseMidi(data: ArrayBuffer): ParsedMidi {
  const view = new DataView(data)
  const bytes = new Uint8Array(data)
  const tag = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4))
  if (data.byteLength < 14 || tag(0) !== 'MThd') throw new Error('This is not a MIDI file')
  const division = view.getUint16(12)
  // SMPTE time: ticks are fractions of a second, so read them against the default 120 BPM.
  const ppq = division & 0x8000 ? ((256 - (division >> 8)) * (division & 0xff)) / 2 : division

  const result: ParsedMidi = { bpm: null, beatsPerBar: null, lengthBeats: 0, tracks: [] }
  let offset = 8 + view.getUint32(4)

  while (offset + 8 <= data.byteLength) {
    const id = tag(offset)
    const end = Math.min(data.byteLength, offset + 8 + view.getUint32(offset + 4))
    let at = offset + 8
    offset = end
    if (id !== 'MTrk') continue

    let name = ''
    let tick = 0
    let status = 0
    const programs = new Map<number, number>()
    const open = new Map<number, { tick: number; velocity: number }[]>()
    const byChannel = new Map<number, MidiFileNote[]>()
    const varLen = () => {
      let v = 0
      let b: number
      do {
        b = bytes[at++]
        v = (v << 7) | (b & 0x7f)
      } while (b & 0x80 && at < end)
      return v
    }
    const close = (channel: number, pitch: number) => {
      const started = open.get(channel * 128 + pitch)?.shift()
      if (!started) return
      const list = byChannel.get(channel) ?? []
      byChannel.set(channel, list)
      list.push({
        pitch,
        channel,
        start: started.tick / ppq,
        length: Math.max(1 / 64, (tick - started.tick) / ppq),
        velocity: started.velocity / 127,
      })
    }

    while (at < end) {
      tick += varLen()
      if (bytes[at] & 0x80) status = bytes[at++]
      // Otherwise it's running status: the previous event type carries over.
      const type = status & 0xf0
      const channel = status & 0x0f
      if (status === 0xff) {
        const meta = bytes[at++]
        const len = varLen()
        if (meta === 0x03 && !name) name = new TextDecoder().decode(bytes.subarray(at, at + len)).trim()
        else if (meta === 0x51 && len === 3 && result.bpm === null) {
          const us = (bytes[at] << 16) | (bytes[at + 1] << 8) | bytes[at + 2]
          if (us > 0) result.bpm = Math.round((6e7 / us) * 100) / 100
        } else if (meta === 0x58 && result.beatsPerBar === null) {
          result.beatsPerBar = (bytes[at] * 4) / Math.pow(2, bytes[at + 1])
        }
        at += len
        if (meta === 0x2f) break
      } else if (status === 0xf0 || status === 0xf7) {
        const len = varLen()
        at += len
      } else if (type === 0x90 || type === 0x80) {
        const pitch = bytes[at++]
        const velocity = bytes[at++]
        if (type === 0x90 && velocity > 0) {
          const key = channel * 128 + pitch
          open.set(key, [...(open.get(key) ?? []), { tick, velocity }])
        } else close(channel, pitch)
      } else if (type === 0xc0) {
        if (!programs.has(channel)) programs.set(channel, bytes[at])
        at++
      } else if (type === 0xd0) at++
      else if (type >= 0x80) at += 2
      else break // corrupt data: keep what was read so far
    }
    // Notes never switched off last until the end of the track.
    for (const key of [...open.keys()]) while (open.get(key)!.length) close(key >> 7, key & 0x7f)
    result.lengthBeats = Math.max(result.lengthBeats, tick / ppq)

    // Type 0 files hold every channel in one track; split them so each part gets its own.
    for (const [channel, notes] of [...byChannel].sort((a, b) => a[0] - b[0])) {
      notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch)
      const label = byChannel.size > 1 ? `${name || 'Channel'} ${channel + 1}` : name
      result.tracks.push({
        name: label || `MIDI ${result.tracks.length + 1}`,
        notes,
        program: programs.get(channel) ?? null,
        isDrums: channel === 9,
      })
    }
  }
  if (result.tracks.length === 0) throw new Error('This MIDI file has no notes')
  return result
}

const PPQ = 480
const be = (n: number, size: number) => Array.from({ length: size }, (_, i) => (n >>> (8 * (size - 1 - i))) & 255)
const ascii = (s: string) => [...new TextEncoder().encode(s)]
function vlq(n: number): number[] {
  const out = [n & 127]
  while ((n >>= 7)) out.unshift((n & 127) | 128)
  return out
}

/** Type 1 file: a tempo track plus one track per part. */
export function writeMidi(
  tracks: { name: string; notes: Omit<MidiFileNote, 'channel'>[]; isDrums?: boolean }[],
  bpm: number,
  beatsPerBar: number,
  lengthBeats: number,
): Uint8Array<ArrayBuffer> {
  const chunk = (events: { tick: number; order: number; data: number[] }[]) => {
    events.sort((a, b) => a.tick - b.tick || a.order - b.order)
    const body: number[] = []
    let last = 0
    for (const e of events) {
      // Not a spread push: a long part has more bytes than a call can take arguments.
      for (const b of vlq(e.tick - last)) body.push(b)
      for (const b of e.data) body.push(b)
      last = e.tick
    }
    body.push(...vlq(Math.max(0, Math.round(lengthBeats * PPQ) - last)), 0xff, 0x2f, 0)
    return [...ascii('MTrk'), ...be(body.length, 4)].concat(body)
  }
  const nameEvent = (name: string) => {
    const text = ascii(name)
    return { tick: 0, order: -1, data: [0xff, 3, ...vlq(text.length), ...text] }
  }
  const head = chunk([
    { tick: 0, order: 0, data: [0xff, 0x51, 3, ...be(Math.round(6e7 / bpm), 3)] },
    { tick: 0, order: 0, data: [0xff, 0x58, 4, beatsPerBar, 2, 24, 8] },
  ])
  const parts = tracks.map((t, i) => {
    // Channel 10 is reserved for drums, so skip it for everything else.
    const melodic = i % 15
    const channel = t.isDrums ? 9 : melodic >= 9 ? melodic + 1 : melodic
    return chunk([
      nameEvent(t.name),
      ...t.notes.flatMap((n) => {
        const on = Math.round(n.start * PPQ)
        const off = Math.max(on + 1, Math.round((n.start + n.length) * PPQ))
        const velocity = Math.max(1, Math.min(127, Math.round(n.velocity * 127)))
        return [
          { tick: on, order: 1, data: [0x90 | channel, n.pitch, velocity] },
          { tick: off, order: 0, data: [0x80 | channel, n.pitch, 0] },
        ]
      }),
    ])
  })
  return new Uint8Array(
    [...ascii('MThd'), ...be(6, 4), ...be(1, 2), ...be(parts.length + 1, 2), ...be(PPQ, 2)].concat(head, ...parts),
  )
}

/** Files inside a .zip, by path. */
export async function readZip(data: ArrayBuffer): Promise<{ name: string; data: ArrayBuffer }[]> {
  const view = new DataView(data)
  let end = data.byteLength - 22
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) throw new Error('This .zip file is damaged')
  const files: { name: string; data: ArrayBuffer }[] = []
  let at = view.getUint32(end + 16, true)
  for (let i = view.getUint16(end + 10, true); i > 0 && view.getUint32(at, true) === 0x02014b50; i--) {
    const method = view.getUint16(at + 10, true)
    const size = view.getUint32(at + 20, true)
    const nameLen = view.getUint16(at + 28, true)
    const name = new TextDecoder().decode(new Uint8Array(data, at + 46, nameLen))
    const local = view.getUint32(at + 42, true)
    const body = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
    at += 46 + nameLen + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
    if (name.endsWith('/')) continue
    const raw = data.slice(body, body + size)
    if (method === 0) files.push({ name, data: raw })
    else if (method === 8) {
      const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
      files.push({ name, data: await new Response(stream).arrayBuffer() })
    }
  }
  return files
}
