/** Feed-forward compressor with an external sidechain (input 1). Native ones can't be keyed. */
class SidechainCompressor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'threshold', defaultValue: -20, minValue: -80, maxValue: 0, automationRate: 'k-rate' },
      { name: 'ratio', defaultValue: 4, minValue: 1, maxValue: 100, automationRate: 'k-rate' },
      { name: 'attack', defaultValue: 0.005, minValue: 0.0001, maxValue: 1, automationRate: 'k-rate' },
      { name: 'release', defaultValue: 0.12, minValue: 0.005, maxValue: 5, automationRate: 'k-rate' },
      { name: 'knee', defaultValue: 6, minValue: 0, maxValue: 40, automationRate: 'k-rate' },
      { name: 'keyed', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ]
  }
  constructor() {
    super()
    this.reduction = 0 // current gain change in dB, always <= 0
    this.worst = 0
    this.count = 0
  }
  process(inputs, outputs, params) {
    const input = inputs[0]
    const output = outputs[0]
    const key = params.keyed[0] >= 0.5 ? inputs[1] : input
    const threshold = params.threshold[0]
    const slope = 1 / params.ratio[0] - 1
    const knee = params.knee[0]
    const attack = Math.exp(-1 / (params.attack[0] * sampleRate))
    const release = Math.exp(-1 / (params.release[0] * sampleRate))
    for (let i = 0; i < output[0].length; i++) {
      let peak = 0
      for (let ch = 0; ch < key.length; ch++) peak = Math.max(peak, Math.abs(key[ch][i]))
      const over = (peak > 1e-5 ? 20 * Math.log10(peak) : -100) - threshold
      let target = 0
      if (knee > 0 && Math.abs(over) < knee / 2) target = (slope * (over + knee / 2) ** 2) / (2 * knee)
      else if (over > 0) target = slope * over
      const c = target < this.reduction ? attack : release
      this.reduction = target + (this.reduction - target) * c
      if (this.reduction < this.worst) this.worst = this.reduction
      const g = Math.pow(10, this.reduction / 20)
      for (let ch = 0; ch < output.length; ch++) output[ch][i] = (input[ch] ? input[ch][i] : 0) * g
    }
    this.count += output[0].length
    if (this.count >= sampleRate / 20) {
      this.port.postMessage({ reductionDb: this.worst })
      this.worst = 0
      this.count = 0
    }
    return true
  }
}
registerProcessor('sidechain-compressor', SidechainCompressor)

class Crusher extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'bits', defaultValue: 8, minValue: 1, maxValue: 16, automationRate: 'k-rate' },
      { name: 'down', defaultValue: 4, minValue: 1, maxValue: 100, automationRate: 'k-rate' },
    ]
  }
  constructor() {
    super()
    this.held = [0, 0]
    this.phase = 1
  }
  process(inputs, outputs, params) {
    const input = inputs[0]
    const output = outputs[0]
    const levels = Math.pow(2, params.bits[0] - 1)
    const step = 1 / params.down[0]
    for (let i = 0; i < output[0].length; i++) {
      this.phase += step
      const take = this.phase >= 1
      if (take) this.phase -= Math.floor(this.phase)
      for (let ch = 0; ch < output.length; ch++) {
        if (take) this.held[ch] = Math.round((input[ch] ? input[ch][i] : 0) * levels) / levels
        output[ch][i] = this.held[ch]
      }
    }
    return true
  }
}
registerProcessor('crusher', Crusher)

/** Streams microphone input to the main thread, stamped with the audio clock. */
class Recorder extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs[0]
    if (input && input.length) this.port.postMessage({ time: currentTime, channels: input.map((c) => c.slice()) })
    return true
  }
}
registerProcessor('recorder', Recorder)
