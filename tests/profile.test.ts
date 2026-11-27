import { describe, expect, it } from 'vitest'
import { profileTimes, sliceTransform, snapLine, profileWidth } from '../src/renderer/src/core/profile'

const apply = (t: number[], x: number, y: number): [number, number] => [t[0] * x + t[1] * y + t[2], t[3] * x + t[4] * y + t[5]]

describe('temporal profiles', () => {
  it('maps the chosen row onto the centre of the output row', () => {
    const ref = { w: 100, h: 50 }
    const line = snapLine({ y: 0.5, x0: 0.2, x1: 0.6 }, ref)
    expect(line).toEqual({ y: 25.5 / 50, x0: 0.2, x1: 0.6 })
    const w = profileWidth(line, ref.w)
    expect(w).toBe(40)
    const t = sliceTransform(line, ref, ref, null, w)
    // centre of source pixel (20, 25) → centre of output pixel (0, 0)
    const close = (a: [number, number], b: [number, number]): void => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 9))
    close(apply(t, 20.5, 25.5), [0.5, 0.5])
    close(apply(t, 59.5, 25.5), [39.5, 0.5])
  })

  it('follows the track geometry (an LR picture ×2 smaller, top-left aligned)', () => {
    const ref = { w: 100, h: 50 }
    const line = snapLine({ y: 0.5, x0: 0, x1: 1 }, ref)
    // implicit ×2 upscale: reference-normalised → track-normalised is the identity here
    const t = sliceTransform(line, ref, { w: 50, h: 25 }, null, 100)
    // LR pixel row 12.75 (= HR row 25.5) lands on the output row centre
    const [ox, oy] = apply(t, 25, 12.75)
    expect(ox).toBeCloseTo(50)
    expect(oy).toBeCloseTo(0.5)
  })

  it('picks every Nth frame inside the time range', () => {
    const clock = [0, 0.04, 0.08, 0.12, 0.16, 0.2]
    expect(profileTimes(clock, { step: 2, t0: null, t1: null })).toEqual([0, 0.08, 0.16])
    expect(profileTimes(clock, { step: 1, t0: 0.05, t1: 0.15 })).toEqual([0.08, 0.12])
  })
})
