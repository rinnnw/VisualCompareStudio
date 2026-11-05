import { describe, expect, it } from 'vitest'
import { bestGridShape, CELL_GAP, fitContain, gridShape, layoutCells, nativeCanvasSize } from '../src/renderer/src/core/layout'

describe('fitContain', () => {
  it('letterboxes a wide media in a square box', () => {
    expect(fitContain(1920, 1080, 100, 100)).toEqual({ w: 100, h: 56.25 })
  })
  it('handles degenerate sizes', () => {
    expect(fitContain(0, 10, 100, 100)).toEqual({ w: 0, h: 0 })
  })
})

describe('bestGridShape', () => {
  it('puts two 16:9 videos side by side in a wide viewport', () => {
    expect(bestGridShape(2, 1600, 800, 16 / 9)).toEqual({ cols: 2, rows: 1 })
  })
  it('stacks two 16:9 videos in a tall viewport', () => {
    expect(bestGridShape(2, 800, 1600, 16 / 9)).toEqual({ cols: 1, rows: 2 })
  })
  it('uses a 2×2 grid for four 16:9 videos in a 16:9 viewport', () => {
    expect(bestGridShape(4, 1600, 900, 16 / 9)).toEqual({ cols: 2, rows: 2 })
  })
  it('uses 3×3 for nine items in a matching viewport', () => {
    expect(bestGridShape(9, 1600, 900, 16 / 9)).toEqual({ cols: 3, rows: 3 })
  })
  it('handles a single item', () => {
    expect(bestGridShape(1, 100, 100, 1)).toEqual({ cols: 1, rows: 1 })
  })
})

describe('gridShape / layoutCells', () => {
  it('clamps columns to the item count', () => {
    expect(gridShape(3, 6)).toEqual({ cols: 3, rows: 1 })
    expect(gridShape(5, 2)).toEqual({ cols: 2, rows: 3 })
  })
  it('lays out cells row-major with gaps and fills the viewport', () => {
    const rects = layoutCells(3, 202, 100, { cols: 2, rows: 1 + 1 })
    expect(rects).toHaveLength(3)
    expect(rects[0]).toEqual({ x: 0, y: 0, w: 100, h: (100 - CELL_GAP) / 2 })
    expect(rects[1].x).toBe(102)
    expect(rects[2].x).toBe(0)
    expect(rects[2].y).toBeCloseTo((100 - CELL_GAP) / 2 + CELL_GAP)
    expect(rects[1].x + rects[1].w).toBeCloseTo(202)
  })
})

describe('nativeCanvasSize', () => {
  it('fits cells at 1:1 with gaps', () => {
    expect(nativeCanvasSize(2, 1, 1920, 1080)).toEqual({ w: 3842, h: 1080, scale: 1 })
  })
  it('scales down huge layouts and keeps even sizes', () => {
    const s = nativeCanvasSize(4, 4, 8000, 6000)
    expect(s.w).toBeLessThanOrEqual(16384)
    expect(s.w * s.h).toBeLessThanOrEqual(120e6)
    expect(s.w % 2).toBe(0)
    expect(s.h % 2).toBe(0)
    expect(s.scale).toBeLessThan(1)
  })
})
