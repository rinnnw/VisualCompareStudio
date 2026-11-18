// Automatic image registration: finds the similarity transform (scale, rotation, translation)
// that maps a reference image onto a target image showing the same content (resized, cropped,
// shifted, slightly rotated, re-encoded or colour-graded). Pure TypeScript, no DOM, so it runs in
// a worker and in unit tests.
//
// Pipeline: grayscale → pyramid → Harris keypoints with intensity-centroid orientation →
// rotated, mean/variance-normalised patch descriptors (NCC) → mutual best matches with a ratio
// test → RANSAC similarity → coarse-to-fine Gauss–Newton refinement of the geometry together with
// a gain/offset photometric model → NCC score of the result.

import { type Affine } from './alignmath'
import { t as tr } from '../../../shared/i18n'

export interface Gray {
  w: number
  h: number
  data: Float32Array
}

export interface Bounds {
  x0: number
  y0: number
  x1: number // exclusive
  y1: number
}

export function toGray(rgba: Uint8ClampedArray, w: number, h: number): Gray {
  const data = new Float32Array(w * h)
  for (let i = 0, p = 0; p < data.length; i += 4, p++) data[p] = 0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2]
  return { w, h, data }
}

function kernel(sigma: number): Float32Array {
  const r = Math.max(1, Math.ceil(sigma * 3))
  const k = new Float32Array(2 * r + 1)
  let s = 0
  for (let i = -r; i <= r; i++) s += k[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma))
  for (let i = 0; i < k.length; i++) k[i] /= s
  return k
}

export function blur(g: Gray, sigma: number): Gray {
  const k = kernel(sigma)
  const r = (k.length - 1) >> 1
  const { w, h } = g
  const tmp = new Float32Array(w * h)
  const out = new Float32Array(w * h)
  const src = g.data
  // Horizontal pass: clamp only near the edges, plain loop in the interior.
  for (let y = 0; y < h; y++) {
    const row = y * w
    for (let x = 0; x < w; x++) {
      let a = 0
      if (x >= r && x < w - r) {
        for (let i = -r, o = row + x - r; i <= r; i++, o++) a += src[o] * k[i + r]
      } else {
        for (let i = -r; i <= r; i++) a += src[row + Math.min(w - 1, Math.max(0, x + i))] * k[i + r]
      }
      tmp[row + x] = a
    }
  }
  for (let y = 0; y < h; y++) {
    const interior = y >= r && y < h - r
    for (let x = 0; x < w; x++) {
      let a = 0
      if (interior) {
        for (let i = -r, o = (y - r) * w + x; i <= r; i++, o += w) a += tmp[o] * k[i + r]
      } else {
        for (let i = -r; i <= r; i++) a += tmp[Math.min(h - 1, Math.max(0, y + i)) * w + x] * k[i + r]
      }
      out[y * w + x] = a
    }
  }
  return { w, h, data: out }
}

/** Bilinear sample with pixel centres at integer coordinates; clamps at the borders. */
export function sample(g: Gray, x: number, y: number): number {
  const x0 = Math.max(0, Math.min(g.w - 1, Math.floor(x)))
  const y0 = Math.max(0, Math.min(g.h - 1, Math.floor(y)))
  const x1 = Math.min(g.w - 1, x0 + 1)
  const y1 = Math.min(g.h - 1, y0 + 1)
  const fx = Math.max(0, Math.min(1, x - x0))
  const fy = Math.max(0, Math.min(1, y - y0))
  const d = g.data
  const a = d[y0 * g.w + x0] + (d[y0 * g.w + x1] - d[y0 * g.w + x0]) * fx
  const b = d[y1 * g.w + x0] + (d[y1 * g.w + x1] - d[y1 * g.w + x0]) * fx
  return a + (b - a) * fy
}

/** Area-averaging downscale by `f` (< 1). */
export function resize(g: Gray, f: number): Gray {
  const w = Math.max(1, Math.round(g.w * f))
  const h = Math.max(1, Math.round(g.h * f))
  const src = f < 0.75 ? blur(g, 0.5 / f - 0.5) : g
  const data = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = sample(src, (x + 0.5) / f - 0.5, (y + 0.5) / f - 0.5)
  return { w, h, data }
}

