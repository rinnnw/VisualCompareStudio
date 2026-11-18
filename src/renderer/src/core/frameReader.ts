import type { TexSource } from '../gl/renderer'
import type { ExactDecoder } from './exact'
import type { MediaElement } from './media'
import { seekElement } from './export'

/** A frame borrowed from a reader; release() it once its pixels have been read. */
export interface BorrowedFrame {
  src: TexSource
  release: () => void
}

/**
 * Reads a track's pictures at increasing times: exact frames from the sequential WebCodecs
 * decoder for videos (the same path as video export), the element itself for images, and a
 * seek on the <video> element when frame-exact decoding isn't available.
 */
export interface FrameReader {
  readonly kind: 'image' | 'video'
  /** Seconds of video (0 for images). */
  readonly duration: number
  /** Picture at local time `t` (non-decreasing between calls for videos); null outside the clip. */
  at(t: number): Promise<BorrowedFrame | null>
  close(): void
}

const noop = (): void => undefined

export function openFrameReader(el: MediaElement, exact: ExactDecoder | null | undefined): FrameReader {
  if (el instanceof HTMLImageElement) {
    return { kind: 'image', duration: 0, at: async () => ({ src: el, release: noop }), close: noop }
  }
  if (exact) {
    const seq = exact.sequential(0)
    const duration = exact.table.duration
    const slack = 0.5 / Math.max(1, exact.fps)
    return {
      kind: 'video',
      duration,
      async at(t) {
        if (t < -slack || t > duration + slack) return null
        const f = await seq.frameAt(exact.indexAt(Math.min(Math.max(0, t), duration)))
        return { src: f, release: () => f.close() }
      },
      close: () => seq.close()
    }
  }
  const duration = Number.isFinite(el.duration) ? el.duration : 0
  return {
    kind: 'video',
    duration,
    async at(t) {
      if (t < 0 || t > duration) return null
      await seekElement(el, Math.min(t, duration - 1e-3))
      return { src: el, release: noop }
    },
    close: noop
  }
}
