/**
 * The figure canvas: the generated image grid plus everything placed by hand (text, lines), with
 * hand styling of generated labels. composeFigure turns a spec into one flat layout that every
 * writer draws; the helpers here measure text, hit-test and snap for the editor. Pure functions,
 * unit-tested (text is measured by a function the caller supplies).
 */
import { FRAME, type CanvasElement, type FigureItem, type FigureLayout, type FigureSpec, type FontFamily, type TextRun, type TextStyle } from './figure'

/** Width of `text` in px at `size` (canvas measureText in the app, an estimate in tests). */
export type Measure = (text: string, size: number, font: FontFamily, bold?: boolean, italic?: boolean) => number

export const approxMeasure: Measure = (text, size, _font, bold) => [...text].reduce((w, ch) => w + size * (/[⺀-￿]/.test(ch) ? 1 : bold ? 0.58 : 0.52), 0)

export const LINE_HEIGHT = 1.3
/** Baseline below the top of a line, as a share of the font size. */
export const ASCENT = 0.9

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

type TextItem = Extract<FigureItem, { type: 'text' }>

/** Runs of a text item, split into lines. */
export function itemLines(it: TextItem): TextRun[][] {
  const runs = it.runs ?? [{ text: it.text, bold: it.bold, italic: it.italic, color: it.color }]
  const lines: TextRun[][] = [[]]
  for (const r of runs) {
    r.text.split('\n').forEach((part, i) => {
      if (i) lines.push([])
      if (part) lines[lines.length - 1].push({ ...r, text: part })
    })
  }
  return lines
}

const runBold = (it: TextItem, r: TextRun): boolean => r.bold ?? it.bold ?? false
const runItalic = (it: TextItem, r: TextRun): boolean => r.italic ?? it.italic ?? false

/** Width of each line of a text item. */
export function lineWidths(it: TextItem, font: FontFamily, measure: Measure): number[] {
  return itemLines(it).map((line) => line.reduce((w, r) => w + measure(r.text, it.size, it.font ?? font, runBold(it, r), runItalic(it, r)), 0))
}

/** Bounding box of any item (text measured). */
export function itemBox(it: FigureItem, font: FontFamily, measure: Measure): Box {
  if (it.type === 'image' || it.type === 'rect') return { x: it.x, y: it.y, w: it.w, h: it.h }
  if (it.type === 'line') {
    const pad = it.width / 2
    return { x: Math.min(it.x1, it.x2) - pad, y: Math.min(it.y1, it.y2) - pad, w: Math.abs(it.x2 - it.x1) + it.width, h: Math.abs(it.y2 - it.y1) + it.width }
  }
  const widths = lineWidths(it, font, measure)
  const w = Math.max(1, ...widths)
  const h = (widths.length - 1) * it.size * LINE_HEIGHT + it.size * 1.15
  if (it.vertical) return { x: it.x - h / 2, y: it.y - w / 2, w: h, h: w }
  const left = it.align === 'center' ? it.x - w / 2 : it.align === 'right' ? it.x - w : it.x
  return { x: left, y: it.y - it.size * ASCENT, w, h }
}

/** A free element as a layout item (canvas coordinates). */
export function elementItem(el: CanvasElement, font: FontFamily, measure: Measure): FigureItem {
  if (el.type === 'line') return { type: 'line', x1: el.x1, y1: el.y1, x2: el.x2, y2: el.y2, color: el.color, width: el.width, dash: el.dash, element: el.id }
  const base: TextItem = {
    type: 'text',
    x: el.x,
    y: el.y + el.size * ASCENT,
    text: el.runs.map((r) => r.text).join(''),
    runs: el.runs,
    size: el.size,
    align: el.align,
    color: el.color,
    font: el.font,
    element: el.id
  }
  if (el.vertical) {
    // (x, y) is the top-left of the rotated block; the item is anchored at its centre
    const w = Math.max(1, ...lineWidths(base, font, measure))
    const h = (itemLines(base).length - 1) * el.size * LINE_HEIGHT + el.size * 1.15
    return { ...base, align: 'center', vertical: true, x: el.x + h / 2, y: el.y + w / 2 }
  }
  const w = Math.max(1, ...lineWidths(base, font, measure))
  return { ...base, x: el.align === 'center' ? el.x + w / 2 : el.align === 'right' ? el.x + w : el.x }
}

