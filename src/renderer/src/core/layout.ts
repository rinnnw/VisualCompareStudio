import type { Rect } from './types'

export const CELL_GAP = 2

export interface GridShape {
  cols: number
  rows: number
}

/** Size of a `mw`×`mh` media fitted (contain) into a `cw`×`ch` box. */
export function fitContain(mw: number, mh: number, cw: number, ch: number): { w: number; h: number } {
  if (mw <= 0 || mh <= 0 || cw <= 0 || ch <= 0) return { w: 0, h: 0 }
  const s = Math.min(cw / mw, ch / mh)
  return { w: mw * s, h: mh * s }
}

/**
 * Picks the column count that shows `n` items of aspect `mediaAspect` (w/h) as large as possible
 * inside a `width`×`height` viewport. Ties go to fewer rows' worth of empty slots.
 */
export function bestGridShape(n: number, width: number, height: number, mediaAspect: number): GridShape {
  if (n <= 1) return { cols: 1, rows: 1 }
  let best: GridShape = { cols: n, rows: 1 }
  let bestArea = -1
  let bestEmpty = Infinity
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols)
    const cw = (width - CELL_GAP * (cols - 1)) / cols
    const ch = (height - CELL_GAP * (rows - 1)) / rows
    const fit = fitContain(mediaAspect, 1, cw, ch)
    const area = fit.w * fit.h
    const empty = cols * rows - n
    if (area > bestArea + 1e-6 || (Math.abs(area - bestArea) <= 1e-6 && empty < bestEmpty)) {
      best = { cols, rows }
      bestArea = area
      bestEmpty = empty
    }
  }
  return best
}

export function gridShape(n: number, cols: number): GridShape {
  const c = Math.max(1, Math.min(cols, Math.max(n, 1)))
  return { cols: c, rows: Math.max(1, Math.ceil(n / c)) }
}

/** Splits the viewport into `n` cells laid out row-major on a `shape` grid. */
export function layoutCells(n: number, width: number, height: number, shape: GridShape): Rect[] {
  const { cols, rows } = shape
  const cw = (width - CELL_GAP * (cols - 1)) / cols
  const ch = (height - CELL_GAP * (rows - 1)) / rows
  const rects: Rect[] = []
  for (let i = 0; i < n; i++) {
    const c = i % cols
    const r = Math.floor(i / cols)
    rects.push({ x: c * (cw + CELL_GAP), y: r * (ch + CELL_GAP), w: cw, h: ch })
  }
  return rects
}
