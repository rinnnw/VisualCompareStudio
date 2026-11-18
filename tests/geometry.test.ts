import { describe, expect, it } from 'vitest'
import { cropRgba, fitOf, implicitAffine } from '../src/renderer/src/core/geometry'
import { imresizeBicubic } from '../src/renderer/src/core/imresize'

describe('size fit against the reference', () => {
  it('classifies same, cropped, integer-factor smaller and unrelated sizes', () => {
    expect(fitOf({ w: 400, h: 298 }, { w: 400, h: 298 }).kind).toBe('same')
    expect(fitOf({ w: 400, h: 298 }, { w: 400, h: 296 })).toEqual({ kind: 'crop', k: 1, common: { w: 400, h: 296 } })
    expect(fitOf({ w: 2040, h: 1356 }, { w: 2048, h: 1352 }).kind).toBe('crop')
    // DIV2K-style: GT 2040×1356, LR ×4 = 510×339
    expect(fitOf({ w: 2040, h: 1356 }, { w: 510, h: 339 })).toEqual({ kind: 'upscale', k: 4, common: { w: 2040, h: 1356 } })
    // GT not a multiple of 4: LR is floor or ceil
    expect(fitOf({ w: 1365, h: 2048 }, { w: 341, h: 512 })).toEqual({ kind: 'upscale', k: 4, common: { w: 1364, h: 2048 } })
    expect(fitOf({ w: 1365, h: 2048 }, { w: 342, h: 512 }).common).toEqual({ w: 1365, h: 2048 })
    expect(fitOf({ w: 1920, h: 1080 }, { w: 640, h: 360 })).toMatchObject({ kind: 'upscale', k: 3 })
    expect(fitOf({ w: 1920, h: 1080 }, { w: 1280, h: 720 }).kind).toBe('scale')
  })

  it('maps pictures pixel for pixel from the top-left corner', () => {
    expect(implicitAffine({ w: 400, h: 298 }, { w: 400, h: 296 })).toEqual([1, 0, 0, 0, 298 / 296, 0])
    expect(implicitAffine({ w: 1365, h: 2048 }, { w: 342, h: 512 })).toEqual([1365 / 1368, 0, 0, 0, 1, 0])
    expect(implicitAffine({ w: 1920, h: 1080 }, { w: 1280, h: 720 })).toBeNull()
  })

  it('crops the top-left region of an RGBA buffer', () => {
    const src = new Uint8ClampedArray(3 * 2 * 4).map((_, i) => i)
    expect([...cropRgba(src, 3, 2, 1)]).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
  })
})

describe('MATLAB bicubic upscaling', () => {
  it('keeps flat images flat and constant at integer positions', () => {
    const flat = new Uint8ClampedArray(4 * 3 * 4).fill(100)
    const up = imresizeBicubic(flat, 4, 3, 2)
    expect([up.w, up.h]).toEqual([8, 6])
    for (let i = 0; i < up.data.length; i += 4) expect([up.data[i], up.data[i + 3]]).toEqual([100, 255])
  })

  it('uses the MATLAB kernel (a = −0.5) with mirrored edges', () => {
    const row = [0, 64, 128, 192, 255]
    const src = new Uint8ClampedArray(row.length * 4)
    row.forEach((v, i) => src.set([v, v, v, 255], i * 4))
    const up = imresizeBicubic(src, row.length, 1, 2)
    const out = Array.from({ length: up.w }, (_, i) => up.data[i * 4])
    expect(out).toHaveLength(10)
    // output 2 sits at u = 0.75: taps 0, 64, 128 weigh 0.2266, 0.8672, −0.0703 → 46.5 → 47 (half away from zero)
    expect(out[2]).toBe(47)
    // monotonic ramp stays monotonic; ends stay within range
    for (let i = 1; i < out.length; i++) expect(out[i]).toBeGreaterThanOrEqual(out[i - 1])
    // (the full comparison with pyiqa's MATLAB imresize is in iqaGeometry.test.ts)
  })
})
