/** Changes to a recording that give a new one. */
export function newBuffer(channels: Float32Array[], sampleRate: number): AudioBuffer {
  const out = new AudioBuffer({ numberOfChannels: channels.length, length: Math.max(1, channels[0].length), sampleRate })
  channels.forEach((c, ch) => out.copyToChannel(c as Float32Array<ArrayBuffer>, ch))
  return out
}
export const channelsOf = (b: AudioBuffer): Float32Array[] => Array.from({ length: b.numberOfChannels }, (_, ch) => b.getChannelData(ch))

/** `edge` seconds of fade at both ends, so a cut never clicks. */
export function crop(b: AudioBuffer, from: number, to: number, edge = 0.002): AudioBuffer {
  const start = Math.max(0, Math.round(from * b.sampleRate))
  const end = Math.min(b.length, Math.round(to * b.sampleRate))
  const n = Math.max(1, end - start)
  const fade = Math.min(n / 2, edge * b.sampleRate)
  return newBuffer(channelsOf(b).map((c) => Float32Array.from({ length: n }, (_, i) => (c[start + i] ?? 0) * (fade ? Math.min(1, start ? i / fade : 1, (n - i) / fade) : 1))), b.sampleRate)
}
export const reverse = (b: AudioBuffer): AudioBuffer => newBuffer(channelsOf(b).map((c) => c.slice().reverse()), b.sampleRate)

/** Without the silence at either end. */
export function trimmed(b: AudioBuffer, floor = 0.001): AudioBuffer {
  const channels = channelsOf(b)
  const loud = (i: number) => channels.some((c) => Math.abs(c[i]) > floor)
  let a = 0
  let z = b.length - 1
  while (a < z && !loud(a)) a++
  while (z > a && !loud(z)) z--
  return crop(b, Math.max(0, a / b.sampleRate - 0.001), z / b.sampleRate + 0.005)
}
