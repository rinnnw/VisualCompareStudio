/**
 * MATLAB's imresize(…, 'bicubic') for upscaling (scale ≥ 1, so no antialiasing): cubic kernel
 * with a = −0.5, 6 taps, symmetric padding (edge pixels repeated), rows first, double precision,
 * rounded to 8 bits at the end. This is the "Bicubic" baseline of super-resolution papers, as
 * BasicSR and pyiqa reimplement it.
 */

function cubic(x: number): number {
  const ax = Math.abs(x)
  const ax2 = ax * ax
  const ax3 = ax2 * ax
  if (ax <= 1) return 1.5 * ax3 - 2.5 * ax2 + 1
  if (ax <= 2) return -0.5 * ax3 + 2.5 * ax2 - 4 * ax + 2
  return 0
}

/** For each output position: 6 source indices (mirrored into range) and normalised weights. */
function contributions(inSize: number, outSize: number, scale: number): { idx: Int32Array; w: Float64Array } {
  const TAPS = 6
  const idx = new Int32Array(outSize * TAPS)
  const w = new Float64Array(outSize * TAPS)
  const mirror = (i: number): number => {
    // MATLAB 'symmetric': … 1 0 | 0 1 2 … n-1 | n-1 n-2 …
    const period = 2 * inSize
    let m = ((i % period) + period) % period
    if (m >= inSize) m = period - 1 - m
    return m
  }
  for (let o = 0; o < outSize; o++) {
    const u = (o + 0.5) / scale - 0.5
    const left = Math.floor(u) - 2
    let sum = 0
    for (let j = 0; j < TAPS; j++) {
      const v = cubic(u - (left + j))
      w[o * TAPS + j] = v
      sum += v
    }
    for (let j = 0; j < TAPS; j++) {
      w[o * TAPS + j] /= sum
      idx[o * TAPS + j] = mirror(left + j)
    }
  }
  return { idx, w }
}

/** MATLAB uint8 conversion: round half away from zero, clamp to 0–255. */
const toByte = (v: number): number => (v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v))

/** Upscales an RGBA image by `scale` (alpha becomes opaque). */
export function imresizeBicubic(src: ArrayLike<number>, sw: number, sh: number, scale: number): { data: Uint8ClampedArray<ArrayBuffer>; w: number; h: number } {
  const w = Math.ceil(sw * scale)
  const h = Math.ceil(sh * scale)
  const TAPS = 6
  const rows = contributions(sh, h, scale)
  const cols = contributions(sw, w, scale)
  // rows first: sw × h intermediate, 3 channels, double precision
  const mid = new Float64Array(sw * h * 3)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < sw; x++) {
      let r = 0
      let g = 0
      let b = 0
      for (let j = 0; j < TAPS; j++) {
        const k = rows.w[y * TAPS + j]
        const i = (rows.idx[y * TAPS + j] * sw + x) * 4
        r += src[i] * k
        g += src[i + 1] * k
        b += src[i + 2] * k
      }
      const o = (y * sw + x) * 3
      mid[o] = r
      mid[o + 1] = g
      mid[o + 2] = b
    }
  }
  const out = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0
      let g = 0
      let b = 0
      for (let j = 0; j < TAPS; j++) {
        const k = cols.w[x * TAPS + j]
        const i = (y * sw + cols.idx[x * TAPS + j]) * 3
        r += mid[i] * k
        g += mid[i + 1] * k
        b += mid[i + 2] * k
      }
      const o = (y * w + x) * 4
      out[o] = toByte(r)
      out[o + 1] = toByte(g)
      out[o + 2] = toByte(b)
      out[o + 3] = 255
    }
  }
  return { data: out, w, h }
}
