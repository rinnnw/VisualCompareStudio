/**
 * Comparison figures: samples × methods grids with labels, zoomed regions (ROIs) and metric
 * values. `layoutFigure` turns a spec into positioned items (images with crop rectangles, boxes,
 * text); the PNG, SVG, PDF and PPTX writers all draw those same items, so every format matches.
 */

/** Normalised rectangle (0–1) in the image's own frame. */
export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export interface Roi extends Rect {
  color: string
}

/** 'serif' / 'sans' (Times / Arial with fallbacks) or the family name of an installed font. */
export type FontFamily = 'sans' | 'serif' | (string & {})

export interface TextRun {
  text: string
  bold?: boolean
  italic?: boolean
  color?: string
}

/** Style (and optionally new text) for one generated label, keyed by FigureItem.key. */
export interface TextStyle {
  bold?: boolean
  italic?: boolean
  color?: string
  font?: FontFamily
  size?: number
  /** Replaces the label's text. */
  runs?: TextRun[]
}

export type LineDash = 'solid' | 'dashed' | 'dotted'

/** Things placed freely on the figure canvas (canvas coordinates: the grid's top-left is gridAt). */
export type CanvasElement =
  | {
      id: string
      type: 'text'
      /** Top-left of the text block. */
      x: number
      y: number
      /** Lines are separated by "\n" inside the runs. */
      runs: TextRun[]
      size: number
      align: 'left' | 'center' | 'right'
      font?: FontFamily
      color?: string
      /** Rotated 90° counter-clockwise (row labels). */
      vertical?: boolean
    }
  | { id: string; type: 'line'; x1: number; y1: number; x2: number; y2: number; color: string; width: number; dash: LineDash }

/** Temporal profiles (x-t slices) instead of frames in the grid's cells (videos). */
export interface ProfileSpec {
  on: boolean
  /** Slice per sample, in the reference frame (normalised). */
  lines: Record<string, { y: number; x0: number; x1: number }>
  /** Every Nth frame. */
  step: number
  /** Rows per frame. */
  stretch: number
  /** Timeline range (seconds); null = the whole clip. */
  t0: number | null
  t1: number | null
  /** The reference frame with the slice marked, left of the grid. */
  showFrame: boolean
}

export interface GridLines {
  rows: boolean
  cols: boolean
  color: string
  width: number
  dash: LineDash
}

export interface FigureSpec {
  /** Sample keys in figure order (rows, or columns when transposed). */
  samples: string[]
  /** Method ids in figure order (columns, or rows when transposed). */
  methods: string[]
  transpose: boolean
  /** Width of one cell in px (height of a row when transposed). */
  cellSize: number
  gap: number
  /** Outer margin in px. */
  padding: number
  background: 'white' | 'transparent'
  font: FontFamily
  fontSize: number
  /** Method names: once as headers, under every image, inside each image (left), or not at all. */
  methodLabels: 'header' | 'caption' | 'inside' | 'none'
  /** Sample labels beside each row (column headers when transposed). */
  sampleLabels: 'name' | 'letter' | 'none'
  /** Metric keys shown under each image (e.g. ['psnr', 'ssim'] → "31.25 / 0.8921"). */
  metrics: string[]
  /** Best value per sample: bold red, second: blue (common in papers). */
  highlight: 'color' | 'bold' | 'none'
  /** ROIs per sample key, in the sample's reference-image frame. */
  rois: Record<string, Roi[]>
  /** Where zoomed ROIs go: under the image (side by side) or as an inset in a corner. */
  roiLayout: 'below' | 'inset'
  /** Inset width as a fraction of the cell. */
  insetScale: number
  roiLineWidth: number
  /** Nearest-neighbour keeps zoomed pixels sharp (honest for SR comparisons). */
  zoomSmoothing: boolean
  /** Where the image grid sits on the canvas; free elements can be placed around it. */
  gridAt: { x: number; y: number }
  /** Text, lines… placed by hand. */
  elements: CanvasElement[]
  /** Generated labels restyled (or reworded) by hand, by label key. */
  labelStyles: Record<string, TextStyle>
  /** Lines between the grid's rows / columns. */
  gridLines: GridLines
  profile: ProfileSpec
}

