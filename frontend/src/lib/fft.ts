/** In-place radix-2 FFT. Lengths must be powers of two. */
export function fft(re: Float32Array | Float64Array, im: Float32Array | Float64Array): void {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      ;[re[i], re[j]] = [re[j], re[i]]
      ;[im[i], im[j]] = [im[j], im[i]]
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1
    const step = (-2 * Math.PI) / size
    for (let k = 0; k < half; k++) {
      const wr = Math.cos(step * k)
      const wi = Math.sin(step * k)
      for (let a = k; a < n; a += size) {
        const b = a + half
        const tr = re[b] * wr - im[b] * wi
        const ti = re[b] * wi + im[b] * wr
        re[b] = re[a] - tr
        im[b] = im[a] - ti
        re[a] += tr
        im[a] += ti
      }
    }
  }
}

/** Power spectra of overlapping, windowed frames. */
export function* frames(x: Float32Array, size: number, hop: number): Generator<Float64Array> {
  const window = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size))
  const re = new Float64Array(size)
  const im = new Float64Array(size)
  for (let at = 0; at === 0 || at + size <= x.length; at += hop) {
    for (let i = 0; i < size; i++) {
      re[i] = (x[at + i] ?? 0) * window[i]
      im[i] = 0
    }
    fft(re, im)
    // Scaled so a full-scale sine reads 1.
    yield Float64Array.from({ length: size / 2 }, (_, k) => (re[k] * re[k] + im[k] * im[k]) * (16 / (size * size)))
  }
}
