import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../store'
import { cellMetrics, DEFAULT_FIGURE, FRAME, layoutFigure, type FigureSpec, type LineDash, type ProfileSpec } from '../core/figure'
import { buildProfiles, clockOf, DEFAULT_LINE, type ProfileInput, type ProfileLine } from '../core/profile'
import { exactRegistry, mediaRegistry } from '../core/media'
import { activeAlignment } from '../core/scene'
import { implicitAffine } from '../core/geometry'
import { masterFps } from '../store'
import { composeFigure } from '../core/figureCanvas'
import { canvasMeasure, figurePptx, figureSvg, renderFigureCanvas, type FigureSource } from '../core/figureRender'
import { FigureCanvasEditor, type Tool } from './FigureCanvasEditor'
import { FontPicker } from './FontPicker'
import { COMPUTED_METRICS, type MetricDef } from '../core/metricsTable'
import { disposeLoaded, loadMedia, type LoadedMedia } from '../core/media'
import { VIDEO_EXT } from '../../../shared/media-ext'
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
  /** Whether a sample has a video (temporal profiles need one). */
  hasVideo: (sample: string) => boolean
  /** What a sample's profiles depend on besides the slice (files, offsets, alignments). */
  profileInputs: (sample: string) => string
  /** Temporal profiles of every method of a sample (null when it has no video). */
  profiles: (sample: string, line: ProfileLine, opts: Omit<ProfileSpec, 'on' | 'lines' | 'showFrame'>, onProgress: (done: number, total: number) => void, signal: AbortSignal) => Promise<Map<string, FigureSource> | null>
}

const toSources = (m: Map<string, OffscreenCanvas>): Map<string, FigureSource> => new Map([...m].map(([id, c]) => [id, { image: c, width: c.width, height: c.height }]))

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
        currentSample: ds.samples[sampleIndex]?.key ?? ds.samples[0]?.key ?? '',
        hasVideo: (sample) => Object.values(ds.samples.find((x) => x.key === sample)?.files ?? {}).some((p) => !!p && VIDEO_EXT.test(p)),
        profileInputs: (sample) => {
          const st = useStore.getState()
          const aligns = ds.samples[st.sampleIndex]?.key === sample ? st.alignments : st.datasetAlignments[sample]
          return JSON.stringify([ds.samples.find((x) => x.key === sample)?.files, ds.referenceMethodId, st.alignOn, Object.entries(aligns ?? {}).map(([k, a]) => [k, a.m])])
        },
        profiles: async (sample, line, opts, onProgress, signal) => {
          const files = ds.samples.find((x) => x.key === sample)?.files ?? {}
          const loaded = new Map<string, LoadedMedia>()
          try {
            await Promise.all(
              ds.methods.map(async (m) => {
                const p = files[m.id]
                if (p) loaded.set(m.id, await loadMedia({ name: basename(p), path: p }))
              })
            )
            const ref = loaded.get(ds.referenceMethodId) ?? [...loaded.values()][0]
            const clock = (ref?.meta.kind === 'video' ? ref : [...loaded.values()].find((l) => l.meta.kind === 'video'))
            if (!ref || !clock) return null
            const st = useStore.getState()
            const current = ds.samples[st.sampleIndex]?.key === sample
            const aligns = current ? st.alignments : (st.datasetAlignments[sample] ?? {})
            const refSize = { w: ref.meta.width, h: ref.meta.height }
            const inputs: ProfileInput[] = [...loaded].map(([id, l]) => {
              const a = st.alignOn ? aligns[`ds-${id}`] : undefined
              return { id, el: l.el, exact: l.exact, offset: 0, m: a ? a.m : implicitAffine(refSize, { w: l.meta.width, h: l.meta.height }) }
            })
            const out = await buildProfiles(inputs, refSize, clockOf(clock.exact, clock.meta.duration, clock.meta.fps || 25), line, { ...opts }, onProgress, signal)
            return toSources(out)
          } finally {
            for (const l of loaded.values()) disposeLoaded(l)
          }
        }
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
      currentSample: QUICK,
      hasVideo: () => order.some((t) => t.kind === 'video'),
      profileInputs: () => JSON.stringify([ref, order.map((t) => [t.id, t.offset, activeAlignment(s, t.id)])]),
      profiles: async (_sample, line, opts, onProgress, signal) => {
        const st = useStore.getState()
        const live = displayOrder(st).filter((t) => !t.missing)
        const refTrack = live.find((t) => t.id === effectiveReference(st)) ?? live[0]
        const clock = refTrack?.kind === 'video' ? refTrack : live.find((t) => t.kind === 'video')
        if (!refTrack || !clock) return null
        const inputs: ProfileInput[] = live.flatMap((t) => {
          const el = mediaRegistry.get(t.id)
          return el ? [{ id: t.id, el, exact: exactRegistry.get(t.id), offset: t.offset, m: activeAlignment(st, t.id) }] : []
        })
        const times = clockOf(exactRegistry.get(clock.id), clock.duration, clock.fps || masterFps(st), clock.offset)
        return toSources(await buildProfiles(inputs, { w: refTrack.width, h: refTrack.height }, times, line, { ...opts }, onProgress, signal))
      }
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

