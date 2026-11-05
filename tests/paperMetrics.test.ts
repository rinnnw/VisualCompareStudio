import { describe, expect, it } from 'vitest'
import { paperMetrics } from '../src/renderer/src/core/metrics'
import { loadPng, reference } from './iqa-util'

describe('PSNR / SSIM match BasicSR', () => {
  for (const [pair, r] of Object.entries(reference.basicsr)) {
    it(pair, () => {
      const [ra, rb] = pair.split('|')
      const a = loadPng(ra)
      const b = loadPng(rb)
      const rgb = paperMetrics(a.data, b.data, a.width, a.height, { channel: 'rgb', crop: 0 })
      const y = paperMetrics(a.data, b.data, a.width, a.height, { channel: 'y', crop: 0 })
      const y4 = paperMetrics(a.data, b.data, a.width, a.height, { channel: 'y', crop: 4 })
      expect(rgb.psnr).toBeCloseTo(r.psnr_rgb, 9)
      expect(rgb.ssim).toBeCloseTo(r.ssim_rgb, 9)
      expect(y.psnr).toBeCloseTo(r.psnr_y, 9)
      expect(y.ssim).toBeCloseTo(r.ssim_y, 9)
      expect(y4.psnr).toBeCloseTo(r.psnr_y_crop4, 9)
      expect(y4.ssim).toBeCloseTo(r.ssim_y_crop4, 9)
    })
  }
})
