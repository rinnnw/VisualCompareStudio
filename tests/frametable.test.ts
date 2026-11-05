import { describe, expect, it } from 'vitest'
import { buildFrameTable, decodeRange, frameIndexAt, type SampleLike } from '../src/renderer/src/core/frametable'

/** A GOP like x264 writes it: I P B B P B B … in decode order, with a 2-frame composition delay. */
function ibbp(count: number, timescale = 15360, fps = 30, gop = 12): SampleLike[] {
  const dur = timescale / fps
  // presentation order indices for decode order: I0 P3 B1 B2 P6 B4 B5 …
  const order: number[] = []
  for (let g = 0; g < count; g += gop) {
    const n = Math.min(gop, count - g)
    order.push(g)
    for (let i = 1; i < n; i += 3) {
      const p = Math.min(g + i + 2, g + n - 1)
      order.push(p)
      for (let b = g + i; b < p; b++) order.push(b)
    }
  }
  return order.map((pi, di) => ({
    cts: (pi + 2) * dur, // edit-list style offset
    dts: di * dur,
    duration: dur,
    is_sync: pi % gop === 0,
    offset: di * 1000,
    size: 1000
  }))
}

describe('buildFrameTable', () => {
  it('orders frames by presentation time starting at 0', () => {
    const samples = ibbp(24)
    const t = buildFrameTable(samples, 15360)
    expect(t.frames).toHaveLength(24)
    expect(t.fps).toBe(30)
    expect(t.frames[0].time).toBe(0)
    expect(t.frames[5].time).toBeCloseTo(5 / 30)
    t.frames.forEach((f, i) => expect(samples[f.decodeIndex].cts).toBeCloseTo((i + 2) * 512))
    expect(t.duration).toBeCloseTo(24 / 30)
  })

  it('detects NTSC rates', () => {
    const samples = Array.from({ length: 10 }, (_, i) => ({ cts: i * 1001, dts: i * 1001, duration: 1001, is_sync: i === 0, offset: 0, size: 1 }))
    expect(buildFrameTable(samples, 30000).fps).toBe(29.97)
  })
})

describe('fps from millisecond timestamps', () => {
  it('is not biased by rounding', () => {
    const cts = Array.from({ length: 60 }, (_, i) => Math.round((i * 1000) / 30))
    const samples = cts.map((c, i) => ({ cts: c, dts: c, duration: (cts[i + 1] ?? c + 33) - c, is_sync: i === 0, offset: 0, size: 1 }))
    expect(buildFrameTable(samples, 1000).fps).toBe(30)
  })
  it('maps N/fps to frame N despite rounded starts', () => {
    const cts = Array.from({ length: 60 }, (_, i) => Math.round((i * 1000) / 30))
    const samples = cts.map((c, i) => ({ cts: c, dts: c, duration: (cts[i + 1] ?? c + 33) - c, is_sync: i === 0, offset: 0, size: 1 }))
    const t = buildFrameTable(samples, 1000)
    for (let n = 0; n < 60; n++) expect(frameIndexAt(t, n / 30)).toBe(n)
  })
})

describe('frameIndexAt', () => {
  const t = buildFrameTable(ibbp(30), 15360)
  it('finds the frame displayed at a time', () => {
    expect(frameIndexAt(t, 0)).toBe(0)
    expect(frameIndexAt(t, 10 / 30)).toBe(10)
    expect(frameIndexAt(t, 10.5 / 30)).toBe(10)
    expect(frameIndexAt(t, 0.1 * 3)).toBe(9) // 0.30000000000000004 must not round to frame 8
    expect(frameIndexAt(t, 99)).toBe(29)
    expect(frameIndexAt(t, -1)).toBe(0)
  })
})

describe('decodeRange', () => {
  const samples = ibbp(36)
  const t = buildFrameTable(samples, 15360)

  it('starts at the preceding keyframe', () => {
    const r = decodeRange(t, samples, 15, 0)
    expect(samples[r.start].is_sync).toBe(true)
    expect(r.start).toBe(12)
  })

  it('feeds every sample needed to present frame k and the lookahead', () => {
    for (let k = 0; k < 36; k++) {
      const r = decodeRange(t, samples, k, 4)
      for (let i = k; i <= Math.min(35, k + 4); i++) {
        const di = t.frames[i].decodeIndex
        expect(di).toBeGreaterThanOrEqual(r.start)
        expect(di).toBeLessThanOrEqual(r.end)
      }
    }
  })
})
