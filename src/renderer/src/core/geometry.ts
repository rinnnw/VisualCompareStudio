/**
 * How a picture of one size is compared with a reference of another, when no alignment says
 * otherwise. Super-resolution outputs are often a few pixels smaller than the ground truth (the
 * GT was cropped to a multiple of the scale), and baselines are sometimes stored at low
 * resolution; stretching either one to the reference size shifts every pixel and quietly lowers
 * PSNR / SSIM. Instead:
 *
 *  - same:    identical sizes, compared as they are
 *  - crop:    a few pixels apart; pixels correspond one to one from the top-left corner and only
 *             the common region is compared (what BasicSR does after cropping the GT)
 *  - upscale: an integer factor smaller (×2 ×3 ×4 ×8); upsampled with MATLAB's bicubic imresize,
 *             then compared on the common region
 *  - scale:   anything else; scaled to the reference size (the old behaviour), and flagged
 */
import type { Affine } from './alignmath'

export type FitKind = 'same' | 'crop' | 'upscale' | 'scale'

export interface Fit {
  kind: FitKind
  /** Upsampling factor for 'upscale'. */
  k: number
  /** Size of the compared region, in reference pixels. */
  common: { w: number; h: number }
}

interface Size {
  w: number
  h: number
}

const SCALES = [2, 3, 4, 8]

/** Largest size difference still treated as "the same picture, cropped" (per axis). */
const cropTolerance = (n: number): number => Math.max(8, Math.ceil(n * 0.02))

export function fitOf(ref: Size, src: Size): Fit {
  if (ref.w === src.w && ref.h === src.h) return { kind: 'same', k: 1, common: { ...ref } }
  if (Math.abs(ref.w - src.w) <= cropTolerance(ref.w) && Math.abs(ref.h - src.h) <= cropTolerance(ref.h))
    return { kind: 'crop', k: 1, common: { w: Math.min(ref.w, src.w), h: Math.min(ref.h, src.h) } }
  for (const k of SCALES) {
    // the LR image is ceil or floor of GT / k (with or without a mod-crop first)
    if (Math.abs(src.w * k - ref.w) < k && Math.abs(src.h * k - ref.h) < k)
      return { kind: 'upscale', k, common: { w: Math.min(ref.w, src.w * k), h: Math.min(ref.h, src.h * k) } }
  }
  return { kind: 'scale', k: 1, common: { ...ref } }
}

/**
 * Transform (reference → source, normalised) that shows `src` pixel for pixel from the top-left
 * corner of the reference frame (×k for upscaled images), or null when the sizes are equal or
 * unrelated.
 */
export function implicitAffine(ref: Size, src: Size): Affine | null {
  const f = fitOf(ref, src)
  if (f.kind !== 'crop' && f.kind !== 'upscale') return null
  return [ref.w / (src.w * f.k), 0, 0, 0, ref.h / (src.h * f.k), 0]
}

/** Top-left `w × h` region of an RGBA buffer that is `width` wide. */
export function cropRgba(data: Uint8ClampedArray, width: number, w: number, h: number): Uint8ClampedArray<ArrayBuffer> {
  if (w === width && data.length === w * h * 4) return new Uint8ClampedArray(data)
  const out = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) out.set(data.subarray(y * width * 4, (y * width + w) * 4), y * w * 4)
  return out
}
