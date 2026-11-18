import { useEffect, useMemo, useRef, useState } from 'react'
import { isBlindHidden, useStore } from '../store'
import { activeTracks, displayOrder, effectiveReference } from '../core/modes'
import { activeAlignment } from '../core/scene'
import { iqa } from '../core/iqa/client'
import { formatDuration } from '../core/time'
import { higherIsBetter, runVideoMetrics, summarize, VIDEO_METRICS, videoMetricsCsv, type VideoMetricKey, type VideoMetricsOptions } from '../core/videoMetrics'
import { Icon } from './Icon'
import { IconButton } from './ui'
import { t as tr } from '../../../shared/i18n'

const LABEL: Record<VideoMetricKey, string> = { psnr: 'PSNR', ssim: 'SSIM', lpips: 'LPIPS', de: 'ΔE' }
const DIGITS: Record<VideoMetricKey, number> = { psnr: 2, ssim: 4, lpips: 4, de: 2 }
const STRIDES = [1, 2, 5, 10, 30]

/** What the results depend on; when it changes the curves are marked stale. */
function inputKey(): string {
  const s = useStore.getState()
  const ids = displayOrder(s).map((t) => `${t.id}@${t.path ?? t.name}@${t.offset}:${activeAlignment(s, t.id)?.join(',') ?? ''}`)
  return [effectiveReference(s), ...ids].join('|')
}

const fmt = (v: number | undefined, k: VideoMetricKey): string =>
  v === undefined || Number.isNaN(v) ? tr('videoMetrics.noData') : Number.isFinite(v) ? v.toFixed(DIGITS[k]) : '∞'

async function saveCsv(text: string): Promise<void> {
  const data = new TextEncoder().encode(text)
  const name = `${tr('videoMetrics.csvName')}.csv`
  if (window.vcs) {
    const path = await window.vcs.saveFile(data.buffer as ArrayBuffer, name, [{ name: 'CSV', extensions: ['csv'] }])
    if (path) useStore.getState().showToast(tr('metricsTable.exported', { path }))
    return
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([data], { type: 'text/csv' }))
  a.download = name
  a.click()
  URL.revokeObjectURL(a.href)
}

