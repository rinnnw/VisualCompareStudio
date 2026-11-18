import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../store'
import { runBatch, type BatchOptions, type BatchProgress } from '../core/batchMetrics'
import { formatValue, importCsv, mergeImport, summarize, toCsv, toLatex, SUMMARY_KEY, type MetricDef, type MetricsTable } from '../core/metricsTable'
import { iqa } from '../core/iqa/client'
import { Icon } from './Icon'
import { IconButton } from './ui'
import { FitTag } from './FitTag'
import { t as tr } from '../../../shared/i18n'

const DEFAULTS: BatchOptions = {
  metrics: { psnr: true, ssim: true, lpips: true, niqe: true, de: false },
  channel: 'y',
  crop: 0,
  useAlignment: true,
  videoStride: 1
}

const METRIC_LABELS: [keyof BatchOptions['metrics'], string][] = [
  ['psnr', 'PSNR'],
  ['ssim', 'SSIM'],
  ['lpips', 'LPIPS'],
  ['niqe', 'NIQE'],
  ['de', 'ΔE00']
]

async function saveText(text: string, name: string, ext: string, label: string): Promise<void> {
  const data = new TextEncoder().encode(text)
  if (window.vcs) {
    const path = await window.vcs.saveFile(data.buffer as ArrayBuffer, name, [{ name: label, extensions: [ext] }])
    if (path) useStore.getState().showToast(tr('metricsTable.exported', { path }))
    return
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([data], { type: 'text/plain' }))
  a.download = name
  a.click()
  URL.revokeObjectURL(a.href)
}

