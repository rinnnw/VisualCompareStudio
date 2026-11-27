import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { clampRoi, fontStack, FRAME, ROI_COLORS, type CanvasElement, type FigureItem, type FigureLayout, type FigureSpec, type LineDash, type TextRun, type TextStyle } from '../core/figure'
import { alignBoxes, ASCENT, itemBox, LINE_HEIGHT, moveElement, normalizeRuns, segmentDistance, snapBox, toggleRuns, type AlignOp, type Box, type Guide } from '../core/figureCanvas'
import { canvasMeasure, drawFigure, type FigureSource } from '../core/figureRender'
import { FontPicker } from './FontPicker'
import { Icon, type IconName } from './Icon'
import { IconButton } from './ui'
import { t as tr } from '../../../shared/i18n'

export type Tool = 'select' | 'roi' | 'text' | 'line'

interface Selection {
  elements: string[]
  labels: string[]
  grid: boolean
  roi: { sample: string; index: number } | null
}
const NONE: Selection = { elements: [], labels: [], grid: false, roi: null }

type Pt = { x: number; y: number }
type ImageItem = Extract<FigureItem, { type: 'image' }>
type TextItem = Extract<FigureItem, { type: 'text' }>

/** Screen → canvas mapping frozen at the start of a drag (the canvas may grow and re-centre meanwhile). */
interface Frame {
  left: number
  top: number
  origin: Pt
}
type Drag = { frame: Frame } & (
  | { kind: 'move'; start: Pt; orig: FigureSpec; box: Box; others: Box[]; moved: boolean }
  | { kind: 'end'; id: string; which: 1 | 2; orig: FigureSpec }
  | { kind: 'roi'; sample: string; img: ImageItem; start: Pt; index: number; origRoi: FigureSpec['rois'][string][number] | null; cur: FigureSpec['rois'][string][number] | null }
  | { kind: 'line'; start: Pt; cur: Pt }
  | { kind: 'pline'; sample: string; img: ImageItem; start: Pt; cur: Pt }
)

let nextId = 0
const newId = (): string => `e${Date.now().toString(36)}${(nextId++).toString(36)}`

/** Runs → HTML for the inline editor. */
function runsHtml(runs: TextRun[]): string {
  const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return runs
    .map((r) => {
      let h = esc(r.text).replace(/\n/g, '<br>')
      if (r.bold) h = `<b>${h}</b>`
      if (r.italic) h = `<i>${h}</i>`
      if (r.color) h = `<span style="color:${r.color}">${h}</span>`
      return h
    })
    .join('')
}

/** The inline editor's DOM → runs (bold / italic / colour, line breaks). */
function domRuns(root: HTMLElement): TextRun[] {
  const out: TextRun[] = []
  const walk = (node: Node, st: { bold: boolean; italic: boolean; color?: string }, first: { v: boolean }): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent ?? ''
      if (text) out.push({ text, bold: st.bold, italic: st.italic, color: st.color })
      first.v = false
      return
    }
    if (!(node instanceof HTMLElement)) return
    if (node.tagName === 'BR') {
      out.push({ text: '\n' })
      return
    }
    // the editor box itself carries the item's base style; only marks inside it count
    const css = node === root ? ({} as CSSStyleDeclaration) : node.style
    const next = {
      bold: st.bold || node.tagName === 'B' || node.tagName === 'STRONG' || css.fontWeight === 'bold' || Number(css.fontWeight) >= 600,
      italic: st.italic || node.tagName === 'I' || node.tagName === 'EM' || css.fontStyle === 'italic',
      color: css.color || (node !== root && node.getAttribute('color')) || st.color
    }
    if (css.fontWeight === 'normal' || css.fontWeight === '400') next.bold = false
    if (css.fontStyle === 'normal') next.italic = false
    // block elements (Chromium wraps new lines in <div>) start a new line
    const block = node !== root && (node.tagName === 'DIV' || node.tagName === 'P')
    if (block && out.length && !out[out.length - 1].text.endsWith('\n')) out.push({ text: '\n' })
    for (const child of node.childNodes) walk(child, next, first)
  }
  walk(root, { bold: false, italic: false }, { v: true })
  const runs = normalizeRuns(out.map((r) => ({ ...r, color: r.color ? cssColorHex(r.color) : undefined })))
  // trailing line break left by the editor
  const last = runs[runs.length - 1]
  if (last?.text.endsWith('\n')) last.text = last.text.replace(/\n+$/, '')
  return runs.filter((r) => r.text)
}

/** rgb(…) → #rrggbb. */
function cssColorHex(c: string): string {
  const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c)
  if (!m) return c
  return `#${[m[1], m[2], m[3]].map((v) => Number(v).toString(16).padStart(2, '0')).join('')}`
}

const plainRuns = (it: TextItem): TextRun[] => it.runs ?? [{ text: it.text }]

