/** Sound design effects that native nodes can't do. */
const TWO_PI = Math.PI * 2
const k = (name, defaultValue, minValue, maxValue) => ({ name, defaultValue, minValue, maxValue, automationRate: 'k-rate' })
const dbGain = (v) => Math.pow(10, v / 20)
function noiseOf(seed) {
  let s = seed
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return (s | 0) / 2147483648
  }
}
/** Values that move without steps, one per channel strip. */
const near = (from, to) => from + (to - from) * 0.004

/** Butterworth pair: two in a row make a crossover whose parts add up flat. */
class Two {
  constructor() {
    this.x1 = this.x2 = this.y1 = this.y2 = 0
  }
  set(high, hz) {
    const w = (TWO_PI * Math.min(hz, sampleRate * 0.45)) / sampleRate
    const c = Math.cos(w)
    const alpha = Math.sin(w) / Math.SQRT2
    const a0 = 1 + alpha
    this.b0 = (high ? 1 + c : 1 - c) / 2 / a0
    this.b1 = (high ? -(1 + c) : 1 - c) / a0
    this.a1 = (-2 * c) / a0
    this.a2 = (1 - alpha) / a0
  }
  run(x) {
    const y = this.b0 * (x + this.x2) + this.b1 * this.x1 - this.a1 * this.y1 - this.a2 * this.y2
    this.x2 = this.x1
    this.x1 = x
    this.y2 = this.y1
    this.y1 = y
    return y
  }
}
/** Splits one channel in three. */
class Split {
  constructor() {
    this.f = Array.from({ length: 12 }, () => new Two())
    this.out = new Float64Array(3)
    this.lo = this.hi = 0
  }
  set(lo, hi) {
    if (lo === this.lo && hi === this.hi) return
    this.lo = lo
    this.hi = hi
    const f = this.f
    f[0].set(false, lo); f[1].set(false, lo)
    f[2].set(true, lo); f[3].set(true, lo)
    f[4].set(false, hi); f[5].set(false, hi)
    f[6].set(true, hi); f[7].set(true, hi)
    // The low band goes through the upper crossover too, so all three stay in phase.
    f[8].set(false, hi); f[9].set(false, hi)
    f[10].set(true, hi); f[11].set(true, hi)
  }
  run(x) {
    const f = this.f
    const low = f[1].run(f[0].run(x))
    const rest = f[3].run(f[2].run(x))
    this.out[0] = f[9].run(f[8].run(low)) + f[11].run(f[10].run(low))
    this.out[1] = f[5].run(f[4].run(rest))
    this.out[2] = f[7].run(f[6].run(rest))
    return this.out
  }
}

/** Four times the sample rate and back, so distortion's new harmonics don't fold into wrong notes. */
const OVER = 4
const TAPS = 48
const FIR = Float64Array.from({ length: TAPS }, (_, i) => {
  const t = i - (TAPS - 1) / 2
  const w = 0.42 + 0.5 * Math.cos((TWO_PI * t) / TAPS) + 0.08 * Math.cos((2 * TWO_PI * t) / TAPS)
  const x = (Math.PI * t * 0.92) / OVER
  return ((Math.sin(x) / x) * w * 0.92) / OVER
})
class Oversampler {
  constructor() {
    this.up = new Float64Array(TAPS / OVER)
    this.down = new Float64Array(64)
    this.at = 0
    this.to = 0
  }
  run(x, shape, drive) {
    const n = TAPS / OVER
    this.up[this.at] = x
    for (let p = 0; p < OVER; p++) {
      let y = 0
      for (let i = 0; i < n; i++) y += FIR[i * OVER + p] * this.up[(this.at - i + n) % n]
      this.down[this.to++ & 63] = shape(y * OVER * drive)
    }
    this.at = (this.at + 1) % n
    let y = 0
    for (let i = 0; i < TAPS; i++) y += FIR[i] * this.down[(this.to - 1 - i) & 63]
    return y
  }
}
/** The clean signal, as late as the oversampled one. */
class Late {
  constructor(n) {
    this.x = new Float64Array(64)
    this.n = n
    this.at = 0
  }
  run(v) {
    this.x[this.at & 63] = v
    return this.x[(this.at++ - this.n) & 63]
  }
}
const LATENCY = Math.round((TAPS - 1) / OVER)

