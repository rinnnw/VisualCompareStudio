/**
 * Writers for figure layouts: canvas (preview, PNG), SVG, PPTX. PDF is the SVG printed by the
 * main process (fonts embedded, any script). All draw the items from layoutFigure.
 */
import { fontFace, fontStack, type FigureLayout, type FigureItem, type FigureSpec, type FontFamily, type LineDash, type Rect } from './figure'
import { ASCENT, LINE_HEIGHT, itemBox, itemLines, type Measure } from './figureCanvas'

export interface FigureSource {
  image: CanvasImageSource
  width: number
  height: number
}

/** Pixel source rectangle of a normalised crop. */
const srcRect = (s: FigureSource, c: Rect): [number, number, number, number] => [c.x * s.width, c.y * s.height, c.w * s.width, c.h * s.height]

const cssFont = (font: FontFamily, size: number, bold?: boolean, italic?: boolean): string => `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${size}px ${fontStack(font)}`

let measureCtx: OffscreenCanvasRenderingContext2D | null = null
/** Text width with the real fonts (canvas). */
export const canvasMeasure: Measure = (text, size, font, bold, italic) => {
  measureCtx ??= new OffscreenCanvas(1, 1).getContext('2d')!
  measureCtx.font = cssFont(font, size, bold, italic)
  return measureCtx.measureText(text).width
}

type TextItem = Extract<FigureItem, { type: 'text' }>
interface PlacedRun {
  text: string
  /** Relative to the item's anchor (before rotation). */
  x: number
  y: number
  bold: boolean
  italic: boolean
  color: string
}

/** Every run of a text item with its position relative to the anchor (alignment and lines applied). */
export function placeRuns(it: TextItem, figureFont: FontFamily, measure: Measure): PlacedRun[] {
  const font = it.font ?? figureFont
  const lines = itemLines(it)
  const lineH = it.size * LINE_HEIGHT
  const out: PlacedRun[] = []
  const widths = lines.map((line) => line.map((r) => measure(r.text, it.size, font, r.bold ?? it.bold, r.italic ?? it.italic)))
  const blockH = (lines.length - 1) * lineH + it.size * 1.15
  lines.forEach((line, i) => {
    const total = widths[i].reduce((a, b) => a + b, 0)
    let x = it.vertical || it.align === 'center' ? -total / 2 : it.align === 'right' ? -total : 0
    const y = it.vertical ? -blockH / 2 + it.size * ASCENT + i * lineH : i * lineH
    line.forEach((r, k) => {
      out.push({ text: r.text, x, y, bold: !!(r.bold ?? it.bold), italic: !!(r.italic ?? it.italic), color: r.color ?? it.color ?? '#000' })
      x += widths[i][k]
    })
  })
  return out
}

/** Outline width of haloed labels, as a share of the font size. */
const HALO = 0.16

const DASH: Record<LineDash, (w: number) => number[]> = {
  solid: () => [],
  dashed: (w) => [w * 4, w * 3],
  dotted: (w) => [w, w * 2]
}

export function drawFigure(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  layout: FigureLayout,
  spec: FigureSpec,
  source: (sample: string, method: string) => FigureSource | undefined,
  scale = 1
): void {
  ctx.save()
  ctx.scale(scale, scale)
  ctx.clearRect(0, 0, layout.width, layout.height)
  if (spec.background === 'white') {
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, layout.width, layout.height)
  }
  for (const it of layout.items) drawItem(ctx, it, spec, source)
  ctx.restore()
}

function drawItem(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  it: FigureItem,
  spec: FigureSpec,
  source: (sample: string, method: string) => FigureSource | undefined
): void {
  if (it.type === 'image') {
    const s = source(it.sample, it.method)
    if (!s) {
      ctx.fillStyle = '#eee'
      ctx.fillRect(it.x, it.y, it.w, it.h)
      ctx.strokeStyle = '#bbb'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(it.x, it.y)
      ctx.lineTo(it.x + it.w, it.y + it.h)
      ctx.moveTo(it.x + it.w, it.y)
      ctx.lineTo(it.x, it.y + it.h)
      ctx.stroke()
      return
    }
    ctx.imageSmoothingEnabled = !it.zoom || spec.zoomSmoothing
    ctx.imageSmoothingQuality = 'high'
    const [sx, sy, sw, sh] = srcRect(s, it.crop)
    ctx.drawImage(s.image, sx, sy, sw, sh, it.x, it.y, it.w, it.h)
  } else if (it.type === 'rect') {
    ctx.strokeStyle = it.color
    ctx.lineWidth = it.lineWidth
    ctx.strokeRect(it.x, it.y, it.w, it.h)
  } else if (it.type === 'line') {
    ctx.save()
    ctx.strokeStyle = it.color
    ctx.lineWidth = it.width
    ctx.lineCap = it.dash === 'dotted' ? 'round' : 'butt'
    ctx.setLineDash(DASH[it.dash](it.width))
    ctx.beginPath()
    ctx.moveTo(it.x1, it.y1)
    ctx.lineTo(it.x2, it.y2)
    ctx.stroke()
    ctx.restore()
  } else {
    ctx.save()
    ctx.translate(it.x, it.y)
    if (it.vertical) ctx.rotate(-Math.PI / 2)
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    const font = it.font ?? spec.font
    for (const r of placeRuns(it, spec.font, canvasMeasure)) {
      ctx.font = cssFont(font, it.size, r.bold, r.italic)
      if (it.halo) {
        ctx.strokeStyle = it.halo
        ctx.lineWidth = it.size * HALO
        ctx.lineJoin = 'round'
        ctx.strokeText(r.text, r.x, r.y)
      }
      ctx.fillStyle = r.color
      ctx.fillText(r.text, r.x, r.y)
    }
    ctx.restore()
  }
}

