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