const SHAPES = [
  Math.tanh,
  (x) => (x > 0 ? 1 - Math.exp(-x) : Math.max(-1.2, x * 0.8 + 0.1 * x * x)), // tube: rounder on one side
  (x) => Math.max(-1, Math.min(1, x)),
  (x) => Math.sin((Math.max(-9, Math.min(9, x)) * Math.PI) / 2),
  (x) => (x > 0 ? 1 : -1) * (1 - Math.exp(-Math.abs(x) * 2.2)) * (0.86 + 0.14 * Math.cos(x * 5)), // fuzz
  (x) => { const y = Math.max(-1, Math.min(1, x)); return Math.round(y * 6) / 6 * 0.6 + y * 0.4 }, // broken
]
class MultiDistortion extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [k('type', 0, 0, 5), k('lo', 160, 20, 2000), k('hi', 2500, 200, 16000), k('dLow', 0, 0, 48), k('dMid', 12, 0, 48), k('dHigh', 6, 0, 48), k('gLow', 0, -48, 12), k('gMid', 0, -48, 12), k('gHigh', 0, -48, 12)]
  }
  constructor() {
    super()
    this.ch = [0, 1].map(() => ({ split: new Split(), over: [0, 1, 2].map(() => new Oversampler()), late: [0, 1, 2].map(() => new Late(LATENCY)), dc: 0, dcx: 0 }))
    this.d = null
  }
  process([input], [output], p) {
    const shape = SHAPES[Math.round(p.type[0])]
    const want = [p.dLow[0], p.dMid[0], p.dHigh[0]].map(dbGain).concat([p.gLow[0], p.gMid[0], p.gHigh[0]].map(dbGain))
    this.d ??= want
    for (let i = 0; i < output[0].length; i++) {
      for (let b = 0; b < 6; b++) this.d[b] = near(this.d[b], want[b])
      for (let c = 0; c < output.length; c++) {
        const s = this.ch[c]
        if (i === 0) s.split.set(p.lo[0], Math.max(p.hi[0], p.lo[0] * 1.2))
        const bands = s.split.run(input[c]?.[i] ?? 0)
        let y = 0
        for (let b = 0; b < 3; b++) {
          const drive = this.d[b]
          // Louder in, about as loud out: drive changes the sound more than the level.
          const v = drive > 1.01 ? s.over[b].run(bands[b], shape, drive) / Math.pow(drive, 0.55) : s.late[b].run(bands[b])
          y += v * this.d[b + 3]
        }
        s.dc = 0.9995 * s.dc + y - s.dcx
        s.dcx = y
        output[c][i] = s.dc
      }
    }
    return true
  }
}
registerProcessor('multi-distortion', MultiDistortion)