export function VideoMetricsPanel(): React.JSX.Element | null {
  const open = useStore((s) => s.videoMetricsOpen)
  const result = useStore((s) => s.videoMetrics)
  const tracks = useStore((s) => s.tracks)
  const blind = useStore((s) => s.blind)
  const time = useStore((s) => s.time)
  const [opts, setOpts] = useState<VideoMetricsOptions>({ stride: 1, metrics: { psnr: true, ssim: true, lpips: false, de: true } })
  const [metric, setMetric] = useState<VideoMetricKey>('psnr')
  const [running, setRunning] = useState(false)
  const [resultKey, setResultKey] = useState('')
  const [hover, setHover] = useState<number | null>(null)
  const abort = useRef<AbortController | null>(null)
  const chartRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(600)

  useEffect(() => () => abort.current?.abort(), [])
  useEffect(() => {
    const el = chartRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    setWidth(el.clientWidth)
    return () => ro.disconnect()
  }, [open])

  const st = useStore.getState()
  const order = displayOrder({ tracks, blind })
  const hasVideo = activeTracks(tracks).some((t) => t.kind === 'video')
  const canRun = order.length >= 2 && hasVideo
  const blindHidden = isBlindHidden(st)
  const pos = new Map(order.map((t, i) => [t.id, i + 1]))
  const trackOf = (id: string): (typeof tracks)[number] | undefined => tracks.find((t) => t.id === id)
  const name = (id: string): string => (blindHidden ? `#${pos.get(id) ?? '?'}` : (trackOf(id)?.name ?? id))
  const color = (id: string): string => (blindHidden ? 'var(--blind)' : (trackOf(id)?.color ?? '#888'))
  const stale = !!result && !running && resultKey !== '' && resultKey !== inputKey()
  const available = result ? VIDEO_METRICS.filter((k) => result.options.metrics[k]) : []
  const shown: VideoMetricKey = available.includes(metric) ? metric : (available[0] ?? 'psnr')

  const start = async (): Promise<void> => {
    abort.current?.abort()
    const ctrl = new AbortController()
    abort.current = ctrl
    setRunning(true)
    const s = useStore.getState()
    s.setPlaying(false)
    setResultKey(inputKey())
    try {
      await runVideoMetrics(
        s,
        displayOrder(s).map((t) => t.id),
        { ...opts, metrics: { ...opts.metrics, lpips: opts.metrics.lpips && iqa.lpipsAvailable } },
        (r) => useStore.setState({ videoMetrics: r }),
        ctrl.signal
      )
    } catch (e) {
      useStore.getState().showToast(String(e instanceof Error ? e.message : e))
    } finally {
      setRunning(false)
    }
  }

  // ---------------------------------------------------------------- chart geometry
  const H = 150
  const PAD = { l: 44, r: 10, t: 8, b: 18 }
  const chart = useMemo(() => {
    if (!result || !result.times.length) return null
    const times = result.times
    const t0 = times[0]
    const t1 = times[times.length - 1] > t0 ? times[times.length - 1] : t0 + 1
    let lo = Infinity
    let hi = -Infinity
    for (const id of result.trackIds) for (const v of result.series[id]?.[shown] ?? []) if (Number.isFinite(v)) (lo = Math.min(lo, v)), (hi = Math.max(hi, v))
    if (!Number.isFinite(lo)) return null
    if (hi - lo < 1e-9) (lo -= shown === 'psnr' ? 1 : 0.01), (hi += shown === 'psnr' ? 1 : 0.01)
    const span = hi - lo
    lo -= span * 0.08
    hi += span * 0.08
    const iw = Math.max(10, width - PAD.l - PAD.r)
    const ih = H - PAD.t - PAD.b
    const x = (t: number): number => PAD.l + ((t - t0) / (t1 - t0)) * iw
    // Infinity (identical frames) is drawn at the top edge
    const y = (v: number): number => PAD.t + (1 - (Math.min(v, hi) - lo) / (hi - lo)) * ih
    const paths = result.trackIds.map((id) => {
      const vals = result.series[id]?.[shown] ?? []
      let d = ''
      let pen = false
      vals.forEach((v, i) => {
        if (Number.isNaN(v) || i >= times.length) {
          pen = false
          return
        }
        d += `${pen ? 'L' : 'M'}${x(times[i]).toFixed(1)},${y(v).toFixed(1)}`
        pen = true
      })
      return { id, d }
    })
    const ticks = [0, 1, 2, 3].map((k) => lo + ((hi - lo) * k) / 3)
    return { x, y, t0, t1, paths, ticks, iw, ih }
  }, [result, shown, width])

  if (!open) return null

  const pickIndex = (clientX: number): number | null => {
    if (!result || !chart || !chartRef.current) return null
    const r = chartRef.current.getBoundingClientRect()
    const t = chart.t0 + ((clientX - r.left - PAD.l) / chart.iw) * (chart.t1 - chart.t0)
    let best = 0
    for (let i = 1; i < result.times.length; i++) if (Math.abs(result.times[i] - t) < Math.abs(result.times[best] - t)) best = i
    return best
  }
  const seek = (t: number): void => {
    const s = useStore.getState()
    s.setPlaying(false)
    s.seek(t)
  }

  const done = result?.times.length ?? 0
  return (
    <section className="vm-panel" data-testid="video-metrics">
      <header className="vm-head">
        <Icon name="chart" size={15} />
        <strong>{tr('videoMetrics.title')}</strong>
        {result && (
          <span className="vm-status">
            {tr('videoMetrics.progress', { done, total: result.total, w: result.width, h: result.height })}
          </span>
        )}
        {available.length > 1 && (
          <div className="seg vm-metric">
            {available.map((k) => (
              <button key={k} className={`seg-btn${shown === k ? ' on' : ''}`} onClick={() => setMetric(k)} data-testid={`vm-show-${k}`}>
                {LABEL[k]} {higherIsBetter(k) ? '↑' : '↓'}
              </button>
            ))}
          </div>
        )}
        <span className="grow" />
        <label className="select sm" data-tip={tr('videoMetrics.strideTip')}>
          <select value={opts.stride} disabled={running} onChange={(e) => setOpts({ ...opts, stride: Number(e.target.value) })} data-testid="vm-stride">
            {STRIDES.map((n) => (
              <option key={n} value={n}>
                {n === 1 ? tr('videoMetrics.everyFrame') : tr('videoMetrics.stride', { n })}
              </option>
            ))}
          </select>
          <Icon name="chevron" size={13} />
        </label>
        <label className="chip-check" data-tip={iqa.lpipsAvailable ? tr('videoMetrics.lpipsTip') : tr('metrics.lpipsDesktop')}>
          <input
            type="checkbox"
            checked={opts.metrics.lpips && iqa.lpipsAvailable}
            disabled={running || !iqa.lpipsAvailable}
            onChange={(e) => setOpts({ ...opts, metrics: { ...opts.metrics, lpips: e.target.checked } })}
          />
          LPIPS
        </label>
        {running ? (
          <button className="btn btn-label sm" onClick={() => abort.current?.abort()} data-testid="vm-stop">
            <Icon name="close" />
            <span className="btn-text">{tr('videoMetrics.stop')}</span>
          </button>
        ) : (
          <button className="btn btn-label sm primary" disabled={!canRun} onClick={() => void start()} data-testid="vm-run" data-tip={canRun ? undefined : tr('videoMetrics.needVideo')}>
            <Icon name="play" />
            <span className="btn-text">{result ? tr('videoMetrics.rerun') : tr('videoMetrics.run')}</span>
          </button>
        )}
        <IconButton
          icon="download"
          tip={tr('videoMetrics.exportCsv')}
          disabled={!result || running}
          onClick={() => result && void saveCsv(videoMetricsCsv(result, name))}
          className="sm"
          data-testid="vm-csv"
        />
        <IconButton icon="close" tip={tr('common.close')} onClick={() => useStore.setState({ videoMetricsOpen: false })} className="sm" />
      </header>
      {stale && (
        <div className="notice warn sm vm-notice">
          <Icon name="warn" size={14} />
          <span>{tr('videoMetrics.stale')}</span>
        </div>
      )}
      <div className="vm-body">
        <div
          className="vm-chart"
          ref={chartRef}
          onPointerMove={(e) => setHover(pickIndex(e.clientX))}
          onPointerLeave={() => setHover(null)}
          onClick={(e) => {
            const i = pickIndex(e.clientX)
            if (i !== null && result) seek(result.times[i])
          }}
          data-tip={chart ? tr('videoMetrics.clickToSeek') : undefined}
          data-testid="vm-chart"
        >
          {chart && result ? (
            <svg width={width} height={H}>
              {chart.ticks.map((v) => (
                <g key={v}>
                  <line x1={PAD.l} x2={width - PAD.r} y1={chart.y(v)} y2={chart.y(v)} className="vm-grid" />
                  <text x={PAD.l - 6} y={chart.y(v) + 3} className="vm-tick" textAnchor="end">
                    {v.toFixed(shown === 'psnr' || shown === 'de' ? 1 : 3)}
                  </text>
                </g>
              ))}
              <text x={PAD.l} y={H - 4} className="vm-tick">
                {formatDuration(chart.t0)}
              </text>
              <text x={width - PAD.r} y={H - 4} className="vm-tick" textAnchor="end">
                {formatDuration(chart.t1)}
              </text>
              {chart.paths.map((p) => (
                <path key={p.id} d={p.d} stroke={color(p.id)} className="vm-line" />
              ))}
              {time >= chart.t0 && time <= chart.t1 && <line x1={chart.x(time)} x2={chart.x(time)} y1={PAD.t} y2={H - PAD.b} className="vm-playhead" />}
              {hover !== null && result.times[hover] !== undefined && (
                <line x1={chart.x(result.times[hover])} x2={chart.x(result.times[hover])} y1={PAD.t} y2={H - PAD.b} className="vm-hover" />
              )}
            </svg>
          ) : (
            <p className="note vm-empty">{canRun ? tr('videoMetrics.empty') : tr('videoMetrics.needVideo')}</p>
          )}
          {hover !== null && result && result.times[hover] !== undefined && (
            <div className="vm-tooltip" style={{ left: Math.min(width - 170, (chart?.x(result.times[hover]) ?? 0) + 8) }}>
              <div className="vm-tt-time">{formatDuration(result.times[hover])}</div>
              {result.trackIds.map((id) => (
                <div key={id}>
                  <i style={{ background: color(id) }} />
                  {name(id)} <b>{fmt(result.series[id]?.[shown]?.[hover], shown)}</b>
                </div>
              ))}
            </div>
          )}
        </div>
        {result && (
          <table className="vm-summary" data-testid="vm-summary">
            <thead>
              <tr>
                <th />
                <th>{tr('videoMetrics.mean')}</th>
                <th>{tr('videoMetrics.worst')}</th>
              </tr>
            </thead>
            <tbody>
              {result.trackIds.map((id) => {
                const sum = summarize(result.series[id]?.[shown] ?? [], result.times, shown)
                return (
                  <tr key={id}>
                    <td className="vm-name">
                      <i style={{ background: color(id) }} />
                      <span>{name(id)}</span>
                    </td>
                    <td>{fmt(sum?.mean, shown)}</td>
                    <td>
                      {sum ? (
                        <button className="vm-worst" onClick={() => seek(sum.worstTime)} data-tip={tr('videoMetrics.worstTip')}>
                          {fmt(higherIsBetter(shown) ? sum.min : sum.max, shown)} @ {formatDuration(sum.worstTime)}
                        </button>
                      ) : (
                        tr('videoMetrics.noData')
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  )
}
