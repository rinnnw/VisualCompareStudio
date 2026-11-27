import { describe, expect, it } from 'vitest'
import { DEFAULT_FIGURE, layoutFigure, type FigureSpec } from '../src/renderer/src/core/figure'
import { alignBoxes, approxMeasure, composeFigure, itemBox, itemLines, normalizeRuns, snapBox, styleLabel, toggleRuns } from '../src/renderer/src/core/figureCanvas'

const names = { sample: (s: string) => s, method: (m: string) => m.toUpperCase() }
const sizes = { a: { w: 400, h: 200 } }
const spec = (over: Partial<FigureSpec> = {}): FigureSpec => ({ ...DEFAULT_FIGURE, samples: ['a'], methods: ['gt', 'x'], gap: 10, padding: 8, fontSize: 20, cellSize: 200, ...over })
const compose = (sp: FigureSpec) => composeFigure(sp, layoutFigure(sp, sizes, names), approxMeasure)

describe('figure canvas', () => {
  it('keeps the grid alone unchanged', () => {
    const sp = spec()
    const g = layoutFigure(sp, sizes, names)
    const c = compose(sp)
    expect([c.width, c.height, c.origin]).toEqual([g.width, g.height, { x: 0, y: 0 }])
    expect(c.items).toEqual(g.items)
  })

  it('grows the canvas for elements outside the grid and shifts everything', () => {
    const sp = spec({ elements: [{ id: 't', type: 'text', x: -100, y: 10, runs: [{ text: 'Scene' }], size: 20, align: 'left' }] })
    const c = compose(sp)
    // text starts 100 px left of the grid, plus the margin around it
    expect(c.origin).toEqual({ x: 108, y: 0 })
    const img = c.items.find((i) => i.type === 'image')!
    expect(img.type === 'image' && img.x).toBe(8 + 108)
    const text = c.items.find((i) => i.type === 'text' && i.element === 't')!
    expect(itemBox(text, 'serif', approxMeasure).x).toBeCloseTo(8)
  })

  it('draws divider lines between rows and columns of the grid', () => {
    const sp = spec({ samples: ['a', 'b'], gridLines: { rows: true, cols: true, color: '#000', width: 1, dash: 'dashed' } })
    const c = composeFigure(sp, layoutFigure(sp, { a: { w: 400, h: 200 }, b: { w: 400, h: 200 } }, names), approxMeasure)
    const lines = c.items.filter((i) => i.type === 'line')
    expect(lines).toHaveLength(2)
    const col = lines.find((l) => l.type === 'line' && l.x1 === l.x2)!
    expect(col.type === 'line' && col.x1).toBe(8 + 200 + 5)
  })

  it('restyles and rewords generated labels', () => {
    const sp = spec({ labelStyles: { 'mc:a:x': { bold: true, italic: true, color: '#f00', runs: [{ text: 'Ours' }] } } })
    const label = compose(sp).items.find((i) => i.type === 'text' && i.key === 'mc:a:x')!
    expect(label).toMatchObject({ text: 'Ours', bold: true, italic: true, color: '#f00' })
    // a hand style beats the metric highlight colour
    const metric = styleLabel({ type: 'text', x: 0, y: 0, text: '30 / 0.9', size: 10, align: 'center', runs: [{ text: '30', bold: true, color: '#d32f2f' }, { text: ' / 0.9' }] }, { color: '#000' })
    expect(metric.runs?.map((r) => r.color)).toEqual(['#000', '#000'])
  })

  it('splits runs into lines', () => {
    const lines = itemLines({ type: 'text', x: 0, y: 0, text: '', size: 10, align: 'left', runs: [{ text: 'a\nb', bold: true }, { text: 'c' }] })
    expect(lines).toEqual([[{ text: 'a', bold: true }], [{ text: 'b', bold: true }, { text: 'c' }]])
    expect(normalizeRuns([{ text: 'a', bold: true }, { text: 'b', bold: true }, { text: '' }, { text: 'c' }])).toEqual([{ text: 'ab', bold: true }, { text: 'c' }])
    expect(toggleRuns([{ text: 'a', bold: true }, { text: 'b' }], 'bold').every((r) => r.bold)).toBe(true)
    expect(toggleRuns([{ text: 'a', bold: true }], 'bold')[0].bold).toBe(false)
  })

  it('snaps to edges and centres within the tolerance', () => {
    const other = { x: 100, y: 100, w: 50, h: 20 }
    const r = snapBox({ x: 97, y: 300, w: 40, h: 10 }, [other], 5)
    expect(r.dx).toBe(3) // left edges
    expect(r.dy).toBe(0)
    expect(r.guides[0]).toMatchObject({ axis: 'x', at: 100 })
    const c = snapBox({ x: 300, y: 104, w: 10, h: 10 }, [other], 5)
    expect(c.dy).toBe(1) // vertical centres: 110 vs 109
    expect(snapBox({ x: 120, y: 300, w: 10, h: 10 }, [other], 2).dx).toBe(0)
  })

  it('aligns and distributes boxes', () => {
    const boxes = [
      { x: 0, y: 0, w: 10, h: 10 },
      { x: 50, y: 20, w: 20, h: 10 },
      { x: 30, y: 5, w: 10, h: 30 }
    ]
    expect(alignBoxes(boxes, 'left').map((o) => o.dx)).toEqual([0, -50, -30])
    expect(alignBoxes(boxes, 'bottom').map((o) => o.dy)).toEqual([25, 5, 0])
    // spread: 0..70 wide, 40 of boxes → 15 between each
    expect(alignBoxes(boxes, 'hspread').map((o) => o.dx)).toEqual([0, 0, -5])
  })
})

