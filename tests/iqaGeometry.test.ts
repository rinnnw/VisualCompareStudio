import { describe, expect, it } from 'vitest'
import { cropRgba, fitOf } from '../src/renderer/src/core/geometry'
import { imresizeBicubic } from '../src/renderer/src/core/imresize'
import { paperMetrics } from '../src/renderer/src/core/metrics'
import { loadPng, reference } from './iqa-util'

/** Like batchMetrics: bring the picture to the reference (crop / MATLAB bicubic), then compare the common region. */
function compare(gtName: string, file: string) {
  const gt = loadPng(gtName)
  const img = loadPng(file)
  const fit = fitOf({ w: gt.width, h: gt.height }, { w: img.width, h: img.height })
  let px: Uint8ClampedArray = new Uint8ClampedArray(img.data)
  let pw = img.width
  if (fit.kind === 'upscale') {
    const up = imresizeBicubic(px, img.width, img.height, fit.k)
    px = up.data
    pw = up.w
  }
  const { w, h } = fit.common
  const a = cropRgba(new Uint8ClampedArray(gt.data), gt.width, w, h)
  const b = cropRgba(px, pw, w, h)
  return { fit, w, h, rgb: paperMetrics(a, b, w, h, { channel: 'rgb', crop: 0 }), y: paperMetrics(a, b, w, h, { channel: 'y', crop: 0 }) }
}

describe('MATLAB bicubic matches pyiqa imresize', () => {
  for (const [name, r] of Object.entries(reference.geometry)) {
    if (!r.upsampled) continue
    it(name, () => {
      const lr = loadPng(`geometry/${name}`)
      const ref = loadPng(`geometry/${r.upsampled}`)
      const up = imresizeBicubic(lr.data, lr.width, lr.height, r.k!)
      expect([up.w, up.h]).toEqual([ref.width, ref.height])
      // pyiqa works in float32 and rounds half to even; allow the odd ±1 at a .5 boundary
      let differ = 0
      let maxDiff = 0
      for (let i = 0; i < up.data.length; i++) {
        if (i % 4 === 3) continue
        const d = Math.abs(up.data[i] - ref.data[i])
        if (d) differ++
        maxDiff = Math.max(maxDiff, d)
      }
      expect(maxDiff).toBeLessThanOrEqual(1)
      expect(differ / (up.w * up.h * 3)).toBeLessThan(0.001)
    })
  }
})

describe('cropped and upsampled outputs match BasicSR on the common region', () => {
  for (const [name, r] of Object.entries(reference.geometry)) {
    it(name, () => {
      const res = compare(`${name.split('_')[0]}_ref.png`, `geometry/${name}`)
      expect(res.fit.kind).toBe(r.upsampled ? 'upscale' : 'crop')
      expect([res.w, res.h]).toEqual(r.common)
      expect(res.rgb.psnr).toBeCloseTo(r.psnr_rgb, 3)
      expect(res.y.psnr).toBeCloseTo(r.psnr_y, 3)
      expect(res.rgb.ssim).toBeCloseTo(r.ssim_rgb, 4)
      expect(res.y.ssim).toBeCloseTo(r.ssim_y, 4)
    })
  }
})