/** Applies a hand style to a generated label. */
export function styleLabel(it: TextItem, st: TextStyle | undefined): TextItem {
  if (!st) return it
  const out: TextItem = { ...it }
  if (st.runs) {
    out.runs = st.runs
    out.text = st.runs.map((r) => r.text).join('')
  }
  if (st.size) {
    // keep the baseline relationship to the cell: grow / shrink around the anchor
    out.size = st.size
  }
  if (st.font) out.font = st.font
  if (st.color) out.color = st.color
  if (st.bold !== undefined) out.bold = st.bold
  if (st.italic !== undefined) out.italic = st.italic
  // a hand-set bold / colour wins over the per-run highlight of metric values
  if (out.runs && (st.bold !== undefined || st.italic !== undefined || st.color))
    out.runs = out.runs.map((r) => ({ ...r, ...(st.bold !== undefined ? { bold: st.bold } : {}), ...(st.italic !== undefined ? { italic: st.italic } : {}), ...(st.color ? { color: st.color } : {}) }))
  return out
}

const shift = (it: FigureItem, dx: number, dy: number): FigureItem =>
  it.type === 'line' ? { ...it, x1: it.x1 + dx, y1: it.y1 + dy, x2: it.x2 + dx, y2: it.y2 + dy } : { ...it, x: it.x + dx, y: it.y + dy }

/**
 * The whole figure: the grid (at spec.gridAt, labels hand-styled, optional row / column lines)
 * and the free elements, moved so that nothing is cut off. `origin` maps canvas coordinates to
 * layout coordinates (layout = canvas + origin).
 */
export function composeFigure(spec: FigureSpec, grid: FigureLayout, measure: Measure, frames?: Record<string, { w: number; h: number }>): FigureLayout {
  const g = spec.gridAt ?? { x: 0, y: 0 }
  const items: FigureItem[] = []
  /** Generated things outside the grid (reference frames of temporal profiles). */
  const extra: Box[] = []
  for (const it of grid.items) {
    const styled = it.type === 'text' && it.key ? styleLabel(it, spec.labelStyles?.[it.key]) : it
    items.push(shift(styled, g.x, g.y))
  }
  const gl = spec.gridLines
  if (gl && grid.grid && (gl.rows || gl.cols)) {
    const { rows, cols, left, right, top, bottom } = grid.grid
    const line = (x1: number, y1: number, x2: number, y2: number): FigureItem => ({ type: 'line', x1: x1 + g.x, y1: y1 + g.y, x2: x2 + g.x, y2: y2 + g.y, color: gl.color, width: gl.width, dash: gl.dash })
    if (gl.rows) for (const y of rows) items.push(line(left, y, right, y))
    if (gl.cols) for (const x of cols) items.push(line(x, top, x, bottom))
  }
  // temporal profiles: each sample's reference frame, slice marked in red, left of the grid
  const pf = spec.profile
  const spans = grid.grid?.spans
  if (pf?.on && pf.showFrame && frames && spans) {
    const samples = spec.samples.filter((s) => frames[s] && spans[s])
    const gap = Math.max(spec.gap, 4)
    const right = spec.padding - gap
    const place = (s: string, y: number, h: number): void => {
      const f = frames[s]
      const w = (h * f.w) / f.h
      const x = right - w
      const line = pf.lines[s] ?? { y: 0.5, x0: 0, x1: 1 }
      items.push({ type: 'image', sample: s, method: FRAME, crop: { x: 0, y: 0, w: 1, h: 1 }, x: x + g.x, y: y + g.y, w, h, zoom: false })
      const ly = y + g.y + line.y * h
      items.push({ type: 'line', x1: x + g.x + Math.min(line.x0, line.x1) * w, y1: ly, x2: x + g.x + Math.max(line.x0, line.x1) * w, y2: ly, color: '#e53935', width: Math.max(3, spec.fontSize / 6, h / 120), dash: 'solid' })
      extra.push({ x: x + g.x, y: y + g.y, w, h })
    }
    if (!spec.transpose) for (const s of samples) place(s, spans[s].y, spans[s].h)
    else if (samples.length) {
      const top = Math.min(...samples.map((s) => spans[s].y))
      const bottom = Math.max(...samples.map((s) => spans[s].y + spans[s].h))
      const each = (bottom - top - gap * (samples.length - 1)) / samples.length
      samples.forEach((s, i) => place(s, top + i * (each + gap), each))
    }
  }
  for (const el of spec.elements ?? []) items.push(elementItem(el, spec.font, measure))

  // bounds: the grid with its margin, plus every element with the same margin around it
  const P = spec.padding
  let minX = g.x
  let minY = g.y
  let maxX = g.x + grid.width
  let maxY = g.y + grid.height
  for (const b of extra) {
    minX = Math.min(minX, b.x - P)
    minY = Math.min(minY, b.y - P)
    maxX = Math.max(maxX, b.x + b.w + P)
    maxY = Math.max(maxY, b.y + b.h + P)
  }
  for (const it of items) {
    if (!('element' in it) || !it.element) continue
    const b = itemBox(it, spec.font, measure)
    minX = Math.min(minX, b.x - P)
    minY = Math.min(minY, b.y - P)
    maxX = Math.max(maxX, b.x + b.w + P)
    maxY = Math.max(maxY, b.y + b.h + P)
  }
  const dx = 0 - minX
  const dy = 0 - minY
  return {
    width: Math.ceil(maxX - minX),
    height: Math.ceil(maxY - minY),
    items: dx || dy ? items.map((it) => shift(it, dx, dy)) : items,
    grid: grid.grid && { ...grid.grid },
    origin: { x: dx, y: dy }
  }
}

