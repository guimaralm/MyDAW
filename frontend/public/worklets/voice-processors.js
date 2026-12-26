/**
 * Instruments computed on the audio thread, one node per note. A note's start, sound and pitch come
 * in `processorOptions`; its end is the `gate` parameter (1 held, 0 released, -1 cut), so everything
 * is sample accurate and an export plays exactly what was heard.
 */
const TAU = Math.PI * 2
/** Big data shared by all notes of a context: wavetables and samples, by key. */
const shelf = (globalThis.mydawShelf ??= new Map())
class Shelf extends AudioWorkletProcessor {
  constructor({ processorOptions: { key, data } }) {
    super()
    shelf.set(key, data)
  }
  process() {
    return false
  }
}
registerProcessor('shelf', Shelf)

const GATE = [
  { name: 'gate', defaultValue: 1, minValue: -1, maxValue: 1, automationRate: 'a-rate' },
  { name: 'bend', defaultValue: 0, minValue: -96, maxValue: 96, automationRate: 'k-rate' }, // semitones
]

/** Repeatable noise: the same note sounds the same every time. */
function random(seed) {
  let s = (seed * 2654435761) | 0 || 1
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return (s | 0) / 2147483648
  }
}

/** Linear attack, exponential decay and release. */
class Env {
  constructor(a, d, s, r, rate) {
    this.a = 1 / Math.max(1, a * rate)
    this.d = Math.exp(-3 / Math.max(1, d * rate))
    this.r = Math.exp(-4.6 / Math.max(1, r * rate))
    this.s = s
    this.v = 0
    this.stage = 0
  }
  release() {
    this.stage = 2
  }
  next() {
    if (this.stage === 0) {
      this.v += this.a
      if (this.v >= 1) {
        this.v = 1
        this.stage = 1
      }
    } else if (this.stage === 1) this.v = this.s + (this.v - this.s) * this.d
    else this.v *= this.r
    return this.v
  }
}

/** Halves the sample rate without folding what lies above. */
const HALF = (() => {
  const n = 31
  const mid = (n - 1) / 2
  return Float64Array.from({ length: n }, (_, i) => {
    const t = i - mid
    const window = 0.42 + 0.5 * Math.cos((Math.PI * t) / (mid + 1)) + 0.08 * Math.cos((2 * Math.PI * t) / (mid + 1))
    return (t === 0 ? 0.5 : Math.sin((Math.PI * t) / 2) / (Math.PI * t)) * window
  })
})()
class Halver {
  constructor() {
    this.x = new Float64Array(64)
    this.at = 0
  }
  push(a, b) {
    const x = this.x
    x[this.at & 63] = a
    x[(this.at + 1) & 63] = b
    this.at += 2
    let y = 0
    for (let k = 0; k < 31; k++) if (HALF[k] !== 0) y += HALF[k] * x[(this.at - 1 - k) & 63]
    return y
  }
}

class Svf {
  constructor() {
    this.s1 = 0
    this.s2 = 0
    this.low = 0
    this.band = 0
    this.high = 0
  }
  run(x, g, k) {
    const h = 1 / (1 + g * (g + k))
    this.band = h * (g * (x - this.s2) + this.s1)
    this.low = this.s2 + g * this.band
    this.high = x - k * this.band - this.low
    this.s1 = 2 * this.band - this.s1
    this.s2 = 2 * this.low - this.s2
    if (!(Math.abs(this.s1) < 1e6)) this.s1 = this.s2 = 0
    return this.low
  }
}

