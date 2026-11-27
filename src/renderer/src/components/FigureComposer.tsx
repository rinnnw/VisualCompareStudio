import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../store'
import { cellMetrics, clampRoi, DEFAULT_FIGURE, layoutFigure, ROI_COLORS, type FigureItem, type FigureSpec, type Roi } from '../core/figure'
import { drawFigure, figurePptx, figureSvg, renderFigureCanvas, type FigureSource } from '../core/figureRender'
import { COMPUTED_METRICS, type MetricDef } from '../core/metricsTable'
import { disposeLoaded, loadMedia } from '../core/media'
import { currentSource } from '../core/pixels'
import { displayOrder, effectiveReference } from '../core/modes'
import { Icon } from './Icon'
import { IconButton } from './ui'
import { t as tr } from '../../../shared/i18n'

const basename = (p: string): string => p.split(/[\\/]/).pop() ?? p
const stripExt = (n: string): string => n.replace(/\.[^.]+$/, '')

/** Where the figure's rows and columns come from: a dataset, or the current comparison. */
interface Model {
  samples: { key: string; name: string }[]
  methods: { id: string; name: string; color: string }[]
  reference: string | null
  /** Image for a sample × method (dataset: file path; quick compare: current frame). */
  load: (sample: string, method: string) => Promise<FigureSource | null>
  metricDefs: MetricDef[]
  metricValue: (sample: string, method: string, key: string) => number | undefined
  currentSample: string
}

const QUICK = 'current'

function useModel(): Model | null {
  const ds = useStore((s) => s.dataset)
  const table = useStore((s) => s.datasetMetrics)
  const tracks = useStore((s) => s.tracks)
  const sampleIndex = useStore((s) => s.sampleIndex)
  return useMemo(() => {
    const s = useStore.getState()
    if (ds) {
      return {
        samples: ds.samples.map((x) => ({ key: x.key, name: x.key })),
        methods: ds.methods.map((m) => ({ id: m.id, name: m.name, color: tracks.find((t) => t.methodId === m.id)?.color ?? '#888' })),
        reference: ds.referenceMethodId,
        load: async (sample, method) => {
          const path = ds.samples.find((x) => x.key === sample)?.files[method]
          if (!path) return null
          const m = await loadMedia({ name: basename(path), path })
          try {
            const bmp = await createImageBitmap(m.el)
            return { image: bmp, width: bmp.width, height: bmp.height }
          } finally {
            disposeLoaded(m)
          }
        },
        metricDefs: table?.metrics ?? [],
        metricValue: (sample, method, key) => table?.values[sample]?.[method]?.[key],
        currentSample: ds.samples[sampleIndex]?.key ?? ds.samples[0]?.key ?? ''
      }
    }
    const order = displayOrder(s).filter((t) => !t.missing)
    if (!order.length) return null
    const ref = effectiveReference(s)
    const results = s.metrics?.results ?? {}
    const iq = s.iqa
    return {
      samples: [{ key: QUICK, name: tr('figure.currentView') }],
      methods: order.map((t) => ({ id: t.id, name: stripExt(t.name), color: t.color })),
      reference: ref,
      load: async (_sample, id) => {
        const src = currentSource(id)
        if (!src) return null
        const bmp = await createImageBitmap(src as ImageBitmapSource)
        return { image: bmp, width: bmp.width, height: bmp.height }
      },
      metricDefs: COMPUTED_METRICS.filter((d) => (d.key === 'lpips' || d.key === 'niqe' ? !!iq : !!s.metrics)),
      metricValue: (_sample, id, key) => {
        if (key === 'lpips') return iq?.lpips[id]
        if (key === 'niqe') return iq?.niqe[id]
        const r = results[id]
        if (!r) return undefined
        return key === 'psnr' ? r.psnr : key === 'ssim' ? r.ssim : key === 'de' ? r.deltaEMean : undefined
      },
      currentSample: QUICK
    }
    // tracks: method colours / names follow edits
  }, [ds, table, tracks, sampleIndex])
}