describe('figure method ids in projects', () => {
  it('maps methods and restyled label keys, dropping unknown ones', async () => {
    const { remapFigureMethods } = await import('../src/renderer/src/core/figure')
    const sp = spec({ methods: ['t1', 't2', 'gone'], labelStyles: { 'mc:current:t2': { bold: true }, 'mh:t1': { italic: true }, 'sl:current': { color: '#f00' }, 'mv:current:gone': { bold: true } } })
    const map = { t1: '#0', t2: '#1' } as Record<string, string>
    const out = remapFigureMethods(sp, (id) => map[id] ?? null)
    expect(out.methods).toEqual(['#0', '#1'])
    expect(out.labelStyles).toEqual({ 'mc:current:#1': { bold: true }, 'mh:#0': { italic: true }, 'sl:current': { color: '#f00' } })
  })
})

describe('temporal profile layout', () => {
  it('puts the reference frame left of the grid with the slice marked', () => {
    const sp = spec({ transpose: true, profile: { ...DEFAULT_FIGURE.profile, on: true, showFrame: true, lines: { a: { y: 0.25, x0: 0.5, x1: 1 } } } })
    const grid = layoutFigure(sp, { a: { w: 400, h: 100 } }, names)
    const c = composeFigure(sp, grid, approxMeasure, { a: { w: 200, h: 100 } })
    const frame = c.items.find((i) => i.type === 'image' && i.method === '@frame')!
    const imgs = c.items.filter((i) => i.type === 'image' && i.method !== '@frame')
    expect(frame.type === 'image' && imgs.every((i) => i.type === 'image' && i.x > frame.x + frame.w)).toBe(true)
    // spans the stacked methods; 2:1 aspect
    if (frame.type !== 'image') throw new Error()
    // two 200 px rows, a 31 px caption and a 10 px gap between them
    expect(frame.h).toBeCloseTo(200 + 31 + 10 + 200)
    expect(frame.w).toBeCloseTo(frame.h * 2)
    const red = c.items.find((i) => i.type === 'line')!
    expect(red.type === 'line' && [red.x1, red.x2, red.y1]).toEqual([frame.x + frame.w / 2, frame.x + frame.w, frame.y + frame.h / 4])
    expect(c.origin!.x).toBeGreaterThan(0)
  })
})