export function FigureCanvasEditor({
  spec,
  shown,
  layout,
  grid,
  setDraft,
  commit,
  undo,
  redo,
  canUndo,
  canRedo,
  source,
  sourcesVersion,
  sizes,
  tool,
  setTool,
  onClose
}: {
  spec: FigureSpec
  shown: FigureSpec
  layout: FigureLayout
  grid: FigureLayout
  setDraft: (s: FigureSpec | null) => void
  commit: (s: FigureSpec, merge?: string) => void
  undo: () => void
  redo: () => void
  canUndo: boolean
  canRedo: boolean
  source: (s: string, m: string) => FigureSource | undefined
  sourcesVersion: number
  sizes: Record<string, { w: number; h: number }>
  tool: Tool
  setTool: (t: Tool) => void
  onClose: () => void
}): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const editRef = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState(1)
  const [sel, setSel] = useState<Selection>(NONE)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [guides, setGuides] = useState<Guide[]>([])
  const [editing, setEditing] = useState<{ element?: string; label?: string } | null>(null)
  const origin = layout.origin ?? { x: 0, y: 0 }

  // ---------------------------------------------------------------- fit and draw

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const update = (): void => {
      if (drag) return // keep the scale while dragging, or the canvas would jump under the pointer
      setFit(Math.min(1.5, (el.clientWidth - 48) / layout.width, (el.clientHeight - 48) / layout.height))
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [layout.width, layout.height, !!drag])

  useLayoutEffect(() => {
    const c = canvasRef.current
    if (!c) return
    const dpr = window.devicePixelRatio || 1
    c.width = Math.round(layout.width * fit * dpr)
    c.height = Math.round(layout.height * fit * dpr)
    c.style.width = `${layout.width * fit}px`
    c.style.height = `${layout.height * fit}px`
    const shownLayout = drag?.kind === 'line' ? { ...layout, items: [...layout.items, lineDraft(drag)] } : layout
    drawFigure(c.getContext('2d')!, shownLayout, shown, source, fit * dpr)
  }, [layout, fit, sourcesVersion, shown, drag])

  // automated tests read the layout (VCS_DEBUG only)
  useEffect(() => {
    const dbg = (window as unknown as { __vcs?: Record<string, unknown> }).__vcs
    if (dbg) dbg.figureView = { layout, fit, origin: layout.origin }
  }, [layout, fit])

  // drop selections that no longer exist
  useEffect(() => {
    const ids = new Set(spec.elements.map((e) => e.id))
    const keys = new Set(layout.items.flatMap((i) => (i.type === 'text' && i.key ? [i.key] : [])))
    setSel((s) => {
      const elements = s.elements.filter((id) => ids.has(id))
      const labels = s.labels.filter((k) => keys.has(k))
      const roi = s.roi && spec.rois[s.roi.sample]?.[s.roi.index] ? s.roi : null
      return elements.length === s.elements.length && labels.length === s.labels.length && roi === s.roi ? s : { ...s, elements, labels, roi }
    })
  }, [spec, layout])

  // ---------------------------------------------------------------- geometry

  const font = shown.font
  const boxOf = (it: FigureItem): Box => itemBox(it, font, canvasMeasure)
  const elementItem = (id: string): FigureItem | undefined => layout.items.find((i) => (i.type === 'text' || i.type === 'line') && i.element === id)
  const labelItem = (key: string): TextItem | undefined => layout.items.find((i): i is TextItem => i.type === 'text' && i.key === key)
  const gridBox: Box = { x: (shown.gridAt?.x ?? 0) + origin.x, y: (shown.gridAt?.y ?? 0) + origin.y, w: grid.width, h: grid.height }
  const mainImages = layout.items.filter((i): i is ImageItem => i.type === 'image' && !i.zoom && i.method !== FRAME)
  const frameImages = layout.items.filter((i): i is ImageItem => i.type === 'image' && i.method === FRAME)
  const labels = layout.items.filter((i): i is TextItem => i.type === 'text' && !!i.key && !!i.text)
  const toLayout = (e: { clientX: number; clientY: number }): Pt => {
    const r = canvasRef.current!.getBoundingClientRect()
    return { x: (e.clientX - r.left) / fit, y: (e.clientY - r.top) / fit }
  }
  const toCanvas = (p: Pt): Pt => ({ x: p.x - origin.x, y: p.y - origin.y })
  const frameNow = (): Frame => {
    const r = canvasRef.current!.getBoundingClientRect()
    return { left: r.left, top: r.top, origin }
  }
  /** Pointer in canvas coordinates through a drag's frozen frame. */
  const inFrame = (e: { clientX: number; clientY: number }, f: Frame): Pt => ({ x: (e.clientX - f.left) / fit - f.origin.x, y: (e.clientY - f.top) / fit - f.origin.y })
  const tol = 6 / fit
  const inBox = (p: Pt, b: Box, pad = 0): boolean => p.x >= b.x - pad && p.x <= b.x + b.w + pad && p.y >= b.y - pad && p.y <= b.y + b.h + pad

  function lineDraft(d: Extract<Drag, { kind: 'line' }>): FigureItem {
    return { type: 'line', x1: d.start.x + origin.x, y1: d.start.y + origin.y, x2: d.cur.x + origin.x, y2: d.cur.y + origin.y, color: '#000000', width: Math.max(1, shown.gridLines?.width ?? 1), dash: 'solid' }
  }

  /** Topmost free element under the point. */
  const hitElement = (p: Pt): string | null => {
    for (let i = spec.elements.length - 1; i >= 0; i--) {
      const el = spec.elements[i]
      const it = elementItem(el.id)
      if (!it) continue
      if (it.type === 'line') {
        if (segmentDistance(p, { x: it.x1, y: it.y1 }, { x: it.x2, y: it.y2 }) <= Math.max(tol, it.width / 2 + 2 / fit)) return el.id
      } else if (inBox(p, boxOf(it), 3 / fit)) return el.id
    }
    return null
  }
  const hitLabel = (p: Pt): string | null => labels.find((l) => inBox(p, boxOf(l), 2 / fit))?.key ?? null
  const hitRoi = (p: Pt): { img: ImageItem; index: number; local: Pt } | null => {
    const img = mainImages.find((i) => inBox(p, i))
    if (!img) return null
    const local = { x: (p.x - img.x) / img.w, y: (p.y - img.y) / img.h }
    const index = (shown.rois[img.sample] ?? []).findIndex((r) => local.x >= r.x && local.x <= r.x + r.w && local.y >= r.y && local.y <= r.y + r.h)
    return { img, index, local }
  }

  // ---------------------------------------------------------------- pointer

  const onDown = (e: React.PointerEvent): void => {
    if (e.button !== 0) return
    if (editing) finishEditing()
    const p = toLayout(e)
    const c = toCanvas(p)
    ;(e.target as Element).setPointerCapture(e.pointerId)

    if (tool === 'text') {
      e.preventDefault()
      const el: CanvasElement = { id: newId(), type: 'text', x: c.x, y: c.y - shown.fontSize * ASCENT, runs: [{ text: tr('figure.newText') }], size: shown.fontSize, align: 'left' }
      commit({ ...spec, elements: [...spec.elements, el] })
      setSel({ ...NONE, elements: [el.id] })
      setTool('select')
      setEditing({ element: el.id })
      return
    }
    if (tool === 'line') {
      setDrag({ kind: 'line', frame: frameNow(), start: c, cur: c })
      return
    }

    // line endpoints of a selected line
    if (sel.elements.length === 1) {
      const el = spec.elements.find((x) => x.id === sel.elements[0])
      if (el?.type === 'line') {
        const a = { x: el.x1 + origin.x, y: el.y1 + origin.y }
        const b = { x: el.x2 + origin.x, y: el.y2 + origin.y }
        const which = Math.hypot(p.x - a.x, p.y - a.y) <= tol ? 1 : Math.hypot(p.x - b.x, p.y - b.y) <= tol ? 2 : 0
        if (which) {
          setDrag({ kind: 'end', frame: frameNow(), id: el.id, which: which as 1 | 2, orig: spec })
          return
        }
      }
    }

    const el = hitElement(p)
    const label = el ? null : hitLabel(p)
    if (el || label) {
      const additive = e.shiftKey || e.metaKey || e.ctrlKey
      const next: Selection = additive ? { ...sel, roi: null } : sel.elements.includes(el ?? '') || sel.labels.includes(label ?? '') ? { ...sel, roi: null } : { ...NONE }
      if (el) next.elements = additive && sel.elements.includes(el) ? next.elements.filter((x) => x !== el) : [...new Set([...next.elements, el])]
      if (label) next.labels = additive && sel.labels.includes(label) ? next.labels.filter((x) => x !== label) : [...new Set([...next.labels, label])]
      setSel(next)
      if (el || next.grid) startMove(p, next)
      return
    }

    // temporal profiles: drag across the reference frame to choose the slice
    const fimg = shown.profile?.on ? frameImages.find((i) => inBox(p, i)) : undefined
    if (fimg) {
      const local = { x: Math.min(1, Math.max(0, (p.x - fimg.x) / fimg.w)), y: Math.min(1, Math.max(0, (p.y - fimg.y) / fimg.h)) }
      setSel(NONE)
      setDrag({ kind: 'pline', frame: frameNow(), sample: fimg.sample, img: fimg, start: local, cur: local })
      return
    }

    const roi = hitRoi(p)
    if (roi && (roi.index >= 0 || tool === 'roi')) {
      const rois = shown.rois[roi.img.sample] ?? []
      if (roi.index < 0 && rois.length >= 4) return
      setSel({ ...NONE, roi: roi.index >= 0 ? { sample: roi.img.sample, index: roi.index } : null })
      setDrag({ kind: 'roi', frame: frameNow(), sample: roi.img.sample, img: roi.img, start: roi.local, index: roi.index >= 0 ? roi.index : rois.length, origRoi: roi.index >= 0 ? rois[roi.index] : null, cur: null })
      return
    }

    if (inBox(p, gridBox) && tool === 'select') {
      const next = e.shiftKey ? { ...sel, grid: true, roi: null } : { ...NONE, grid: true }
      setSel(next)
      startMove(p, next)
      return
    }
    setSel(NONE)
  }

  /** Starts moving the selected elements (and the grid) with snapping to everything else. */
  function startMove(p: Pt, s: Selection): void {
    const moving = [...s.elements.map((id) => elementItem(id)).filter((i): i is FigureItem => !!i).map(boxOf), ...(s.grid ? [gridBox] : [])]
    if (!moving.length) return
    const box = union(moving)
    const others = [
      ...spec.elements.filter((x) => !s.elements.includes(x.id)).flatMap((x) => (elementItem(x.id) ? [boxOf(elementItem(x.id)!)] : [])),
      ...(s.grid ? [] : [gridBox, ...mainImages.map((i) => ({ x: i.x, y: i.y, w: i.w, h: i.h })), ...labels.map(boxOf)])
    ].map((b) => ({ ...b, x: b.x - origin.x, y: b.y - origin.y }))
    setDrag({ kind: 'move', frame: frameNow(), start: toCanvas(p), orig: spec, box: { ...box, x: box.x - origin.x, y: box.y - origin.y }, others, moved: false })
  }

  const onMove = (e: React.PointerEvent): void => {
    if (!drag) return
    const c = inFrame(e, drag.frame)
    if (drag.kind === 'line') {
      setDrag({ ...drag, cur: e.shiftKey ? c : straighten(drag.start, c) })
      return
    }
    if (drag.kind === 'pline') {
      const lx = c.x + drag.frame.origin.x
      const ly = c.y + drag.frame.origin.y
      setDrag({ ...drag, cur: { x: Math.min(1, Math.max(0, (lx - drag.img.x) / drag.img.w)), y: Math.min(1, Math.max(0, (ly - drag.img.y) / drag.img.h)) } })
      return
    }
    if (drag.kind === 'end') {
      const el = drag.orig.elements.find((x) => x.id === drag.id)
      if (el?.type !== 'line') return
      const fixed = drag.which === 1 ? { x: el.x2, y: el.y2 } : { x: el.x1, y: el.y1 }
      const q = e.shiftKey ? c : straighten(fixed, c)
      const next = drag.which === 1 ? { ...el, x1: q.x, y1: q.y } : { ...el, x2: q.x, y2: q.y }
      setDraft({ ...drag.orig, elements: drag.orig.elements.map((x) => (x.id === el.id ? next : x)) })
      return
    }
    if (drag.kind === 'roi') {
      // the box is shown as an overlay while dragging; the zoomed copies follow on release
      // (re-laying out on every move would resize the canvas under the pointer)
      const img = drag.img
      const lx = c.x + drag.frame.origin.x
      const ly = c.y + drag.frame.origin.y
      const local = { x: (lx - img.x) / img.w, y: (ly - img.y) / img.h }
      const size = sizes[drag.sample] ?? { w: 100, h: 100 }
      if (drag.origRoi) {
        const o = drag.origRoi
        setDrag({ ...drag, cur: { ...o, ...clampRoi({ x: o.x + local.x - drag.start.x, y: o.y + local.y - drag.start.y, w: o.w, h: o.h }, size, 1) } })
      } else {
        const r = clampRoi({ x: Math.min(drag.start.x, local.x), y: Math.min(drag.start.y, local.y), w: Math.abs(local.x - drag.start.x), h: Math.abs(local.y - drag.start.y) }, size, 1)
        setDrag({ ...drag, cur: { ...r, color: ROI_COLORS[drag.index % ROI_COLORS.length] } })
      }
      return
    }
    // move with snapping (Alt turns snapping off)
    let dx = c.x - drag.start.x
    let dy = c.y - drag.start.y
    if (!drag.moved && Math.hypot(dx, dy) * fit < 3) return
    let g: Guide[] = []
    if (!e.altKey) {
      const snap = snapBox({ ...drag.box, x: drag.box.x + dx, y: drag.box.y + dy }, drag.others, tol)
      dx += snap.dx
      dy += snap.dy
      g = snap.guides
    }
    setGuides(g)
    if (!drag.moved) setDrag({ ...drag, moved: true })
    setDraft(applyMove(drag.orig, sel, dx, dy))
  }

  const onUp = (): void => {
    const d = drag
    setDrag(null)
    setGuides([])
    if (!d) return
    if (d.kind === 'line') {
      setDraft(null)
      if (Math.hypot(d.cur.x - d.start.x, d.cur.y - d.start.y) * fit < 4) return
      const el: CanvasElement = { id: newId(), type: 'line', x1: d.start.x, y1: d.start.y, x2: d.cur.x, y2: d.cur.y, color: '#000000', width: 1.5, dash: 'solid' }
      commit({ ...spec, elements: [...spec.elements, el] })
      setSel({ ...NONE, elements: [el.id] })
      setTool('select')
      return
    }
    if (d.kind === 'pline') {
      const pf = spec.profile
      const old = pf.lines[d.sample] ?? { y: 0.5, x0: 0, x1: 1 }
      const across = Math.abs(d.cur.x - d.start.x) * d.img.w * fit > 4
      const line = across ? { y: d.start.y, x0: Math.min(d.start.x, d.cur.x), x1: Math.max(d.start.x, d.cur.x) } : { ...old, y: d.cur.y }
      commit({ ...spec, profile: { ...pf, lines: { ...pf.lines, [d.sample]: line } } })
      return
    }
    if (d.kind === 'roi') {
      const r = d.cur
      if (!r) return
      if (!d.origRoi && (r.w * (sizes[d.sample]?.w ?? 100) < 3 || r.h * (sizes[d.sample]?.h ?? 100) < 3)) return // a click, not a box
      const list = [...(spec.rois[d.sample] ?? [])]
      list[d.index] = r
      commit({ ...spec, rois: { ...spec.rois, [d.sample]: list } })
      setSel({ ...NONE, roi: { sample: d.sample, index: d.index } })
      return
    }
    if (d.kind === 'move' && !d.moved) {
      setDraft(null)
      return
    }
    commit(shown)
    setDraft(null)
  }

  const onDouble = (e: React.MouseEvent): void => {
    const p = toLayout(e)
    const el = hitElement(p)
    const target = el ? spec.elements.find((x) => x.id === el) : null
    if (target?.type === 'text') {
      setSel({ ...NONE, elements: [target.id] })
      setEditing({ element: target.id })
      return
    }
    const label = hitLabel(p)
    if (label) {
      setSel({ ...NONE, labels: [label] })
      setEditing({ label })
    }
  }

  // ---------------------------------------------------------------- editing text in place

  const editItem: TextItem | undefined = editing?.element ? (elementItem(editing.element) as TextItem | undefined) : editing?.label ? labelItem(editing.label) : undefined
  useEffect(() => {
    const div = editRef.current
    if (!div || !editItem) return
    div.innerHTML = runsHtml(plainRuns(editItem))
    // after the click that started editing has finished (its mousedown moves the focus)
    const t = setTimeout(() => {
      div.focus()
      const range = document.createRange()
      range.selectNodeContents(div)
      const s = window.getSelection()
      s?.removeAllRanges()
      s?.addRange(range)
    }, 0)
    return () => clearTimeout(t)
  }, [editing?.element, editing?.label])

  function finishEditing(): void {
    const div = editRef.current
    const ed = editing
    setEditing(null)
    if (!div || !ed) return
    const runs = domRuns(div)
    if (ed.element) {
      if (!runs.length) commit({ ...spec, elements: spec.elements.filter((x) => x.id !== ed.element) })
      else commit({ ...spec, elements: spec.elements.map((x) => (x.id === ed.element && x.type === 'text' ? { ...x, runs } : x)) })
    } else if (ed.label) {
      const it = labelItem(ed.label)
      if (!it) return
      const same = JSON.stringify(normalizeRuns(plainRuns(it))) === JSON.stringify(runs)
      if (!same) commit({ ...spec, labelStyles: { ...spec.labelStyles, [ed.label]: { ...spec.labelStyles[ed.label], runs } } })
    }
  }

  // ---------------------------------------------------------------- selection edits

  const selectedText = spec.elements.filter((x): x is Extract<CanvasElement, { type: 'text' }> => x.type === 'text' && sel.elements.includes(x.id))
  const selectedLines = spec.elements.filter((x): x is Extract<CanvasElement, { type: 'line' }> => x.type === 'line' && sel.elements.includes(x.id))
  const hasText = selectedText.length > 0 || sel.labels.length > 0
  const labelRuns = (key: string): TextRun[] => plainRuns(labelItem(key) ?? { type: 'text', x: 0, y: 0, text: '', size: 0, align: 'left' })

  /** Current value of a text property over the selection (first selected). */
  const textProp = <K extends 'bold' | 'italic'>(k: K): boolean => {
    if (selectedText.length) return selectedText[0].runs.length > 0 && selectedText[0].runs.every((r) => r[k])
    const key = sel.labels[0]
    if (!key) return false
    const it = labelItem(key)
    return !!it && (it[k] ?? false) || (!!it?.runs && it.runs.length > 0 && it.runs.every((r) => r[k]))
  }

  const updateText = (fnEl: (el: Extract<CanvasElement, { type: 'text' }>) => Extract<CanvasElement, { type: 'text' }>, fnLabel: (st: TextStyle, key: string) => TextStyle, merge?: string): void => {
    const labelStyles = { ...spec.labelStyles }
    for (const k of sel.labels) labelStyles[k] = fnLabel({ ...labelStyles[k] }, k)
    commit({ ...spec, elements: spec.elements.map((x) => (x.type === 'text' && sel.elements.includes(x.id) ? fnEl(x) : x)), labelStyles }, merge)
  }
  const toggle = (prop: 'bold' | 'italic'): void => {
    if (editing) {
      document.execCommand(prop)
      return
    }
    const on = !textProp(prop)
    updateText(
      (el) => ({ ...el, runs: el.runs.map((r) => ({ ...r, [prop]: on })) }),
      (st, key) => (st.runs ? { ...st, runs: toggleRuns(labelRuns(key), prop).map((r) => ({ ...r, [prop]: on })), [prop]: on } : { ...st, [prop]: on })
    )
  }
  const setColor = (color: string): void => {
    if (editing) {
      document.execCommand('foreColor', false, color)
      return
    }
    updateText(
      (el) => ({ ...el, color, runs: el.runs.map((r) => ({ ...r, color: undefined })) }),
      (st) => ({ ...st, color, runs: st.runs?.map((r) => ({ ...r, color: undefined })) }),
      'color'
    )
  }
  const firstColor = selectedText[0]?.color ?? (sel.labels[0] ? labelItem(sel.labels[0])?.color : undefined) ?? '#000000'
  const firstSize = selectedText[0]?.size ?? (sel.labels[0] ? labelItem(sel.labels[0])?.size : undefined) ?? shown.fontSize
  const firstFont = selectedText[0] ? selectedText[0].font : sel.labels[0] ? spec.labelStyles[sel.labels[0]]?.font : undefined
  const firstAlign = selectedText[0]?.align ?? 'left'

  const updateLines = (patch: Partial<Extract<CanvasElement, { type: 'line' }>>, merge?: string): void =>
    commit({ ...spec, elements: spec.elements.map((x) => (x.type === 'line' && sel.elements.includes(x.id) ? { ...x, ...patch } : x)) }, merge)

  const removeSelection = (): void => {
    if (sel.roi) {
      const { sample, index } = sel.roi
      commit({ ...spec, rois: { ...spec.rois, [sample]: (spec.rois[sample] ?? []).filter((_, i) => i !== index) } })
      setSel(NONE)
      return
    }
    if (!sel.elements.length && !sel.labels.length) return
    const labelStyles = { ...spec.labelStyles }
    // deleting a generated label hides it (restore with "Reset label styles")
    for (const k of sel.labels) labelStyles[k] = { ...labelStyles[k], runs: [] }
    commit({ ...spec, elements: spec.elements.filter((x) => !sel.elements.includes(x.id)), labelStyles })
    setSel(NONE)
  }
  const selectSame = (): void => {
    const kinds = new Set(sel.labels.map((k) => k.split(':')[0]))
    setSel({ ...NONE, labels: labels.filter((l) => kinds.has(l.key!.split(':')[0])).map((l) => l.key!) })
  }
  const boxesOfSelection = (): Box[] => [...sel.elements.map((id) => elementItem(id)).filter((i): i is FigureItem => !!i).map(boxOf), ...(sel.grid ? [gridBox] : [])]
  const align = (op: AlignOp): void => {
    const ids = [...sel.elements, ...(sel.grid ? ['#grid'] : [])]
    const offsets = alignBoxes(boxesOfSelection(), op)
    let next = spec
    ids.forEach((id, i) => {
      const { dx, dy } = offsets[i]
      next = id === '#grid' ? { ...next, gridAt: { x: next.gridAt.x + dx, y: next.gridAt.y + dy } } : { ...next, elements: next.elements.map((x) => (x.id === id ? moveElement(x, dx, dy) : x)) }
    })
    commit(next)
  }
  const nudge = (dx: number, dy: number): void => {
    if (sel.roi) {
      const { sample, index } = sel.roi
      const r = spec.rois[sample]?.[index]
      const size = sizes[sample]
      if (!r || !size) return
      const moved = { ...r, ...clampRoi({ ...r, x: r.x + dx / size.w, y: r.y + dy / size.h }, size, 1) }
      commit({ ...spec, rois: { ...spec.rois, [sample]: spec.rois[sample].map((x, i) => (i === index ? moved : x)) } }, 'nudge')
      return
    }
    if (sel.elements.length || sel.grid) commit(applyMove(spec, sel, dx, dy), 'nudge')
  }

  // keyboard: undo / redo, delete, nudge, bold / italic, tools, Esc
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const t = e.target as HTMLElement
      const typing = t.isContentEditable || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || (t instanceof HTMLInputElement && !/^(checkbox|radio|range|color|button)$/.test(t.type))
      const mod = e.ctrlKey || e.metaKey
      if (editing) {
        // typing goes to the text only
        e.stopPropagation()
        if (e.key === 'Escape' || (e.key === 'Enter' && (mod || !!editing.label))) {
          e.preventDefault()
          e.stopPropagation()
          finishEditing()
        } else if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault()
          document.execCommand('insertLineBreak')
        } else if (mod && (e.key === 'b' || e.key === 'i')) {
          e.preventDefault()
          document.execCommand(e.key === 'b' ? 'bold' : 'italic')
        }
        return
      }
      if (e.key === 'Escape') {
        e.stopPropagation()
        if (tool !== 'select') setTool('select')
        else if (sel !== NONE && (sel.elements.length || sel.labels.length || sel.grid || sel.roi)) setSel(NONE)
        else onClose()
        return
      }
      if (typing) return
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        redo()
      } else if (mod && (e.key === 'b' || e.key === 'i') && hasText) {
        e.preventDefault()
        toggle(e.key === 'b' ? 'bold' : 'italic')
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        removeSelection()
      } else if (e.key.startsWith('Arrow')) {
        e.preventDefault()
        const step = e.shiftKey ? 10 : 1
        nudge(e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0, e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0)
      } else if (!mod && !e.altKey) {
        const k = e.key.toLowerCase()
        if (k === 'v') setTool('select')
        else if (k === 'r') setTool('roi')
        else if (k === 't') setTool('text')
        else if (k === 'l') setTool('line')
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  // ---------------------------------------------------------------- overlay

  const selBoxes = useMemo(() => {
    const out: { box: Box; kind: string }[] = []
    for (const id of sel.elements) {
      const it = elementItem(id)
      if (it && it.type !== 'line') out.push({ box: boxOf(it), kind: 'el' })
    }
    for (const k of sel.labels) {
      const it = labelItem(k)
      if (it) out.push({ box: boxOf(it), kind: 'label' })
    }
    if (sel.grid) out.push({ box: gridBox, kind: 'grid' })
    if (sel.roi && drag?.kind !== 'roi') {
      const img = mainImages.find((i) => i.sample === sel.roi!.sample)
      const r = shown.rois[sel.roi.sample]?.[sel.roi.index]
      if (img && r) out.push({ box: { x: img.x + r.x * img.w, y: img.y + r.y * img.h, w: r.w * img.w, h: r.h * img.h }, kind: 'roi' })
    }
    return out
  }, [sel, layout, drag?.kind])
  const selLines = sel.elements.map((id) => elementItem(id)).filter((i): i is Extract<FigureItem, { type: 'line' }> => i?.type === 'line')

  const editBox = editItem ? boxOf(editItem) : null
  const cursor = tool === 'text' ? 'text' : tool === 'line' || tool === 'roi' ? 'crosshair' : drag?.kind === 'move' ? 'grabbing' : 'default'
  const tools: [Tool, IconName, string, string][] = [
    ['select', 'select', tr('figure.toolSelect'), 'V'],
    ['roi', 'roi', tr('figure.toolRoi'), 'R'],
    ['text', 'text', tr('figure.toolText'), 'T'],
    ['line', 'line', tr('figure.toolLine'), 'L']
  ]
  const multi = boxesOfSelection().length >= 2

  return (
    <div className="fc-editor">
      <div className="fc-toolbar" data-testid="fig-toolbar">
        <div className="seg">
          {tools.map(([t, icon, tip, kbd]) => (
            <IconButton key={t} icon={icon} tip={tip} kbd={kbd} active={tool === t} className="seg-btn" onClick={() => setTool(t)} data-testid={`fig-tool-${t}`} />
          ))}
        </div>
        <span className="fc-tb-sep" />
        <IconButton icon="undo" tip={tr('figure.undo')} kbd="Ctrl/⌘+Z" disabled={!canUndo} onClick={undo} data-testid="fig-undo" />
        <IconButton icon="redo" tip={tr('figure.redo')} kbd="Ctrl/⌘+Shift+Z" disabled={!canRedo} onClick={redo} data-testid="fig-redo" />
        {hasText && (
          <>
            <span className="fc-tb-sep" />
            <IconButton icon="bold" tip={tr('figure.bold')} kbd="Ctrl/⌘+B" active={!editing && textProp('bold')} onMouseDown={(e) => e.preventDefault()} onClick={() => toggle('bold')} data-testid="fig-bold" />
            <IconButton icon="italic" tip={tr('figure.italic')} kbd="Ctrl/⌘+I" active={!editing && textProp('italic')} onMouseDown={(e) => e.preventDefault()} onClick={() => toggle('italic')} data-testid="fig-italic" />
            <label className="fc-color" data-tip={tr('figure.textColor')} onMouseDown={(e) => editing && e.preventDefault()}>
              <input type="color" value={firstColor} onChange={(e) => setColor(e.target.value)} data-testid="fig-color" />
            </label>
            <FontPicker
              value={firstFont}
              inherit={tr('figure.fontInherit')}
              onChange={(f) => updateText((el) => ({ ...el, font: f }), (st) => ({ ...st, font: f }))}
              className="sm"
              testId="fig-el-font"
            />
            <input
              className="fc-num"
              type="number"
              min={6}
              max={200}
              value={Math.round(firstSize)}
              onChange={(e) => {
                const v = Number(e.target.value)
                if (v >= 6 && v <= 200) updateText((el) => ({ ...el, size: v }), (st) => ({ ...st, size: v }), 'size')
              }}
              data-tip={tr('figure.fontSize')}
              data-testid="fig-size"
            />
            {selectedText.length > 0 && (
              <div className="seg">
                {(['left', 'center', 'right'] as const).map((a) => (
                  <IconButton
                    key={a}
                    icon={a === 'left' ? 'alignTextLeft' : a === 'center' ? 'alignTextCenter' : 'alignTextRight'}
                    tip={tr(a === 'left' ? 'figure.alignLeftText' : a === 'center' ? 'figure.alignCenterText' : 'figure.alignRightText')}
                    active={firstAlign === a}
                    className="seg-btn"
                    onClick={() => updateText((el) => ({ ...el, align: a }), (st) => st)}
                  />
                ))}
              </div>
            )}
            {sel.labels.length > 0 && <IconButton icon="selectSame" tip={tr('figure.selectSame')} onClick={selectSame} data-testid="fig-select-same" />}
          </>
        )}
        {selectedLines.length > 0 && (
          <>
            <span className="fc-tb-sep" />
            <label className="fc-color" data-tip={tr('figure.lineColor')}>
              <input type="color" value={selectedLines[0].color} onChange={(e) => updateLines({ color: e.target.value }, 'lineColor')} data-testid="fig-line-color" />
            </label>
            <input
              className="fc-num"
              type="number"
              min={0.5}
              max={20}
              step={0.5}
              value={selectedLines[0].width}
              onChange={(e) => {
                const v = Number(e.target.value)
                if (v > 0 && v <= 20) updateLines({ width: v }, 'lineWidth')
              }}
              data-tip={tr('figure.lineWidth')}
              data-testid="fig-line-width"
            />
            <DashSelect value={selectedLines[0].dash} onChange={(dash) => updateLines({ dash })} />
          </>
        )}
        {multi && (
          <>
            <span className="fc-tb-sep" />
            {(
              [
                ['left', 'alignLeft', 'figure.alignLeft'],
                ['hcenter', 'alignHCenter', 'figure.alignHCenter'],
                ['right', 'alignRight', 'figure.alignRight'],
                ['top', 'alignTop', 'figure.alignTop'],
                ['vcenter', 'alignVCenter', 'figure.alignVCenter'],
                ['bottom', 'alignBottom', 'figure.alignBottom'],
                ['hspread', 'spreadH', 'figure.spreadH'],
                ['vspread', 'spreadV', 'figure.spreadV']
              ] as const
            ).map(([op, icon, tip]) => (
              <IconButton key={op} icon={icon} tip={tr(tip)} onClick={() => align(op)} data-testid={`fig-align-${op}`} />
            ))}
          </>
        )}
        {(sel.elements.length > 0 || sel.labels.length > 0 || sel.roi) && (
          <>
            <span className="fc-tb-sep" />
            <IconButton icon="trash" tip={sel.labels.length && !sel.elements.length ? tr('figure.hideLabel') : tr('common.remove')} kbd="Delete" className="danger" onClick={removeSelection} data-testid="fig-delete" />
          </>
        )}
        <span className="grow" />
        <span className="fc-hint">{tr(tool === 'select' && shown.profile?.on && frameImages.length ? 'figure.hint_frame' : (`figure.hint_${tool}` as 'figure.hint_select'))}</span>
      </div>
      <div className="fc-preview" ref={wrapRef} onPointerDown={(e) => e.target === e.currentTarget && (editing ? finishEditing() : setSel(NONE))}>
        <div className="fc-stage" style={{ width: layout.width * fit, height: layout.height * fit }}>
          <canvas
            ref={canvasRef}
            className={shown.background === 'transparent' ? 'checker' : ''}
            style={{ cursor }}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={() => {
              setDrag(null)
              setDraft(null)
              setGuides([])
            }}
            onDoubleClick={onDouble}
            data-testid="fig-canvas"
          />
          <svg className="fc-overlay" width={layout.width * fit} height={layout.height * fit}>
            {selBoxes.map(({ box, kind }, i) => (
              <rect key={i} className={`fc-sel ${kind}`} x={box.x * fit - 3} y={box.y * fit - 3} width={box.w * fit + 6} height={box.h * fit + 6} />
            ))}
            {selLines.map((l, i) => (
              <g key={i}>
                <line className="fc-sel-line" x1={l.x1 * fit} y1={l.y1 * fit} x2={l.x2 * fit} y2={l.y2 * fit} />
                <circle className="fc-handle" cx={l.x1 * fit} cy={l.y1 * fit} r={4} />
                <circle className="fc-handle" cx={l.x2 * fit} cy={l.y2 * fit} r={4} />
              </g>
            ))}
            {drag?.kind === 'pline' &&
              (() => {
                const across = Math.abs(drag.cur.x - drag.start.x) * drag.img.w * fit > 4
                const y = (drag.img.y + (across ? drag.start.y : drag.cur.y) * drag.img.h) * fit
                const x0 = across ? Math.min(drag.start.x, drag.cur.x) : 0
                const x1 = across ? Math.max(drag.start.x, drag.cur.x) : 1
                return <line className="fc-pline" x1={(drag.img.x + x0 * drag.img.w) * fit} x2={(drag.img.x + x1 * drag.img.w) * fit} y1={y} y2={y} />
              })()}
            {drag?.kind === 'roi' && drag.cur && (
              <rect
                className="fc-roi-draft"
                x={(drag.img.x + drag.cur.x * drag.img.w) * fit}
                y={(drag.img.y + drag.cur.y * drag.img.h) * fit}
                width={drag.cur.w * drag.img.w * fit}
                height={drag.cur.h * drag.img.h * fit}
                style={{ stroke: drag.cur.color }}
              />
            )}
            {guides.map((g, i) =>
              g.axis === 'x' ? (
                <line key={i} className="fc-guide" x1={(g.at + origin.x) * fit} x2={(g.at + origin.x) * fit} y1={(g.from + origin.y) * fit - 8} y2={(g.to + origin.y) * fit + 8} />
              ) : (
                <line key={i} className="fc-guide" y1={(g.at + origin.y) * fit} y2={(g.at + origin.y) * fit} x1={(g.from + origin.x) * fit - 8} x2={(g.to + origin.x) * fit + 8} />
              )
            )}
          </svg>
          {editItem && editBox && (
            <div
              ref={editRef}
              className="fc-edit"
              contentEditable
              suppressContentEditableWarning
              spellCheck={false}
              onBlur={(e) => {
                // clicks on the toolbar (bold, colour…) keep editing
                if (e.relatedTarget && (e.relatedTarget as HTMLElement).closest('.fc-toolbar')) return
                finishEditing()
              }}
              data-testid="fig-edit"
              style={{
                left: editBox.x * fit - 4,
                top: editBox.y * fit - 3,
                minWidth: editBox.w * fit + 8,
                fontFamily: fontStack(editItem.font ?? font),
                fontSize: editItem.size * fit,
                lineHeight: LINE_HEIGHT,
                fontWeight: editItem.bold ? 'bold' : undefined,
                fontStyle: editItem.italic ? 'italic' : undefined,
                color: editItem.color ?? '#000',
                textAlign: editItem.align
              }}
            />
          )}
        </div>
      </div>
    </div>
  )
}

