import { describe, expect, it } from 'vitest'
import { estimateFps, formatTimecode, frameIndex, frameSeekTime, stepFrame } from '../src/renderer/src/core/time'

describe('frameSeekTime', () => {
  it('seeks to the middle of the frame containing t', () => {
    expect(frameSeekTime(0, 30, 5)).toBeCloseTo(0.5 / 30)
    expect(frameSeekTime(1, 30, 5)).toBeCloseTo(30.5 / 30)
    // exactly on a boundary that floats slightly below it
    expect(frameSeekTime(0.1 * 3, 10, 5)).toBeCloseTo(3.5 / 10)
  })
  it('clamps to the last frame', () => {
    expect(frameSeekTime(10, 30, 5)).toBeCloseTo(149.5 / 30)
  })
})

describe('stepFrame', () => {
  it('moves one frame at a time and clamps at both ends', () => {
    expect(stepFrame(0, 25, 1, 2)).toBeCloseTo(1 / 25)
    expect(stepFrame(0, 25, -1, 2)).toBe(0)
    expect(stepFrame(2, 25, 1, 2)).toBeCloseTo(49 / 25)
    let t = 0
    for (let i = 0; i < 10; i++) t = stepFrame(t, 30, 1, 5)
    expect(frameIndex(t, 30)).toBe(10)
  })
})

describe('formatTimecode', () => {
  it('formats mm:ss.ff', () => {
    expect(formatTimecode(0, 30)).toBe('00:00.00')
    expect(formatTimecode(61 + 6 / 30, 30)).toBe('01:01.06')
  })
})

describe('estimateFps', () => {
  it('snaps to common rates', () => {
    expect(estimateFps(Array(10).fill(1 / 30))).toBe(30)
    expect(estimateFps(Array(10).fill(1001 / 24000))).toBe(23.976)
    expect(estimateFps([...Array(9).fill(0.04), 0.08])).toBe(25)
  })
  it('is not biased by millisecond-rounded timestamps', () => {
    // 30 fps in a WebM container: 33, 34, 33, 33, 34, 33 … ms
    const ts = Array.from({ length: 13 }, (_, i) => Math.round((i * 1000) / 30) / 1000)
    const intervals = ts.slice(1).map((t, i) => t - ts[i])
    expect(estimateFps(intervals)).toBe(30)
  })
  it('needs enough samples', () => {
    expect(estimateFps([0.04, 0.04])).toBeNull()
  })
})