/** One channel of the synth's filter, in any of its models. */
class Filter {
  constructor(type, rate) {
    this.type = type
    this.rate = rate
    this.a = new Svf()
    this.b = new Svf()
    this.c = new Svf()
    this.z = [0, 0, 0, 0]
    if (type === 6) {
      this.line = new Float64Array(8192)
      this.at = 0
      this.damp = 0
    }
  }
  run(x, g, k, hz, res) {
    switch (this.type) {
      case 0:
        return this.a.run(x, g, k)
      case 1:
        return this.b.run(Math.tanh(this.a.run(x, g, k) * 0.9) / 0.9, g, 1.2)
      case 2: {
        // Four poles with the resonance bent by the input stage, like a transistor ladder.
        const z = this.z
        const G = g / (1 + g)
        let u = Math.tanh(x * (1 + res * 0.4) - res * 4.1 * z[3])
        for (let i = 0; i < 4; i++) {
          z[i] += G * 1.35 * (u - z[i]) > 4 ? 4 : G * 1.35 * (u - z[i])
          u = z[i]
        }
        return z[3] * 1.3
      }
      case 3:
        this.a.run(x, g, k)
        return this.a.high
      case 4:
        this.a.run(x, g, k)
        return this.a.band * Math.max(0.5, k) * 1.2
      case 5:
        this.a.run(x, g, 0.3 + k)
        return this.a.low + this.a.high
      case 6: {
        const length = Math.min(8000, Math.max(2, this.rate / hz))
        const at = this.at - length + 8192 * 2
        const i = Math.floor(at)
        const f = at - i
        const y = this.line[i & 8191] * (1 - f) + this.line[(i + 1) & 8191] * f
        this.damp += 0.6 * (y - this.damp)
        this.line[this.at & 8191] = Math.tanh(x + this.damp * (0.5 + res * 0.49))
        this.at++
        return (x + y) * 0.6
      }
      default: {
        // Cutoff walks through the vowels.
        const v = Math.max(0, Math.min(3.999, Math.log2(Math.max(100, hz) / 100) / 1.7))
        const i = Math.floor(v)
        const f = v - i
        const at = (n) => Math.PI * ((VOWELS[i][n] * (1 - f) + VOWELS[i + 1][n] * f) / this.rate)
        const q = 0.16 - res * 0.11
        this.a.run(x, at(0), q)
        this.b.run(x, at(1), q)
        this.c.run(x, at(2), q)
        return (this.a.band + this.b.band * 0.7 + this.c.band * 0.45) * q * 3.4
      }
    }
  }
}
const VOWELS = [[320, 800, 2250], [500, 1000, 2400], [750, 1200, 2500], [480, 1850, 2550], [280, 2300, 3000]]

const LFO_SHAPES = [
  (p) => Math.sin(TAU * p),
  (p) => 1 - 4 * Math.abs(((p + 0.25) % 1) - 0.5),
  (p) => 1 - 2 * p,
  (p) => 2 * p - 1,
  (p) => (p < 0.5 ? 1 : -1),
]
class Lfo {
  constructor(shape, free, steps, rnd) {
    Object.assign(this, { shape, steps, rnd, phase: free ? null : 0, held: rnd(), target: rnd() })
  }
  /** `advance` in cycles. */
  next(advance, hz) {
    if (this.phase === null) this.phase = (currentTime * hz) % 1
    this.phase += advance
    if (this.phase >= 1) {
      this.phase %= 1
      this.held = this.target
      this.target = this.rnd()
    }
    if (this.shape < 5) return LFO_SHAPES[this.shape](this.phase)
    if (this.shape === 5) return this.held
    if (this.shape === 6) return this.held + (this.target - this.held) * (3 - 2 * this.phase) * this.phase * this.phase
    const at = this.phase * 8
    const i = Math.floor(at) & 7
    if (this.shape === 7) return this.steps[i]
    const f = at - Math.floor(at)
    return this.steps[i] + (this.steps[(i + 1) & 7] - this.steps[i]) * f
  }
}

const SIZE = 2048
const CONTROL = 16
/** Order of the live controls on the input. Must match LIVE in wavetable.ts. */
const LIVE = ['posA', 'posB', 'levelA', 'levelB', 'fm', 'ring', 'sub', 'noise', 'cutoff', 'res', 'drive', 'bcut', 'l1rate', 'l2rate', 'm1amt', 'm2amt', 'm3amt', 'm4amt']