/** Renders the figure into a canvas at `scale` (2 = twice the layout size). */
export function renderFigureCanvas(layout: FigureLayout, spec: FigureSpec, source: (s: string, m: string) => FigureSource | undefined, scale: number): OffscreenCanvas {
  const c = new OffscreenCanvas(Math.round(layout.width * scale), Math.round(layout.height * scale))
  drawFigure(c.getContext('2d')!, layout, spec, source, scale)
  return c
}

// ---------------------------------------------------------------- embedded image crops

/**
 * PNG of one image item at the resolution it deserves: full images and smooth zooms at the
 * source's own pixels; nearest-neighbour zooms are pre-scaled with hard edges (at least 4× the
 * layout size) so viewers that smooth embedded images still show crisp pixels.
 */
async function cropPng(s: FigureSource, it: Extract<FigureItem, { type: 'image' }>, spec: FigureSpec): Promise<{ data: string; w: number; h: number }> {
  const [sx, sy, sw, sh] = srcRect(s, it.crop)
  let w = Math.max(1, Math.round(sw))
  let h = Math.max(1, Math.round(sh))
  const nearest = it.zoom && !spec.zoomSmoothing
  if (nearest) {
    const k = Math.max(1, Math.ceil((it.w * 4) / w))
    w *= k
    h *= k
  }
  const c = new OffscreenCanvas(w, h)
  const ctx = c.getContext('2d')!
  ctx.imageSmoothingEnabled = !nearest
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(s.image, sx, sy, sw, sh, 0, 0, w, h)
  const blob = await c.convertToBlob({ type: 'image/png' })
  return { data: await blobToDataUrl(blob), w, h }
}

const blobToDataUrl = (b: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result as string)
    r.onerror = () => reject(r.error)
    r.readAsDataURL(b)
  })

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const n = (v: number): string => (Math.round(v * 100) / 100).toString()

// ---------------------------------------------------------------- SVG

export async function figureSvg(layout: FigureLayout, spec: FigureSpec, source: (s: string, m: string) => FigureSource | undefined): Promise<string> {
  const out: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}">`
  ]
  if (spec.background === 'white') out.push(`<rect width="100%" height="100%" fill="#fff"/>`)
  for (const it of layout.items) {
    if (it.type === 'image') {
      const s = source(it.sample, it.method)
      if (!s) {
        out.push(`<rect x="${n(it.x)}" y="${n(it.y)}" width="${n(it.w)}" height="${n(it.h)}" fill="#eee"/>`)
        continue
      }
      const png = await cropPng(s, it, spec)
      const pix = it.zoom && !spec.zoomSmoothing ? ' style="image-rendering:pixelated"' : ''
      out.push(`<image x="${n(it.x)}" y="${n(it.y)}" width="${n(it.w)}" height="${n(it.h)}" preserveAspectRatio="none"${pix} href="${png.data}"/>`)
    } else if (it.type === 'rect') {
      out.push(`<rect x="${n(it.x)}" y="${n(it.y)}" width="${n(it.w)}" height="${n(it.h)}" fill="none" stroke="${it.color}" stroke-width="${n(it.lineWidth)}"/>`)
    } else if (it.type === 'line') {
      const dash = DASH[it.dash](it.width)
      out.push(
        `<line x1="${n(it.x1)}" y1="${n(it.y1)}" x2="${n(it.x2)}" y2="${n(it.y2)}" stroke="${it.color}" stroke-width="${n(it.width)}"${dash.length ? ` stroke-dasharray="${dash.map(n).join(' ')}"` : ''}${it.dash === 'dotted' ? ' stroke-linecap="round"' : ''}/>`
      )
    } else {
      const family = esc(fontStack(it.font ?? spec.font))
      const runs = placeRuns(it, spec.font, canvasMeasure)
      const transform = `translate(${n(it.x)} ${n(it.y)})${it.vertical ? ' rotate(-90)' : ''}`
      // one <text> per run at its measured position: identical in every viewer, no reflow
      const halo = it.halo ? ` stroke="${it.halo}" stroke-width="${n(it.size * HALO)}" stroke-linejoin="round" paint-order="stroke"` : ''
      out.push(
        `<g transform="${transform}" font-family="${family}" font-size="${n(it.size)}"${halo}>${runs
          .map(
            (r) =>
              `<text x="${n(r.x)}" y="${n(r.y)}" fill="${r.color}"${r.bold ? ' font-weight="bold"' : ''}${r.italic ? ' font-style="italic"' : ''} xml:space="preserve">${esc(r.text)}</text>`
          )
          .join('')}</g>`
      )
    }
  }
  out.push('</svg>')
  return out.join('\n')
}