/** Region inside letterbox / pillarbox bars: trims near-black rows and columns from the edges. */
export function contentBounds(g: Gray, threshold = 14): Bounds {
  const { w, h, data } = g
  const rowMean = (y: number): number => {
    let s = 0
    for (let x = 0; x < w; x++) s += data[y * w + x]
    return s / w
  }
  const colMean = (x: number, y0: number, y1: number): number => {
    let s = 0
    for (let y = y0; y < y1; y++) s += data[y * w + x]
    return s / Math.max(1, y1 - y0)
  }
  let y0 = 0
  let y1 = h
  while (y0 < h - 1 && rowMean(y0) < threshold) y0++
  while (y1 > y0 + 1 && rowMean(y1 - 1) < threshold) y1--
  let x0 = 0
  let x1 = w
  while (x0 < w - 1 && colMean(x0, y0, y1) < threshold) x0++
  while (x1 > x0 + 1 && colMean(x1 - 1, y0, y1) < threshold) x1--
  // Don't treat a genuinely dark image as all border.
  if ((x1 - x0) * (y1 - y0) < w * h * 0.2) return { x0: 0, y0: 0, x1: w, y1: h }
  return { x0, y0, x1, y1 }
}

export interface Keypoint {
  /** Level-0 coordinates. */
  x: number
  y: number
  angle: number
  desc: Float32Array
}

const DESC_N = 8
const DESC_STEP = 2.5
const DESC_R = 12 // keep this far from the level's edges

function gradients(g: Gray): { gx: Float32Array; gy: Float32Array } {
  const { w, h, data } = g
  const gx = new Float32Array(w * h)
  const gy = new Float32Array(w * h)
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      gx[i] = (data[i + 1] - data[i - 1]) * 0.5
      gy[i] = (data[i + w] - data[i - w]) * 0.5
    }
  return { gx, gy }
}

function harrisPoints(level: Gray, max: number, keep: (x: number, y: number) => boolean): { x: number; y: number }[] {
  const { w, h } = level
  const { gx, gy } = gradients(level)
  const xx = new Float32Array(w * h)
  const yy = new Float32Array(w * h)
  const xy = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) {
    xx[i] = gx[i] * gx[i]
    yy[i] = gy[i] * gy[i]
    xy[i] = gx[i] * gy[i]
  }
  const sxx = blur({ w, h, data: xx }, 1.5).data
  const syy = blur({ w, h, data: yy }, 1.5).data
  const sxy = blur({ w, h, data: xy }, 1.5).data
  const R = new Float32Array(w * h)
  let maxR = 0
  for (let i = 0; i < w * h; i++) {
    const det = sxx[i] * syy[i] - sxy[i] * sxy[i]
    const tr = sxx[i] + syy[i]
    R[i] = det - 0.04 * tr * tr
    if (R[i] > maxR) maxR = R[i]
  }
  const cand: { x: number; y: number; r: number }[] = []
  const thr = maxR * 1e-4
  for (let y = DESC_R + 1; y < h - DESC_R - 1; y++)
    for (let x = DESC_R + 1; x < w - DESC_R - 1; x++) {
      const v = R[y * w + x]
      if (v <= thr) continue
      let isMax = true
      for (let dy = -3; dy <= 3 && isMax; dy++)
        for (let dx = -3; dx <= 3; dx++) {
          if ((dx || dy) && R[(y + dy) * w + x + dx] >= v) {
            isMax = false
            break
          }
        }
      if (isMax && keep(x, y)) cand.push({ x, y, r: v })
    }
  cand.sort((a, b) => b.r - a.r)
  return cand.slice(0, max)
}

