/**
 * Temporal profiles (x-t slices): one row of the reference frame, read from every frame of each
 * track and stacked downwards, so time runs top to bottom. Flicker and temporal inconsistency show
 * up as broken texture in the stack, which a single frame hides. Rows are read on exactly decoded
 * frames, with timeline offsets and the track's alignment / size mapping applied, so every track
 * shows the same scene row.
 */
import { compose, invert, type Affine } from './alignmath'
import { openFrameReader, type FrameReader } from './frameReader'
import type { ExactDecoder } from './exact'
import type { MediaElement } from './media'
import { sourceSize, type TexSource } from '../gl/renderer'

/** Where the slice is taken, in the reference frame (normalised). */
export interface ProfileLine {
  y: number
  x0: number
  x1: number
}

export interface ProfileOptions {
  /** Every Nth frame of the clock. */
  step: number
  /** Each frame becomes this many rows (the stack is short otherwise). */
  stretch: number
  /** Timeline range in seconds; null = the whole clock clip. */
  t0: number | null
  t1: number | null
}

export interface ProfileInput {
  id: string
  el: MediaElement
  exact: ExactDecoder | null | undefined
  /** Timeline offset of the track (seconds). */
  offset: number
  /** Reference → track transform (normalised), or null for the same geometry. */
  m: Affine | null
}

export const DEFAULT_LINE: ProfileLine = { y: 0.5, x0: 0, x1: 1 }

/** Frame times to read: every `step`-th time inside [t0, t1]. */
export function profileTimes(clock: number[], opts: Pick<ProfileOptions, 'step' | 't0' | 't1'>): number[] {
  const step = Math.max(1, Math.round(opts.step))
  const inRange = clock.filter((t) => (opts.t0 === null || t >= opts.t0 - 1e-6) && (opts.t1 === null || t <= opts.t1 + 1e-6))
  return inRange.filter((_, i) => i % step === 0)
}

/**
 * The line on whole reference pixels: y at the centre of a pixel row, x0 on a pixel edge and the
 * width a whole number of pixels, so every output pixel samples exactly one source pixel when the
 * geometry is the same (no blending between neighbouring rows).
 */
export function snapLine(line: ProfileLine, ref: { w: number; h: number }): ProfileLine {
  const row = Math.min(ref.h - 1, Math.max(0, Math.floor(line.y * ref.h)))
  const a = Math.round(Math.min(line.x0, line.x1) * ref.w)
  const b = Math.max(a + 1, Math.round(Math.max(line.x0, line.x1) * ref.w))
  return { y: (row + 0.5) / ref.h, x0: a / ref.w, x1: Math.min(ref.w, b) / ref.w }
}

/** Width in px of the slice (reference pixels). */
export const profileWidth = (line: ProfileLine, refW: number): number => Math.max(1, Math.round(Math.abs(line.x1 - line.x0) * refW))

/**
 * Transform (as canvas setTransform arguments) that maps source pixels so that the slice lands on
 * row 0 of a 1-pixel-high canvas `outW` wide.
 */
export function sliceTransform(line: ProfileLine, ref: { w: number; h: number }, src: { w: number; h: number }, m: Affine | null, outW: number): Affine {
  const x0 = Math.min(line.x0, line.x1)
  const x1 = Math.max(line.x0, line.x1)
  // reference-normalised → output px: ox = (u − x0) / (x1 − x0) · outW, oy = (v − y) · refH + 0.5
  const toOut: Affine = [outW / Math.max(1e-9, x1 - x0), 0, (-x0 * outW) / Math.max(1e-9, x1 - x0), 0, ref.h, -line.y * ref.h + 0.5]
  const srcToRef = invert(m ?? [1, 0, 0, 0, 1, 0])
  return compose(toOut, compose(srcToRef, [1 / src.w, 0, 0, 0, 1 / src.h, 0]))
}

/** Draws the slice of one frame into row `row` of `out` (repeated `stretch` times). */
function drawSlice(out: OffscreenCanvasRenderingContext2D, rowCanvas: OffscreenCanvas, src: TexSource, line: ProfileLine, ref: { w: number; h: number }, m: Affine | null, row: number, stretch: number): void {
  const ctx = rowCanvas.getContext('2d')!
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, rowCanvas.width, 1)
  const t = sliceTransform(line, ref, sourceSize(src), m, rowCanvas.width)
  ctx.setTransform(t[0], t[3], t[1], t[4], t[2], t[5])
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(src as CanvasImageSource, 0, 0)
  out.imageSmoothingEnabled = false
  out.drawImage(rowCanvas, 0, 0, rowCanvas.width, 1, 0, row * stretch, rowCanvas.width, stretch)
}

/**
 * Builds one profile per input. `clock` holds the timeline times of the frames to walk (usually
 * the reference video's frames); each track's picture at time t is its frame at t − offset.
 */
export async function buildProfiles(
  inputs: ProfileInput[],
  ref: { w: number; h: number },
  clock: number[],
  line: ProfileLine,
  opts: ProfileOptions,
  onProgress: (done: number, total: number) => void,
  signal: AbortSignal
): Promise<Map<string, OffscreenCanvas>> {
  const times = profileTimes(clock, opts)
  line = snapLine(line, ref)
  const w = profileWidth(line, ref.w)
  const stretch = Math.max(1, Math.round(opts.stretch))
  const out = new Map<string, OffscreenCanvas>()
  const readers = new Map<string, FrameReader>()
  const rowCanvas = new OffscreenCanvas(w, 1)
  try {
    for (const inp of inputs) {
      out.set(inp.id, new OffscreenCanvas(w, Math.max(1, times.length * stretch)))
      readers.set(inp.id, openFrameReader(inp.el, inp.exact))
    }
    for (let i = 0; i < times.length; i++) {
      if (signal.aborted) break
      for (const inp of inputs) {
        const f = await readers.get(inp.id)!.at(times[i] - inp.offset)
        if (!f) continue
        try {
          drawSlice(out.get(inp.id)!.getContext('2d')!, rowCanvas, f.src, line, ref, inp.m, i, stretch)
        } finally {
          f.release()
        }
      }
      if (i % 8 === 0) onProgress(i + 1, times.length)
    }
    onProgress(times.length, times.length)
  } finally {
    for (const r of readers.values()) r.close()
  }
  return out
}

/** Frame times of a video: from the exact decoder, else from its frame rate. */
export function clockOf(exact: ExactDecoder | null | undefined, duration: number, fps: number, offset = 0): number[] {
  const times: number[] = []
  if (exact) for (let i = 0; i < exact.frameCount; i++) times.push(exact.timeOf(i) + offset)
  else for (let i = 0; i < Math.floor(duration * fps); i++) times.push(i / fps + offset)
  return times
}
