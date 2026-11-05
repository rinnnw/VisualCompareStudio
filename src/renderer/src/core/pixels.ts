import { sourceSize, type TexSource } from '../gl/renderer'
import { compose, invert, type Affine } from './alignmath'
import { exactFrames } from './exactframes'
import { mediaRegistry } from './media'

/** What is on screen for a track right now: the exact frame when paused, else its element. */
export function currentSource(id: string): TexSource | undefined {
  return exactFrames.frameFor(id) ?? mediaRegistry.get(id)
}

/**
 * Draws a source into an RGBA buffer of the given size (bilinear scaling when sizes differ).
 * With an alignment transform `m` (reference image → source image, normalised) the source is warped
 * into the reference frame; pixels it doesn't cover stay transparent (alpha 0).
 */
export function grabPixels(
  src: TexSource,
  w: number,
  h: number,
  m?: Affine | null,
  clip?: [number, number, number, number] | null
): Uint8ClampedArray<ArrayBuffer> {
  const canvas = new OffscreenCanvas(w, h)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  if (m) {
    const { w: sw, h: sh } = sourceSize(src)
    // source px → output px = diag(w,h) · m⁻¹ · diag(1/sw, 1/sh)
    const t = compose([w, 0, 0, 0, h, 0], compose(invert(m), [1 / sw, 0, 0, 0, 1 / sh, 0]))
    ctx.setTransform(t[0], t[3], t[1], t[4], t[2], t[5])
    // only the content rectangle: letterbox bars count as "no data", not as black picture
    const [x0, y0, x1, y1] = clip ?? [0, 0, 1, 1]
    const r = [x0 * sw, y0 * sh, (x1 - x0) * sw, (y1 - y0) * sh] as const
    ctx.drawImage(src as CanvasImageSource, r[0], r[1], r[2], r[3], r[0], r[1], r[2], r[3])
  } else {
    ctx.drawImage(src as CanvasImageSource, 0, 0, w, h)
  }
  return ctx.getImageData(0, 0, w, h).data
}

/** Analysis size: the reference resolution, capped at ~2 MP to keep metrics interactive. */
export function analysisSize(w: number, h: number, maxPixels = 1920 * 1080): { w: number; h: number } {
  const scale = Math.min(1, Math.sqrt(maxPixels / Math.max(1, w * h)))
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) }
}

let patchCanvas: OffscreenCanvas | null = null

/**
 * Reads the (2r+1)² source pixels centred on (cx, cy) at native resolution. Pixels outside the
 * image come back fully transparent (alpha 0).
 */
export function samplePatch(src: TexSource, cx: number, cy: number, r: number): ImageData {
  const n = 2 * r + 1
  if (!patchCanvas || patchCanvas.width !== n) patchCanvas = new OffscreenCanvas(n, n)
  const ctx = patchCanvas.getContext('2d', { willReadFrequently: true })!
  ctx.clearRect(0, 0, n, n)
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(src as CanvasImageSource, cx - r, cy - r, n, n, 0, 0, n, n)
  return ctx.getImageData(0, 0, n, n)
}