/** Keypoints over a pyramid (factor 1/√2), with orientation and a 64-D normalised descriptor. */
export function detect(g: Gray, bounds: Bounds, maxPoints = 1200): Keypoint[] {
  // Each level is resampled from the previous one (cheap: small anti-alias blur per step).
  const levels: { img: Gray; s: number }[] = [{ img: g, s: 1 }]
  while (Math.min(levels.at(-1)!.img.w, levels.at(-1)!.img.h) * Math.SQRT1_2 >= 48 && levels.length < 8) {
    const prev = levels.at(-1)!
    const img = resize(prev.img, Math.SQRT1_2)
    levels.push({ img, s: img.w / g.w })
  }
  const totalArea = levels.reduce((a, l) => a + l.img.w * l.img.h, 0)
  const out: Keypoint[] = []
  for (const { img, s } of levels) {
    const sx = img.w / g.w
    const sy = img.h / g.h
    const budget = Math.max(40, Math.round((maxPoints * img.w * img.h) / totalArea))
    const inside = (x: number, y: number): boolean => {
      const X = x / sx
      const Y = y / sy
      const m = DESC_R / s
      return X >= bounds.x0 + m && X < bounds.x1 - m && Y >= bounds.y0 + m && Y < bounds.y1 - m
    }
    const smooth = blur(img, 1.2)
    for (const p of harrisPoints(smooth, budget, inside)) {
      // intensity-centroid orientation
      let m10 = 0
      let m01 = 0
      for (let dy = -9; dy <= 9; dy++)
        for (let dx = -9; dx <= 9; dx++) {
          if (dx * dx + dy * dy > 81) continue
          const v = smooth.data[(p.y + dy) * img.w + p.x + dx]
          m10 += dx * v
          m01 += dy * v
        }
      const angle = Math.atan2(m01, m10)
      const c = Math.cos(angle)
      const sn = Math.sin(angle)
      const desc = new Float32Array(DESC_N * DESC_N)
      let mean = 0
      for (let j = 0, k = 0; j < DESC_N; j++)
        for (let i = 0; i < DESC_N; i++, k++) {
          const dx = (i - (DESC_N - 1) / 2) * DESC_STEP
          const dy = (j - (DESC_N - 1) / 2) * DESC_STEP
          desc[k] = sample(smooth, p.x + c * dx - sn * dy, p.y + sn * dx + c * dy)
          mean += desc[k]
        }
      mean /= desc.length
      let norm = 0
      for (let k = 0; k < desc.length; k++) {
        desc[k] -= mean
        norm += desc[k] * desc[k]
      }
      norm = Math.sqrt(norm)
      if (norm < 1e-3 * desc.length) continue // flat patch
      for (let k = 0; k < desc.length; k++) desc[k] /= norm
      out.push({ x: p.x / sx, y: p.y / sy, angle, desc })
    }
  }
  return out
}

export interface Match {
  a: Keypoint
  b: Keypoint
  score: number
}

/** Mutual nearest neighbours by NCC, with Lowe's ratio test. */
export function matchKeypoints(A: Keypoint[], B: Keypoint[], ratio = 0.85, minScore = 0.65): Match[] {
  if (!A.length || !B.length) return []
  const bestB = new Int32Array(A.length).fill(-1)
  const bestA = new Int32Array(B.length).fill(-1)
  const bestAScore = new Float32Array(B.length).fill(-2)
  const scores = new Float32Array(A.length)
  const ok = new Uint8Array(A.length)
  const n = A[0].desc.length
  for (let i = 0; i < A.length; i++) {
    const da = A[i].desc
    let s1 = -2
    let s2 = -2
    let j1 = -1
    for (let j = 0; j < B.length; j++) {
      const db = B[j].desc
      let s = 0
      for (let k = 0; k < n; k++) s += da[k] * db[k]
      if (s > s1) {
        s2 = s1
        s1 = s
        j1 = j
      } else if (s > s2) s2 = s
      if (s > bestAScore[j]) {
        bestAScore[j] = s
        bestA[j] = i
      }
    }
    bestB[i] = j1
    scores[i] = s1
    // ratio test on the descriptor distance √(2 − 2·ncc)
    const d1 = Math.sqrt(Math.max(0, 2 - 2 * s1))
    const d2 = Math.sqrt(Math.max(0, 2 - 2 * s2))
    ok[i] = s1 >= minScore && d1 < ratio * d2 ? 1 : 0
  }
  const out: Match[] = []
  for (let i = 0; i < A.length; i++) if (ok[i] && bestA[bestB[i]] === i) out.push({ a: A[i], b: B[bestB[i]], score: scores[i] })
  return out
}

/** Similarity in pixel space: x' = a·x − b·y + tx, y' = b·x + a·y + ty. */
export interface Similarity {
  a: number
  b: number
  tx: number
  ty: number
}

export function applySim(s: Similarity, x: number, y: number): [number, number] {
  return [s.a * x - s.b * y + s.tx, s.b * x + s.a * y + s.ty]
}