/** Two morphing wavetables with FM, ring and sync, sub, noise, eight filters, and a modulation matrix. */
class WaveVoice extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return GATE
  }
  constructor({ processorOptions: o }) {
    super()
    const p = (this.p = o.params)
    this.o = o
    this.start = Math.round(o.at * sampleRate)
    this.rate = sampleRate * 2
    this.rnd = random(o.seed)
    // Knobs this note has values of its own for.
    this.locked = LIVE.map((id) => !!o.locked?.includes(id))
    this.live = Object.fromEntries(LIVE.map((id) => [id, p[id]]))
    this.tableA = shelf.get(o.tableA)
    this.tableB = shelf.get(o.tableB)
    const control = sampleRate / CONTROL
    this.amp = new Env(p.a, p.d, p.s, p.r, sampleRate)
    this.fenv = new Env(p.fa, p.fd, p.fs, p.fr, control)
    this.penv = 1
    this.pfall = Math.exp(-4 / Math.max(1, p.ptime * control))
    const steps = [p.st1, p.st2, p.st3, p.st4, p.st5, p.st6, p.st7, p.st8]
    this.lfo1 = new Lfo(p.l1shape, p.l1mode === 1, steps, this.rnd)
    this.lfo2 = new Lfo(p.l2shape, p.l2mode === 1, steps, this.rnd)
    this.random = this.rnd()
    const n = p.unison
    this.voices = Array.from({ length: n }, (_, i) => {
      const spread = n === 1 ? 0 : (i / (n - 1)) * 2 - 1
      const pan = ((spread * p.width + 1) * Math.PI) / 4
      const phase = () => (((p.phase + p.rand * (this.rnd() + 1) * 0.5) % 1) + 1) % 1
      return { ratio: Math.pow(2, (spread * p.detune) / 1200), a: phase(), slave: 0, l: Math.cos(pan) * Math.SQRT2, r: Math.sin(pan) * Math.SQRT2 }
    })
    for (const v of this.voices) v.slave = v.a
    this.b = p.phase
    this.s = 0
    this.left = new Filter(p.ftype, this.rate)
    this.right = new Filter(p.ftype, this.rate)
    this.dl = new Halver()
    this.dr = new Halver()
    this.pitch = o.from ?? o.pitch
    this.glide = p.glide > 0 && o.from !== null ? Math.exp(-4 / (p.glide * control)) : 0
    this.pink = [0, 0, 0]
    this.brown = 0
    this.hold = 0
    this.cut = 1
    this.level = p.velo * o.velocity * o.velocity + (1 - p.velo)
    this.left1 = CONTROL
    this.done = false
    this.g = 0.1
    // Level A, level B, FM, ring, sub, noise: where they are and where they are going.
    this.now = new Float64Array(6)
    this.want = new Float64Array(6)
    this.fresh = true
    this.pairL = new Float64Array(2)
    this.pairR = new Float64Array(2)
    this.mod = new Float64Array(14)
    this.sources = new Float64Array(8)
  }
  noise(type) {
    const w = this.rnd()
    if (type === 0) return w
    if (type === 1) {
      const k = this.pink
      k[0] = 0.997 * k[0] + 0.0296 * w
      k[1] = 0.985 * k[1] + 0.0325 * w
      k[2] = 0.95 * k[2] + 0.1538 * w
      return (k[0] + k[1] + k[2] + w * 0.19) * 1.9
    }
    if (type === 2) return (this.brown = (this.brown + 0.03 * w) / 1.003) * 6
    if (type === 3) {
      // Held random values, tuned with the note: gritty and metallic.
      this.hold += this.inc * 16
      if (this.hold >= 1) {
        this.hold %= 1
        this.value = w
      }
      return this.value ?? 0
    }
    return Math.abs(w) > 0.997 ? w * 6 : 0 // crackle
  }
  control(input) {
    const p = this.p
    if (input?.length >= LIVE.length) for (let i = 0; i < LIVE.length; i++) if (!this.locked[i]) this.live[LIVE[i]] = input[i][0]
    const v = this.live
    const per = CONTROL / sampleRate
    const mod = this.mod.fill(0)
    const lfo1 = this.lfo1.next(v.l1rate * per, v.l1rate)
    const fenv = this.fenv.next()
    this.penv *= this.pfall
    // The second LFO can be sped up by the first.
    const rate2 = v.l2rate * Math.pow(2, this.lastMod12 ?? 0)
    const lfo2 = this.lfo2.next(rate2 * per, rate2)
    const sources = this.sources
    sources[1] = lfo1
    sources[2] = lfo2
    sources[3] = fenv
    sources[4] = this.penv
    sources[5] = this.o.velocity
    sources[6] = (this.o.pitch - 60) / 48
    sources[7] = this.random
    for (let i = 1; i <= 4; i++) mod[p[`m${i}dst`]] += sources[p[`m${i}src`]] * v[`m${i}amt`]
    this.lastMod12 = mod[11] * 4
    this.pitch = this.o.pitch + (this.pitch - this.o.pitch) * this.glide
    const pitch = this.pitch + this.bend + this.penv * p.penv + mod[1] * 24
    const hz = 440 * Math.pow(2, (pitch - 69) / 12)
    const at = (semi, cents) => (hz * Math.pow(2, semi / 12 + cents / 1200)) / this.rate
    this.incA = at(p.semiA, p.fineA)
    this.incB = at(p.semiB, p.fineB)
    this.inc = hz / this.rate
    this.incSub = at(p.suboct === 1 ? -24 : -12, 0)
    const clamp = (x) => Math.max(0, Math.min(1, x))
    this.setTable('fa', this.tableA, clamp(v.posA + mod[2]), this.incA * p.sync)
    this.setTable('fb', this.tableB, clamp(v.posB + mod[3]), this.incB)
    const w = this.want
    w[0] = clamp(v.levelA + mod[5])
    w[1] = clamp(v.levelB + mod[6])
    w[2] = clamp(v.fm + mod[4]) ** 2 * 1.6
    w[3] = clamp(v.ring + mod[12])
    w[4] = v.sub
    w[5] = clamp(v.noise + mod[7])
    if (this.fresh) this.now.set(w)
    const cut = Math.max(20, Math.min(20000, v.cutoff * Math.pow(2, (fenv * p.fenv * (0.4 + 0.6 * this.o.velocity) + mod[0] * 72 + (this.o.pitch - 60) * p.key) / 12)))
    this.hz = cut
    this.gTo = Math.tan((Math.PI * Math.min(cut, this.rate * 0.45)) / this.rate)
    if (this.fresh) {
      this.fresh = false
      this.g = this.gTo
    }
    this.res = clamp((v.res + mod[9] * 24) / 24)
    this.k = 2 - this.res * 1.94
    this.driveGain = Math.pow(10, (Math.max(0, v.drive + mod[10] * 36)) / 20)
    this.driveOut = 1 / Math.pow(this.driveGain, 0.6)
    this.bcut = v.bcut
    this.trem = Math.max(0, 1 + mod[13])
    const pan = ((Math.max(-1, Math.min(1, mod[8])) + 1) * Math.PI) / 4
    this.pl = Math.cos(pan) * Math.SQRT2
    this.pr = Math.sin(pan) * Math.SQRT2
  }
  setTable(name, table, position, inc) {
    const at = position * (table.frames - 1)
    const i = Math.min(table.frames - 2, Math.floor(at))
    // The richest version whose top harmonic still fits under 20 kHz.
    const mip = Math.max(0, Math.min(table.mips - 1, Math.ceil(Math.log2((inc * this.rate * table.harmonics) / 20000))))
    this[name] = (i * table.mips + mip) * SIZE
    this[name + '2'] = ((i + 1) * table.mips + mip) * SIZE
    this[name + 'x'] = at - i
  }
  process(inputs, outputs, { gate, bend }) {
    const [L, R] = outputs[0]
    this.bend = bend[0]
    if (this.done) return false
    if (currentFrame + L.length <= this.start) return true
    const p = this.p
    const A = this.tableA.data
    const B = this.tableB.data
    const gain = 0.42 / Math.sqrt(this.voices.length)
    const read = (data, f1, f2, x, phase) => {
      const at = (phase - Math.floor(phase)) * SIZE
      const i = at | 0
      const j = (i + 1) & (SIZE - 1)
      const f = at - i
      const one = data[f1 + i] + (data[f1 + j] - data[f1 + i]) * f
      return one + (data[f2 + i] + (data[f2 + j] - data[f2 + i]) * f - one) * x
    }
    for (let i = 0; i < L.length; i++) {
      if (currentFrame + i < this.start) continue
      const g = gate.length > 1 ? gate[i] : gate[0]
      if (g <= 0 && this.amp.stage !== 2) {
        this.amp.release()
        this.fenv.release()
      }
      if (g < 0) this.cut *= 0.99
      if (this.left1++ >= CONTROL) {
        this.left1 = 1
        this.control(inputs[0])
      }
      const s = this.now
      for (let k = 0; k < 6; k++) s[k] += (this.want[k] - s[k]) * 0.02
      this.g += (this.gTo - this.g) * 0.12
      for (let o = 0; o < 2; o++) {
        this.b += this.incB
        const b = read(B, this.fb, this.fb2, this.fbx, this.b)
        const bend = b * s[2]
        let l = 0
        let r = 0
        for (const v of this.voices) {
          const inc = this.incA * v.ratio
          v.a += inc
          let y
          if (p.sync > 1.001) {
            v.slave += inc * p.sync
            if (v.a >= 1) {
              v.a -= 1
              v.slave = v.a * p.sync
            }
            y = read(A, this.fa, this.fa2, this.fax, v.slave + bend)
          } else y = read(A, this.fa, this.fa2, this.fax, v.a + bend)
          l += y * v.l
          r += y * v.r
        }
        const ring = s[3] > 0.001 ? s[3] * b * 1.6 : 0
        const both = b * s[1] * 0.42
        l = l * gain * (s[0] + ring) + both
        r = r * gain * (s[0] + ring) + both
        if (s[4] > 0.0005) {
          this.s += this.incSub
          const q = this.s - Math.floor(this.s)
          const y = p.subshape === 0 ? Math.sin(TAU * q) : p.subshape === 1 ? 1 - 4 * Math.abs(((q + 0.25) % 1) - 0.5) : Math.tanh(Math.sin(TAU * q) * 6)
          l += y * s[4] * 0.5
          r += y * s[4] * 0.5
        }
        if (s[5] > 0.0005) {
          const n = this.noise(p.ntype) * s[5] * 0.35
          l += n
          r += n
        }
        const c = this.bcut > 0.001 ? Math.max(0.0005, Math.min(8, this.g * Math.pow(2, b * this.bcut * 4))) : this.g
        if (this.driveGain > 1.001) {
          l = Math.tanh(l * this.driveGain) * this.driveOut
          r = Math.tanh(r * this.driveGain) * this.driveOut
        }
        this.pairL[o] = this.left.run(l, c, this.k, this.hz, this.res)
        this.pairR[o] = this.right.run(r, c, this.k, this.hz, this.res)
      }
      const e = this.amp.next() * this.cut * this.level * this.trem * 2.2
      L[i] = this.dl.push(this.pairL[0], this.pairL[1]) * e * this.pl
      R[i] = this.dr.push(this.pairR[0], this.pairR[1]) * e * this.pr
    }
    if ((this.amp.stage === 2 && this.amp.v < 5e-5) || this.cut < 1e-4) {
      this.done = true
      this.port.postMessage('end')
    }
    return true
  }
}
registerProcessor('wave-voice', WaveVoice)

