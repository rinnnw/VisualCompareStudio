import type { Rect } from './types'

/** Normalised image coordinate (0–1) of a screen point inside a media rect, or null when outside. */
export function uvAt(media: Rect, x: number, y: number): { u: number; v: number } | null {
  if (media.w <= 0 || media.h <= 0) return null
  const u = (x - media.x) / media.w
  const v = (y - media.y) / media.h
  return u >= 0 && u < 1 && v >= 0 && v < 1 ? { u, v } : null
}

/** Source pixel under a normalised coordinate for an image of `w`×`h`. */
export function pixelAt(u: number, v: number, w: number, h: number): { x: number; y: number } {
  return { x: Math.min(w - 1, Math.max(0, Math.floor(u * w))), y: Math.min(h - 1, Math.max(0, Math.floor(v * h))) }
}

/** Screen position of the centre of source pixel (px, py) of a `w`×`h` image shown in `media`. */
export function pixelCenterOnScreen(media: Rect, px: number, py: number, w: number, h: number): { x: number; y: number } {
  return { x: media.x + ((px + 0.5) / w) * media.w, y: media.y + ((py + 0.5) / h) * media.h }
}

export const toHex = (r: number, g: number, b: number): string =>
  '#' + [r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('').toUpperCase()

/**
 * Where to put a loupe of `size` next to an anchor point so it stays inside `bounds`:
 * below-right by default, flipped to the other side when it would overflow.
 */
export function loupePosition(anchor: { x: number; y: number }, size: number, bounds: Rect, gap = 14): { x: number; y: number } {
  let x = anchor.x + gap
  let y = anchor.y + gap
  if (x + size > bounds.x + bounds.w) x = anchor.x - gap - size
  if (y + size > bounds.y + bounds.h) y = anchor.y - gap - size
  return { x: Math.max(bounds.x, x), y: Math.max(bounds.y, y) }
}