/** Least-squares similarity (or scale + translation when `rotation` is false). */
export function fitSimilarity(pts: { x: number; y: number; X: number; Y: number }[], rotation: boolean): Similarity | null {
  const n = pts.length
  if (n < 2) return null
  let mx = 0
  let my = 0
  let mX = 0
  let mY = 0
  for (const p of pts) {
    mx += p.x
    my += p.y
    mX += p.X
    mY += p.Y
  }
  mx /= n
  my /= n
  mX /= n
  mY /= n
  let pp = 0
  let dot = 0
  let cross = 0
  for (const p of pts) {
    const x = p.x - mx
    const y = p.y - my
    const X = p.X - mX
    const Y = p.Y - mY
    pp += x * x + y * y
    dot += x * X + y * Y
    cross += x * Y - y * X
  }
  if (pp < 1e-9) return null
  const a = dot / pp
  const b = rotation ? cross / pp : 0
  return { a, b, tx: mX - (a * mx - b * my), ty: mY - (b * mx + a * my) }
}

/** Deterministic PRNG so results (and tests) are reproducible. */
function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

export function ransacSimilarity(
  matches: Match[],
  rotation: boolean,
  threshold: number,
  iterations = 3000
): { sim: Similarity; inliers: Match[] } | null {
  if (matches.length < 3) return null
  const rand = rng(12345)
  const pts = matches.map((m) => ({ x: m.a.x, y: m.a.y, X: m.b.x, Y: m.b.y }))
  let best: { sim: Similarity; count: number } | null = null
  const t2 = threshold * threshold
  for (let it = 0; it < iterations; it++) {
    const i = Math.floor(rand() * pts.length)
    let j = Math.floor(rand() * pts.length)
    if (j === i) j = (j + 1) % pts.length
    const sim = fitSimilarity([pts[i], pts[j]], rotation)
    if (!sim) continue
    const scale = Math.hypot(sim.a, sim.b)
    if (scale < 0.05 || scale > 20) continue
    let count = 0
    for (const p of pts) {
      const [X, Y] = applySim(sim, p.x, p.y)
      if ((X - p.X) ** 2 + (Y - p.Y) ** 2 < t2) count++
    }
    if (!best || count > best.count) best = { sim, count }
  }
  if (!best || best.count < 3) return null
  let sim = best.sim
  let inliers: Match[] = []
  for (let round = 0; round < 3; round++) {
    inliers = matches.filter((m) => {
      const [X, Y] = applySim(sim, m.a.x, m.a.y)
      return (X - m.b.x) ** 2 + (Y - m.b.y) ** 2 < t2
    })
    const refit = fitSimilarity(
      inliers.map((m) => ({ x: m.a.x, y: m.a.y, X: m.b.x, Y: m.b.y })),
      rotation
    )
    if (!refit) break
    sim = refit
  }
  return { sim, inliers }
}

/** Solves the n×n system H·x = g in place (Gaussian elimination with partial pivoting). */
function solve(H: Float64Array, g: Float64Array, n: number): Float64Array | null {
  const A = Float64Array.from(H)
  const b = Float64Array.from(g)
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r * n + c]) > Math.abs(A[p * n + c])) p = r
    if (Math.abs(A[p * n + c]) < 1e-12) return null
    if (p !== c) {
      for (let k = 0; k < n; k++) [A[c * n + k], A[p * n + k]] = [A[p * n + k], A[c * n + k]]
      ;[b[c], b[p]] = [b[p], b[c]]
    }
    for (let r = c + 1; r < n; r++) {
      const f = A[r * n + c] / A[c * n + c]
      for (let k = c; k < n; k++) A[r * n + k] -= f * A[c * n + k]
      b[r] -= f * b[c]
    }
  }
  const x = new Float64Array(n)
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r]
    for (let k = r + 1; k < n; k++) s -= A[r * n + k] * x[k]
    x[r] = s / A[r * n + r]
  }
  return x
}

/**
 * Gauss–Newton refinement of the similarity together with a gain/offset photometric model,
 * coarse-to-fine. Minimises Σ ρ(g·T(W(x)) + o − R(x)) over the strongest-gradient reference pixels
 * (Huber ρ), which makes it robust to brightness / contrast changes and small occlusions.
 */