function DashSelect({ value, onChange }: { value: LineDash; onChange: (d: LineDash) => void }): React.JSX.Element {
  return (
    <label className="select sm" data-tip={tr('figure.lineStyle')}>
      <select value={value} onChange={(e) => onChange(e.target.value as LineDash)} data-testid="fig-line-dash">
        <option value="solid">{tr('figure.solid')}</option>
        <option value="dashed">{tr('figure.dashed')}</option>
        <option value="dotted">{tr('figure.dotted')}</option>
      </select>
      <Icon name="chevron" size={13} />
    </label>
  )
}

const union = (boxes: Box[]): Box => {
  const x = Math.min(...boxes.map((b) => b.x))
  const y = Math.min(...boxes.map((b) => b.y))
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y }
}

/** Snaps a line end to horizontal / vertical when it is within a few degrees. */
function straighten(a: Pt, b: Pt): Pt {
  const ang = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI
  const near = (t: number): boolean => Math.abs(((ang - t + 540) % 360) - 180) < 6
  if (near(0) || near(180)) return { x: b.x, y: a.y }
  if (near(90) || near(-90)) return { x: a.x, y: b.y }
  return b
}

function applyMove(spec: FigureSpec, sel: Selection, dx: number, dy: number): FigureSpec {
  return {
    ...spec,
    gridAt: sel.grid ? { x: spec.gridAt.x + dx, y: spec.gridAt.y + dy } : spec.gridAt,
    elements: spec.elements.map((x) => (sel.elements.includes(x.id) ? moveElement(x, dx, dy) : x))
  }
}
