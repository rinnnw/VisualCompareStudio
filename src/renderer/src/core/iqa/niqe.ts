/**
 * NIQE (Mittal et al., "Making a completely blind image quality analyzer", 2012), ported from
 * pyiqa 0.1.16 so the numbers match what papers report with `pyiqa.create_metric('niqe')`:
 * YIQ luma rounded to 0–255, 96×96 blocks on two scales, 36 NSS features per block, and the
 * distance to the pristine multivariate Gaussian shipped with pyiqa (niqe_params.json).
 *
 * pyiqa computes the colour conversion and the ½ bicubic resize in float32 and everything else in
 * float64; this port does the same (Math.fround on the float32 steps). Lower is better.
 */
import params from './niqe_params.json'

const f = Math.fround
const BLOCK = 96

// ---------------------------------------------------------------- math helpers

const LANCZOS = [
  0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905,
  -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7
]

/** ln Γ(x) for x > 0 (Lanczos, g = 7; relative error ~1e-15). */
export function lgamma(x: number): number {
  if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lgamma(1 - x)
  x -= 1
  let a = LANCZOS[0]
  const t = x + 7.5
  for (let i = 1; i < 9; i++) a += LANCZOS[i] / (x + i)
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a)
}

/** torch.round: halves go to the even neighbour. */
const roundHalfEven = (v: number): number => {
  const r = Math.round(v)
  return Math.abs(v - Math.trunc(v)) === 0.5 && r % 2 !== 0 ? r - 1 : r
}

// ---------------------------------------------------------------- AGGD fit

// gam = arange(0.2, 10.001, 0.001) and the generalized Gaussian ratio for each shape value.
const GAM: Float64Array = (() => {
  const n = Math.ceil((10 + 0.001 - 0.2) / 0.001)
  const g = new Float64Array(n)
  // torch.arange builds this in float32 before it is cast to float64
  for (let i = 0; i < n; i++) g[i] = f(0.2 + i * 0.001)
  return g
})()
const R_GAM: Float64Array = GAM.map((g) => Math.exp(2 * lgamma(2 / g) - (lgamma(1 / g) + lgamma(3 / g))))

/** Asymmetric generalized Gaussian parameters (alpha, beta_l, beta_r) of the values. */
export function aggd(x: ArrayLike<number>): [number, number, number] {
  let sl = 0
  let nl = 0
  let sr = 0
  let nr = 0
  let sAbs = 0
  let sSq = 0
  for (let i = 0; i < x.length; i++) {
    const v = x[i]
    const v2 = v * v
    if (v < 0) {
      sl += v2
      nl++
    } else if (v > 0) {
      sr += v2
      nr++
    }
    sAbs += Math.abs(v)
    sSq += v2
  }
  const leftStd = Math.sqrt(sl / nl)
  const rightStd = Math.sqrt(sr / nr)
  const gh = leftStd / rightStd
  const n = x.length
  const rhat = (sAbs / n) ** 2 / (sSq / n)
  const rn = (rhat * (gh ** 3 + 1) * (gh + 1)) / (gh ** 2 + 1) ** 2
  // argmin |r_gam − rn| (first minimum, like torch). A NaN ratio (all values on one side) gives
  // index 0 like torch, so alpha stays finite while the betas carry the NaN.
  let best = 0
  let bestD = Infinity
  for (let i = 0; i < R_GAM.length; i++) {
    const d = Math.abs(R_GAM[i] - rn)
    if (d < bestD) {
      bestD = d
      best = i
    }
  }
  const alpha = GAM[best]
  const k = Math.sqrt(Math.exp(lgamma(1 / alpha) - lgamma(3 / alpha)))
  return [alpha, leftStd * k, rightStd * k]
}

const SHIFTS: [number, number][] = [
  [0, 1],
  [1, 0],
  [1, 1],
  [1, -1]
]

/** 18 features of one normalised block (pyiqa compute_feature). */
export function blockFeatures(block: Float64Array, bw: number, bh: number, out: number[]): void {
  const [a0, bl0, br0] = aggd(block)
  out.push(a0, (bl0 + br0) / 2)
  const prod = new Float64Array(block.length)
  for (const [dy, dx] of SHIFTS) {
    // torch.roll(block, (dy, dx)): shifted[y][x] = block[y − dy][x − dx], wrapping around
    for (let y = 0; y < bh; y++) {
      const sy = (((y - dy) % bh) + bh) % bh
      for (let x = 0; x < bw; x++) {
        const sx = (((x - dx) % bw) + bw) % bw
        prod[y * bw + x] = block[y * bw + x] * block[sy * bw + sx]
      }
    }
    const [a, bl, br] = aggd(prod)
    const mean = (br - bl) * Math.exp(lgamma(2 / a) - lgamma(1 / a))
    out.push(a, mean, bl, br)
  }
}