export const ROI_COLORS = ['#e53935', '#43a047', '#1e88e5', '#fdd835']

export const DEFAULT_FIGURE: Omit<FigureSpec, 'samples' | 'methods'> = {
  transpose: false,
  cellSize: 320,
  gap: 6,
  padding: 8,
  background: 'white',
  font: 'serif',
  fontSize: 18,
  methodLabels: 'caption',
  sampleLabels: 'none',
  metrics: [],
  highlight: 'color',
  rois: {},
  roiLayout: 'below',
  insetScale: 0.42,
  roiLineWidth: 3,
  zoomSmoothing: false,
  gridAt: { x: 0, y: 0 },
  elements: [],
  labelStyles: {},
  gridLines: { rows: false, cols: false, color: '#000000', width: 1, dash: 'solid' },
  profile: { on: false, lines: {}, step: 1, stretch: 2, t0: null, t1: null, showFrame: true }
}

/** Source key of a sample's reference frame (shown next to temporal profiles). */
export const FRAME = '@frame'

export type FigureItem =
  | { type: 'image'; sample: string; method: string; crop: Rect; x: number; y: number; w: number; h: number; zoom: boolean }
  | { type: 'rect'; x: number; y: number; w: number; h: number; color: string; lineWidth: number }
  | { type: 'line'; x1: number; y1: number; x2: number; y2: number; color: string; width: number; dash: LineDash; element?: string }
  | {
      type: 'text'
      /** Anchor at the baseline of the first line (left / centre / right edge by `align`). */
      x: number
      y: number
      /** Plain text; lines separated by "\n". */
      text: string
      size: number
      align: 'center' | 'left' | 'right'
      bold?: boolean
      italic?: boolean
      color?: string
      /** Font for this item (else the figure's). */
      font?: FontFamily
      /** Rotated 90° counter-clockwise around (x, y) (row labels). */
      vertical?: boolean
      /** Outline colour (labels drawn over images). */
      halo?: string
      /** Optional runs with their own style (metric values with highlights, hand-styled text). */
      runs?: TextRun[]
      /** Generated label this is (for hand styling): mh:method, mc:sample:method, mv:…, sl:sample. */
      key?: string
      /** Free element this was made from. */
      element?: string
    }

export interface FigureLayout {
  width: number
  height: number
  items: FigureItem[]
  /** Where lines between grid rows / columns go, and each sample's image area (layout coordinates). */
  grid?: { rows: number[]; cols: number[]; left: number; right: number; top: number; bottom: number; spans?: Record<string, { x: number; y: number; w: number; h: number }> }
  /** Canvas → layout offset (composeFigure moves everything so nothing is cut off). */
  origin?: { x: number; y: number }
}

/** Size in px of each sample's reference image (sets the cell aspect ratio). */
export type SampleSizes = Record<string, { w: number; h: number }>

/** Metric values per cell, each with its rank among the methods of that sample (1 best, 2 second). */
export interface CellMetrics {
  parts: (sample: string, method: string) => { text: string; rank: 1 | 2 | null }[] | null
}

const SERIF = "'Times New Roman', Times, 'Nimbus Roman', 'Songti SC', SimSun, serif"
const SANS = "Arial, Helvetica, 'Liberation Sans', 'PingFang SC', 'Microsoft YaHei', sans-serif"
/** CSS font-family list for a figure font (an installed font falls back to the sans stack). */
export const fontStack = (f: FontFamily): string => (f === 'serif' ? SERIF : f === 'sans' ? SANS : `'${f.replace(/['\\]/g, '')}', ${SANS}`)
/** Font name for documents that name one font (PPTX). */
export const fontFace = (f: FontFamily): string => (f === 'serif' ? 'Times New Roman' : f === 'sans' ? 'Arial' : f)

const LINE = 1.3

const letter = (i: number): string => `(${String.fromCharCode(97 + (i % 26))})`

/** Pixel aspect (w/h) of a normalised rectangle on an image of the given size. */
const rectAspect = (r: Rect, size: { w: number; h: number }): number => (r.w * size.w) / Math.max(1e-9, r.h * size.h)

/**
 * Places everything. Non-transposed: one row per sample (its height follows the sample's aspect
 * ratio), one column per method. Transposed: one column per sample, one row per method.
 */
