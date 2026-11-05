/**
 * Writers for figure layouts: canvas (preview, PNG), SVG, PPTX. PDF is the SVG printed by the
 * main process (fonts embedded, any script). All draw the items from layoutFigure.
 */
import { fontStack, type FigureLayout, type FigureItem, type FigureSpec, type Rect } from './figure'

export interface FigureSource {
  image: CanvasImageSource
  width: number
  height: number
}

/** Pixel source rectangle of a normalised crop. */
const srcRect = (s: FigureSource, c: Rect): [number, number, number, number] => [c.x * s.width, c.y * s.height, c.w * s.width, c.h * s.height]

const fontOf = (spec: FigureSpec, size: number, bold?: boolean): string => `${bold ? 'bold ' : ''}${size}px ${fontStack(spec.font)}`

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
  } else {
    ctx.save()
    ctx.fillStyle = it.color ?? '#000'
    ctx.font = fontOf(spec, it.size, it.bold)
    ctx.textAlign = it.align
    ctx.textBaseline = 'alphabetic'
    if (it.vertical) {
      ctx.translate(it.x, it.y)
      ctx.rotate(-Math.PI / 2)
      ctx.textBaseline = 'middle'
      ctx.fillText(it.text, 0, 0)
    } else if (it.runs) {
      // styled runs side by side, aligned as one line
      const widths = it.runs.map((r) => {
        ctx.font = fontOf(spec, it.size, r.bold)
        return ctx.measureText(r.text).width
      })
      const total = widths.reduce((a, b) => a + b, 0)
      let x = it.align === 'center' ? it.x - total / 2 : it.align === 'right' ? it.x - total : it.x
      ctx.textAlign = 'left'
      it.runs.forEach((r, i) => {
        ctx.font = fontOf(spec, it.size, r.bold)
        ctx.fillStyle = r.color ?? it.color ?? '#000'
        ctx.fillText(r.text, x, it.y)
        x += widths[i]
      })
    } else ctx.fillText(it.text, it.x, it.y)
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
  const family = esc(fontStack(spec.font))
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
    } else {
      const anchor = it.align === 'center' ? 'middle' : it.align === 'left' ? 'start' : 'end'
      const attrs = `font-family="${family}" font-size="${n(it.size)}"${it.bold ? ' font-weight="bold"' : ''} fill="${it.color ?? '#000'}" text-anchor="${anchor}"`
      if (it.vertical) out.push(`<text x="0" y="0" ${attrs} dominant-baseline="central" transform="translate(${n(it.x)} ${n(it.y)}) rotate(-90)">${esc(it.text)}</text>`)
      else if (it.runs)
        out.push(
          `<text x="${n(it.x)}" y="${n(it.y)}" ${attrs} xml:space="preserve">${it.runs
            .map((r) => `<tspan${r.bold ? ' font-weight="bold"' : ''}${r.color ? ` fill="${r.color}"` : ''}>${esc(r.text)}</tspan>`)
            .join('')}</text>`
        )
      else out.push(`<text x="${n(it.x)}" y="${n(it.y)}" ${attrs}>${esc(it.text)}</text>`)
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
  const face = spec.font === 'serif' ? 'Times New Roman' : 'Arial'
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
    } else {
      const w = Math.max(it.size * 2, it.text.length * it.size * 0.62 + it.size)
      const h = it.size * 1.4
      const box = it.vertical
        ? { x: (it.x - w / 2) * inch, y: (it.y - h / 2) * inch, w: w * inch, h: h * inch, rotate: 270 }
        : { x: (it.align === 'center' ? it.x - w / 2 : it.align === 'right' ? it.x - w : it.x) * inch, y: (it.y - it.size * 1.05) * inch, w: w * inch, h: h * inch }
      const content = it.runs ? it.runs.map((r) => ({ text: r.text, options: { bold: !!r.bold, color: hex(r.color ?? it.color) } })) : it.text
      slide.addText(content, {
        ...box,
        fontFace: face,
        fontSize: pt(it.size),
        bold: !!it.bold,
        color: hex(it.color),
        align: it.align,
        valign: 'middle',
        margin: 0
      })
    }
  }
  return (await pptx.write({ outputType: 'arraybuffer' })) as ArrayBuffer
}