// ---------------------------------------------------------------- image ops

/** fspecial('gaussian', 7, 7/6), cast to float32 like pyiqa. */
const GAUSS7: Float64Array = (() => {
  const s = 7 / 6
  const k = new Float64Array(49)
  let max = 0
  for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) max = Math.max(max, (k[(y + 3) * 7 + x + 3] = Math.exp(-(x * x + y * y) / (2 * s * s))))
  let sum = 0
  for (let i = 0; i < 49; i++) {
    if (k[i] < 2.220446049250313e-16 * max) k[i] = 0
    sum += k[i]
  }
  for (let i = 0; i < 49; i++) k[i] = f(k[i] / sum)
  return k
})()

/** 7×7 Gaussian filter with replicate padding (imfilter, padding='replicate'). */
function filter7(src: Float64Array, w: number, h: number): Float64Array {
  const out = new Float64Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let acc = 0
      for (let ky = 0; ky < 7; ky++) {
        const yy = Math.min(h - 1, Math.max(0, y + ky - 3)) * w
        for (let kx = 0; kx < 7; kx++) acc += src[yy + Math.min(w - 1, Math.max(0, x + kx - 3))] * GAUSS7[ky * 7 + kx]
      }
      out[y * w + x] = acc
    }
  }
  return out
}

/** (img − μ) / (σ + 1) with local Gaussian statistics (normalize_img_with_gauss). */
function normalize(img: Float64Array, w: number, h: number): Float64Array {
  const sq = img.map((v) => v * v)
  const mu = filter7(img, w, h)
  const s2 = filter7(sq, w, h)
  const out = new Float64Array(w * h)
  for (let i = 0; i < out.length; i++) {
    const sigma = Math.sqrt(Math.abs(s2[i] - mu[i] * mu[i]) + 2.220446049250313e-16)
    out[i] = (img[i] - mu[i]) / (sigma + 1)
  }
  return out
}

/** Weights of MATLAB's antialiased bicubic ½ downscale (imresize(…, 0.5)): 10 taps, in float32. */
const HALF_TAPS: number[] = (() => {
  const cubic = (x: number): number => {
    const ax = f(Math.abs(x))
    const ax2 = f(ax * ax)
    const ax3 = f(ax * ax2)
    const a = -0.5
    if (ax <= 1) return f(f(f((a + 2) * ax3) - f((a + 3) * ax2)) + 1)
    if (ax <= 2) return f(f(f(f(a * ax3) - f(5 * a * ax2)) + f(8 * a * ax)) - 4 * a)
    return 0
  }
  const w = Array.from({ length: 10 }, (_, i) => cubic(f(f(4.5 - i) * 0.5)))
  let s = 0
  for (const v of w) s = f(s + v)
  return w.map((v) => f(v / s))
})()

/** One axis of the ½ resize with MATLAB "reflect" padding (edge pixels repeated). */
function halve1d(get: (i: number) => number, n: number, out: (i: number, v: number) => void): void {
  const m = Math.ceil(n / 2)
  const at = (j: number): number => (j < 0 ? get(-j - 1) : j >= n ? get(2 * n - j - 1) : get(j))
  for (let p = 0; p < m; p++) {
    let acc = 0
    for (let k = 0; k < 10; k++) acc = f(acc + f(at(2 * p - 4 + k) * HALF_TAPS[k]))
    out(p, acc)
  }
}

/** imresize(img/255, 0.5)·255 as pyiqa does it (float32 internally). */
function halve(img: Float64Array, w: number, h: number): { img: Float64Array; w: number; h: number } {
  const h2 = Math.ceil(h / 2)
  const w2 = Math.ceil(w / 2)
  const src = Float32Array.from(img, (v) => v / 255)
  const tmp = new Float32Array(w * h2)
  for (let x = 0; x < w; x++) halve1d((i) => src[i * w + x], h, (i, v) => (tmp[i * w + x] = v))
  const out = new Float64Array(w2 * h2)
  for (let y = 0; y < h2; y++) halve1d((i) => tmp[y * w + i], w, (i, v) => (out[y * w2 + i] = v * 255))
  return { img: out, w: w2, h: h2 }
}

// ---------------------------------------------------------------- linear algebra

