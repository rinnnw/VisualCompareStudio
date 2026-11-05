import { describe, expect, it } from 'vitest'
import { loupePosition, pixelAt, pixelCenterOnScreen, toHex, uvAt } from '../src/renderer/src/core/inspect'

const media = { x: 100, y: 50, w: 400, h: 200 }

describe('uvAt / pixelAt', () => {
  it('maps a screen point to the same source pixel at any resolution', () => {
    const uv = uvAt(media, 300, 150)!
    expect(uv).toEqual({ u: 0.5, v: 0.5 })
    expect(pixelAt(uv.u, uv.v, 1920, 1080)).toEqual({ x: 960, y: 540 })
    expect(pixelAt(uv.u, uv.v, 214, 120)).toEqual({ x: 107, y: 60 })
  })
  it('returns null outside the image', () => {
    expect(uvAt(media, 99, 100)).toBeNull()
    expect(uvAt(media, 500, 100)).toBeNull()
  })
  it('clamps to the last pixel', () => {
    expect(pixelAt(0.99999, 0.99999, 10, 10)).toEqual({ x: 9, y: 9 })
  })
})

describe('pixelCenterOnScreen', () => {
  it('inverts pixelAt', () => {
    const p = pixelCenterOnScreen(media, 3, 1, 8, 4)
    const uv = uvAt(media, p.x, p.y)!
    expect(pixelAt(uv.u, uv.v, 8, 4)).toEqual({ x: 3, y: 1 })
  })
})

describe('toHex', () => {
  it('formats uppercase hex', () => expect(toHex(255, 107, 5)).toBe('#FF6B05'))
})

describe('loupePosition', () => {
  const bounds = { x: 0, y: 0, w: 300, h: 200 }
  it('sits below-right of the anchor', () => expect(loupePosition({ x: 50, y: 50 }, 100, bounds)).toEqual({ x: 64, y: 64 }))
  it('flips when it would overflow', () => expect(loupePosition({ x: 250, y: 150 }, 100, bounds)).toEqual({ x: 136, y: 36 }))
})