/** Loaded images by sample × method; frees the bitmaps when the composer closes. */
function useSources(model: Model | null, spec: FigureSpec | null): { get: (s: string, m: string) => FigureSource | undefined; version: number; loading: number } {
  const cache = useRef(new Map<string, Promise<FigureSource | null>>())
  const ready = useRef(new Map<string, FigureSource>())
  const [version, setVersion] = useState(0)
  const [loading, setLoading] = useState(0)
  useEffect(
    () => () => {
      for (const s of ready.current.values()) (s.image as ImageBitmap).close?.()
      ready.current.clear()
      cache.current.clear()
    },
    []
  )
  useEffect(() => {
    if (!model || !spec) return
    for (const s of spec.samples)
      for (const m of spec.methods) {
        const k = `${s}\n${m}`
        if (cache.current.has(k)) continue
        const p = model.load(s, m).catch(() => null)
        cache.current.set(k, p)
        setLoading((n) => n + 1)
        void p.then((src) => {
          if (src) ready.current.set(k, src)
          setLoading((n) => n - 1)
          setVersion((v) => v + 1)
        })
      }
  }, [model, spec])
  return { get: (s, m) => ready.current.get(`${s}\n${m}`), version, loading }
}

async function saveBinary(data: ArrayBuffer, name: string, label: string, ext: string): Promise<void> {
  if (window.vcs) {
    const path = await window.vcs.saveFile(data, name, [{ name: label, extensions: [ext] }])
    if (path) useStore.getState().showToast(tr('figure.exported', { path }))
    return
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([data]))
  a.download = name
  a.click()
  URL.revokeObjectURL(a.href)
}

type Drag = {
  kind: 'new' | 'move'
  sample: string
  /** The image box the drag started on (figure px). */
  box: { x: number; y: number; w: number; h: number }
  /** Pointer at the start and now, normalised to that image. */
  start: { x: number; y: number }
  cur?: { x: number; y: number }
  index: number
  orig?: Roi
}

