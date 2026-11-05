import { deltaE2000, srgbToLab } from './color'

export interface MetricResult {
  /** dB over R, G and B; Infinity when the images are identical. */
  psnr: number
  /** Mean SSIM on luma (Gaussian 11×11 window, σ = 1.5, Wang et al. 2004 constants). */
  ssim: number
  /** CIEDE2000 statistics over a uniform sample of pixels. */
  deltaEMean: number
  deltaEP95: number
  /** Coarse SSIM map (row-major `gridCols × gridRows`) to locate where quality drops. */
  ssimGrid: number[]
  gridCols: number
  gridRows: number
  /** Share of pixels compared (both images have data; < 1 for aligned crops). */
  coverage: number
}

/** Pixels where both images have data (alpha > 0). Aligned targets are transparent outside their frame. */
export function validMask(a: Uint8ClampedArray, b: Uint8ClampedArray): Uint8Array {
  const m = new Uint8Array(a.length / 4)
  for (let p = 0, i = 3; p < m.length; p++, i += 4) m[p] = a[i] > 0 && b[i] > 0 ? 1 : 0
  return m
}

/** PSNR over the RGB channels of two same-sized RGBA buffers (only where `mask` is set, if given). */
export function psnr(a: Uint8ClampedArray, b: Uint8ClampedArray, mask?: Uint8Array): number {
  let sum = 0
  let n = 0
  for (let i = 0; i < a.length; i += 4) {
    if (mask && !mask[i >> 2]) continue
    const dr = a[i] - b[i]
    const dg = a[i + 1] - b[i + 1]
    const db = a[i + 2] - b[i + 2]
    sum += dr * dr + dg * dg + db * db
    n += 3
  }
  if (n === 0) return NaN
  const mse = sum / n
  return mse === 0 ? Infinity : 10 * Math.log10((255 * 255) / mse)
}

/** BT.709 luma of gamma-encoded RGB, 0–255. */
export function luma(rgba: Uint8ClampedArray, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h)
  for (let i = 0, p = 0; p < out.length; i += 4, p++) out[p] = 0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2]
  return out
}

function gaussianKernel(size = 11, sigma = 1.5): Float32Array {
  const k = new Float32Array(size)
  const r = (size - 1) / 2
  let sum = 0
  for (let i = 0; i < size; i++) {
    k[i] = Math.exp(-((i - r) ** 2) / (2 * sigma * sigma))
    sum += k[i]
  }
  for (let i = 0; i < size; i++) k[i] /= sum
  return k
}

/** Separable convolution with edge clamping. */
function blur(src: Float32Array, w: number, h: number, k: Float32Array): Float32Array {
  const r = (k.length - 1) / 2
  const tmp = new Float32Array(src.length)
  const out = new Float32Array(src.length)
  for (let y = 0; y < h; y++) {
    const row = y * w
    for (let x = 0; x < w; x++) {
      let acc = 0
      for (let i = -r; i <= r; i++) {
        const xx = x + i < 0 ? 0 : x + i >= w ? w - 1 : x + i
        acc += src[row + xx] * k[i + r]
      }
      tmp[row + x] = acc
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let acc = 0
      for (let i = -r; i <= r; i++) {
        const yy = y + i < 0 ? 0 : y + i >= h ? h - 1 : y + i
        acc += tmp[yy * w + x] * k[i + r]
      }
      out[y * w + x] = acc
    }
  }
  return out
}

/**
 * SSIM map → mean over the area at least half a window away from the borders (as in the
 * reference implementation's "valid" region), plus a coarse grid of local means.
 */