// ---------------------------------------------------------------- PPTX

/**
 * One slide the size of the figure (10 in wide) with every image, box and label as its own
 * object, so the figure can be rearranged in PowerPoint / Keynote / WPS.
 */
export async function figurePptx(layout: FigureLayout, spec: FigureSpec, source: (s: string, m: string) => FigureSource | undefined): Promise<ArrayBuffer> {
  const { default: PptxGenJS } = await import('pptxgenjs')
  const pptx = new PptxGenJS()
  const inch = 10 / layout.width
  pptx.defineLayout({ name: 'FIGURE', width: 10, height: layout.height * inch })
  pptx.layout = 'FIGURE'
  const slide = pptx.addSlide()
  if (spec.background === 'white') slide.background = { color: 'FFFFFF' }
  const pt = (px: number): number => Math.max(1, px * inch * 72)
  const hex = (c?: string): string => (c ?? '#000000').replace('#', '').toUpperCase().padStart(6, '0')
  for (const it of layout.items) {
    if (it.type === 'image') {
      const s = source(it.sample, it.method)
      if (!s) continue
      const png = await cropPng(s, it, spec)
      slide.addImage({ data: png.data, x: it.x * inch, y: it.y * inch, w: it.w * inch, h: it.h * inch })
    } else if (it.type === 'rect') {
      slide.addShape(pptx.ShapeType.rect, {
        x: it.x * inch,
        y: it.y * inch,
        w: it.w * inch,
        h: it.h * inch,
        line: { color: hex(it.color), width: pt(it.lineWidth) },
        fill: { type: 'none' }
      })
    } else if (it.type === 'line') {
      slide.addShape(pptx.ShapeType.line, {
        x: Math.min(it.x1, it.x2) * inch,
        y: Math.min(it.y1, it.y2) * inch,
        w: Math.max(0.001, Math.abs(it.x2 - it.x1) * inch),
        h: Math.max(0.001, Math.abs(it.y2 - it.y1) * inch),
        flipV: (it.x2 - it.x1) * (it.y2 - it.y1) < 0,
        line: { color: hex(it.color), width: pt(it.width), dashType: it.dash === 'dashed' ? 'dash' : it.dash === 'dotted' ? 'sysDot' : 'solid' }
      })
    } else {
      const box = itemBox(it, spec.font, canvasMeasure)
      // a little wider than measured: PowerPoint's font metrics differ slightly from the browser's
      const pad = it.size * 0.6
      const lines = itemLines(it)
      const content = lines.flatMap((line, i) =>
        (line.length ? line : [{ text: '' }]).map((r, k) => ({
          text: r.text,
          options: {
            bold: !!(r.bold ?? it.bold),
            italic: !!(r.italic ?? it.italic),
            color: hex(r.color ?? it.color),
            ...(it.halo ? { outline: { color: hex(it.halo), size: pt(it.size * HALO * 0.5) } } : {}),
            ...(k === line.length - 1 && i < lines.length - 1 ? { breakLine: true } : {})
          }
        }))
      )
      const place = it.vertical
        ? { x: (it.x - box.h / 2 - pad / 2) * inch, y: (it.y - box.w / 2) * inch, w: (box.h + pad) * inch, h: box.w * inch, rotate: 270 }
        : { x: (box.x - (it.align === 'center' ? pad / 2 : it.align === 'right' ? pad : 0)) * inch, y: box.y * inch, w: (box.w + pad) * inch, h: box.h * inch }
      slide.addText(content, {
        ...place,
        fontFace: fontFace(it.font ?? spec.font),
        fontSize: pt(it.size),
        align: it.vertical ? 'center' : it.align,
        valign: 'top',
        margin: 0,
        lineSpacingMultiple: LINE_HEIGHT * 0.87
      })
    }
  }
  return (await pptx.write({ outputType: 'arraybuffer' })) as ArrayBuffer
}