/** A kick drum built from its parts: a falling sine, a click, a mid layer, and what they are pushed through. */
class KickVoice extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return GATE
  }
  constructor({ processorOptions: o }) {
    super()
    this.o = o
    this.p = o.params
    this.start = Math.round(o.at * sampleRate)
    this.rnd = random(7)
    this.phase = this.p.phase
    this.body = 0
    this.t = 0
    this.cut = 1
    this.lp = 0
    this.lp2 = 0
    this.click = new Svf()
    this.h1 = new Halver()
    this.h2 = new Halver()
    this.h3 = new Halver()
    this.dc = 0
    this.tune = Math.pow(2, ((o.pitch - 36) * this.p.key) / 12)
    this.metal = [0, 0, 0]
  }
  shape(x) {
    const p = this.p
    const d = Math.pow(10, p.dist / 20)
    switch (p.dtype) {
      case 0:
        return Math.tanh(x * d)
      case 1:
        return Math.max(-1, Math.min(1, x * d))
      case 2:
        return Math.sin((Math.max(-6, Math.min(6, x * d)) * Math.PI) / 2)
      case 3: {
        const y = x * d + 0.25 * Math.min(1, p.dist / 12)
        return y > 0 ? 1 - Math.exp(-y) : Math.max(-1, y) * 0.9
      }
      default: {
        // Hard clip, then rounded: the wall-of-noise kind.
        const y = Math.max(-1, Math.min(1, x * d))
        return Math.tanh((y + 0.35 * Math.sin(y * 9)) * 1.4)
      }
    }
  }
  process(_, outputs, { gate, bend }) {
    const [L, R] = outputs[0]
    const bent = Math.pow(2, bend[0] / 12)
    if (this.done) return false
    if (currentFrame + L.length <= this.start) return true
    const p = this.p
    const os = 4
    const dt = 1 / (sampleRate * os)
    const drive = Math.pow(10, p.drive / 20)
    const fall = 1 - Math.exp((-TAU * p.tone) / sampleRate)
    const quad = new Float64Array(4)
    for (let i = 0; i < L.length; i++) {
      if (currentFrame + i < this.start) continue
      const g = gate.length > 1 ? gate[i] : gate[0]
      if (g < 0 || (g <= 0 && p.gated === 1)) this.cut *= g < 0 ? 0.99 : 0.999
      for (let o = 0; o < os; o++) {
        const t = this.t
        const e1 = Math.exp(-Math.pow(t / p.fall, p.curve))
        const semis = p.sweep * e1 + p.bend * Math.exp(-t / p.bendT)
        const f = p.freq * this.tune * bent * Math.pow(2, semis / 12)
        this.phase += f * dt
        const s = Math.sin(TAU * this.phase)
        const env = t < p.hold ? 1 : Math.exp((-4.6 * (t - p.hold)) / p.decay)
        let x = Math.tanh(s * drive) / Math.tanh(drive) * env
        if (p.body > 0) {
          this.body += f * 2.02 * dt
          const q = this.body - Math.floor(this.body)
          x += (1 - 4 * Math.abs(q - 0.5)) * p.body * 0.6 * Math.exp(-t / p.bodyT)
        }
        const ct = t - p.clickAt
        if (p.click > 0 && ct >= 0 && ct < p.clickT * 9) {
          let c
          if (p.ctype === 0) c = this.rnd()
          else if (p.ctype === 1) c = Math.sin(TAU * p.clickHz * ct) * 1.4
          else {
            const m = this.metal
            c = 0
            for (let k = 0; k < 3; k++) {
              m[k] += p.clickHz * [1, 1.483, 2.137][k] * dt
              c += m[k] % 1 < 0.5 ? 0.6 : -0.6
            }
          }
          if (p.ctype !== 1) {
            this.click.run(c, Math.tan(Math.min(1.4, Math.PI * p.clickHz * dt)), 0.9)
            c = this.click.band * 1.6
          }
          x += c * p.click * Math.exp(-ct / p.clickT)
        }
        if (p.dist > 0.05) x += (this.shape(x) - x) * p.dmix
        quad[o] = x
        this.t += dt
      }
      const y = this.h3.push(this.h1.push(quad[0], quad[1]), this.h1.push(quad[2], quad[3]))
      this.lp += fall * (y - this.lp)
      this.lp2 += fall * (this.lp - this.lp2)
      const tail = Math.min(1, Math.max(0, (p.hold + p.decay * 2 - this.t) * 200))
      // Asymmetric shapes leave an offset behind.
      this.dc += 0.0008 * (this.lp2 - this.dc)
      L[i] = R[i] = (this.lp2 - this.dc) * this.o.velocity * this.cut * tail * 0.9
    }
    if (this.t > p.hold + p.decay * 2 + 0.01 || this.cut < 1e-4) {
      this.done = true
      this.port.postMessage('end')
    }
    return true
  }
}
registerProcessor('kick-voice', KickVoice)