// ---------------------------------------------------------------- editing helpers

/** Box of the grid block in layout coordinates. */
export const gridBox = (spec: FigureSpec, grid: FigureLayout, origin: { x: number; y: number }): Box => ({
  x: (spec.gridAt?.x ?? 0) + origin.x,
  y: (spec.gridAt?.y ?? 0) + origin.y,
  w: grid.width,
  h: grid.height
})

/** Distance from point p to the segment a–b. */
export function segmentDistance(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len2 = dx * dx + dy * dy
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

export interface Guide {
  axis: 'x' | 'y'
  /** Position of the guide line (layout coordinates). */
  at: number
  from: number
  to: number
}

/**
 * Snaps a moving box to the edges and centres of other boxes: returns the correction to apply and
 * the guides to show. `tol` is in layout px.
 */
export function snapBox(moving: Box, others: Box[], tol: number): { dx: number; dy: number; guides: Guide[] } {
  const xs = (b: Box): number[] => [b.x, b.x + b.w / 2, b.x + b.w]
  const ys = (b: Box): number[] => [b.y, b.y + b.h / 2, b.y + b.h]
  let best = { x: { d: tol + 1, delta: 0, at: 0 }, y: { d: tol + 1, delta: 0, at: 0 } }
  for (const o of others) {
    for (const a of xs(moving))
      for (const b of xs(o)) {
        const d = Math.abs(b - a)
        if (d < best.x.d) best = { ...best, x: { d, delta: b - a, at: b } }
      }
    for (const a of ys(moving))
      for (const b of ys(o)) {
        const d = Math.abs(b - a)
        if (d < best.y.d) best = { ...best, y: { d, delta: b - a, at: b } }
      }
  }
  const dx = best.x.d <= tol ? best.x.delta : 0
  const dy = best.y.d <= tol ? best.y.delta : 0
  const guides: Guide[] = []
  const moved = { ...moving, x: moving.x + dx, y: moving.y + dy }
  if (best.x.d <= tol) {
    const hits = others.filter((o) => xs(o).some((v) => Math.abs(v - best.x.at) < 0.5))
    const span = [moved, ...hits]
    guides.push({ axis: 'x', at: best.x.at, from: Math.min(...span.map((b) => b.y)), to: Math.max(...span.map((b) => b.y + b.h)) })
  }
  if (best.y.d <= tol) {
    const hits = others.filter((o) => ys(o).some((v) => Math.abs(v - best.y.at) < 0.5))
    const span = [moved, ...hits]
    guides.push({ axis: 'y', at: best.y.at, from: Math.min(...span.map((b) => b.x)), to: Math.max(...span.map((b) => b.x + b.w)) })
  }
  return { dx, dy, guides }
}

export type AlignOp = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom' | 'hspread' | 'vspread'

/** Offsets that align (or evenly spread) boxes, one per box. */
export function alignBoxes(boxes: Box[], op: AlignOp): { dx: number; dy: number }[] {
  if (boxes.length < 2) return boxes.map(() => ({ dx: 0, dy: 0 }))
  const left = Math.min(...boxes.map((b) => b.x))
  const right = Math.max(...boxes.map((b) => b.x + b.w))
  const top = Math.min(...boxes.map((b) => b.y))
  const bottom = Math.max(...boxes.map((b) => b.y + b.h))
  if (op === 'hspread' || op === 'vspread') {
    const horiz = op === 'hspread'
    const order = boxes.map((b, i) => ({ b, i })).sort((a, c) => (horiz ? a.b.x - c.b.x : a.b.y - c.b.y))
    const total = order.reduce((s, o) => s + (horiz ? o.b.w : o.b.h), 0)
    const space = ((horiz ? right - left : bottom - top) - total) / (boxes.length - 1)
    const out = boxes.map(() => ({ dx: 0, dy: 0 }))
    let pos = horiz ? left : top
    for (const o of order) {
      out[o.i] = horiz ? { dx: pos - o.b.x, dy: 0 } : { dx: 0, dy: pos - o.b.y }
      pos += (horiz ? o.b.w : o.b.h) + space
    }
    return out
  }
  return boxes.map((b) => {
    switch (op) {
      case 'left':
        return { dx: left - b.x, dy: 0 }
      case 'right':
        return { dx: right - b.x - b.w, dy: 0 }
      case 'hcenter':
        return { dx: (left + right) / 2 - b.x - b.w / 2, dy: 0 }
      case 'top':
        return { dx: 0, dy: top - b.y }
      case 'bottom':
        return { dx: 0, dy: bottom - b.y - b.h }
      default:
        return { dx: 0, dy: (top + bottom) / 2 - b.y - b.h / 2 }
    }
  })
}

/** Moves an element by (dx, dy). */
export const moveElement = (el: CanvasElement, dx: number, dy: number): CanvasElement =>
  el.type === 'line' ? { ...el, x1: el.x1 + dx, y1: el.y1 + dy, x2: el.x2 + dx, y2: el.y2 + dy } : { ...el, x: el.x + dx, y: el.y + dy }

/** Toggles bold / italic over runs: on for all unless every run already has it. */
export function toggleRuns(runs: TextRun[], prop: 'bold' | 'italic'): TextRun[] {
  const all = runs.length > 0 && runs.every((r) => r[prop])
  return runs.map((r) => ({ ...r, [prop]: !all }))
}

/** Merges neighbouring runs with the same style (after editing). */
export function normalizeRuns(runs: TextRun[]): TextRun[] {
  const out: TextRun[] = []
  for (const r of runs) {
    if (!r.text) continue
    const last = out[out.length - 1]
    if (last && !!last.bold === !!r.bold && !!last.italic === !!r.italic && (last.color ?? '') === (r.color ?? '')) last.text += r.text
    else out.push({ text: r.text, ...(r.bold ? { bold: true } : {}), ...(r.italic ? { italic: true } : {}), ...(r.color ? { color: r.color } : {}) })
  }
  return out
}
