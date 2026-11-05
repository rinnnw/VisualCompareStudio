import { describe, expect, it } from 'vitest'
import { formatRulerTime, snapOffset, tickStep } from '../src/renderer/src/core/timeline'

describe('tickStep', () => {
  it('keeps labels apart', () => {
    expect(tickStep(100)).toBe(1)
    expect(tickStep(1000)).toBe(0.1)
    expect(tickStep(10)).toBe(10)
  })
})

describe('formatRulerTime', () => {
  it('formats minutes and seconds with decimals for fine steps', () => {
    expect(formatRulerTime(65, 1)).toBe('1:05')
    expect(formatRulerTime(1.5, 0.5)).toBe('0:01.5')
  })
})

describe('snapOffset', () => {
  it('snaps to the frame grid', () => {
    expect(snapOffset(0.51, 5, 30, [], 100)).toBeCloseTo(15 / 30)
  })
  it('snaps the start to a nearby anchor', () => {
    expect(snapOffset(1.96, 5, 30, [2], 100)).toBe(2)
  })
  it('snaps the end to a nearby anchor', () => {
    expect(snapOffset(2.97, 5, 30, [8], 100)).toBe(3)
  })
  it('ignores anchors that are too far in pixels', () => {
    expect(snapOffset(1.5, 5, 30, [2], 100)).toBeCloseTo(1.5)
  })
  it('never goes negative', () => {
    expect(snapOffset(-0.3, 5, 30, [], 100)).toBe(0)
  })
})