export function refine(
  ref: Gray,
  tgt: Gray,
  refBounds: Bounds,
  tgtBounds: Bounds,
  init: Similarity,
  rotation: boolean
): { sim: Similarity; ncc: number; overlap: number } {
  let sim = { ...init }
  const levels = [0.25, 0.5, 1].filter((f) => Math.min(ref.w, ref.h) * f >= 40)
  for (const f of levels) {
    const R = f === 1 ? blur(ref, 0.8) : blur(resize(ref, f), 0.8)
    const T = f === 1 ? blur(tgt, 0.8) : blur(resize(tgt, f), 0.8)
    const fx = T.w / tgt.w // same factor for both, up to rounding
    const { gx, gy } = gradients(T)
    const GX = { w: T.w, h: T.h, data: gx }
    const GY = { w: T.w, h: T.h, data: gy }
    // Use the strongest-gradient reference pixels inside its content bounds (≈ top 20 000). The
    // cut-off comes from a sampled percentile instead of sorting every pixel.
    const rg = gradients(R)
    const rb = { x0: refBounds.x0 * f + 2, y0: refBounds.y0 * f + 2, x1: refBounds.x1 * f - 2, y1: refBounds.y1 * f - 2 }
    const inBounds: number[] = []
    for (let y = Math.ceil(rb.y0); y < rb.y1; y++) for (let x = Math.ceil(rb.x0); x < rb.x1; x++) inBounds.push(y * R.w + x)
    const mag = (i: number): number => rg.gx[i] ** 2 + rg.gy[i] ** 2
    const want = 20000
    let pts = inBounds
    if (inBounds.length > want) {
      const stride = Math.max(1, Math.floor(inBounds.length / 4000))
      const sampled: number[] = []
      for (let k = 0; k < inBounds.length; k += stride) sampled.push(mag(inBounds[k]))
      sampled.sort((p, q) => q - p)
      const cut = sampled[Math.min(sampled.length - 1, Math.floor((want / inBounds.length) * sampled.length))]
      pts = inBounds.filter((i) => mag(i) >= cut)
    }
    const tb = { x0: tgtBounds.x0 * fx + 1, y0: tgtBounds.y0 * fx + 1, x1: tgtBounds.x1 * fx - 2, y1: tgtBounds.y1 * fx - 2 }
    // similarity at this level: translation scales with the level, a/b don't
    let s: Similarity = { a: sim.a, b: sim.b, tx: sim.tx * f, ty: sim.ty * f }
    let gain = 1
    let off = 0
    const n = rotation ? 6 : 5
    for (let it = 0; it < 25; it++) {
      const H = new Float64Array(n * n)
      const g = new Float64Array(n)
      const J = new Float64Array(n)
      let used = 0
      for (const i of pts) {
        const x = i % R.w
        const y = (i / R.w) | 0
        const [X, Y] = applySim(s, x, y)
        if (X < tb.x0 || Y < tb.y0 || X > tb.x1 || Y > tb.y1) continue
        const t = sample(T, X, Y)
        const r = gain * t + off - R.data[i]
        const w = Math.abs(r) < 12 ? 1 : 12 / Math.abs(r) // Huber
        const tgx = gain * sample(GX, X, Y)
        const tgy = gain * sample(GY, X, Y)
        let k = 0
        J[k++] = tgx * x + tgy * y // ∂/∂a
        if (rotation) J[k++] = -tgx * y + tgy * x // ∂/∂b
        J[k++] = tgx // ∂/∂tx
        J[k++] = tgy // ∂/∂ty
        J[k++] = t // ∂/∂gain
        J[k++] = 1 // ∂/∂offset
        for (let p = 0; p < n; p++) {
          g[p] -= w * J[p] * r
          for (let q = p; q < n; q++) H[p * n + q] += w * J[p] * J[q]
        }
        used++
      }
      if (used < 50) break
      for (let p = 0; p < n; p++) for (let q = 0; q < p; q++) H[p * n + q] = H[q * n + p]
      for (let p = 0; p < n; p++) H[p * n + p] *= 1.0001 // tiny damping
      const d = solve(H, g, n)
      if (!d || d.some((v) => !Number.isFinite(v))) break
      let k = 0
      const da = d[k++]
      const db = rotation ? d[k++] : 0
      const dtx = d[k++]
      const dty = d[k++]
      gain += d[k++]
      off += d[k++]
      s = { a: s.a + da, b: s.b + db, tx: s.tx + dtx, ty: s.ty + dty }
      if (Math.abs(dtx) < 0.005 && Math.abs(dty) < 0.005 && Math.abs(da) < 1e-6 && Math.abs(db) < 1e-6) break
    }
    sim = { a: s.a, b: s.b, tx: s.tx / f, ty: s.ty / f }
  }

  // Score: NCC between reference and warped target over the reference content inside the target.
  const step = Math.max(1, Math.floor(Math.sqrt((ref.w * ref.h) / 60000)))
  let n = 0
  let inside = 0
  let total = 0
  let sr = 0
  let st = 0
  let srr = 0
  let stt = 0
  let srt = 0
  for (let y = refBounds.y0; y < refBounds.y1; y += step)
    for (let x = refBounds.x0; x < refBounds.x1; x += step) {
      total++
      const [X, Y] = applySim(sim, x, y)
      if (X < tgtBounds.x0 || Y < tgtBounds.y0 || X > tgtBounds.x1 - 1 || Y > tgtBounds.y1 - 1) continue
      inside++
      const r = ref.data[y * ref.w + x]
      const t = sample(tgt, X, Y)
      sr += r
      st += t
      srr += r * r
      stt += t * t
      srt += r * t
      n++
    }
  const cov = srt / n - (sr / n) * (st / n)
  const vr = srr / n - (sr / n) ** 2
  const vt = stt / n - (st / n) ** 2
  const ncc = n > 10 && vr > 1e-6 && vt > 1e-6 ? cov / Math.sqrt(vr * vt) : 0
  return { sim, ncc, overlap: total ? inside / total : 0 }
}

