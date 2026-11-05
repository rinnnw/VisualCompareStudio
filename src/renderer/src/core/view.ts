import { fitContain } from './layout'
import type { Rect, ViewState } from './types'

export const MIN_ZOOM = 0.1
export const MAX_ZOOM = 64

export const DEFAULT_VIEW: ViewState = { zoom: 1, cx: 0.5, cy: 0.5 }

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

/** On-screen rectangle of a media of size `mw`×`mh` inside `cell`, under the shared camera. */
export function mediaRect(cell: Rect, mw: number, mh: number, view: ViewState): Rect {
  const fit = fitContain(mw, mh, cell.w, cell.h)
  const w = fit.w * view.zoom
  const h = fit.h * view.zoom
  return {
    x: cell.x + cell.w / 2 - view.cx * w,
    y: cell.y + cell.h / 2 - view.cy * h,
    w,
    h
  }
}

/** Zooms by `factor` keeping the content under screen point (px, py) fixed. */
export function zoomAt(
  view: ViewState,
  cell: Rect,
  mw: number,
  mh: number,
  px: number,
  py: number,
  factor: number
): ViewState {
  const fit = fitContain(mw, mh, cell.w, cell.h)
  if (fit.w === 0) return view
  const zoom = clamp(view.zoom * factor, MIN_ZOOM, MAX_ZOOM)
  const ccx = cell.x + cell.w / 2
  const ccy = cell.y + cell.h / 2
  // content point under the cursor
  const u = view.cx + (px - ccx) / (fit.w * view.zoom)
  const v = view.cy + (py - ccy) / (fit.h * view.zoom)
  return {
    zoom,
    cx: clamp(u - (px - ccx) / (fit.w * zoom), 0, 1),
    cy: clamp(v - (py - ccy) / (fit.h * zoom), 0, 1)
  }
}

/** Pans by a screen-space delta measured inside `cell`. */
export function panBy(view: ViewState, cell: Rect, mw: number, mh: number, dx: number, dy: number): ViewState {
  const fit = fitContain(mw, mh, cell.w, cell.h)
  if (fit.w === 0) return view
  return {
    zoom: view.zoom,
    cx: clamp(view.cx - dx / (fit.w * view.zoom), 0, 1),
    cy: clamp(view.cy - dy / (fit.h * view.zoom), 0, 1)
  }
}

/** Zoom level at which one source pixel maps to one device pixel. */
export function oneToOneZoom(cell: Rect, mw: number, mh: number, dpr: number): number {
  const fit = fitContain(mw, mh, cell.w, cell.h)
  if (fit.w === 0) return 1
  return clamp(mw / (fit.w * dpr), MIN_ZOOM, MAX_ZOOM)
}
