import { describe, expect, it } from 'vitest'
import { applySim, contentBounds, estimateAlignment, fitSimilarity, sample, type Gray, type Similarity } from '../src/renderer/src/core/align'
import { apply } from '../src/renderer/src/core/alignmath'

/** Deterministic "photo-like" texture: overlapping shapes of varying brightness plus fine detail. */
function texture(w: number, h: number, seed = 1): Gray {
  let s = seed
  const rand = (): number => ((s = (s * 1103515245 + 12345) >>> 0) / 2 ** 32)
  const data = new Float32Array(w * h).fill(90)
  for (let k = 0; k < 140; k++) {
    const cx = rand() * w
    const cy = rand() * h
    const r = 4 + rand() * 40
    const v = rand() * 200 - 100
    const square = rand() < 0.5
    for (let y = Math.max(0, Math.floor(cy - r)); y < Math.min(h, cy + r); y++)
      for (let x = Math.max(0, Math.floor(cx - r)); x < Math.min(w, cx + r); x++)
        if (square || (x - cx) ** 2 + (y - cy) ** 2 < r * r) data[y * w + x] += v * 0.5
  }
  for (let i = 0; i < data.length; i++) data[i] = Math.max(0, Math.min(255, data[i] + 12 * Math.sin(i * 0.37) * Math.cos(i * 0.011)))
  return { w, h, data }
}

/** Renders the target: each target pixel looks up the reference through the inverse transform. */
function warp(ref: Gray, sim: Similarity, w: number, h: number, gain = 1, offset = 0, noise = 0): Gray {
  const det = sim.a * sim.a + sim.b * sim.b
  const data = new Float32Array(w * h)
  let s = 7
  const rand = (): number => ((s = (s * 1103515245 + 12345) >>> 0) / 2 ** 32)
  for (let Y = 0; Y < h; Y++)
    for (let X = 0; X < w; X++) {
      const dx = X - sim.tx
      const dy = Y - sim.ty
      const x = (sim.a * dx + sim.b * dy) / det
      const y = (-sim.b * dx + sim.a * dy) / det
      const inside = x >= 0 && y >= 0 && x <= ref.w - 1 && y <= ref.h - 1
      data[Y * w + X] = inside ? Math.max(0, Math.min(255, gain * sample(ref, x, y) + offset + noise * (rand() - 0.5))) : 0
    }
  return { w, h, data }
}

/** Max error (in target pixels) of the estimated normalised mapping vs the ground-truth similarity. */
function maxError(m: ReturnType<typeof estimateAlignment>['m'], truth: Similarity, ref: Gray, tgt: Gray): number {
  let worst = 0
  for (const [u, v] of [[0.5, 0.5], [0.3, 0.3], [0.7, 0.3], [0.3, 0.7], [0.7, 0.7]]) {
    const [ut, vt] = apply(m, u, v)
    const [X, Y] = applySim(truth, u * ref.w - 0.5, v * ref.h - 0.5)
    worst = Math.max(worst, Math.hypot(ut * tgt.w - 0.5 - X, vt * tgt.h - 0.5 - Y))
  }
  return worst
}

const ref = texture(480, 320)

describe('fitSimilarity', () => {
  it('recovers an exact similarity from correspondences', () => {
    const truth = { a: 1.2 * Math.cos(0.1), b: 1.2 * Math.sin(0.1), tx: 5, ty: -3 }
    const pts = [[0, 0], [10, 3], [4, 9], [20, 20]].map(([x, y]) => {
      const [X, Y] = applySim(truth, x, y)
      return { x, y, X, Y }
    })
    const s = fitSimilarity(pts, true)!
    expect(s.a).toBeCloseTo(truth.a, 9)
    expect(s.b).toBeCloseTo(truth.b, 9)
    expect(s.tx).toBeCloseTo(5, 9)
  })
})

describe('contentBounds', () => {
  it('finds letterbox bars', () => {
    const g = warp(ref, { a: 1, b: 0, tx: 0, ty: 40 }, 480, 400)
    const b = contentBounds(g)
    expect(b.y0).toBeGreaterThanOrEqual(38)
    expect(b.y0).toBeLessThanOrEqual(42)
    expect(b.y1).toBeGreaterThanOrEqual(358)
    expect(b.y1).toBeLessThanOrEqual(362)
  })
})

describe('estimateAlignment', () => {
  it('returns ~identity for a re-graded copy', () => {
    const truth = { a: 1, b: 0, tx: 0, ty: 0 }
    const tgt = warp(ref, truth, 480, 320, 0.8, 25, 6)
    const r = estimateAlignment(ref, tgt)
    expect(r.ok).toBe(true)
    expect(maxError(r.m, truth, ref, tgt)).toBeLessThan(0.5)
  })

  it('finds a crop that was upscaled', () => {
    // target = 60 % crop starting at (100, 60), shown at 1.5× → x' = 1.5·(x − 100)
    const truth = { a: 1.5, b: 0, tx: -150, ty: -90 }
    const tgt = warp(ref, truth, 432, 288)
    const r = estimateAlignment(ref, tgt)
    expect(r.ok).toBe(true)
    expect(maxError(r.m, truth, ref, tgt)).toBeLessThan(0.75)
    expect(r.overlap).toBeLessThan(0.5)
  })

  it('finds rotation, scale and shift', () => {
    const ang = (4 * Math.PI) / 180
    const truth = { a: 0.8 * Math.cos(ang), b: 0.8 * Math.sin(ang), tx: 30, ty: 12 }
    const tgt = warp(ref, truth, 420, 300, 1.1, -10, 4)
    const r = estimateAlignment(ref, tgt)
    expect(r.ok).toBe(true)
    expect(maxError(r.m, truth, ref, tgt)).toBeLessThan(0.75)
    expect(r.score).toBeGreaterThan(0.9)
  })

  it('aligns through letterbox bars', () => {
    const truth = { a: 1, b: 0, tx: 0, ty: 40 }
    const tgt = warp(ref, truth, 480, 400)
    const r = estimateAlignment(ref, tgt, { rotation: false })
    expect(r.ok).toBe(true)
    expect(maxError(r.m, truth, ref, tgt)).toBeLessThan(0.5)
  })

  it('rejects unrelated images', () => {
    const r = estimateAlignment(ref, texture(480, 320, 99))
    expect(r.ok).toBe(false)
    expect(r.reason).toBeTruthy()
  })
})

describe('content clip', () => {
  it('reports the letterboxed content rectangle', () => {
    const tgt = warp(ref, { a: 1, b: 0, tx: 0, ty: 40 }, 480, 400)
    const r = estimateAlignment(ref, tgt, { rotation: false })
    expect(r.clip[0]).toBeCloseTo(0, 2)
    expect(r.clip[1]).toBeCloseTo(40 / 400, 1)
    expect(r.clip[3]).toBeCloseTo(360 / 400, 1)
  })
})