/** Plays a sample as a cloud of short grains, so where it is, how fast it moves and its pitch are separate things. */
class GrainVoice extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return GATE
  }
  constructor({ processorOptions: o }) {
    super()
    this.o = o
    this.data = shelf.get(o.sample)
    this.start = Math.round(o.at * sampleRate)
    this.rnd = random(o.seed)
    this.grains = []
    this.next = 0
    this.pos = o.reverse ? o.end : o.begin
    this.env = new Env(o.a, o.d, o.s, o.r, sampleRate)
    this.cut = 1
  }
  process(_, outputs, { gate, bend }) {
    const [L, R] = outputs[0]
    const bent = Math.pow(2, bend[0] / 12)
    const o = this.o
    if (this.done || !this.data) return false
    if (currentFrame + L.length <= this.start) return true
    const [left, right = left] = this.data.channels
    const size = Math.max(64, o.size * sampleRate)
    const step = this.data.rate / sampleRate
    const direction = o.reverse ? -1 : 1
    for (let i = 0; i < L.length; i++) {
      if (currentFrame + i < this.start) continue
      const g = gate.length > 1 ? gate[i] : gate[0]
      if (g <= 0 && !(o.oneShot && g === 0) && this.env.stage !== 2) this.env.release()
      if (g < 0) this.cut *= 0.99
      if (--this.next <= 0) {
        this.next = Math.max(32, (size / o.density) * (1 + this.rnd() * o.spray * 0.5))
        const jitter = this.rnd() * o.spray * 0.25 * this.data.rate
        const at = Math.max(o.begin, Math.min(o.end, this.pos + jitter))
        const pan = ((this.rnd() * o.width + 1) * Math.PI) / 4
        this.grains.push({ at, n: 0, size, rate: o.rate * bent * step * direction, l: Math.cos(pan) * Math.SQRT2, r: Math.sin(pan) * Math.SQRT2 })
      }
      this.pos += o.speed * step * direction
      const over = o.reverse ? this.pos < o.begin : this.pos > o.end
      if (over) {
        if (o.loop) this.pos = o.reverse ? o.end : o.begin
        else if (this.env.stage !== 2) this.env.release()
      }
      let l = 0
      let r = 0
      for (const n of this.grains) {
        const w = 0.5 - 0.5 * Math.cos((TAU * n.n) / n.size)
        const k = Math.floor(n.at)
        if (k >= 0 && k + 1 < left.length) {
          const f = n.at - k
          l += (left[k] + (left[k + 1] - left[k]) * f) * w * n.l
          r += (right[k] + (right[k + 1] - right[k]) * f) * w * n.r
        }
        n.at += n.rate
        n.n++
      }
      if (this.grains.length && this.grains[0].n >= this.grains[0].size) this.grains.shift()
      const e = (this.env.next() * o.velocity * this.cut) / Math.max(1, Math.sqrt(o.density) * 0.85)
      L[i] = l * e
      R[i] = r * e
    }
    if ((this.env.stage === 2 && this.env.v < 5e-5) || this.cut < 1e-4) {
      this.done = true
      this.port.postMessage('end')
    }
    return true
  }
}
registerProcessor('grain-voice', GrainVoice)
