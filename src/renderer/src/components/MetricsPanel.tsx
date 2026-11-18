import { useEffect, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { isBlindHidden, masterFps, useStore } from '../store'
import { displayOrder, effectiveReference } from '../core/modes'
import { activeAlignment } from '../core/scene'
import { referenceFramePixels, trackFit } from '../core/framePixels'
import { FitTag } from './FitTag'
import { exactFrames } from '../core/exactframes'
import { analysisSize, currentSource, grabPixels } from '../core/pixels'
import { frameIndex } from '../core/time'
import type { MetricResult } from '../core/metrics'
import type { MetricsRequest, MetricsResponse } from '../core/metrics.worker'
import MetricsWorker from '../core/metrics.worker?worker&inline'
import { iqa, fillUncovered } from '../core/iqa/client'
import { FloatPanel } from './ui'
import { Icon } from './Icon'
import { t as tr } from '../../../shared/i18n'

type Status = 'idle' | 'playing' | 'waiting' | 'computing' | 'done' | 'need2'

/** Runs metrics in a worker whenever the paused frame (or the set of tracks) changes. */
function useMetricsRunner(): Status {
  const [status, setStatus] = useState<Status>('idle')
  const workerRef = useRef<Worker | null>(null)
  const jobRef = useRef(0)
  const keyRef = useRef('')
  const pendingMeta = useRef<{ referenceId: string; width: number; height: number; frame: number } | null>(null)

  useEffect(() => {
    const worker = new MetricsWorker()
    workerRef.current = worker
    worker.onmessage = (e: MessageEvent<MetricsResponse>) => {
      if (e.data.jobId !== jobRef.current) return
      const s = useStore.getState()
      const pending = pendingMeta.current
      if (pending) s.setMetrics({ ...pending, results: e.data.results })
      setStatus('done')
    }
    let timer = 0
    const check = (): void => {
      const s = useStore.getState()
      if (!s.metricsOpen) return
      const order = displayOrder(s)
      const ref = effectiveReference(s)
      if (order.length < 2 || !ref) {
        keyRef.current = ''
        setStatus('need2')
        return
      }
      if (s.playing) {
        keyRef.current = ''
        setStatus('playing')
        return
      }
      // Ask the frame manager directly: the store's exactState is refreshed by the viewer's render
      // loop, so right after a seek it can still say "exact" for the previous position.
      const exact = exactFrames.allExact(s)
      if (exact === 'pending') {
        setStatus('waiting')
        return
      }
      const key = [
        s.time.toFixed(5),
        ref,
        exact,
        `${s.iqaOn.lpips}${s.iqaOn.niqe}`,
        // path: dataset samples swap files under the same track ids
        ...order.map((t) => `${t.id}@${t.path ?? t.name}@${t.offset}:${activeAlignment(s, t.id)?.join(',') ?? ''}`)
      ].join('|')
      if (key === keyRef.current) return
      keyRef.current = key
      setStatus('computing')
      window.clearTimeout(timer)
      timer = window.setTimeout(() => run(ref, order.map((t) => t.id)), 120)
    }
    const run = (ref: string, ids: string[]): void => {
      const s = useStore.getState()
      // The playhead may have moved again since this was scheduled: wait for those exact frames
      // (their arrival calls check() again) instead of measuring the <video> elements.
      if (exactFrames.allExact(s) === 'pending') {
        keyRef.current = ''
        setStatus('waiting')
        return
      }
      const refTrack = s.tracks.find((t) => t.id === ref)
      const refSrc = currentSource(ref)
      if (!refTrack || !refSrc) return
      const { w, h } = analysisSize(refTrack.width, refTrack.height)
      const targets: MetricsRequest['targets'] = []
      for (const id of ids) {
        if (id === ref) continue
        const src = currentSource(id)
        if (src) targets.push({ id, data: referenceFramePixels(s, id, src, w, h).buffer })
      }
      const refPixels = grabPixels(refSrc, w, h)
      startIqa(ref, ids, refPixels, w, h)
      const refData = refPixels.buffer
      const jobId = ++jobRef.current
      pendingMeta.current = { referenceId: ref, width: w, height: h, frame: frameIndex(s.time, masterFps(s)) }
      worker.postMessage({ jobId, w, h, ref: refData, targets } satisfies MetricsRequest, [refData, ...targets.map((t) => t.data)])
    }
    const unsubStore = useStore.subscribe(check)
    const unsubClose = useStore.subscribe((s, prev) => {
      if (prev.metricsOpen && !s.metricsOpen) iqa.newGeneration()
    })
    const unsubExact = exactFrames.subscribe(check)
    check()
    return () => {
      unsubStore()
      unsubClose()
      unsubExact()
      iqa.newGeneration()
      window.clearTimeout(timer)
      worker.terminate()
    }
  }, [])
  return status
}

/**
 * LPIPS (vs the reference, on the same aligned pixels as the other metrics) and NIQE (each
 * track's own picture). Runs in the IQA worker after the fast metrics; results stream in.
 */
function startIqa(ref: string, ids: string[], refPixels: Uint8ClampedArray, w: number, h: number): void {
  const s = useStore.getState()
  const gen = iqa.newGeneration()
  const lpipsOn = s.iqaOn.lpips && iqa.lpipsAvailable
  useStore.setState({ iqa: { generation: gen, lpips: {}, niqe: {} } })
  const patch = (kind: 'lpips' | 'niqe', id: string, v: number, error?: string): void => {
    const cur = useStore.getState().iqa
    if (!cur || cur.generation !== gen) return
    useStore.setState({ iqa: { ...cur, [kind]: { ...cur[kind], [id]: v }, error: error ?? cur.error } })
  }
  const fail = (kind: 'lpips' | 'niqe', id: string) => (e: Error) => {
    if (e.message !== 'cancelled') patch(kind, id, NaN, e.message)
  }
  if (s.iqaOn.niqe) {
    for (const id of ids) {
      const t = s.tracks.find((x) => x.id === id)
      const src = currentSource(id)
      if (!t || !src) continue
      const size = analysisSize(t.width, t.height)
      iqa.niqe(grabPixels(src, size.w, size.h), size.w, size.h, gen).then((v) => patch('niqe', id, v), fail('niqe', id))
    }
  }
  if (lpipsOn) {
    for (const id of ids) {
      if (id === ref) continue
      const src = currentSource(id)
      if (!src) continue
      const target = referenceFramePixels(s, id, src, w, h)
      fillUncovered(refPixels, target)
      iqa.lpips(new Uint8ClampedArray(refPixels), target, w, h, gen).then((v) => patch('lpips', id, v), fail('lpips', id))
    }
  }
}

const fmt = (v: number, d: number): string => (Number.isNaN(v) ? '—' : Number.isFinite(v) ? v.toFixed(d) : '∞')
/** A streamed metric: value, '…' while computing, '—' when it doesn't apply. */
const iqaCell = (rec: Record<string, number | undefined> | undefined, id: string, digits: number): string => {
  if (!rec) return '—'
  if (!(id in rec)) return '…'
  const v = rec[id]!
  return Number.isNaN(v) ? '—' : v.toFixed(digits)
}
const ssimTone = (v: number): string => (v >= 0.98 ? 'good' : v >= 0.9 ? 'ok' : 'bad')

export function MetricsPanel(): React.JSX.Element | null {
  // Select stable references only; derived arrays are computed outside the selector.
  const { open, allTracks, blind, metrics, blindHidden, gridOn, blindOn } = useStore(
    useShallow((s) => ({
      open: s.metricsOpen,
      allTracks: s.tracks,
      blind: s.blind,
      metrics: s.metrics,
      blindHidden: isBlindHidden(s),
      blindOn: s.blind.on,
      gridOn: s.ssimGridOn,
      // re-render when streamed results arrive or the toggles change
      _iqa: s.iqa,
      _iqaOn: s.iqaOn
    }))
  )
  const status = useMetricsRunner()
  const tracks = displayOrder({ tracks: allTracks, blind })
  if (!open) return null
  const s = useStore.getState()
  const ref = metrics?.referenceId ?? effectiveReference(s)
  const refTrack = s.tracks.find((t) => t.id === ref)
  const rows = tracks.filter((t) => t.id !== ref)
  const pos = new Map(tracks.map((t, i) => [t.id, i + 1]))
  const name = (id: string): string => {
    const t = s.tracks.find((x) => x.id === id)!
    return blindHidden ? `#${pos.get(id)}` : blindOn ? `#${pos.get(id)} ${t.label} ${t.name}` : t.name
  }
  const iq = useStore.getState().iqa
  const cols = { lpips: s.iqaOn.lpips && iqa.lpipsAvailable, niqe: s.iqaOn.niqe }
  // best value per column among the compared tracks (bold)
  const pick = (vals: (number | undefined)[], higher: boolean): number | undefined => {
    const ok = vals.filter((v): v is number => v !== undefined && Number.isFinite(v))
    return ok.length ? (higher ? Math.max(...ok) : Math.min(...ok)) : undefined
  }
  const res = (id: string): MetricResult | undefined => (metrics?.referenceId === ref ? metrics.results[id] : undefined)
  const best = {
    psnr: pick(rows.map((t) => res(t.id)?.psnr), true),
    ssim: pick(rows.map((t) => res(t.id)?.ssim), true),
    de: pick(rows.map((t) => res(t.id)?.deltaEMean), false),
    lpips: pick(rows.map((t) => iq?.lpips[t.id]), false),
    niqe: pick(rows.map((t) => iq?.niqe[t.id]), false)
  }
  const colorMismatch =
    !blindHidden &&
    s.tracks.some((t) => t.visible && t.kind === 'video' && t.source.plan !== 'browser' && t.source.colorSpace !== refTrack?.source.colorSpace)

  return (
    <FloatPanel
      icon="chart"
      title={tr('metrics.title')}
      className="metrics-panel"
      testid="metrics"
      onClose={() => s.setMetricsOpen(false)}
      extra={
        <span className="fp-status">
          {status === 'playing' && tr('metrics.playing')}
          {status === 'waiting' && tr('metrics.waiting')}
          {status === 'computing' && tr('common.computing')}
          {status === 'need2' && tr('metrics.needTwo')}
          {status === 'done' && metrics && tr('metrics.frameInfo', { frame: metrics.frame, w: metrics.width, h: metrics.height })}
        </span>
      }
    >
      {refTrack && (
        <div className="mp-ref">
          <Icon name="star" size={13} />
          {tr('common.reference')}
          <span className="badge" style={{ background: blindHidden ? 'var(--blind)' : refTrack.color }}>
            {blindHidden ? `#${pos.get(refTrack.id)}` : refTrack.label}
          </span>{' '}
          {blindHidden ? '' : refTrack.name}
        </div>
      )}
      <table>
        <thead>
          <tr>
            <th />
            <th data-tip={tr('metrics.psnrTip')}>PSNR ↑</th>
            <th data-tip={tr('metrics.ssimTip')}>SSIM ↑</th>
            {cols.lpips && <th data-tip={tr('metrics.lpipsTip')}>LPIPS ↓</th>}
            {cols.niqe && <th data-tip={tr('metrics.niqeTip')}>NIQE ↓</th>}
            <th data-tip={tr('metrics.deTip')}>ΔE ↓</th>
            <th data-tip={tr('metrics.p95Tip')}>ΔE P95</th>
            <th data-tip={tr('metrics.coverageTip')}>{tr('metrics.coverage')}</th>
          </tr>
        </thead>
        <tbody>
          {refTrack && cols.niqe && (
            <tr className="mp-refrow">
              <td className="mp-name">
                <span className="badge" style={{ background: blindHidden ? 'var(--blind)' : refTrack.color }}>
                  {blindHidden ? `#${pos.get(refTrack.id)}` : refTrack.label}
                </span>
                <span>{name(refTrack.id)}</span>
              </td>
              <td>{tr('common.reference')}</td>
              <td />
              {cols.lpips && <td />}
              <td>{iqaCell(iq?.niqe, refTrack.id, 3)}</td>
              <td />
              <td />
              <td />
            </tr>
          )}
          {rows.map((t) => {
            const m = metrics?.referenceId === ref ? metrics.results[t.id] : undefined
            const b = (k: keyof typeof best, v: number | undefined): string => (v !== undefined && rows.length > 1 && v === best[k] ? ' best' : '')
            return (
              <tr key={t.id} className={status === 'computing' || status === 'waiting' ? 'stale' : ''}>
                <td className="mp-name">
                  <span className="badge" style={{ background: blindHidden ? 'var(--blind)' : t.color }}>
                    {blindHidden ? `#${pos.get(t.id)}` : t.label}
                  </span>
                  <span>{name(t.id)}</span>
                  {!blindHidden && ((f) => f && <FitTag fit={f} />)(trackFit(s, t.id))}
                </td>
                <td className={b('psnr', m?.psnr).trim()}>{m ? `${fmt(m.psnr, 2)} dB` : '—'}</td>
                <td className={`${m ? ssimTone(m.ssim) : ''}${b('ssim', m?.ssim)}`}>{m ? fmt(m.ssim, 4) : '—'}</td>
                {cols.lpips && <td className={b('lpips', iq?.lpips[t.id]).trim()}>{iqaCell(iq?.lpips, t.id, 4)}</td>}
                {cols.niqe && <td className={b('niqe', iq?.niqe[t.id]).trim()}>{iqaCell(iq?.niqe, t.id, 3)}</td>}
                <td className={b('de', m?.deltaEMean).trim()}>{m ? fmt(m.deltaEMean, 2) : '—'}</td>
                <td>{m ? fmt(m.deltaEP95, 2) : '—'}</td>
                <td className="mp-cov">{m && m.coverage < 0.995 ? `${Math.round(m.coverage * 100)}%` : ''}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <div className="mp-toggles">
        <span>{tr('metrics.more')}</span>
        <label data-tip={iqa.lpipsAvailable ? tr('metrics.lpipsCost') : tr('metrics.lpipsDesktop')}>
          <input
            type="checkbox"
            checked={cols.lpips}
            disabled={!iqa.lpipsAvailable}
            onChange={(e) => useStore.setState({ iqaOn: { ...s.iqaOn, lpips: e.target.checked } })}
            data-testid="iqa-lpips"
          />
          LPIPS
        </label>
        <label data-tip={tr('metrics.niqeHint')}>
          <input type="checkbox" checked={cols.niqe} onChange={(e) => useStore.setState({ iqaOn: { ...s.iqaOn, niqe: e.target.checked } })} data-testid="iqa-niqe" />
          NIQE
        </label>
        {s.tracks.some((t) => t.visible && !t.missing && t.kind === 'video') && (
          <button
            className="btn btn-label sm mp-all"
            onClick={() => useStore.setState({ videoMetricsOpen: true })}
            data-tip={tr('videoMetrics.openTip')}
            data-testid="open-video-metrics"
          >
            <Icon name="chart" size={14} />
            <span className="btn-text">{tr('videoMetrics.open')}</span>
          </button>
        )}
        {s.dataset && (
          <button className="btn btn-label sm mp-all" onClick={() => useStore.setState({ metricsTableOpen: true })} data-tip={tr('metrics.datasetTip')}>
            <Icon name="chart" size={14} />
            <span className="btn-text">{tr('metrics.dataset')}</span>
          </button>
        )}
        {iq?.error && <span className="mp-err" data-tip={iq.error}>
            {tr('metrics.someFailed')}
          </span>}
      </div>
      <label className="mp-grid">
        <input type="checkbox" className="switch" checked={gridOn} onChange={(e) => s.setSsimGridOn(e.target.checked)} />
        {tr('metrics.ssimGrid')}
      </label>
      {colorMismatch && (
        <div className="notice warn sm">
          <Icon name="warn" size={14} />
          <span>{tr('metrics.colorMismatch')}</span>
        </div>
      )}
    </FloatPanel>
  )
}