export function layoutFigure(
  spec: FigureSpec,
  sizes: SampleSizes,
  names: { sample: (key: string) => string; method: (id: string) => string },
  metrics?: CellMetrics
): FigureLayout {
  const items: FigureItem[] = []
  const fs = spec.fontSize
  const lineH = fs * LINE
  const gap = spec.gap
  const showMetrics = !!metrics && spec.metrics.length > 0
  const captionLines = (spec.methodLabels === 'caption' ? 1 : 0) + (showMetrics ? 1 : 0)
  const spans: Record<string, { x: number; y: number; w: number; h: number }> = {}
  const span = (s: string, x: number, y: number, w: number, h: number): void => {
    const o = spans[s]
    if (!o) spans[s] = { x, y, w, h }
    else {
      const x1 = Math.max(o.x + o.w, x + w)
      const y1 = Math.max(o.y + o.h, y + h)
      o.x = Math.min(o.x, x)
      o.y = Math.min(o.y, y)
      o.w = x1 - o.x
      o.h = y1 - o.y
    }
  }
  const captionH = captionLines ? captionLines * lineH + gap / 2 : 0
  const headerH = spec.methodLabels === 'header' || (spec.transpose && spec.sampleLabels !== 'none') ? lineH + gap / 2 : 0
  const sideW = (!spec.transpose && spec.sampleLabels !== 'none') || (spec.transpose && spec.methodLabels === 'header') ? lineH + gap / 2 : 0

  const size = (s: string): { w: number; h: number } => sizes[s] ?? { w: 4, h: 3 }
  /** Image box size for a sample: fixed width (rows) or fixed height (transposed columns). */
  const imageBox = (s: string): { w: number; h: number } => {
    const a = size(s).w / size(s).h
    return spec.transpose ? { w: spec.cellSize * a, h: spec.cellSize } : { w: spec.cellSize, h: spec.cellSize / a }
  }
  /** Extra height under the image for zoomed ROIs ('below' layout). */
  const roiBand = (s: string, boxW: number): number => {
    const rois = spec.rois[s] ?? []
    if (spec.roiLayout !== 'below' || !rois.length) return 0
    const each = (boxW - gap * (rois.length - 1)) / rois.length
    return gap + Math.max(...rois.map((r) => each / rectAspect(r, size(s))))
  }

  const cellOf = (s: string): { w: number; imageH: number; h: number } => {
    const box = imageBox(s)
    const band = roiBand(s, box.w)
    return { w: box.w, imageH: box.h, h: box.h + band + captionH }
  }

  const placeCell = (s: string, m: string, x: number, y: number): void => {
    const c = cellOf(s)
    const sz = size(s)
    items.push({ type: 'image', sample: s, method: m, crop: { x: 0, y: 0, w: 1, h: 1 }, x, y, w: c.w, h: c.imageH, zoom: false })
    span(s, x, y, c.w, c.imageH)
    if (spec.methodLabels === 'inside')
      items.push({ type: 'text', x: x + fs * 0.5, y: y + c.imageH / 2 + fs * 0.35, text: names.method(m), size: fs, align: 'left', bold: true, color: '#ffffff', halo: '#000000', key: `mc:${s}:${m}` })
    const rois = spec.rois[s] ?? []
    const lw = spec.roiLineWidth
    for (const r of rois) items.push({ type: 'rect', x: x + r.x * c.w, y: y + r.y * c.imageH, w: r.w * c.w, h: r.h * c.imageH, color: r.color, lineWidth: lw })
    if (rois.length && spec.roiLayout === 'below') {
      const each = (c.w - gap * (rois.length - 1)) / rois.length
      const bandH = roiBand(s, c.w) - gap
      rois.forEach((r, i) => {
        const a = rectAspect(r, sz)
        // fit the ROI's aspect inside each slot, centred
        let w = each
        let h = w / a
        if (h > bandH) {
          h = bandH
          w = h * a
        }
        const zx = x + i * (each + gap) + (each - w) / 2
        const zy = y + c.imageH + gap + (bandH - h) / 2
        items.push({ type: 'image', sample: s, method: m, crop: r, x: zx, y: zy, w, h, zoom: true })
        items.push({ type: 'rect', x: zx, y: zy, w, h, color: r.color, lineWidth: lw })
      })
    } else if (rois.length) {
      // insets in the bottom corners (first right, second left, then top corners)
      const corners = [
        [1, 1],
        [0, 1],
        [1, 0],
        [0, 0]
      ]
      rois.slice(0, 4).forEach((r, i) => {
        const a = rectAspect(r, sz)
        let w = c.w * spec.insetScale
        let h = w / a
        if (h > c.imageH * 0.6) {
          h = c.imageH * 0.6
          w = h * a
        }
        const [cx, cy] = corners[i]
        const zx = cx ? x + c.w - w - lw / 2 : x + lw / 2
        const zy = cy ? y + c.imageH - h - lw / 2 : y + lw / 2
        items.push({ type: 'image', sample: s, method: m, crop: r, x: zx, y: zy, w, h, zoom: true })
        items.push({ type: 'rect', x: zx, y: zy, w, h, color: r.color, lineWidth: lw })
      })
    }
    // caption: method name, then metric values
    let ty = y + c.h - captionH + gap / 2 + fs
    const cx = x + c.w / 2
    if (spec.methodLabels === 'caption') {
      items.push({ type: 'text', x: cx, y: ty, text: names.method(m), size: fs, align: 'center', key: `mc:${s}:${m}` })
      ty += lineH
    }
    if (showMetrics) {
      const parts = metrics!.parts(s, m)
      if (parts) {
        const runs: NonNullable<Extract<FigureItem, { type: 'text' }>['runs']> = []
        parts.forEach((p, i) => {
          if (i) runs.push({ text: ' / ' })
          const style =
            spec.highlight === 'none' || !p.rank
              ? {}
              : spec.highlight === 'bold'
                ? { bold: p.rank === 1 }
                : { bold: p.rank === 1, color: p.rank === 1 ? '#d32f2f' : '#1565c0' }
          runs.push({ text: p.text, ...style })
        })
        items.push({ type: 'text', x: cx, y: ty, text: runs.map((r) => r.text).join(''), size: fs * 0.9, align: 'center', runs, key: `mv:${s}:${m}` })
      }
    }
  }

  const P = spec.padding
  let width = 0
  let height = 0
  const rows: number[] = []
  const cols: number[] = []
  if (!spec.transpose) {
    // rows = samples
    const colW = spec.cellSize
    const x0 = P + sideW
    let y = P + headerH
    if (headerH)
      spec.methods.forEach((m, j) => items.push({ type: 'text', x: x0 + j * (colW + gap) + colW / 2, y: P + fs, text: names.method(m), size: fs, align: 'center', key: `mh:${m}` }))
    spec.samples.forEach((s, i) => {
      const c = cellOf(s)
      if (i) rows.push(y - gap / 2)
      spec.methods.forEach((m, j) => placeCell(s, m, x0 + j * (colW + gap), y))
      if (sideW) {
        const label = spec.sampleLabels === 'letter' ? letter(i) : names.sample(s)
        items.push({ type: 'text', x: P + fs, y: y + c.imageH / 2, text: label, size: fs, align: 'center', vertical: true, key: `sl:${s}` })
      }
      y += c.h + (i < spec.samples.length - 1 ? gap : 0)
    })
    width = x0 + spec.methods.length * colW + (spec.methods.length - 1) * gap + P
    height = y + P
    for (let j = 1; j < spec.methods.length; j++) cols.push(x0 + j * (colW + gap) - gap / 2)
  } else {
    // columns = samples, rows = methods
    const cells = spec.samples.map((s) => cellOf(s))
    const rowH = Math.max(...cells.map((c) => c.h))
    const x0 = P + sideW
    const y0 = P + headerH
    let x = x0
    spec.samples.forEach((s, j) => {
      const c = cells[j]
      if (j) cols.push(x - gap / 2)
      if (headerH && spec.sampleLabels !== 'none')
        items.push({ type: 'text', x: x + c.w / 2, y: P + fs, text: spec.sampleLabels === 'letter' ? letter(j) : names.sample(s), size: fs, align: 'center', key: `sl:${s}` })
      spec.methods.forEach((m, i) => placeCell(s, m, x, y0 + i * (rowH + gap)))
      x += c.w + (j < spec.samples.length - 1 ? gap : 0)
    })
    if (sideW)
      spec.methods.forEach((m, i) =>
        items.push({ type: 'text', x: P + fs, y: y0 + i * (rowH + gap) + spec.cellSize / 2, text: names.method(m), size: fs, align: 'center', vertical: true, key: `mh:${m}` })
      )
    width = x + P
    height = y0 + spec.methods.length * rowH + (spec.methods.length - 1) * gap + P
    for (let i = 1; i < spec.methods.length; i++) rows.push(y0 + i * (rowH + gap) - gap / 2)
  }
  return { width: Math.ceil(width), height: Math.ceil(height), items, grid: { rows, cols, left: P, right: width - P, top: P, bottom: height - P, spans } }
}

