import { describe, expect, it } from 'vitest'
import { affineToParams, apply, compose, IDENTITY, invert, isIdentity, paramsToAffine } from '../src/renderer/src/core/alignmath'

const ref = { w: 1920, h: 1080 }

describe('affine helpers', () => {
  it('inverts and composes', () => {
    const m: [number, number, number, number, number, number] = [1.2, 0.1, 3, -0.2, 0.9, -1]
    const id = compose(invert(m), m)
    expect(isIdentity(id, 1e-9)).toBe(true)
    expect(apply(IDENTITY, 0.3, 0.7)).toEqual([0.3, 0.7])
  })
})

describe('params ↔ affine', () => {
  it('identity params on equal-aspect images give the identity', () => {
    const m = paramsToAffine({ scale: 0.5, rotation: 0, dx: 0, dy: 0 }, ref, { w: 3840, h: 2160 })
    expect(isIdentity(m, 1e-9)).toBe(true)
  })

  it('a centred 50% crop that was upscaled maps the reference centre to the target centre', () => {
    // target = middle half of the reference, upscaled ×2 → in the reference frame it is shown at 50 %
    const m = paramsToAffine({ scale: 0.5, rotation: 0, dx: 0, dy: 0 }, ref, ref)
    expect(apply(m, 0.5, 0.5)).toEqual([0.5, 0.5])
    const [u, v] = apply(m, 0.25, 0.25) // corner of the cropped region → corner of the target
    expect(u).toBeCloseTo(0)
    expect(v).toBeCloseTo(0)
  })

  it('round-trips arbitrary params across different target sizes', () => {
    const p = { scale: 1.37, rotation: -4.2, dx: 31.5, dy: -12.25 }
    const tgt = { w: 1280, h: 960 }
    const back = affineToParams(paramsToAffine(p, ref, tgt), ref, tgt)
    expect(back.scale).toBeCloseTo(p.scale, 9)
    expect(back.rotation).toBeCloseTo(p.rotation, 9)
    expect(back.dx).toBeCloseTo(p.dx, 6)
    expect(back.dy).toBeCloseTo(p.dy, 6)
  })

  it('offsets move the target content', () => {
    // target shifted 100 ref px right: the reference point 100 px right of centre shows the target centre
    const m = paramsToAffine({ scale: 1, rotation: 0, dx: 100, dy: 0 }, ref, ref)
    const [u, v] = apply(m, 0.5 + 100 / 1920, 0.5)
    expect(u).toBeCloseTo(0.5)
    expect(v).toBeCloseTo(0.5)
  })
})
