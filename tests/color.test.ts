import { describe, expect, it } from 'vitest'
import { deltaE2000, srgbToLab, type Lab } from '../src/renderer/src/core/color'

// Sharma, Wu & Dalal (2005) CIEDE2000 reference pairs.
const SHARMA: [Lab, Lab, number][] = [
  [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
  [[50, 3.1571, -77.2803], [50, 0, -82.7485], 2.8615],
  [[50, 2.8361, -74.02], [50, 0, -82.7485], 3.4412],
  [[50, -1.3802, -84.2814], [50, 0, -82.7485], 1.0],
  [[50, 0, 0], [50, -1, 2], 2.3669],
  [[50, 2.49, -0.001], [50, -2.49, 0.0009], 7.1792],
  [[50, 2.5, 0], [73, 25, -18], 27.1492],
  [[50, 2.5, 0], [61, -5, 29], 22.8977],
  [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
  [[22.7233, 20.0904, -46.694], [23.0331, 14.973, -42.5619], 2.0373],
  [[2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514], 0.9082]
]

describe('deltaE2000', () => {
  it.each(SHARMA)('matches reference data %#', (a, b, expected) => {
    expect(deltaE2000(a, b)).toBeCloseTo(expected, 3)
    expect(deltaE2000(b, a)).toBeCloseTo(expected, 3)
  })

  it('is zero for identical colours', () => {
    expect(deltaE2000([42, 10, -5], [42, 10, -5])).toBe(0)
  })
})

describe('srgbToLab', () => {
  it('maps white and black to L* 100 and 0', () => {
    const w = srgbToLab(1, 1, 1)
    expect(w[0]).toBeCloseTo(100, 2)
    expect(Math.abs(w[1])).toBeLessThan(0.01)
    expect(Math.abs(w[2])).toBeLessThan(0.01)
    expect(srgbToLab(0, 0, 0)[0]).toBeCloseTo(0, 5)
  })

  it('matches a known value for pure sRGB red', () => {
    const [L, a, b] = srgbToLab(1, 0, 0)
    expect(L).toBeCloseTo(53.24, 1)
    expect(a).toBeCloseTo(80.09, 1)
    expect(b).toBeCloseTo(67.2, 1)
  })
})