/** Three compressors that work both ways: down on what is loud, up on what is quiet. */
class MultiCompressor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [k('lo', 120, 20, 2000), k('hi', 2500, 200, 16000), k('tLow', -24, -60, 0), k('tMid', -24, -60, 0), k('tHigh', -28, -60, 0), k('ratio', 4, 1, 20), k('up', 0, 0, 1), k('attack', 0.01, 0.0005, 0.2), k('release', 0.12, 0.01, 1), k('gLow', 0, -24, 24), k('gMid', 0, -24, 24), k('gHigh', 0, -24, 24)]
  }
  constructor() {
    super()
    this.split = [new Split(), new Split()]
    this.env = [-90, -90, -90]
    this.gain = [1, 1, 1]
    this.worst = 0
    this.count = 0
  }
  process([input], [output], p) {
    const down = 1 / p.ratio[0] - 1
    const up = p.up[0]
    const a = Math.exp(-1 / (p.attack[0] * sampleRate))
    const r = Math.exp(-1 / (p.release[0] * sampleRate))
    const thresholds = [p.tLow[0], p.tMid[0], p.tHigh[0]]
    const makeup = [p.gLow[0], p.gMid[0], p.gHigh[0]].map(dbGain)
    for (const s of this.split) s.set(p.lo[0], Math.max(p.hi[0], p.lo[0] * 1.2))
    for (let i = 0; i < output[0].length; i++) {
      const l = this.split[0].run(input[0]?.[i] ?? 0)
      const x = this.split[1].run(input[1]?.[i] ?? input[0]?.[i] ?? 0)
      let yl = 0
      let yr = 0
      for (let b = 0; b < 3; b++) {
        const level = 10 * Math.log10(Math.max(l[b] * l[b], x[b] * x[b]) + 1e-9)
        const c = level > this.env[b] ? a : r
        this.env[b] = level + (this.env[b] - level) * c
        const over = this.env[b] - thresholds[b]
        let g = over > 0 ? over * down : 0
        // Quiet passages come up, but silence and hiss stay down.
        if (over < 0 && up > 0 && this.env[b] > -72) g = Math.min(18, -over * 0.6) * up * Math.min(1, (this.env[b] + 72) / 18)
        if (g < this.worst) this.worst = g
        this.gain[b] += (dbGain(g) * makeup[b] - this.gain[b]) * 0.02
        yl += l[b] * this.gain[b]
        yr += x[b] * this.gain[b]
      }
      output[0][i] = yl
      if (output[1]) output[1][i] = yr
    }
    this.count += output[0].length
    if (this.count > sampleRate / 20) {
      this.port.postMessage({ reductionDb: this.worst })
      this.worst = this.count = 0
    }
    return true
  }
}
registerProcessor('multi-compressor', MultiCompressor)

/** Louder or softer beginnings and endings, whatever the level. */
class Transients extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [k('attack', 0, -24, 24), k('sustain', 0, -24, 24), k('speed', 0.03, 0.005, 0.2)]
  }
  constructor() {
    super()
    this.fast = this.slow = this.long = this.hold = 0
    this.g = 1
  }
  process([input], [output], p) {
    const c = (t) => 1 - Math.exp(-1 / (t * sampleRate))
    const quick = c(0.0008)
    const fall = c(p.speed[0])
    const slow = c(p.speed[0] * 0.7)
    const long = c(p.speed[0] * 10)
    for (let i = 0; i < output[0].length; i++) {
      let x = 0
      for (const ch of input) x = Math.max(x, Math.abs(ch[i]))
      this.fast += (x - this.fast) * (x > this.fast ? quick : fall)
      this.slow += (x - this.slow) * (x > this.slow ? slow : fall)
      this.long += (x - this.long) * (x > this.long ? quick : long)
      const start = Math.max(0, Math.min(1, (this.fast - this.slow) / (this.fast + 1e-5) * 1.6))
      const end = Math.max(0, Math.min(1, (this.long - this.fast) / (this.long + 1e-5) * 1.3))
      const g = dbGain(p.attack[0] * start + p.sustain[0] * end)
      this.g += (g - this.g) * 0.05
      for (let ch = 0; ch < output.length; ch++) output[ch][i] = (input[ch]?.[i] ?? 0) * this.g
    }
    return true
  }
}
registerProcessor('transients', Transients)