export function ssim(
  a: Float32Array,
  b: Float32Array,
  w: number,
  h: number,
  gridCols = 8,
  gridRows = 6,
  mask?: Uint8Array
): { mean: number; grid: number[] } {
  const k = gaussianKernel()
  const ab = new Float32Array(a.length)
  const aa = new Float32Array(a.length)
  const bb = new Float32Array(a.length)
  for (let i = 0; i < a.length; i++) {
    aa[i] = a[i] * a[i]
    bb[i] = b[i] * b[i]
    ab[i] = a[i] * b[i]
  }
  const mu1 = blur(a, w, h, k)
  const mu2 = blur(b, w, h, k)
  const s11 = blur(aa, w, h, k)
  const s22 = blur(bb, w, h, k)
  const s12 = blur(ab, w, h, k)
  const C1 = (0.01 * 255) ** 2
  const C2 = (0.03 * 255) ** 2
  const border = w > 20 && h > 20 ? 5 : 0
  let sum = 0
  let n = 0
  const gSum = new Float64Array(gridCols * gridRows)
  const gN = new Uint32Array(gridCols * gridRows)
  for (let y = border; y < h - border; y++) {
    const gy = Math.min(gridRows - 1, Math.floor((y / h) * gridRows))
    for (let x = border; x < w - border; x++) {
      const i = y * w + x
      if (mask && !mask[i]) continue
      const m1 = mu1[i]
      const m2 = mu2[i]
      const v1 = s11[i] - m1 * m1
      const v2 = s22[i] - m2 * m2
      const cov = s12[i] - m1 * m2
      const v = ((2 * m1 * m2 + C1) * (2 * cov + C2)) / ((m1 * m1 + m2 * m2 + C1) * (v1 + v2 + C2))
      sum += v
      n++
      const g = gy * gridCols + Math.min(gridCols - 1, Math.floor((x / w) * gridCols))
      gSum[g] += v
      gN[g]++
    }
  }
  return { mean: n ? sum / n : NaN, grid: Array.from(gSum, (s, i) => (gN[i] ? s / gN[i] : NaN)) }
}

/** CIEDE2000 mean and 95th percentile over at most `maxSamples` evenly spaced pixels. */
export function deltaEStats(a: Uint8ClampedArray, b: Uint8ClampedArray, maxSamples = 200_000, mask?: Uint8Array): { mean: number; p95: number } {
  const pixels = a.length / 4
  const stride = Math.max(1, Math.floor(pixels / maxSamples))
  const values: number[] = []
  for (let p = 0; p < pixels; p += stride) {
    if (mask && !mask[p]) continue
    const i = p * 4
    if (a[i] === b[i] && a[i + 1] === b[i + 1] && a[i + 2] === b[i + 2]) {
      values.push(0)
      continue
    }
    values.push(deltaE2000(srgbToLab(a[i] / 255, a[i + 1] / 255, a[i + 2] / 255), srgbToLab(b[i] / 255, b[i + 1] / 255, b[i + 2] / 255)))
  }
  if (!values.length) return { mean: 0, p95: 0 }
  const mean = values.reduce((s, v) => s + v, 0) / values.length
  values.sort((x, y) => x - y)
  return { mean, p95: values[Math.min(values.length - 1, Math.floor(values.length * 0.95))] }
}

export function computeMetrics(ref: Uint8ClampedArray, target: Uint8ClampedArray, w: number, h: number): MetricResult {
  const mask = validMask(ref, target)
  let valid = 0
  for (let i = 0; i < mask.length; i++) valid += mask[i]
  const full = valid === mask.length
  const m = full ? undefined : mask
  const lr = luma(ref, w, h)
  const lt = luma(target, w, h)
  // SSIM windows straddling the edge of the covered area would mix in whatever the uncovered
  // pixels contain; fill them with the reference so only real differences count.
  if (m) for (let p = 0; p < m.length; p++) if (!m[p]) lt[p] = lr[p]
  const s = ssim(lr, lt, w, h, 8, 6, m)
  const de = deltaEStats(ref, target, 200_000, m)
  return {
    psnr: psnr(ref, target, m),
    ssim: s.mean,
    deltaEMean: de.mean,
    deltaEP95: de.p95,
    ssimGrid: s.grid,
    gridCols: 8,
    gridRows: 6,
    coverage: valid / mask.length
  }
}

// ---------------------------------------------------------------- paper conventions (BasicSR)

export interface PaperOptions {
  /** 'y': BT.601 YCbCr luma (16–235, not rounded) as in BasicSR / MATLAB; 'rgb': all three channels. */
  channel: 'rgb' | 'y'
  /** Pixels cropped from every edge before computing (SR papers usually crop the scale factor). */
  crop: number
}