/** Pseudo-inverse of a symmetric matrix via Jacobi eigen-decomposition. */
function pinvSym(a: Float64Array, n: number): Float64Array {
  const A = Float64Array.from(a)
  const V = new Float64Array(n * n)
  for (let i = 0; i < n; i++) V[i * n + i] = 1
  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += A[p * n + q] ** 2
    if (off < 1e-30) break
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        const apq = A[p * n + q]
        if (Math.abs(apq) < 1e-300) continue
        const theta = (A[q * n + q] - A[p * n + p]) / (2 * apq)
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1))
        const c = 1 / Math.sqrt(t * t + 1)
        const s = t * c
        for (let k = 0; k < n; k++) {
          const akp = A[k * n + p]
          const akq = A[k * n + q]
          A[k * n + p] = c * akp - s * akq
          A[k * n + q] = s * akp + c * akq
        }
        for (let k = 0; k < n; k++) {
          const apk = A[p * n + k]
          const aqk = A[q * n + k]
          A[p * n + k] = c * apk - s * aqk
          A[q * n + k] = s * apk + c * aqk
        }
        for (let k = 0; k < n; k++) {
          const vkp = V[k * n + p]
          const vkq = V[k * n + q]
          V[k * n + p] = c * vkp - s * vkq
          V[k * n + q] = s * vkp + c * vkq
        }
      }
    }
  }
  const ev = Array.from({ length: n }, (_, i) => A[i * n + i])
  const tol = n * 2.220446049250313e-16 * Math.max(...ev.map(Math.abs))
  const out = new Float64Array(n * n)
  for (let k = 0; k < n; k++) {
    if (Math.abs(ev[k]) <= tol) continue
    const inv = 1 / ev[k]
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) out[i * n + j] += V[i * n + k] * inv * V[j * n + k]
  }
  return out
}

// ---------------------------------------------------------------- NIQE

/** pyiqa's luma: YIQ Y of RGB in [0,1] (float32), ×255, rounded. */
export function niqeGray(rgba: ArrayLike<number>, w: number, h: number): Float64Array {
  const out = new Float64Array(w * h)
  const c0 = f(0.299)
  const c1 = f(0.587)
  const c2 = f(0.114)
  for (let p = 0, i = 0; p < out.length; p++, i += 4) {
    const r = f(rgba[i] / 255)
    const g = f(rgba[i + 1] / 255)
    const b = f(rgba[i + 2] / 255)
    const y = f(f(f(r * c0) + f(g * c1)) + f(b * c2))
    out[p] = roundHalfEven(f(y * 255))
  }
  return out
}

/** NIQE of a gray image (values 0–255). NaN when the image is smaller than one 96×96 block. */
export function niqeFromGray(gray: Float64Array, width: number, height: number): number {
  const bh = Math.floor(height / BLOCK)
  const bw = Math.floor(width / BLOCK)
  if (bh < 1 || bw < 1) return NaN
  let w = bw * BLOCK
  let h = bh * BLOCK
  let img: Float64Array = new Float64Array(w * h)
  for (let y = 0; y < h; y++) img.set(gray.subarray(y * width, y * width + w), y * w)

  const rows: number[][] = Array.from({ length: bw * bh }, () => [])
  for (const scale of [1, 2]) {
    const norm = normalize(img, w, h)
    const size = BLOCK / scale
    const block = new Float64Array(size * size)
    for (let by = 0; by < bh; by++) {
      for (let bx = 0; bx < bw; bx++) {
        for (let y = 0; y < size; y++) block.set(norm.subarray((by * size + y) * w + bx * size, (by * size + y) * w + bx * size + size), y * size)
        blockFeatures(block, size, size, rows[by * bw + bx])
      }
    }
    if (scale === 1) ({ img, w, h } = halve(img, w, h))
  }

  const d = 36
  // nanmean per feature; covariance over rows without NaN (N − 1 normalisation)
  const mu = new Float64Array(d)
  for (let j = 0; j < d; j++) {
    let s = 0
    let n = 0
    for (const r of rows) if (!Number.isNaN(r[j])) (s += r[j]), n++
    mu[j] = s / n
  }
  const clean = rows.filter((r) => r.every((v) => !Number.isNaN(v)))
  const cm = new Float64Array(d)
  for (const r of clean) for (let j = 0; j < d; j++) cm[j] += r[j] / clean.length
  const cov = new Float64Array(d * d)
  const corr = clean.length > 1 ? clean.length - 1 : 1
  for (const r of clean) for (let i = 0; i < d; i++) for (let j = 0; j < d; j++) cov[i * d + j] += ((r[i] - cm[i]) * (r[j] - cm[j])) / corr

  const sum = new Float64Array(d * d)
  for (let i = 0; i < d; i++) for (let j = 0; j < d; j++) sum[i * d + j] = (params.cov[i][j] + cov[i * d + j]) / 2
  const inv = pinvSym(sum, d)
  const diff = params.mu.map((m, j) => m - mu[j])
  let q = 0
  for (let i = 0; i < d; i++) for (let j = 0; j < d; j++) q += diff[i] * inv[i * d + j] * diff[j]
  return Math.sqrt(q)
}

/** NIQE of an RGBA image (lower is better). */
export function niqe(rgba: ArrayLike<number>, w: number, h: number): number {
  return niqeFromGray(niqeGray(rgba, w, h), w, h)
}