export function DatasetMetricsDialog(): React.JSX.Element | null {
  const ds = useStore((s) => s.dataset)
  const table = useStore((s) => s.datasetMetrics)
  const tracks = useStore((s) => s.tracks)
  const close = (): void => useStore.setState({ metricsTableOpen: false })
  const [opts, setOpts] = useState<BatchOptions>(DEFAULTS)
  const [progress, setProgress] = useState<BatchProgress | null>(null)
  const [running, setRunning] = useState(false)
  const [view, setView] = useState<'mean' | string>('mean')
  const [report, setReport] = useState<string | null>(null)
  const abort = useRef<AbortController | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  useEffect(() => () => abort.current?.abort(), [])

  const summary = useMemo(() => (table && ds ? summarize(table, ds) : null), [table, ds])
  if (!ds) return null
  const s = useStore.getState()
  const colorOf = (methodId: string): string => tracks.find((t) => t.methodId === methodId)?.color ?? 'var(--text-3)'
  const hasAlignments = Object.keys(s.datasetAlignments).length > 0 || Object.keys(s.alignments).length > 0
  const perSampleMetric = view !== 'mean' ? table?.metrics.find((m) => m.key === view) : undefined

  const start = async (): Promise<void> => {
    abort.current?.abort()
    const ctrl = new AbortController()
    abort.current = ctrl
    setRunning(true)
    setReport(null)
    const current = ds.samples[s.sampleIndex]?.key
    const alignments = { ...s.datasetAlignments, ...(current ? { [current]: s.alignments } : {}) }
    // keep imported columns; replace the computed ones
    const imported = table ? { metrics: table.metrics.filter((m) => m.source === 'imported'), values: table.values } : null
    const merge = (computed: MetricsTable): MetricsTable => {
      if (!imported?.metrics.length) return computed
      const values: MetricsTable['values'] = {}
      const keep = new Set(imported.metrics.map((m) => m.key))
      for (const [k, byMethod] of Object.entries(imported.values))
        for (const [m, row] of Object.entries(byMethod)) {
          const kept = Object.fromEntries(Object.entries(row).filter(([key]) => keep.has(key)))
          if (Object.keys(kept).length) ((values[k] ??= {})[m] = kept)
        }
      for (const [k, byMethod] of Object.entries(computed.values)) for (const [m, row] of Object.entries(byMethod)) Object.assign(((values[k] ??= {})[m] ??= {}), row)
      return { metrics: [...computed.metrics, ...imported.metrics], values, note: computed.note, adjust: computed.adjust }
    }
    try {
      const result = await runBatch(
        ds,
        { ...opts, useAlignment: opts.useAlignment && hasAlignments },
        opts.useAlignment ? alignments : {},
        (p, t) => {
          setProgress({ ...p, skipped: [...p.skipped] })
          useStore.setState({ datasetMetrics: merge({ ...t, values: { ...t.values } }) })
        },
        ctrl.signal
      )
      useStore.setState({ datasetMetrics: merge(result) })
    } finally {
      setRunning(false)
    }
  }

  const onCsv = async (file: File): Promise<void> => {
    try {
      const imp = importCsv(await file.text(), ds)
      useStore.setState({ datasetMetrics: mergeImport(table, imp) })
      const r = imp.report
      const sep = tr('metricsTable.listSep')
      const parts = [
        tr('metricsTable.imported', {
          metrics: imp.metrics.map((m) => m.label).join(sep),
          layout: tr(`metricsTable.layout.${r.layout}`),
          matched: r.matched,
          rows: r.rows
        })
      ]
      if (r.unmatchedMethods.length) parts.push(tr('metricsTable.unmatchedMethods', { list: r.unmatchedMethods.slice(0, 6).join(sep) }))
      if (r.unmatchedSamples.length)
        parts.push(tr('metricsTable.unmatchedSamples', { list: r.unmatchedSamples.slice(0, 6).join(sep) + (r.unmatchedSamples.length > 6 ? ' …' : '') }))
      setReport(parts.join('\n'))
    } catch (e) {
      setReport(tr('metricsTable.importFailed', { error: e instanceof Error ? e.message : String(e) }))
    }
  }

  const removeMetric = (def: MetricDef): void => {
    if (!table) return
    const metrics = table.metrics.filter((m) => m.key !== def.key)
    useStore.setState({ datasetMetrics: metrics.length ? { ...table, metrics } : null })
    if (view === def.key) setView('mean')
  }

  const baseName = s.project?.name ?? ds.methods.map((m) => m.name).slice(0, 3).join('-')
  const cell = (methodId: string, def: MetricDef, v: number | undefined): React.JSX.Element => {
    const isRefFr = def.fullReference && methodId === ds.referenceMethodId
    const cls = !summary || isRefFr ? '' : summary.best[def.key]?.includes(methodId) ? 'best' : summary.second[def.key]?.includes(methodId) ? 'second' : ''
    return (
      <td key={def.key} className={cls}>
        {isRefFr ? '—' : formatValue(v, def)}
      </td>
    )
  }

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && !running && close()}>
      <div className="modal wide metrics-table-dialog" role="dialog" aria-label={tr('metricsTable.title')} data-testid="metrics-table">
        <header className="modal-head">
          <Icon name="chart" />
          <h3>{tr('metricsTable.title')}</h3>
          <IconButton icon="close" tip={running ? tr('metricsTable.closeStops') : tr('common.close')} kbd="Esc" onClick={close} />
        </header>

        <section className="mt-settings">
          <div className="mt-row">
            <span className="mt-label">{tr('metricsTable.metrics')}</span>
            {METRIC_LABELS.map(([k, label]) => (
              <label key={k} className="chip-check" data-tip={k === 'lpips' && !iqa.lpipsAvailable ? tr('metrics.lpipsDesktop') : tr(`metricsTable.tips.${k}`)}>
                <input
                  type="checkbox"
                  checked={opts.metrics[k] && (k !== 'lpips' || iqa.lpipsAvailable)}
                  disabled={running || (k === 'lpips' && !iqa.lpipsAvailable)}
                  onChange={(e) => setOpts({ ...opts, metrics: { ...opts.metrics, [k]: e.target.checked } })}
                />
                {label}
              </label>
            ))}
          </div>
          <div className="mt-row">
            <span className="mt-label">PSNR / SSIM</span>
            <div className="seg">
              <button className={`seg-btn${opts.channel === 'y' ? ' on' : ''}`} disabled={running} onClick={() => setOpts({ ...opts, channel: 'y' })} data-tip={tr('metricsTable.yChannelTip')}>
                {tr('metricsTable.yChannel')}
              </button>
              <button className={`seg-btn${opts.channel === 'rgb' ? ' on' : ''}`} disabled={running} onClick={() => setOpts({ ...opts, channel: 'rgb' })}>
                RGB
              </button>
            </div>
            <label className="mt-crop" data-tip={tr('metricsTable.cropTip')}>
              {tr('metricsTable.crop')}
              <input type="number" min={0} max={64} value={opts.crop} disabled={running} onChange={(e) => setOpts({ ...opts, crop: Math.max(0, Math.min(64, Number(e.target.value) || 0)) })} />
              px
            </label>
            <label className="chip-check" data-tip={hasAlignments ? tr('metricsTable.alignTip') : tr('metricsTable.noAlignments')}>
              <input type="checkbox" checked={opts.useAlignment && hasAlignments} disabled={running || !hasAlignments} onChange={(e) => setOpts({ ...opts, useAlignment: e.target.checked })} />
              {tr('metricsTable.useAlignment')}
            </label>
            <label className="mt-crop" data-tip={tr('metricsTable.videoTip')}>
              {tr('metricsTable.video')}
              <select value={opts.videoStride} disabled={running} onChange={(e) => setOpts({ ...opts, videoStride: Number(e.target.value) })} data-testid="mt-video-stride">
                {[1, 2, 5, 10].map((n) => (
                  <option key={n} value={n}>
                    {n === 1 ? tr('videoMetrics.everyFrame') : tr('videoMetrics.stride', { n })}
                  </option>
                ))}
              </select>
            </label>
            <span className="grow" />
            {running ? (
              <button className="btn btn-label" onClick={() => abort.current?.abort()} data-testid="mt-cancel">
                <Icon name="close" />
                <span className="btn-text">{tr('metricsTable.stop')}</span>
              </button>
            ) : (
              <button className="btn btn-label primary" onClick={() => void start()} data-testid="mt-run">
                <Icon name="play" />
                <span className="btn-text">
                  {tr(table?.metrics.some((m) => m.source === 'computed') ? 'metricsTable.recompute' : 'metricsTable.compute', { n: ds.samples.length })}
                </span>
              </button>
            )}
          </div>
          {progress && (running || progress.done < progress.total) && (
            <div className="progress">
              <div className="bar">
                <span style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} />
              </div>
              <span>
                {progress.done}/{progress.total} {running ? progress.sample : tr('metricsTable.stopped')}
              </span>
            </div>
          )}
          {progress && progress.skipped.length > 0 && (
            <div className="notice warn sm">
              <Icon name="warn" size={14} />
              <span>{tr('metricsTable.skipped', { n: progress.skipped.length, list: progress.skipped.slice(0, 4).join('; ') })}</span>
            </div>
          )}
        </section>

        {table && summary ? (
          <>
            <div className="mt-row">
              <span className="mt-label">{tr('metricsTable.view')}</span>
              <select value={view} onChange={(e) => setView(e.target.value)} data-testid="mt-view">
                <option value="mean">{tr('metricsTable.meanPerMethod')}</option>
                {table.metrics.map((m) => (
                  <option key={m.key} value={m.key}>
                    {tr('metricsTable.perSample', { metric: m.label })}
                  </option>
                ))}
              </select>
              {table.note && <span className="mt-note">{table.note}</span>}
            </div>
            <div className="mt-scroll">
              {view === 'mean' || !perSampleMetric ? (
                <table className="mt-table" data-testid="mt-mean">
                  <thead>
                    <tr>
                      <th>{tr('metricsTable.method')}</th>
                      {table.metrics.map((m) => (
                        <th key={m.key}>
                          {m.label} {m.higherBetter ? '↑' : '↓'}
                          {m.source === 'imported' && (
                            <button className="mt-x" onClick={() => removeMetric(m)} data-tip={tr('metricsTable.removeColumn')}>
                              CSV ×
                            </button>
                          )}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {ds.methods.map((m) => (
                      <tr key={m.id}>
                        <td className="mt-method">
                          <i style={{ background: colorOf(m.id) }} />
                          {m.name}
                          {m.id === ds.referenceMethodId && <small>{tr('common.reference')}</small>}
                          {table.adjust?.[m.id] && <FitTag fit={table.adjust[m.id]} samples={table.adjust[m.id].count} />}
                        </td>
                        {table.metrics.map((def) => cell(m.id, def, summary.mean[m.id][def.key]))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <table className="mt-table" data-testid="mt-samples">
                  <thead>
                    <tr>
                      <th>{tr('metricsTable.sample')}</th>
                      {ds.methods
                        .filter((m) => !(perSampleMetric.fullReference && m.id === ds.referenceMethodId))
                        .map((m) => (
                          <th key={m.id}>{m.name}</th>
                        ))}
                    </tr>
                  </thead>
                  <tbody>
                    {[...ds.samples.map((x) => x.key), ...(Object.values(table.values[SUMMARY_KEY] ?? {}).some((row) => perSampleMetric.key in row) ? [SUMMARY_KEY] : [])].map((key) => {
                      const methods = ds.methods.filter((m) => !(perSampleMetric.fullReference && m.id === ds.referenceMethodId))
                      const vals = methods.map((m) => table.values[key]?.[m.id]?.[perSampleMetric.key])
                      const ok = vals.filter((v): v is number => v !== undefined && Number.isFinite(v)).map((v) => Number(v.toFixed(perSampleMetric.digits)))
                      const best = ok.length > 1 ? (perSampleMetric.higherBetter ? Math.max(...ok) : Math.min(...ok)) : undefined
                      return (
                        <tr key={key}>
                          <td className="mt-method">{key === SUMMARY_KEY ? tr('metricsTable.csvSummary') : key}</td>
                          {vals.map((v, i) => (
                            <td key={methods[i].id} className={v !== undefined && best !== undefined && Number(v.toFixed(perSampleMetric.digits)) === best ? 'best' : ''}>
                              {formatValue(v, perSampleMetric)}
                            </td>
                          ))}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </>
        ) : (
          <p className="note">
            {tr('metricsTable.intro')}
          </p>
        )}

        {report && (
          <div className="notice sm" data-testid="mt-report">
            <Icon name="info" size={14} />
            <span style={{ whiteSpace: 'pre-line' }}>{report}</span>
          </div>
        )}

        <div className="actions">
          <button className="btn btn-label" onClick={() => fileInput.current?.click()} data-tip={tr('metricsTable.importTip')} data-testid="mt-import">
            <Icon name="upload" />
            <span className="btn-text">{tr('metricsTable.importCsv')}</span>
          </button>
          <span className="grow" />
          <button className="btn btn-label" disabled={!table} onClick={() => table && void saveText(toCsv(table, ds), `${baseName}-metrics.csv`, 'csv', 'CSV')} data-testid="mt-csv">
            <Icon name="download" />
            <span className="btn-text">{tr('metricsTable.exportCsv')}</span>
          </button>
          <button
            className="btn btn-label"
            disabled={!table}
            onClick={() => {
              if (!table) return
              void navigator.clipboard.writeText(toLatex(table, ds)).then(() => useStore.getState().showToast(tr('metricsTable.latexCopied')))
            }}
            data-tip={tr('metricsTable.latexTip')}
            data-testid="mt-latex"
          >
            <Icon name="copy" />
            <span className="btn-text">{tr('metricsTable.copyLatex')}</span>
          </button>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept=".csv,.tsv,.txt,text/csv"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void onCsv(f)
            e.target.value = ''
          }}
          data-testid="mt-file"
        />
      </div>
    </div>
  )
}
