import { audioBufferToMp3Blob, audioBufferToWavBlob } from '../services/exportEncoders'

/** Sound and pictures for the assistant. The MCP server turns them into content it can hear and see. */
export interface Media {
  kind: 'audio' | 'image'
  name: string
  mime: string
  /** Base64. */
  data: string
}
/** What fits through the website's functions in one answer, before base64. */
const MAX_BYTES = 3_000_000

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}

export async function audioMedia(sounds: { name: string; buffer: AudioBuffer }[], format: 'mp3' | 'wav'): Promise<Media[]> {
  const blobs = await Promise.all(sounds.map(({ buffer }) => (format === 'wav' ? audioBufferToWavBlob(buffer) : audioBufferToMp3Blob(buffer))))
  const size = blobs.reduce((sum, b) => sum + b.size, 0)
  if (size > MAX_BYTES) throw new Error(`That comes to ${(size / 1e6).toFixed(1)} MB and 3 MB fit in one answer. Ask for fewer bars or tracks${format === 'wav' ? ', or for mp3' : ''}.`)
  return Promise.all(blobs.map(async (blob, i) => ({ kind: 'audio' as const, name: `${sounds[i].name.replace(/[^\p{L}\p{N} _-]/gu, '') || 'audio'}.${format}`, mime: format === 'wav' ? 'audio/wav' : 'audio/mpeg', data: await toBase64(blob) })))
}

/** A spectrogram over a waveform, with bars and frequencies marked: how a sound looks to someone who can't hear it. */
export async function picture(name: string, buffer: AudioBuffer, startBar: number, barSeconds: number, unit = 'bar'): Promise<Media> {
  const { frames } = await import('../lib/fft')
  const W = 900
  const TOP = 24
  const SPEC = 300
  const WAVE = 90
  const LEFT = 44
  const canvas = document.createElement('canvas')
  canvas.width = LEFT + W
  canvas.height = TOP + SPEC + WAVE
  const g = canvas.getContext('2d')!
  g.fillStyle = '#0b0b0b'
  g.fillRect(0, 0, canvas.width, canvas.height)
  const left = buffer.getChannelData(0)
  const right = buffer.getChannelData(buffer.numberOfChannels - 1)
  const mono = left.map((v, i) => (v + right[i]) / 2)
  const SIZE = 4096
  const columns = [...frames(mono, SIZE, Math.max(1, Math.floor((mono.length - SIZE) / W)))].slice(0, W)
  const image = g.createImageData(W, SPEC)
  const [lo, hi] = [30, 18000]
  const rows = Array.from({ length: SPEC }, (_, y) => {
    const f = (v: number) => (lo * Math.pow(hi / lo, 1 - v / SPEC) * SIZE) / buffer.sampleRate
    return [Math.floor(f(y + 1)), Math.max(Math.floor(f(y + 1)) + 1, Math.ceil(f(y)))]
  })
  for (let x = 0; x < W; x++) {
    const spectrum = columns[Math.min(columns.length - 1, Math.floor((x * columns.length) / W))]
    for (let y = 0; y < SPEC; y++) {
      let peak = 0
      for (let k = rows[y][0]; k < rows[y][1]; k++) peak = Math.max(peak, spectrum[k] ?? 0)
      const v = Math.max(0, Math.min(1, (10 * Math.log10(peak + 1e-12) + 84) / 78))
      const at = (y * W + x) * 4
      image.data[at] = image.data[at + 1] = image.data[at + 2] = 11 + 244 * v * v
      image.data[at + 3] = 255
    }
  }
  g.putImageData(image, LEFT, TOP)
  g.fillStyle = '#d0d0d0'
  const mid = TOP + SPEC + WAVE / 2
  for (let x = 0; x < W; x++) {
    let [min, max] = [0, 0]
    for (let i = Math.floor((x * mono.length) / W); i < ((x + 1) * mono.length) / W; i++) {
      min = Math.min(min, mono[i])
      max = Math.max(max, mono[i])
    }
    g.fillRect(LEFT + x, mid - max * (WAVE / 2 - 3), 1, Math.max(1, (max - min) * (WAVE / 2 - 3)))
  }
  g.font = '11px sans-serif'
  for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) {
    const y = TOP + SPEC * (1 - Math.log(f / lo) / Math.log(hi / lo))
    g.fillStyle = '#ffffff30'
    g.fillRect(LEFT, y, W, 1)
    g.fillStyle = '#aaa'
    g.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, 8, y + 4)
  }
  const seconds = buffer.length / buffer.sampleRate
  const bars = seconds / barSeconds
  const every = Math.max(1, Math.ceil(bars / 16))
  for (let b = 0; b < bars; b += every) {
    const x = LEFT + (b / bars) * W
    g.fillStyle = '#ffffff50'
    g.fillRect(x, TOP, 1, SPEC + WAVE)
    g.fillStyle = '#ddd'
    g.fillText(unit === 'bar' ? `bar ${Math.round((startBar + b) * 100) / 100}` : `${b} s`, x + 3, 15)
  }
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((x) => (x ? resolve(x) : reject(new Error('No picture'))), 'image/jpeg', 0.8))
  return { kind: 'image', name: `${name}.jpg`, mime: 'image/jpeg', data: await toBase64(blob) }
}
