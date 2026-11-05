import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PNG } from 'pngjs'
import { lgamma, niqe, niqeFromGray, niqeGray } from '../src/renderer/src/core/iqa/niqe'
import { IQA_DIR, loadPng, reference } from './iqa-util'

const debug = JSON.parse(readFileSync(join(IQA_DIR, 'niqe_debug.json'), 'utf8')) as Record<string, { niqe_from_gray: number }>

function loadGray(name: string): { data: Float64Array; width: number; height: number } {
  const png = PNG.sync.read(readFileSync(join(IQA_DIR, 'gray', name)))
  const data = new Float64Array(png.width * png.height)
  for (let p = 0; p < data.length; p++) data[p] = png.data[p * 4]
  return { data, width: png.width, height: png.height }
}

describe('lgamma', () => {
  it('matches known values', () => {
    expect(lgamma(1)).toBeCloseTo(0, 12)
    expect(lgamma(0.5)).toBeCloseTo(Math.log(Math.sqrt(Math.PI)), 12)
    expect(lgamma(10)).toBeCloseTo(Math.log(362880), 10)
    expect(lgamma(0.1)).toBeCloseTo(2.252712651734206, 12)
  })
})

describe('NIQE matches pyiqa', () => {
  // Step 1: from pyiqa's own luma image the whole pipeline (normalisation, AGGD fits, resize,
  // covariance, pseudo-inverse) must agree to ~1e-6 (float32 summation order in the resize).
  for (const [file, d] of Object.entries(debug)) {
    it(`${file} from pyiqa's gray image`, () => {
      const g = loadGray(file)
      expect(niqeFromGray(g.data, g.width, g.height)).toBeCloseTo(d.niqe_from_gray, 5)
    })
  }

  // Step 2: from RGB. pyiqa's float32 RGB→Y matmul rounds a few pixels differently depending on
  // the CPU (its own results move by up to ~0.02 between machines), so allow that much.
  for (const [file, expected] of Object.entries(reference.niqe)) {
    it(`${file} from RGB`, () => {
      const img = loadPng(file)
      const gray = niqeGray(img.data, img.width, img.height)
      const pyGray = loadGray(file).data
      let differ = 0
      for (let i = 0; i < gray.length; i++) if (gray[i] !== pyGray[i]) differ++
      expect(differ / gray.length).toBeLessThan(0.002)
      expect(Math.abs(niqe(img.data, img.width, img.height) - expected)).toBeLessThan(0.03)
    })
  }

  it('is NaN for images smaller than one block', () => {
    expect(niqe(new Uint8Array(50 * 50 * 4), 50, 50)).toBeNaN()
  })
})