/** Keeps a dragged ROI inside the image and at least a few pixels big. */
export function clampRoi(r: Rect, size: { w: number; h: number }, minPx = 4): Rect {
  const minW = minPx / size.w
  const minH = minPx / size.h
  const w = Math.min(1, Math.max(minW, r.w))
  const h = Math.min(1, Math.max(minH, r.h))
  return { x: Math.min(1 - w, Math.max(0, r.x)), y: Math.min(1 - h, Math.max(0, r.y)), w, h }
}

/** Metric values and per-metric ranks (within each sample) from any lookup. */
export function cellMetrics(
  keys: string[],
  lookup: (sample: string, method: string, key: string) => number | undefined,
  defs: Record<string, { digits: number; higherBetter: boolean; fullReference: boolean }>,
  methods: string[],
  referenceMethod: string | null
): CellMetrics {
  const fmt = (v: number | undefined, d: number): string => (v === undefined || Number.isNaN(v) ? '–' : Number.isFinite(v) ? v.toFixed(d) : '∞')
  const cache = new Map<string, Map<string, 1 | 2>>()
  /** method → rank for one sample and metric; ties (at the shown precision) share a rank */
  const ranks = (sample: string, key: string): Map<string, 1 | 2> => {
    const ck = `${sample}\n${key}`
    let r = cache.get(ck)
    if (r) return r
    r = new Map()
    const def = defs[key]
    if (def) {
      const vals = methods
        .filter((m) => !(def.fullReference && m === referenceMethod))
        .map((m) => ({ m, v: lookup(sample, m, key) }))
        .filter((x): x is { m: string; v: number } => x.v !== undefined && Number.isFinite(x.v))
        .map((x) => ({ ...x, v: Number(x.v.toFixed(def.digits)) }))
      const uniq = [...new Set(vals.map((x) => x.v))].sort((a, b) => (def.higherBetter ? b - a : a - b))
      if (uniq.length > 1) for (const x of vals) if (x.v === uniq[0]) r.set(x.m, 1)
      if (uniq.length > 2) for (const x of vals) if (x.v === uniq[1]) r.set(x.m, 2)
    }
    cache.set(ck, r)
    return r
  }
  return {
    parts: (s, m) => {
      const shown = keys.filter((k) => !(defs[k]?.fullReference && m === referenceMethod))
      if (!shown.length) return null
      const vals = shown.map((k) => lookup(s, m, k))
      if (vals.every((v) => v === undefined)) return null
      return shown.map((k, i) => ({ text: fmt(vals[i], defs[k]?.digits ?? 3), rank: ranks(s, k).get(m) ?? null }))
    }
  }
}

/**
 * Renames the methods a figure refers to (its method list and the keys of restyled labels),
 * dropping those that map to null. Quick-compare figures name tracks by session ids, which
 * projects store as stable keys.
 */
export function remapFigureMethods(spec: FigureSpec, map: (id: string) => string | null): FigureSpec {
  const labelStyles: Record<string, TextStyle> = {}
  for (const [key, st] of Object.entries(spec.labelStyles ?? {})) {
    const parts = key.split(':')
    const at = parts[0] === 'mh' ? 1 : parts[0] === 'mc' || parts[0] === 'mv' ? 2 : -1
    if (at < 0) {
      labelStyles[key] = st
      continue
    }
    const id = map(parts[at])
    if (id === null) continue
    parts[at] = id
    labelStyles[parts.join(':')] = st
  }
  return { ...spec, methods: spec.methods.map(map).filter((x): x is string => x !== null), labelStyles }
}