/** Planes of 0–255 float64 values in the convention BasicSR uses (to_y_channel / RGB). */
function planes(rgba: ArrayLike<number>, w: number, h: number, o: PaperOptions): { data: Float64Array[]; w: number; h: number } {
  const c = Math.max(0, Math.min(o.crop, Math.floor((Math.min(w, h) - 1) / 2)))
  const cw = w - 2 * c
  const ch = h - 2 * c
  const f = Math.fround
  const out = o.channel === 'y' ? [new Float64Array(cw * ch)] : [new Float64Array(cw * ch), new Float64Array(cw * ch), new Float64Array(cw * ch)]
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const i = ((y + c) * w + x + c) * 4
      const p = y * cw + x
      if (o.channel === 'y') {
        // BasicSR: float32 image / 255 → dot with float64 weights + 16 → /255 → ×255
        const r = f(rgba[i] / 255)
        const g = f(rgba[i + 1] / 255)
        const b = f(rgba[i + 2] / 255)
        out[0][p] = ((b * 24.966 + g * 128.553 + r * 65.481 + 16) / 255) * 255
      } else {
        out[0][p] = rgba[i]
        out[1][p] = rgba[i + 1]
        out[2][p] = rgba[i + 2]
      }
    }
  }
  return { data: out, w: cw, h: ch }
}

const GAUSS11: Float64Array = (() => {
  const k = new Float64Array(11)
  let s = 0
  for (let i = 0; i < 11; i++) s += k[i] = Math.exp(-((i - 5) ** 2) / (2 * 1.5 * 1.5))
  return k.map((v) => v / s)
})()

/** Separable 11×11 Gaussian, "valid" region only (BasicSR's filter2D(…)[5:-5, 5:-5]). */
function blurValid(src: Float64Array, w: number, h: number): Float64Array {
  const ow = w - 10
  const oh = h - 10
  const tmp = new Float64Array(ow * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < ow; x++) {
    let a = 0
    for (let k = 0; k < 11; k++) a += src[y * w + x + k] * GAUSS11[k]
    tmp[y * ow + x] = a
  }
  const out = new Float64Array(ow * oh)
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
    let a = 0
    for (let k = 0; k < 11; k++) a += tmp[(y + k) * ow + x] * GAUSS11[k]
    out[y * ow + x] = a
  }
  return out
}

function ssimValid(a: Float64Array, b: Float64Array, w: number, h: number): number {
  if (w < 11 || h < 11) return NaN
  const c1 = (0.01 * 255) ** 2
  const c2 = (0.03 * 255) ** 2
  const mu1 = blurValid(a, w, h)
  const mu2 = blurValid(b, w, h)
  const s11 = blurValid(a.map((v) => v * v), w, h)
  const s22 = blurValid(b.map((v) => v * v), w, h)
  const s12 = blurValid(a.map((v, i) => v * b[i]), w, h)
  let sum = 0
  for (let i = 0; i < mu1.length; i++) {
    const m1 = mu1[i]
    const m2 = mu2[i]
    sum += ((2 * m1 * m2 + c1) * (2 * (s12[i] - m1 * m2) + c2)) / ((m1 * m1 + m2 * m2 + c1) * (s11[i] - m1 * m1 + (s22[i] - m2 * m2) + c2))
  }
  return sum / mu1.length
}

/**
 * PSNR and SSIM exactly as BasicSR's calculate_psnr / calculate_ssim (the code most super-
 * resolution papers report): float64, data range 255, optional Y channel and border crop.
 */
export function paperMetrics(ref: ArrayLike<number>, target: ArrayLike<number>, w: number, h: number, o: PaperOptions): { psnr: number; ssim: number } {
  const A = planes(ref, w, h, o)
  const B = planes(target, w, h, o)
  let se = 0
  let n = 0
  for (let c = 0; c < A.data.length; c++) {
    for (let i = 0; i < A.data[c].length; i++) {
      const d = A.data[c][i] - B.data[c][i]
      se += d * d
    }
    n += A.data[c].length
  }
  const mse = se / n
  const psnr = mse === 0 ? Infinity : 20 * Math.log10(255 / Math.sqrt(mse))
  let s = 0
  for (let c = 0; c < A.data.length; c++) s += ssimValid(A.data[c], B.data[c], A.w, A.h)
  return { psnr, ssim: s / A.data.length }
}
