import { describe, expect, it } from 'vitest'
import { DEFAULT_VIEW, mediaRect, oneToOneZoom, panBy, zoomAt } from '../src/renderer/src/core/view'

const cell = { x: 100, y: 50, w: 400, h: 300 }

describe('mediaRect', () => {
  it('centres the fitted media at zoom 1', () => {
    expect(mediaRect(cell, 800, 400, DEFAULT_VIEW)).toEqual({ x: 100, y: 100, w: 400, h: 200 })
  })
})

describe('zoomAt', () => {
  it('keeps the content under the cursor fixed', () => {
    const px = 180
    const py = 130
    const before = mediaRect(cell, 800, 400, DEFAULT_VIEW)
    const u = (px - before.x) / before.w
    const v = (py - before.y) / before.h
    const view = zoomAt(DEFAULT_VIEW, cell, 800, 400, px, py, 3)
    expect(view.zoom).toBe(3)
    const after = mediaRect(cell, 800, 400, view)
    expect((px - after.x) / after.w).toBeCloseTo(u, 9)
    expect((py - after.y) / after.h).toBeCloseTo(v, 9)
  })

  it('aligns the same content point in cells of different sizes', () => {
    const view = zoomAt(DEFAULT_VIEW, cell, 800, 400, 150, 120, 4)
    const small = { x: 0, y: 0, w: 200, h: 150 }
    const a = mediaRect(cell, 800, 400, view)
    const b = mediaRect(small, 1600, 800, view) // different resolution, same aspect
    // the content point at each cell's centre is the same normalised coordinate
    expect((cell.x + cell.w / 2 - a.x) / a.w).toBeCloseTo((small.x + small.w / 2 - b.x) / b.w, 9)
  })

  it('clamps zoom', () => {
    expect(zoomAt(DEFAULT_VIEW, cell, 800, 400, 300, 200, 1e6).zoom).toBe(64)
    expect(zoomAt(DEFAULT_VIEW, cell, 800, 400, 300, 200, 1e-6).zoom).toBe(0.1)
  })
})

describe('panBy', () => {
  it('moves the content with the pointer', () => {
    const z = { zoom: 2, cx: 0.5, cy: 0.5 }
    const before = mediaRect(cell, 800, 400, z)
    const after = mediaRect(cell, 800, 400, panBy(z, cell, 800, 400, 40, -20))
    expect(after.x - before.x).toBeCloseTo(40)
    expect(after.y - before.y).toBeCloseTo(-20)
  })
})

describe('oneToOneZoom', () => {
  it('maps a source pixel to a device pixel', () => {
    // fit width is 400 css px for an 800 px wide source; at dpr 1, 1:1 means zoom 2
    expect(oneToOneZoom(cell, 800, 400, 1)).toBe(2)
    expect(oneToOneZoom(cell, 800, 400, 2)).toBe(1)
  })
})
