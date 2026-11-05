import { describe, expect, it } from 'vitest'
import { cellMetrics, clampRoi, DEFAULT_FIGURE, layoutFigure, type FigureSpec } from '../src/renderer/src/core/figure'

const names = { sample: (s: string) => s, method: (m: string) => m.toUpperCase() }
const spec = (over: Partial<FigureSpec> = {}): FigureSpec => ({ ...DEFAULT_FIGURE, samples: ['a', 'b'], methods: ['gt', 'x', 'y'], gap: 10, padding: 0, fontSize: 20, ...over })
const sizes = { a: { w: 400, h: 200 }, b: { w: 300, h: 300 } }
const images = (l: ReturnType<typeof layoutFigure>) => l.items.filter((i) => i.type === 'image')

describe('figure layout', () => {
  it('lays rows = samples, columns = methods, row height from the sample aspect', () => {
    const l = layoutFigure(spec({ cellSize: 200, methodLabels: 'none' }), sizes, names)
    const im = images(l)
    expect(im).toHaveLength(6)
    expect(im[0]).toMatchObject({ sample: 'a', method: 'gt', x: 0, y: 0, w: 200, h: 100 })
    expect(im[2]).toMatchObject({ sample: 'a', method: 'y', x: 420, y: 0 })
    // second row starts after the 100 px row + gap; square image → 200 high
    expect(im[3]).toMatchObject({ sample: 'b', method: 'gt', x: 0, y: 110, w: 200, h: 200 })
    expect(l.width).toBe(620)
    expect(l.height).toBe(310)
  })

  it('adds captions with method names and metric values', () => {
    const metrics = cellMetrics(
      ['psnr', 'ssim'],
      (_s, m, k) => ({ x: { psnr: 30.123, ssim: 0.9 }, y: { psnr: 31.5, ssim: 0.91 } })[m as 'x' | 'y']?.[k as 'psnr' | 'ssim'],
      { psnr: { digits: 2, higherBetter: true, fullReference: true }, ssim: { digits: 4, higherBetter: true, fullReference: true } },
      ['gt', 'x', 'y'],
      'gt'
    )
    const l = layoutFigure(spec({ cellSize: 200, metrics: ['psnr', 'ssim'] }), sizes, names, metrics)
    const texts = l.items.filter((i) => i.type === 'text')
    expect(texts.map((t) => t.type === 'text' && t.text).slice(0, 5)).toEqual(['GT', 'X', '30.12 / 0.9000', 'Y', '31.50 / 0.9100'])
    // each metric is ranked on its own: y is best on both
    const best = texts.find((t) => t.type === 'text' && t.text.startsWith('31.50'))
    expect(best?.type === 'text' && best.runs).toEqual([{ text: '31.50', bold: true, color: '#d32f2f' }, { text: ' / ' }, { text: '0.9100', bold: true, color: '#d32f2f' }])
    // only two ranked methods → no second place
    const other = texts.find((t) => t.type === 'text' && t.text.startsWith('30.12'))
    expect(other?.type === 'text' && other.runs?.every((r) => !r.color)).toBe(true)
    // caption height: two lines of 20 × 1.3 + gap / 2
    expect(l.height).toBe(100 + 57 + 10 + 200 + 57)
  })

  it('puts zoomed ROIs below the image, keeping their aspect', () => {
    const l = layoutFigure(
      spec({ cellSize: 200, methodLabels: 'none', samples: ['b'], rois: { b: [{ x: 0.1, y: 0.1, w: 0.2, h: 0.1, color: '#f00' }, { x: 0.5, y: 0.5, w: 0.1, h: 0.1, color: '#0f0' }] } }),
      sizes,
      names
    )
    const zooms = images(l).filter((i) => i.type === 'image' && i.zoom)
    expect(zooms).toHaveLength(6)
    const [z1, z2] = zooms
    // slots of (200 − 10) / 2 = 95; first ROI is 2:1, second 1:1 → band height 95
    expect(z1).toMatchObject({ x: 0, w: 95, h: 47.5 })
    expect(z2).toMatchObject({ x: 105, w: 95, h: 95, y: 210 })
    expect(l.items.filter((i) => i.type === 'rect')).toHaveLength(12)
  })

  it('places insets in the corners', () => {
    const l = layoutFigure(spec({ cellSize: 200, methodLabels: 'none', samples: ['b'], methods: ['x'], roiLayout: 'inset', roiLineWidth: 2, rois: { b: [{ x: 0, y: 0, w: 0.2, h: 0.2, color: '#f00' }] } }), sizes, names)
    const z = images(l).find((i) => i.type === 'image' && i.zoom)!
    expect(z).toMatchObject({ w: 84, h: 84, x: 200 - 84 - 1, y: 200 - 84 - 1 })
    expect(l.height).toBe(200)
  })

  it('transposes: columns = samples with a shared row height', () => {
    const l = layoutFigure(spec({ cellSize: 100, methodLabels: 'header', transpose: true }), sizes, names)
    const im = images(l)
    expect(im[0]).toMatchObject({ sample: 'a', method: 'gt', w: 200, h: 100 })
    expect(im[3]).toMatchObject({ sample: 'b', method: 'gt', w: 100, h: 100, x: im[0].x + 210 })
    // method names become vertical row labels
    const vertical = l.items.filter((i) => i.type === 'text' && i.vertical)
    expect(vertical).toHaveLength(3)
  })

  it('labels rows with letters', () => {
    const l = layoutFigure(spec({ sampleLabels: 'letter', methodLabels: 'none' }), sizes, names)
    expect(l.items.filter((i) => i.type === 'text').map((t) => t.type === 'text' && t.text)).toEqual(['(a)', '(b)'])
  })

  it('clamps ROIs into the image', () => {
    expect(clampRoi({ x: 0.9, y: -0.1, w: 0.3, h: 0.0001 }, { w: 100, h: 100 })).toEqual({ x: 0.7, y: 0, w: 0.3, h: 0.04 })
  })
})

describe('per-metric ranks', () => {
  it('ranks each metric separately, respecting its direction', () => {
    const vals: Record<string, Record<string, number>> = { a: { psnr: 30, lpips: 0.3 }, b: { psnr: 29, lpips: 0.1 }, c: { psnr: 28, lpips: 0.2 } }
    const m = cellMetrics(
      ['psnr', 'lpips'],
      (_s, id, k) => vals[id]?.[k],
      { psnr: { digits: 2, higherBetter: true, fullReference: true }, lpips: { digits: 3, higherBetter: false, fullReference: true } },
      ['gt', 'a', 'b', 'c'],
      'gt'
    )
    expect(m.parts('s', 'a')).toEqual([{ text: '30.00', rank: 1 }, { text: '0.300', rank: null }])
    expect(m.parts('s', 'b')).toEqual([{ text: '29.00', rank: 2 }, { text: '0.100', rank: 1 }])
    expect(m.parts('s', 'c')).toEqual([{ text: '28.00', rank: null }, { text: '0.200', rank: 2 }])
    expect(m.parts('s', 'gt')).toBeNull()
  })
})
