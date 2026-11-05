import { describe, expect, it } from 'vitest'
import { computeMetrics, deltaEStats, luma, psnr, ssim } from '../src/renderer/src/core/metrics'

function image(w: number, h: number, f: (x: number, y: number) => [number, number, number]): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = f(x, y)
      out.set([r, g, b, 255], (y * w + x) * 4)
    }
  return out
}

// deterministic pseudo-random texture
const rand = (x: number, y: number): number => ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1 + 1) % 1
const W = 64
const H = 48
const texture = image(W, H, (x, y) => {
  const v = 40 + 170 * rand(x, y)
  return [v, (v * 0.8 + x) % 256, (v * 0.5 + y * 2) % 256]
})

describe('psnr', () => {
  it('is infinite for identical images', () => {
    expect(psnr(texture, texture)).toBe(Infinity)
  })
  it('matches the closed form for a uniform offset', () => {
    const a = image(8, 8, () => [100, 100, 100])
    const b = image(8, 8, () => [110, 110, 110])
    expect(psnr(a, b)).toBeCloseTo(10 * Math.log10((255 * 255) / 100), 6)
  })
})

describe('ssim', () => {
  it('is 1 for identical images', () => {
    const y = luma(texture, W, H)
    expect(ssim(y, y, W, H).mean).toBeCloseTo(1, 6)
  })
  it('drops with noise and drops more with more noise', () => {
    const y = luma(texture, W, H)
    const noisy = (amt: number): Float32Array => y.map((v, i) => v + amt * (rand(i, 7) - 0.5))
    const s1 = ssim(y, noisy(20), W, H).mean
    const s2 = ssim(y, noisy(80), W, H).mean
    expect(s1).toBeLessThan(1)
    expect(s2).toBeLessThan(s1)
  })
  it('is insensitive to a tiny brightness shift but not to blur', () => {
    const y = luma(texture, W, H)
    const shifted = y.map((v) => v + 2)
    const blurred = y.map((_, i) => (y[i] + y[Math.min(y.length - 1, i + 1)] + y[Math.max(0, i - 1)]) / 3)
    expect(ssim(y, shifted, W, H).mean).toBeGreaterThan(0.99)
    expect(ssim(y, blurred, W, H).mean).toBeLessThan(0.95)
  })
  it('localises damage in the grid', () => {
    const y = luma(texture, W, H)
    const damaged = y.map((v, i) => ((i % W) < W / 2 ? v : 128))
    const { grid } = ssim(y, damaged, W, H, 2, 1)
    expect(grid[0]).toBeGreaterThan(0.95)
    expect(grid[1]).toBeLessThan(0.5)
  })
})

describe('deltaEStats', () => {
  it('is zero for identical images and positive otherwise', () => {
    expect(deltaEStats(texture, texture)).toEqual({ mean: 0, p95: 0 })
    const tinted = texture.map((v, i) => (i % 4 === 0 ? Math.min(255, v + 30) : v))
    const s = deltaEStats(texture, tinted)
    expect(s.mean).toBeGreaterThan(1)
    expect(s.p95).toBeGreaterThanOrEqual(s.mean)
  })
})

describe('masked metrics', () => {
  it('ignores pixels where either image has no data', () => {
    const b = texture.slice()
    // garbage, but transparent → excluded
    for (let i = 0; i < b.length / 2; i += 4) b.set([0, 255, 0, 0], i)
    const m = computeMetrics(texture, b, W, H)
    expect(m.psnr).toBe(Infinity)
    expect(m.deltaEMean).toBe(0)
    expect(m.coverage).toBeCloseTo(0.5, 2)
    expect(m.ssim).toBeGreaterThan(0.99)
  })
})

describe('computeMetrics', () => {
  it('bundles every metric', () => {
    const m = computeMetrics(texture, texture, W, H)
    expect(m).toMatchObject({ psnr: Infinity, deltaEMean: 0, gridCols: 8, gridRows: 6, coverage: 1 })
    expect(m.ssim).toBeCloseTo(1, 6)
    expect(m.ssimGrid).toHaveLength(48)
  })
})