interface ProfileState {
  /** Settings the profiles were built with, per sample. */
  keys: Map<string, string>
  sources: Map<string, Map<string, FigureSource>>
  /** Samples being built: done / total frames. */
  progress: Map<string, [number, number]>
}

/**
 * Temporal profiles for the figure's samples, rebuilt in the background (debounced, cancellable)
 * whenever a sample's slice or the frame range / step / stretch change.
 */
function useProfiles(model: Model | null, spec: FigureSpec | null): { get: (s: string, m: string) => FigureSource | undefined; version: number; progress: Map<string, [number, number]> } {
  const state = useRef<ProfileState>({ keys: new Map(), sources: new Map(), progress: new Map() })
  const aborts = useRef(new Map<string, AbortController>())
  const [version, setVersion] = useState(0)
  const pf = spec?.profile
  const wanted = useMemo(() => {
    if (!model || !spec || !pf?.on) return new Map<string, string>()
    const opts = { step: pf.step, stretch: pf.stretch, t0: pf.t0, t1: pf.t1 }
    return new Map(spec.samples.filter((s) => model.hasVideo(s)).map((s) => [s, JSON.stringify([pf.lines[s] ?? DEFAULT_LINE, opts, model.profileInputs(s)])]))
  }, [model, spec?.samples, pf])
  /** Builds waiting to start (debounced while a slider is dragged), per sample. */
  const pending = useRef(new Map<string, { key: string; timer: ReturnType<typeof setTimeout> }>())
  useEffect(() => {
    if (!model || !pf?.on) return
    for (const [s, key] of wanted) {
      if (state.current.keys.get(s) === key || pending.current.get(s)?.key === key) continue
      clearTimeout(pending.current.get(s)?.timer)
      const timer = setTimeout(() => {
        pending.current.delete(s)
        aborts.current.get(s)?.abort()
        const ac = new AbortController()
        aborts.current.set(s, ac)
        state.current.keys.set(s, key)
        const [line, opts] = JSON.parse(key) as [ProfileLine, Omit<ProfileSpec, 'on' | 'lines' | 'showFrame'>]
        state.current.progress.set(s, [0, 1])
        setVersion((v) => v + 1)
        void model
          .profiles(s, line, opts, (done, total) => {
            if (ac.signal.aborted) return
            state.current.progress.set(s, [done, total])
            setVersion((v) => v + 1)
          }, ac.signal)
          .then((res) => {
            if (ac.signal.aborted) return
            state.current.progress.delete(s)
            if (res) state.current.sources.set(s, res)
            setVersion((v) => v + 1)
          })
          .catch((e) => {
            if (ac.signal.aborted) return
            state.current.progress.delete(s)
            state.current.keys.delete(s)
            useStore.getState().showToast(tr('figure.profileFailed', { error: e instanceof Error ? e.message : String(e) }))
            setVersion((v) => v + 1)
          })
      }, 250)
      pending.current.set(s, { key, timer })
    }
  }, [model, wanted, pf?.on])
  useEffect(() => () => pending.current.forEach((p) => clearTimeout(p.timer)), [])
  useEffect(() => () => aborts.current.forEach((a) => a.abort()), [])
  return { get: (s, m) => (pf?.on ? state.current.sources.get(s)?.get(m) : undefined), version, progress: state.current.progress }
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
  // history: every committed change can be undone; quick successive changes (a slider being
  // dragged, typing a number) count as one step
  const history = useRef<{ past: FigureSpec[]; future: FigureSpec[]; at: number; key?: string }>({ past: [], future: [], at: 0 })
  const [, bump] = useState(0)
  const commit = (next: FigureSpec, merge?: string): void => {
    if (!spec) return
    const h = history.current
    const now = performance.now()
    // a slider being dragged (same setting, in quick succession) is one step
    if (!(merge && merge === h.key && now - h.at < 1000)) h.past.push(spec)
    if (h.past.length > 200) h.past.shift()
    h.future = []
    h.at = now
    h.key = merge
    useStore.setState({ figure: next })
    bump((n) => n + 1)
  }
  const set = (patch: Partial<FigureSpec>, merge = false): void => {
    if (spec) commit({ ...spec, ...patch }, merge ? Object.keys(patch).join() : undefined)
  }
  /** For sliders and number fields: successive changes merge into one undo step. */
  const tweak = (patch: Partial<FigureSpec>): void => set(patch, true)
  const undo = (): void => {
    const h = history.current
    const prev = h.past.pop()
    if (!prev || !spec) return
    h.future.push(spec)
    h.at = 0
    useStore.setState({ figure: prev })
    bump((n) => n + 1)
  }
  const redo = (): void => {
    const h = history.current
    const next = h.future.pop()
    if (!next || !spec) return
    h.past.push(spec)
    h.at = 0
    useStore.setState({ figure: next })
    bump((n) => n + 1)
  }
  const [draft, setDraft] = useState<FigureSpec | null>(null)
  const [tool, setTool] = useState<Tool>('select')
  const shown = draft ?? spec

  const frames = useSources(model, spec)
  const profiles = useProfiles(model, spec)
  const profileOn = !!spec?.profile.on
  /** Cell pictures: frames, or temporal profiles; FRAME is a sample's reference frame. */
  const sources = useMemo(
    () => ({
      get: (s: string, m: string): FigureSource | undefined =>
        m === FRAME ? frames.get(s, model?.reference ?? spec?.methods[0] ?? '') : profileOn ? profiles.get(s, m) : frames.get(s, m),
      version: frames.version * 1000 + profiles.version,
      loading: frames.loading + (profileOn ? profiles.progress.size : 0)
    }),
    [frames.version, profiles.version, profileOn, model, spec?.methods]
  )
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
  const frameSizes = useMemo(() => {
    const out: Record<string, { w: number; h: number }> = {}
    if (spec) for (const s of spec.samples) {
      const f = sources.get(s, FRAME)
      if (f) out[s] = { w: f.width, h: f.height }
    }
    return out
  }, [spec, sources])
  const grid = useMemo(() => (shown ? layoutFigure(shown, sizes, names, metrics) : null), [shown, sizes, names, metrics])
  const layout = useMemo(() => (shown && grid ? composeFigure(shown, grid, canvasMeasure, frameSizes) : null), [shown, grid, frameSizes, sources.version])

  if (!model || !spec || !shown || !layout || !grid) return null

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
          {layout.width} × {layout.height} px{frames.loading ? tr('figure.loading', { n: frames.loading }) : ''}
          {[...profiles.progress.values()].map(([d, t], i) => (
            <span key={i} data-testid="fig-profile-progress">{tr('figure.profileProgress', { done: d, total: t })}</span>
          ))}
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
            <NumberRow label={spec.transpose ? tr('figure.rowHeight') : tr('figure.colWidth')} value={spec.cellSize} min={64} max={2048} step={16} unit="px" onChange={(v) => tweak({ cellSize: v })} />
            <NumberRow label={tr('figure.gap')} value={spec.gap} min={0} max={64} unit="px" onChange={(v) => tweak({ gap: v })} />
            <NumberRow label={tr('figure.padding')} value={spec.padding} min={0} max={128} unit="px" onChange={(v) => tweak({ padding: v })} />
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
                ['inside', tr('figure.insideImage')],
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
            <div className="fc-row">
              <span>{tr('figure.font')}</span>
              <FontPicker value={spec.font} onChange={(f) => set({ font: f ?? 'serif' })} testId="fig-font" />
            </div>
            <NumberRow label={tr('figure.fontSize')} value={spec.fontSize} min={8} max={96} unit="px" onChange={(v) => tweak({ fontSize: v })} />
            <p className="note">{tr('figure.textHint')}</p>
            {Object.keys(spec.labelStyles).length > 0 && (
              <button className="btn btn-label sm" onClick={() => set({ labelStyles: {} })} data-testid="fig-reset-labels">
                <Icon name="reset" />
                <span className="btn-text">{tr('figure.resetLabels', { n: Object.keys(spec.labelStyles).length })}</span>
              </button>
            )}
          </section>
          <section>
            <h4>{tr('figure.dividers')}</h4>
            <div className="fc-row fc-checks">
              <label className={`chip-check${spec.gridLines.rows ? ' on' : ''}`}>
                <input type="checkbox" checked={spec.gridLines.rows} onChange={(e) => set({ gridLines: { ...spec.gridLines, rows: e.target.checked } })} data-testid="fig-lines-rows" />
                {tr('figure.betweenRows')}
              </label>
              <label className={`chip-check${spec.gridLines.cols ? ' on' : ''}`}>
                <input type="checkbox" checked={spec.gridLines.cols} onChange={(e) => set({ gridLines: { ...spec.gridLines, cols: e.target.checked } })} data-testid="fig-lines-cols" />
                {tr('figure.betweenCols')}
              </label>
            </div>
            {(spec.gridLines.rows || spec.gridLines.cols) && (
              <>
                <NumberRow label={tr('figure.lineWidth')} value={spec.gridLines.width} min={0.5} max={12} step={0.5} unit="px" onChange={(v) => tweak({ gridLines: { ...spec.gridLines, width: v } })} />
                <SelectRow<LineDash>
                  label={tr('figure.lineStyle')}
                  value={spec.gridLines.dash}
                  options={[
                    ['solid', tr('figure.solid')],
                    ['dashed', tr('figure.dashed')],
                    ['dotted', tr('figure.dotted')]
                  ]}
                  onChange={(v) => set({ gridLines: { ...spec.gridLines, dash: v } })}
                />
                <label className="fc-row">
                  <span>{tr('figure.lineColor')}</span>
                  <input type="color" value={spec.gridLines.color} onChange={(e) => set({ gridLines: { ...spec.gridLines, color: e.target.value } })} />
                </label>
              </>
            )}
            <p className="note">{tr('figure.dividersHint')}</p>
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
          {spec.samples.some((x) => model.hasVideo(x)) && (
            <ProfileSection spec={spec} set={set} tweak={tweak} names={names} current={spec.samples.includes(model.currentSample) ? model.currentSample : spec.samples[0]} sizes={frameSizes} />
          )}
          <section>
            <h4>
              {tr('figure.zoom')} <small>{roiCount ? tr('figure.count', { n: roiCount }) : ''}</small>
            </h4>
            <p className="note">{tr('figure.zoomHint')}</p>
            <button className={`btn btn-label sm${tool === 'roi' ? ' on' : ''}`} onClick={() => setTool(tool === 'roi' ? 'select' : 'roi')} data-testid="fig-roi-tool">
              <Icon name="roi" />
              <span className="btn-text">{tr('figure.drawBoxes')}</span>
            </button>
            <SelectRow label={tr('figure.position')} value={spec.roiLayout} options={[['below', tr('figure.below')], ['inset', tr('figure.inset')]]} onChange={(v) => set({ roiLayout: v })} />
            {spec.roiLayout === 'inset' && <NumberRow label={tr('figure.size')} value={Math.round(spec.insetScale * 100)} min={15} max={80} unit="%" onChange={(v) => tweak({ insetScale: v / 100 })} />}
            <NumberRow label={tr('figure.lineWidth')} value={spec.roiLineWidth} min={1} max={12} unit="px" onChange={(v) => tweak({ roiLineWidth: v })} />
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
        <FigureCanvasEditor
          spec={spec}
          shown={shown}
          layout={layout}
          grid={grid}
          setDraft={setDraft}
          commit={commit}
          undo={undo}
          redo={redo}
          canUndo={history.current.past.length > 0}
          canRedo={history.current.future.length > 0}
          source={sources.get}
          sourcesVersion={sources.version}
          sizes={sizes}
          tool={tool}
          setTool={setTool}
          onClose={close}
        />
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

/** Settings of temporal profiles (x-t slices). */
function ProfileSection({
  spec,
  set,
  tweak,
  names,
  current,
  sizes
}: {
  spec: FigureSpec
  set: (patch: Partial<FigureSpec>) => void
  tweak: (patch: Partial<FigureSpec>) => void
  names: { sample: (k: string) => string }
  current: string
  sizes: Record<string, { w: number; h: number }>
}): React.JSX.Element {
  const pf = spec.profile
  const [sample, setSample] = useState(current)
  const s = spec.samples.includes(sample) ? sample : current
  const line = pf.lines[s] ?? DEFAULT_LINE
  const size = sizes[s]
  const setLine = (patch: Partial<ProfileLine>): void => tweak({ profile: { ...pf, lines: { ...pf.lines, [s]: { ...line, ...patch } } } })
  const pct = (v: number): number => Math.round(v * 1000) / 10
  return (
    <section data-testid="fig-profile">
      <h4>{tr('figure.profile')}</h4>
      <label className={`chip-check fc-toggle${pf.on ? ' on' : ''}`}>
        <input type="checkbox" checked={pf.on} onChange={(e) => set({ profile: { ...pf, on: e.target.checked } })} data-testid="fig-profile-on" />
        {tr('figure.profileOn')}
      </label>
      <p className="note">{tr('figure.profileHint')}</p>
      {pf.on && (
        <>
          <button
            className="btn btn-label sm"
            onClick={() => set({ transpose: true, methodLabels: 'inside', profile: { ...pf, showFrame: true }, gap: Math.max(spec.gap, 6) })}
            data-tip={tr('figure.profilePresetTip')}
            data-testid="fig-profile-preset"
          >
            <Icon name="grid" />
            <span className="btn-text">{tr('figure.profilePreset')}</span>
          </button>
          {spec.samples.length > 1 && (
            <SelectRow label={tr('figure.profileSample')} value={s} options={spec.samples.map((k) => [k, names.sample(k)] as [string, string])} onChange={setSample} />
          )}
          <NumberRow label={tr('figure.profileRow')} value={pct(line.y)} min={0} max={100} step={0.1} unit="%" onChange={(v) => setLine({ y: v / 100 })} />
          <NumberRow label={tr('figure.profileFrom')} value={pct(Math.min(line.x0, line.x1))} min={0} max={99} step={0.1} unit="%" onChange={(v) => setLine({ x0: Math.min(v / 100, Math.max(line.x0, line.x1) - 0.01) })} />
          <NumberRow label={tr('figure.profileTo')} value={pct(Math.max(line.x0, line.x1))} min={1} max={100} step={0.1} unit="%" onChange={(v) => setLine({ x1: Math.max(v / 100, Math.min(line.x0, line.x1) + 0.01) })} />
          {size && (
            <p className="note mono" data-testid="fig-profile-px">
              {tr('figure.profilePx', { y: Math.min(size.h - 1, Math.floor(line.y * size.h)), x0: Math.round(Math.min(line.x0, line.x1) * size.w), x1: Math.round(Math.max(line.x0, line.x1) * size.w) })}
            </p>
          )}
          <NumberRow label={tr('figure.profileStep')} value={pf.step} min={1} max={30} unit="" onChange={(v) => tweak({ profile: { ...pf, step: v } })} />
          <NumberRow label={tr('figure.profileStretch')} value={pf.stretch} min={1} max={12} unit="×" onChange={(v) => tweak({ profile: { ...pf, stretch: v } })} />
          <div className="fc-row">
            <span>{tr('figure.profileRange')}</span>
            <input className="fc-num" type="number" min={0} step={0.1} value={pf.t0 ?? ''} placeholder={tr('figure.profileStart')} onChange={(e) => tweak({ profile: { ...pf, t0: e.target.value === '' ? null : Number(e.target.value) } })} data-testid="fig-profile-t0" />
            <span>–</span>
            <input className="fc-num" type="number" min={0} step={0.1} value={pf.t1 ?? ''} placeholder={tr('figure.profileEnd')} onChange={(e) => tweak({ profile: { ...pf, t1: e.target.value === '' ? null : Number(e.target.value) } })} data-testid="fig-profile-t1" />
            <small>s</small>
          </div>
          <label className={`chip-check fc-toggle${pf.showFrame ? ' on' : ''}`}>
            <input type="checkbox" checked={pf.showFrame} onChange={(e) => set({ profile: { ...pf, showFrame: e.target.checked } })} data-testid="fig-profile-frame" />
            {tr('figure.profileFrame')}
          </label>
        </>
      )}
    </section>
  )
}