export interface AlignResult {
  ok: boolean
  /** Normalised reference → target affine (see alignmath.ts). */
  m: Affine
  /** NCC of the aligned images over their overlap (−1…1). */
  score: number
  /** Share of the reference content covered by the target. */
  overlap: number
  matches: number
  inliers: number
  /** Target content rectangle (normalised x0, y0, x1, y1) inside letterbox / pillarbox bars. */
  clip: [number, number, number, number]
  reason?: string
}

/** Converts a pixel-space similarity between images of the given sizes to a normalised affine. */
export function simToAffine(s: Similarity, ref: { w: number; h: number }, tgt: { w: number; h: number }): Affine {
  // pixel centres: x_px = u·W − 0.5
  const map = (u: number, v: number): [number, number] => {
    const [X, Y] = applySim(s, u * ref.w - 0.5, v * ref.h - 0.5)
    return [(X + 0.5) / tgt.w, (Y + 0.5) / tgt.h]
  }
  const [c0, f0] = map(0, 0)
  const [c1, f1] = map(1, 0)
  const [c2, f2] = map(0, 1)
  return [c1 - c0, c2 - c0, c0, f1 - f0, f2 - f0, f0]
}

export interface AlignOptions {
  /** Estimate rotation too (similarity); otherwise scale + translation only. */
  rotation?: boolean
}

/** Estimates how `tgt` maps onto `ref`. Both are grayscale images of roughly ≤ 1000 px. */
export function estimateAlignment(ref: Gray, tgt: Gray, opts: AlignOptions = {}): AlignResult {
  const rotation = opts.rotation ?? true
  const fail = (reason: string, extra: Partial<AlignResult> = {}): AlignResult => ({
    ok: false,
    m: [1, 0, 0, 0, 1, 0],
    score: 0,
    overlap: 0,
    matches: 0,
    inliers: 0,
    clip: [0, 0, 1, 1],
    reason,
    ...extra
  })
  const rb = contentBounds(ref)
  const tb = contentBounds(tgt)
  const ka = detect(ref, rb)
  const kb = detect(tgt, tb)
  if (ka.length < 8 || kb.length < 8) return fail(tr('alignErrors.fewFeatures'))
  const matches = matchKeypoints(ka, kb)
  const threshold = Math.max(2.5, 0.006 * Math.max(tgt.w, tgt.h))
  const r = ransacSimilarity(matches, rotation, threshold)
  if (!r || r.inliers.length < 6) return fail(tr('alignErrors.noMatch'), { matches: matches.length, inliers: r?.inliers.length ?? 0 })
  const refined = refine(ref, tgt, rb, tb, r.sim, rotation)
  // keep the refined estimate only if it didn't wander off
  const [cx, cy] = applySim(r.sim, ref.w / 2, ref.h / 2)
  const [rx, ry] = applySim(refined.sim, ref.w / 2, ref.h / 2)
  const drift = Math.hypot(cx - rx, cy - ry)
  const sim = drift < 0.05 * Math.max(tgt.w, tgt.h) ? refined.sim : r.sim
  const result: AlignResult = {
    ok: true,
    m: simToAffine(sim, ref, tgt),
    score: refined.ncc,
    overlap: refined.overlap,
    matches: matches.length,
    inliers: r.inliers.length,
    clip: [tb.x0 / tgt.w, tb.y0 / tgt.h, tb.x1 / tgt.w, tb.y1 / tgt.h]
  }
  if (refined.ncc < 0.3) return { ...result, ok: false, reason: tr('alignErrors.lowSimilarity') }
  return result
}