/** Moves every frequency by the same amount of Hz (or multiplies by a tone), which breaks harmony on purpose. */
const HILBERT = [[0.6923878, 0.9360654322959, 0.988229522686, 0.9987488452737], [0.4021921162426, 0.856171088242, 0.9722909545651, 0.9952884791278]].map((r) => r.map((v) => v * v))
class Shifter extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [k('hz', 100, -5000, 5000), k('mode', 0, 0, 2), k('feedback', 0, 0, 0.95), k('spread', 0, 0, 1)]
  }
  constructor() {
    super()
    this.phase = [0, 0]
    this.ch = [0, 1].map(() => ({ z: HILBERT.map(() => Array.from({ length: 4 }, () => [0, 0, 0, 0])), late: 0, back: 0 }))
    this.hz = null
  }
  process([input], [output], p) {
    const mode = Math.round(p.mode[0])
    this.hz ??= p.hz[0]
    for (let i = 0; i < output[0].length; i++) {
      this.hz = near(this.hz, p.hz[0])
      for (let c = 0; c < output.length; c++) {
        const s = this.ch[c]
        const hz = this.hz * (c === 1 ? 1 - 2 * p.spread[0] : 1)
        this.phase[c] = (this.phase[c] + hz / sampleRate + 1) % 1
        const x = (input[c]?.[i] ?? 0) + Math.tanh(s.back) * p.feedback[0]
        const carrier = TWO_PI * this.phase[c]
        let y
        if (mode === 1) y = x * Math.sin(carrier)
        else if (mode === 2) y = x * (Math.sin(carrier) > 0 ? 1 : -1) // like two diodes
        else {
          const out = [x, x]
          for (let b = 0; b < 2; b++) {
            let v = x
            for (let n = 0; n < 4; n++) {
              const z = s.z[b][n]
              const w = HILBERT[b][n] * (v + z[3]) - z[1]
              z[1] = z[0]
              z[0] = v
              z[3] = z[2]
              z[2] = w
              v = w
            }
            out[b] = v
          }
          y = s.late * Math.cos(carrier) - out[1] * Math.sin(carrier)
          s.late = out[0]
        }
        s.back = y
        output[c][i] = y
      }
    }
    return true
  }
}
registerProcessor('shifter', Shifter)

/** Five tuned strings or tubes that anything can set ringing. */
const CHORDS = [[0, 0.06, 12, 12.05, -12], [0, 7, 12, 19, 24], [0, 3, 7, 12, 15], [0, 4, 7, 12, 16], [0, 1, 6, 11, 13], [0, 5, 10, 15, 20], [0, 6.3, 11.9, 17.1, 22.6]]
class Resonators extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [k('note', 48, 12, 96), k('chord', 0, 0, 6), k('decay', 1.5, 0.05, 20), k('tone', 5000, 200, 18000), k('width', 0.6, 0, 1)]
  }
  constructor() {
    super()
    this.s = Array.from({ length: 5 }, () => ({ line: new Float64Array(8192), low: 0, length: 0, dc: 0 }))
    this.at = 0
  }
  process([input], [output], p) {
    const chord = CHORDS[Math.round(p.chord[0])]
    const a = 1 - Math.exp((-TWO_PI * p.tone[0]) / sampleRate)
    const pans = this.s.map((_, n) => (n === 0 ? 0 : (n % 2 ? 1 : -1) * p.width[0]))
    const loops = this.s.map((s, n) => {
      const hz = 440 * Math.pow(2, (p.note[0] + chord[n] - 69) / 12)
      const length = Math.min(8000, sampleRate / hz - (1 - a) / a)
      s.length = s.length ? s.length + (length - s.length) * 0.2 : length
      return Math.pow(10, -3 / (hz * p.decay[0]))
    })
    // The longer they ring, the more they pile up.
    const level = 0.5 / Math.sqrt(Math.max(0.3, p.decay[0]))
    for (let i = 0; i < output[0].length; i++) {
      const x = ((input[0]?.[i] ?? 0) + (input[1]?.[i] ?? input[0]?.[i] ?? 0)) * 0.5
      let l = 0
      let r = 0
      for (let n = 0; n < 5; n++) {
        const s = this.s[n]
        const at = this.at - s.length + 16384
        const j = Math.floor(at)
        const y = s.line[j & 8191] + (s.line[(j + 1) & 8191] - s.line[j & 8191]) * (at - j)
        s.low += a * (y - s.low)
        s.dc += 0.0005 * (s.low - s.dc)
        s.line[this.at & 8191] = Math.tanh(x * 0.35 + (s.low - s.dc) * loops[n])
        l += y * (1 - pans[n])
        r += y * (1 + pans[n])
      }
      this.at++
      output[0][i] = l * level
      if (output[1]) output[1][i] = r * level
    }
    return true
  }
}
registerProcessor('resonators', Resonators)

