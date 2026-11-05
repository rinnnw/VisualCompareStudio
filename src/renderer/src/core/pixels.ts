import type { TexSource } from '../gl/renderer'
import { exactFrames } from './exactframes'
import { mediaRegistry } from './media'

/** What is on screen for a track right now: the exact frame when paused, else its element. */
export function currentSource(id: string): TexSource | undefined {
  return exactFrames.frameFor(id) ?? mediaRegistry.get(id)
}

/** Draws a source into an RGBA buffer of the given size (bilinear scaling when sizes differ). */
export function grabPixels(src: TexSource, w: number, h: number): Uint8ClampedArray<ArrayBuffer> {
  const canvas = new OffscreenCanvas(w, h)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(src as CanvasImageSource, 0, 0, w, h)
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
