import { describe, expect, it, vi } from 'vitest'

// The engine module pulls in workers and the DOM; the pure helpers don't need them.
vi.mock('../src/renderer/src/core/metrics.worker?worker&inline', () => ({ default: class {} }))
vi.mock('../src/renderer/src/core/iqa/client', () => ({ iqa: {}, fillUncovered: () => undefined }))
vi.mock('../src/renderer/src/core/pixels', () => ({}))
vi.mock('../src/renderer/src/core/media', () => ({ exactRegistry: new Map(), mediaRegistry: new Map() }))
vi.mock('../src/renderer/src/core/frameReader', () => ({}))
vi.mock('../src/renderer/src/core/scene', () => ({}))
vi.mock('../src/renderer/src/store', () => ({ masterFps: () => 30 }))

const { summarize, videoMetricsCsv } = await import('../src/renderer/src/core/videoMetrics')

describe('video metric summaries', () => {
  it('ignores gaps, keeps identical frames out of the mean, finds the worst frame', () => {
    const times = [0, 0.04, 0.08, 0.12, 0.16]
    expect(summarize([30, NaN, Infinity, 20, 40], times, 'psnr')).toEqual({ mean: 30, min: 20, max: Infinity, worstTime: 0.12, count: 3 })
    // lower is better: the worst is the largest
    expect(summarize([0.1, 0.3, 0.2, NaN, NaN], times, 'lpips')?.worstTime).toBe(0.04)
    expect(summarize([NaN, NaN], times, 'ssim')).toBeNull()
  })

  it('exports one row per measured frame', () => {
    const csv = videoMetricsCsv(
      {
        referenceId: 'r',
        trackIds: ['a', 'b'],
        times: [0, 0.5],
        series: { a: { psnr: [30, Infinity] }, b: { psnr: [NaN, 25.5] } },
        width: 4,
        height: 4,
        options: { stride: 1, metrics: { psnr: true, ssim: false, lpips: false, de: false } },
        total: 2,
        done: true
      },
      (id) => (id === 'a' ? 'A, x' : 'B')
    )
    expect(csv).toBe('time,"A, x PSNR",B PSNR\n0.000000,30,\n0.500000,inf,25.5\n')
  })
})