/** Catches the sound going by and scatters it in grains, or freezes it. */
class Grains extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [k('size', 0.12, 0.005, 0.8), k('density', 4, 0.5, 16), k('pitch', 0, -24, 24), k('spray', 0.2, 0, 2), k('delay', 0.05, 0, 2), k('reverse', 0, 0, 1), k('spread', 0.6, 0, 1), k('feedback', 0, 0, 0.95), k('freeze', 0, 0, 1), k('random', 0, 0, 1)]
  }
  constructor() {
    super()
    this.n = Math.ceil(sampleRate * 5)
    this.buf = [new Float32Array(this.n), new Float32Array(this.n)]
    this.w = 0
    this.next = 0
    this.grains = []
    this.rnd = noiseOf(4711)
    this.last = [0, 0]
  }
  process([input], [output], p) {
    const frozen = p.freeze[0] >= 0.5
    const size = p.size[0] * sampleRate
    const density = p.density[0]
    for (let i = 0; i < output[0].length; i++) {
      if (!frozen) {
        for (let c = 0; c < 2; c++) this.buf[c][this.w] = (input[c]?.[i] ?? input[0]?.[i] ?? 0) + Math.tanh(this.last[c]) * p.feedback[0]
        this.w = (this.w + 1) % this.n
      }
      if (--this.next <= 0 && this.grains.length < 64) {
        this.next = (size / density) * (1 + this.rnd() * 0.4)
        const jump = p.random[0] > 0 ? [-12, -5, 0, 7, 12][Math.floor(Math.abs(this.rnd()) * 5) % 5] * (Math.abs(this.rnd()) < p.random[0] ? 1 : 0) : 0
        const rate = Math.pow(2, (p.pitch[0] + jump) / 12)
        const back = Math.abs(this.rnd()) < p.reverse[0]
        // Far enough back that a fast grain never overtakes the recording.
        const behind = size * Math.max(0, rate - 1) + (p.delay[0] + Math.abs(this.rnd()) * p.spray[0]) * sampleRate + (back ? 0 : 64)
        const pan = ((this.rnd() * p.spread[0] + 1) * Math.PI) / 4
        this.grains.push({ at: this.w - Math.min(this.n - size * 2 - 64, behind) + this.n, rate: back ? -rate : rate, n: 0, size, l: Math.cos(pan) * Math.SQRT2, r: Math.sin(pan) * Math.SQRT2 })
      }
      let l = 0
      let r = 0
      let ended = false
      for (const g of this.grains) {
        const e = 0.5 - 0.5 * Math.cos((TWO_PI * g.n) / g.size)
        const j = Math.floor(g.at)
        const f = g.at - j
        const a = ((j % this.n) + this.n) % this.n
        const b = (a + 1) % this.n
        l += (this.buf[0][a] + (this.buf[0][b] - this.buf[0][a]) * f) * e * g.l
        r += (this.buf[1][a] + (this.buf[1][b] - this.buf[1][a]) * f) * e * g.r
        g.at += g.rate
        if (++g.n >= g.size) ended = true
      }
      if (ended) this.grains = this.grains.filter((g) => g.n < g.size)
      const level = 1 / Math.max(1, Math.sqrt(density) * 0.8)
      this.last[0] = l * level
      this.last[1] = r * level
      output[0][i] = this.last[0]
      if (output[1]) output[1][i] = this.last[1]
    }
    return true
  }
}
registerProcessor('grains', Grains)