export function FigureComposer(): React.JSX.Element | null {
  const model = useModel()
  const grouped = useStore((s) => s.dataset?.source === 'groups')
  const stored = useStore((s) => s.figure)
  const close = (): void => useStore.setState({ figureOpen: false })

  // Spec: stored one (kept compatible with the current samples / methods) or a fresh default.
  const spec: FigureSpec | null = useMemo(() => {
    if (!model) return null
    const sampleKeys = new Set(model.samples.map((s) => s.key))
    const methodIds = new Set(model.methods.map((m) => m.id))
    // groups are picked by hand, so a fresh figure shows all of them (up to a readable number)
    const fresh = grouped && model.samples.length <= 6 ? model.samples.map((s) => s.key) : [model.currentSample]
    const base = stored ?? { ...DEFAULT_FIGURE, samples: fresh, methods: model.methods.map((m) => m.id) }
    const samples = base.samples.filter((k) => sampleKeys.has(k))
    const methods = base.methods.filter((id) => methodIds.has(id))
    return { ...DEFAULT_FIGURE, ...base, samples: samples.length ? samples : [model.currentSample], methods: methods.length ? methods : model.methods.map((m) => m.id) }
  }, [model, stored, grouped])
  const set = (patch: Partial<FigureSpec>): void => {
    if (spec) useStore.setState({ figure: { ...spec, ...patch } })
  }

  const sources = useSources(model, spec)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState(1)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [pngScale, setPngScale] = useState(2)
  const [sampleFilter, setSampleFilter] = useState('')

  const names = useMemo(
    () => ({
      sample: (k: string) => model?.samples.find((s) => s.key === k)?.name ?? k,
      method: (id: string) => model?.methods.find((m) => m.id === id)?.name ?? id
    }),
    [model]
  )
  const sizes = useMemo(() => {
    const out: Record<string, { w: number; h: number }> = {}
    if (!spec || !model) return out
    for (const s of spec.samples) {
      const src = (model.reference && sources.get(s, model.reference)) || spec.methods.map((m) => sources.get(s, m)).find(Boolean)
      if (src) out[s] = { w: src.width, h: src.height }
    }
    return out
  }, [spec, model, sources.version])
  const metrics = useMemo(() => {
    if (!model || !spec?.metrics.length) return undefined
    const defs = Object.fromEntries(model.metricDefs.map((d) => [d.key, d]))
    return cellMetrics(
      spec.metrics.filter((k) => defs[k]),
      model.metricValue,
      defs,
      spec.methods,
      model.reference
    )
  }, [model, spec])
  const layout = useMemo(() => (spec ? layoutFigure(spec, sizes, names, metrics) : null), [spec, sizes, names, metrics])

  // fit the preview into the available area
  useEffect(() => {
    const el = wrapRef.current
    if (!el || !layout) return
    const update = (): void => setFit(Math.min(1.5, (el.clientWidth - 32) / layout.width, (el.clientHeight - 32) / layout.height))
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [layout])

  // draw the preview (plus the ROI being dragged)
  useEffect(() => {
    const c = canvasRef.current
    if (!c || !layout || !spec) return
    const dpr = window.devicePixelRatio || 1
    c.width = Math.round(layout.width * fit * dpr)
    c.height = Math.round(layout.height * fit * dpr)
    c.style.width = `${layout.width * fit}px`
    c.style.height = `${layout.height * fit}px`
    const shown = drag ? { ...spec, rois: { ...spec.rois, [drag.sample]: draftRois(spec, drag) } } : spec
    const l = drag ? layoutFigure(shown, sizes, names, metrics) : layout
    drawFigure(c.getContext('2d')!, l, shown, sources.get, fit * dpr)
  }, [layout, fit, sources.version, drag])

  useEffect(() => {
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])

  if (!model || !spec || !layout) return null

  // ---------------------------------------------------------------- ROI editing on the preview

  const mainImages = layout.items.filter((i): i is Extract<FigureItem, { type: 'image' }> => i.type === 'image' && !i.zoom)
  const toFigure = (e: React.PointerEvent): { x: number; y: number } => {
    const r = canvasRef.current!.getBoundingClientRect()
    return { x: (e.clientX - r.left) / fit, y: (e.clientY - r.top) / fit }
  }
  const onDown = (e: React.PointerEvent): void => {
    const p = toFigure(e)
    const hit = mainImages.find((i) => p.x >= i.x && p.x <= i.x + i.w && p.y >= i.y && p.y <= i.y + i.h)
    if (!hit) return
    const local = { x: (p.x - hit.x) / hit.w, y: (p.y - hit.y) / hit.h }
    const rois = spec.rois[hit.sample] ?? []
    const inside = rois.findIndex((r) => local.x >= r.x && local.x <= r.x + r.w && local.y >= r.y && local.y <= r.y + r.h)
    ;(e.target as Element).setPointerCapture(e.pointerId)
    if (inside >= 0) setDrag({ kind: 'move', sample: hit.sample, box: hit, start: local, index: inside, orig: rois[inside] })
    else if (rois.length < 4) setDrag({ kind: 'new', sample: hit.sample, box: hit, start: local, index: rois.length })
  }
  const onMove = (e: React.PointerEvent): void => {
    if (!drag) return
    const p = toFigure(e)
    const local = { x: (p.x - drag.box.x) / drag.box.w, y: (p.y - drag.box.y) / drag.box.h }
    setDrag({ ...drag, cur: local })
  }
  const onUp = (): void => {
    if (!drag) return
    const rois = draftRois(spec, drag)
    setDrag(null)
    const r = rois[drag.index]
    if (drag.kind === 'new' && r && (r.w * (sizes[drag.sample]?.w ?? 100) < 3 || r.h * (sizes[drag.sample]?.h ?? 100) < 3)) return // a click, not a box
    set({ rois: { ...spec.rois, [drag.sample]: rois } })
  }
  function draftRois(sp: FigureSpec, d: Drag): FigureSpec['rois'][string] {
    const list = [...(sp.rois[d.sample] ?? [])]
    const cur = d.cur ?? d.start
    const size = sizes[d.sample] ?? { w: 100, h: 100 }
    if (d.kind === 'new') {
      const r = clampRoi({ x: Math.min(d.start.x, cur.x), y: Math.min(d.start.y, cur.y), w: Math.abs(cur.x - d.start.x), h: Math.abs(cur.y - d.start.y) }, size, 1)
      list[d.index] = { ...r, color: ROI_COLORS[d.index % ROI_COLORS.length] }
    } else if (d.orig) {
      const o = d.orig
      list[d.index] = { ...o, ...clampRoi({ x: o.x + cur.x - d.start.x, y: o.y + cur.y - d.start.y, w: o.w, h: o.h }, size, 1) }
    }
    return list
  }

  // ---------------------------------------------------------------- export

  const projectName = useStore.getState().project?.name
  const base = projectName ? `${projectName}-figure` : 'figure'
  const exportAs = async (kind: 'png' | 'svg' | 'pdf' | 'pptx'): Promise<void> => {
    if (sources.loading) return
    setBusy(kind)
    try {
      if (kind === 'png') {
        const c = renderFigureCanvas(layout, spec, sources.get, pngScale)
        const blob = await c.convertToBlob({ type: 'image/png' })
        await saveBinary(await blob.arrayBuffer(), `${base}.png`, tr('figure.pngFiles'), 'png')
      } else if (kind === 'svg') {
        const svg = await figureSvg(layout, spec, sources.get)
        await saveBinary(new TextEncoder().encode(svg).buffer as ArrayBuffer, `${base}.svg`, 'SVG', 'svg')
      } else if (kind === 'pdf') {
        const svg = await figureSvg(layout, spec, sources.get)
        const pdf = await window.vcs!.figurePdf(svg, layout.width, layout.height)
        await saveBinary(pdf, `${base}.pdf`, 'PDF', 'pdf')
      } else {
        await saveBinary(await figurePptx(layout, spec, sources.get), `${base}.pptx`, 'PowerPoint', 'pptx')
      }
    } catch (e) {
      useStore.getState().showToast(tr('figure.failed', { error: e instanceof Error ? e.message : String(e) }))
    } finally {
      setBusy(null)
    }
  }

  // ---------------------------------------------------------------- settings

  const toggle = <T,>(list: T[], v: T, order: T[]): T[] => (list.includes(v) ? list.filter((x) => x !== v) : order.filter((x) => list.includes(x) || x === v))
  const moveMethod = (id: string, d: number): void => {
    const i = spec.methods.indexOf(id)
    const j = i + d
    if (i < 0 || j < 0 || j >= spec.methods.length) return
    const next = [...spec.methods]
    ;[next[i], next[j]] = [next[j], next[i]]
    set({ methods: next })
  }
  const methodOrder = [...spec.methods, ...model.methods.map((m) => m.id).filter((id) => !spec.methods.includes(id))]
  const filtered = model.samples.filter((s) => !sampleFilter || s.name.toLowerCase().includes(sampleFilter.toLowerCase()))
  const roiCount = spec.samples.reduce((n, s) => n + (spec.rois[s]?.length ?? 0), 0)

  return (
    <div className="figure-composer" role="dialog" aria-label={tr('figure.title')} data-testid="figure">
      <header className="fc-head">
        <Icon name="image" />
        <h3>{tr('figure.title')}</h3>
        <span className="fc-size">
          {layout.width} × {layout.height} px{sources.loading ? tr('figure.loading', { n: sources.loading }) : ''}
        </span>
        <span className="grow" />
        <IconButton icon="close" tip={tr('common.close')} kbd="Esc" onClick={close} />
      </header>
      <div className="fc-body">
        <aside className="fc-side">
          {model.samples.length > 1 && (
            <section>
              <h4>
                {tr('figure.samples')} <small>{tr('figure.count', { n: spec.samples.length })}</small>
              </h4>
              <label className="search sm">
                <Icon name="search" size={13} />
                <input value={sampleFilter} onChange={(e) => setSampleFilter(e.target.value)} placeholder={tr('figure.search')} spellCheck={false} />
              </label>
              <ul className="fc-list samples-pick" data-testid="fig-samples">
                {filtered.slice(0, 300).map((s) => (
                  <li key={s.key}>
                    <label>
                      <input
                        type="checkbox"
                        checked={spec.samples.includes(s.key)}
                        onChange={() => {
                          const next = toggle(spec.samples, s.key, model.samples.map((x) => x.key))
                          if (next.length) set({ samples: next })
                        }}
                      />
                      <span>{s.name}</span>
                      {s.key === model.currentSample && <small>{tr('figure.current')}</small>}
                    </label>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section>
            <h4>{tr('figure.methods')}</h4>
            <ul className="fc-list" data-testid="fig-methods">
              {methodOrder.map((id) => {
                const m = model.methods.find((x) => x.id === id)!
                const on = spec.methods.includes(id)
                return (
                  <li key={id} className={on ? '' : 'off'}>
                    <label>
                      <input type="checkbox" checked={on} onChange={() => spec.methods.length > 1 || !on ? set({ methods: on ? spec.methods.filter((x) => x !== id) : [...spec.methods, id] }) : undefined} />
                      <i style={{ background: m.color }} />
                      <span>{m.name}</span>
                    </label>
                    {on && (
                      <span className="fc-order">
                        <IconButton icon="up" tip={tr('figure.earlier')} className="xs" onClick={() => moveMethod(id, -1)} />
                        <IconButton icon="chevron" tip={tr('figure.later')} className="xs" onClick={() => moveMethod(id, 1)} />
                      </span>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
          <section>
            <h4>{tr('figure.layout')}</h4>
            <div className="fc-row">
              <div className="seg full">
                <button className={`seg-btn${!spec.transpose ? ' on' : ''}`} onClick={() => set({ transpose: false })}>
                  {tr('figure.rowsSamples')}
                </button>
                <button className={`seg-btn${spec.transpose ? ' on' : ''}`} onClick={() => set({ transpose: true })} data-testid="fig-transpose">
                  {tr('figure.rowsMethods')}
                </button>
              </div>
            </div>
            <NumberRow label={spec.transpose ? tr('figure.rowHeight') : tr('figure.colWidth')} value={spec.cellSize} min={64} max={2048} step={16} unit="px" onChange={(v) => set({ cellSize: v })} />
            <NumberRow label={tr('figure.gap')} value={spec.gap} min={0} max={64} unit="px" onChange={(v) => set({ gap: v })} />
            <NumberRow label={tr('figure.padding')} value={spec.padding} min={0} max={128} unit="px" onChange={(v) => set({ padding: v })} />
            <SelectRow label={tr('figure.background')} value={spec.background} options={[['white', tr('figure.white')], ['transparent', tr('figure.transparent')]]} onChange={(v) => set({ background: v })} />
          </section>
          <section>
            <h4>{tr('figure.text')}</h4>
            <SelectRow
              label={tr('figure.methodLabels')}
              value={spec.methodLabels}
              options={[
                ['caption', tr('figure.underEach')],
                ['header', tr('figure.header')],
                ['none', tr('common.none')]
              ]} onChange={(v) => set({ methodLabels: v })} />
            {model.samples.length > 1 && (
              <SelectRow
                label={tr('figure.sampleLabels')}
                value={spec.sampleLabels}
                options={[
                  ['none', tr('common.none')],
                  ['name', tr('figure.fileName')],
                  ['letter', '(a) (b) (c)']
                ]} onChange={(v) => set({ sampleLabels: v })} />
            )}
            <SelectRow label={tr('figure.font')} value={spec.font} options={[['serif', tr('figure.serif')], ['sans', tr('figure.sans')]]} onChange={(v) => set({ font: v })} />
            <NumberRow label={tr('figure.fontSize')} value={spec.fontSize} min={8} max={96} unit="px" onChange={(v) => set({ fontSize: v })} />
          </section>
          <section>
            <h4>
              {tr('figure.metrics')} <small>{model.metricDefs.length ? tr('figure.metricsOrder') : ''}</small>
            </h4>
            {model.metricDefs.length ? (
              <>
                <div className="fc-chips" data-testid="fig-metrics">
                  {model.metricDefs.map((d) => (
                    <label key={d.key} className={`chip-check${spec.metrics.includes(d.key) ? ' on' : ''}`}>
                      <input
                        type="checkbox"
                        checked={spec.metrics.includes(d.key)}
                        onChange={() => set({ metrics: spec.metrics.includes(d.key) ? spec.metrics.filter((k) => k !== d.key) : [...spec.metrics, d.key] })}
                      />
                      {d.label}
                      {d.source === 'imported' && <small>CSV</small>}
                    </label>
                  ))}
                </div>
                <SelectRow
                  label={tr('figure.best')}
                  value={spec.highlight}
                  options={[
                    ['color', tr('figure.redBlue')],
                    ['bold', tr('figure.bold')],
                    ['none', tr('figure.noHighlight')]
                  ]} onChange={(v) => set({ highlight: v })} />
              </>
            ) : (
              <p className="note">{useStore.getState().dataset ? tr('figure.needDatasetMetrics') : tr('figure.needPanel')}</p>
            )}
          </section>
          <section>
            <h4>
              {tr('figure.zoom')} <small>{roiCount ? tr('figure.count', { n: roiCount }) : ''}</small>
            </h4>
            <p className="note">{tr('figure.zoomHint')}</p>
            <SelectRow label={tr('figure.position')} value={spec.roiLayout} options={[['below', tr('figure.below')], ['inset', tr('figure.inset')]]} onChange={(v) => set({ roiLayout: v })} />
            {spec.roiLayout === 'inset' && <NumberRow label={tr('figure.size')} value={Math.round(spec.insetScale * 100)} min={15} max={80} unit="%" onChange={(v) => set({ insetScale: v / 100 })} />}
            <NumberRow label={tr('figure.lineWidth')} value={spec.roiLineWidth} min={1} max={12} unit="px" onChange={(v) => set({ roiLineWidth: v })} />
            <SelectRow
              label={tr('figure.interpolation')}
              value={spec.zoomSmoothing ? 'smooth' : 'nearest'}
              options={[
                ['nearest', tr('figure.nearest')],
                ['smooth', tr('figure.smooth')]
              ]} onChange={(v) => set({ zoomSmoothing: v === 'smooth' })} />
            {spec.samples.map((s) =>
              (spec.rois[s] ?? []).length ? (
                <div key={s} className="fc-rois">
                  <span>{names.sample(s)}</span>
                  {(spec.rois[s] ?? []).map((r, i) => (
                    <span key={i} className="fc-roi" style={{ borderColor: r.color }}>
                      <input type="color" value={r.color} onChange={(e) => set({ rois: { ...spec.rois, [s]: spec.rois[s].map((x, k) => (k === i ? { ...x, color: e.target.value } : x)) } })} />
                      <button onClick={() => set({ rois: { ...spec.rois, [s]: spec.rois[s].filter((_, k) => k !== i) } })} data-tip={tr('figure.deleteBox')}>
                        <Icon name="close" size={12} />
                      </button>
                    </span>
                  ))}
                  {spec.samples.length > 1 && (
                    <button
                      className="btn btn-label xs-label"
                      onClick={() => set({ rois: Object.fromEntries(spec.samples.map((k) => [k, spec.rois[s].map((r) => ({ ...r }))])) })}
                      data-tip={tr('figure.copyToRowsTip')}
                    >
                      {tr('figure.copyToRows')}
                    </button>
                  )}
                </div>
              ) : null
            )}
          </section>
        </aside>
        <div className="fc-preview" ref={wrapRef}>
          <canvas
            ref={canvasRef}
            className={spec.background === 'transparent' ? 'checker' : ''}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={() => setDrag(null)}
            data-testid="fig-canvas"
          />
        </div>
      </div>
      <footer className="fc-foot">
        <span className="note">{tr('figure.formatsNote')}</span>
        <span className="grow" />
        <label className="select sm" data-tip={tr('figure.pngScale')}>
          <select value={pngScale} onChange={(e) => setPngScale(Number(e.target.value))}>
            {[1, 2, 3, 4].map((k) => (
              <option key={k} value={k}>
                PNG {k}×
              </option>
            ))}
          </select>
          <Icon name="chevron" size={13} />
        </label>
        {(['png', 'svg', 'pdf', 'pptx'] as const).map((k) => (
          <button
            key={k}
            className={`btn btn-label${k === 'png' ? ' primary' : ''}`}
            disabled={!!busy || sources.loading > 0 || (k === 'pdf' && !window.vcs)}
            onClick={() => void exportAs(k)}
            data-tip={k === 'pdf' && !window.vcs ? tr('figure.pdfDesktop') : undefined}
            data-testid={`fig-${k}`}
          >
            <Icon name={busy === k ? 'spinner' : 'download'} className={busy === k ? 'spin' : undefined} />
            <span className="btn-text">{k.toUpperCase()}</span>
          </button>
        ))}
      </footer>
    </div>
  )
}

function NumberRow({ label, value, min, max, step = 1, unit, onChange }: { label: string; value: number; min: number; max: number; step?: number; unit: string; onChange: (v: number) => void }): React.JSX.Element {
  return (
    <label className="fc-row">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <input
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={(e) => {
          const v = Number(e.target.value)
          if (Number.isFinite(v)) onChange(Math.max(min, Math.min(max, v)))
        }}
      />
      <small>{unit}</small>
    </label>
  )
}

function SelectRow<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }): React.JSX.Element {
  return (
    <label className="fc-row">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([v, t]) => (
          <option key={v} value={v}>
            {t}
          </option>
        ))}
      </select>
    </label>
  )
}