/** While held, repeats the last slice of sound: stutters, rolls, tape stops. */
class Repeat extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [k('hold', 0, 0, 1), k('length', 0.125, 0.004, 4), k('gate', 1, 0.05, 1), k('fall', 0, -12, 12), k('fade', 0, 0, 1), k('reverse', 0, 0, 1)]
  }
  constructor() {
    super()
    this.n = Math.ceil(sampleRate * 4.5)
    this.buf = [new Float32Array(this.n), new Float32Array(this.n)]
    this.w = 0
    this.on = false
    this.wet = 0
  }
  process([input], [output], p) {
    const hold = p.hold[0] >= 0.5
    if (hold && !this.on) {
      this.t = 0
      this.start = this.w
      this.round = 0
      this.read = 0
    }
    this.on = hold
    const size = Math.floor(p.length[0] * sampleRate)
    for (let i = 0; i < output[0].length; i++) {
      for (let c = 0; c < 2; c++) this.buf[c][this.w] = input[c]?.[i] ?? input[0]?.[i] ?? 0
      const was = this.w
      this.w = (this.w + 1) % this.n
      this.wet += ((hold ? 1 : 0) - this.wet) * 0.01
      let e = 0
      let at = 0
      // The first time round is the sound itself, being recorded.
      if (this.on && this.t >= size) {
        const into = this.t % size
        if (into === 0) {
          this.round++
          this.read = 0
        }
        const open = size * p.gate[0]
        e = into < open ? Math.min(1, into / 60, (open - into) / 60) * Math.pow(1 - p.fade[0] * 0.5, this.round) : 0
        at = this.start + (p.reverse[0] >= 0.5 ? size - 1 - this.read : this.read)
        this.read = Math.min(size - 1, this.read + Math.pow(2, (p.fall[0] * this.round) / 12))
      }
      const first = !this.on || this.t < size
      if (this.on) this.t++
      const j = Math.floor(at)
      for (let c = 0; c < output.length; c++) {
        const x = this.buf[c][was]
        if (first) output[c][i] = x
        else {
          const a = this.buf[c][j % this.n]
          const b = this.buf[c][(j + 1) % this.n]
          output[c][i] = x * (1 - this.wet) + (a + (b - a) * (at - j)) * e * this.wet
        }
      }
    }
    return true
  }
}
registerProcessor('repeat', Repeat)

/** Tape: soft magnetic saturation with memory, a bump in the bass, lost treble, wow, flutter and hiss. */
class Tape extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [k('drive', 6, 0, 30), k('wow', 0.2, 0, 1), k('flutter', 0.2, 0, 1), k('age', 0.3, 0, 1), k('bump', 0.4, 0, 1), k('hiss', 0, 0, 1)]
  }
  constructor() {
    super()
    this.ch = [0, 1].map(() => ({ line: new Float64Array(4096), over: new Oversampler(), m: 0, low: 0, b1: 0, b2: 0, hp: 0 }))
    this.w = 0
    this.t = 0
    this.rnd = noiseOf(99)
    this.drift = 0
    this.aim = 0
  }
  process([input], [output], p) {
    const drive = dbGain(p.drive[0])
    const hz = 18000 * Math.pow(0.22, p.age[0])
    const a = 1 - Math.exp((-TWO_PI * hz) / sampleRate)
    const f = 2 * Math.sin((Math.PI * 78) / sampleRate)
    for (let i = 0; i < output[0].length; i++) {
      this.t += 1 / sampleRate
      if (this.w % 4000 === 0) this.aim = this.rnd()
      this.drift += (this.aim - this.drift) * 0.00008
      const swing = p.wow[0] * (Math.sin(TWO_PI * 0.55 * this.t) * 0.7 + this.drift) * 0.0024 + p.flutter[0] * (Math.sin(TWO_PI * 6.3 * this.t) + 0.5 * Math.sin(TWO_PI * 11.7 * this.t)) * 0.00016
      const delay = (0.006 + swing) * sampleRate
      for (let c = 0; c < output.length; c++) {
        const s = this.ch[c]
        s.line[this.w & 4095] = input[c]?.[i] ?? 0
        const at = this.w - delay + 8192
        const j = Math.floor(at)
        let x = s.line[j & 4095] + (s.line[(j + 1) & 4095] - s.line[j & 4095]) * (at - j)
        // What came before leaves the tape a little magnetised.
        x = s.over.run(x + s.m * 0.12, Math.tanh, drive) / Math.pow(drive, 0.7)
        s.m += (x - s.m) * 0.15
        s.b1 += f * (x - s.b1 * 0.8 - s.b2)
        s.b2 += f * s.b1
        x += s.b1 * p.bump[0] * 0.6
        s.low += a * (x - s.low)
        output[c][i] = s.low + this.rnd() * p.hiss[0] * 0.012
      }
      this.w++
    }
    return true
  }
}
registerProcessor('tape', Tape)
