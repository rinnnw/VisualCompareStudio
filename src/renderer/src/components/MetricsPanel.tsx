import { useEffect, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { isBlindHidden, masterFps, useStore } from '../store'
import { displayOrder, effectiveReference } from '../core/modes'
import { activeAlignment, activeClip } from '../core/scene'
import { exactFrames } from '../core/exactframes'
import { analysisSize, currentSource, grabPixels } from '../core/pixels'
import { frameIndex } from '../core/time'
import type { MetricsRequest, MetricsResponse } from '../core/metrics.worker'
import MetricsWorker from '../core/metrics.worker?worker&inline'
import { FloatPanel } from './ui'
import { Icon } from './Icon'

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
      if (s.exactState === 'pending') {
        setStatus('waiting')
        return
      }
      const key = [
        s.time.toFixed(5),
        ref,
        s.exactState,
        ...order.map((t) => `${t.id}@${t.offset}:${activeAlignment(s, t.id)?.join(',') ?? ''}`)
      ].join('|')
      if (key === keyRef.current) return
      keyRef.current = key
      setStatus('computing')
      window.clearTimeout(timer)
      timer = window.setTimeout(() => run(ref, order.map((t) => t.id)), 120)
    }
    const run = (ref: string, ids: string[]): void => {
      const s = useStore.getState()
      const refTrack = s.tracks.find((t) => t.id === ref)
      const refSrc = currentSource(ref)
      if (!refTrack || !refSrc) return
      const { w, h } = analysisSize(refTrack.width, refTrack.height)
      const targets: MetricsRequest['targets'] = []
      for (const id of ids) {
        if (id === ref) continue
        const src = currentSource(id)
        if (src) targets.push({ id, data: grabPixels(src, w, h, activeAlignment(s, id), activeClip(s, id)).buffer })
      }
      const refData = grabPixels(refSrc, w, h).buffer
      const jobId = ++jobRef.current
      pendingMeta.current = { referenceId: ref, width: w, height: h, frame: frameIndex(s.time, masterFps(s)) }
      worker.postMessage({ jobId, w, h, ref: refData, targets } satisfies MetricsRequest, [refData, ...targets.map((t) => t.data)])
    }
    const unsubStore = useStore.subscribe(check)
    const unsubExact = exactFrames.subscribe(check)
    check()
    return () => {
      unsubStore()
      unsubExact()
      window.clearTimeout(timer)
      worker.terminate()
    }
  }, [])
  return status
}

const fmt = (v: number, d: number): string => (Number.isNaN(v) ? '—' : Number.isFinite(v) ? v.toFixed(d) : '∞')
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
      gridOn: s.ssimGridOn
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
  const colorMismatch =
    !blindHidden &&
    s.tracks.some((t) => t.visible && t.kind === 'video' && t.source.plan !== 'browser' && t.source.colorSpace !== refTrack?.source.colorSpace)

  return (
    <FloatPanel
      icon="chart"
      title="画质指标"
      className="metrics-panel"
      testid="metrics"
      onClose={() => s.setMetricsOpen(false)}
      extra={
        <span className="fp-status">
          {status === 'playing' && '播放中 · 暂停后计算'}
          {status === 'waiting' && '等待精确帧…'}
          {status === 'computing' && '计算中…'}
          {status === 'need2' && '至少需要两路'}
          {status === 'done' && metrics && `帧 ${metrics.frame} · ${metrics.width}×${metrics.height}`}
        </span>
      }
    >
      {refTrack && (
        <div className="mp-ref">
          <Icon name="star" size={13} />
          参考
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
            <th data-tip="峰值信噪比，越高越接近参考">PSNR</th>
            <th data-tip="结构相似度（亮度，11×11 高斯窗口），1 为完全一致">SSIM</th>
            <th data-tip="CIEDE2000 色差均值，小于 1 人眼几乎看不出">ΔE 均值</th>
            <th data-tip="95% 的像素色差不超过这个值">ΔE P95</th>
            <th data-tip="参与比较的画面比例（对齐后两路都有画面的区域）">区域</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => {
            const m = metrics?.referenceId === ref ? metrics.results[t.id] : undefined
            return (
              <tr key={t.id} className={status === 'computing' || status === 'waiting' ? 'stale' : ''}>
                <td className="mp-name">
                  <span className="badge" style={{ background: blindHidden ? 'var(--blind)' : t.color }}>
                    {blindHidden ? `#${pos.get(t.id)}` : t.label}
                  </span>
                  <span>{name(t.id)}</span>
                </td>
                <td>{m ? `${fmt(m.psnr, 2)} dB` : '—'}</td>
                <td className={m ? ssimTone(m.ssim) : ''}>{m ? fmt(m.ssim, 4) : '—'}</td>
                <td>{m ? fmt(m.deltaEMean, 2) : '—'}</td>
                <td>{m ? fmt(m.deltaEP95, 2) : '—'}</td>
                <td className="mp-cov">
                  {m && m.coverage < 0.995 ? `${Math.round(m.coverage * 100)}%` : ''}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <label className="mp-grid">
        <input type="checkbox" className="switch" checked={gridOn} onChange={(e) => s.setSsimGridOn(e.target.checked)} />
        在画面上显示 SSIM 网格（定位画质下降的区域）
      </label>
      {colorMismatch && (
        <div className="notice warn sm">
          <Icon name="warn" size={14} />
          <span>部分轨道的色彩标签与参考不同或缺失，ΔE 可能包含色彩矩阵差异。</span>
        </div>
      )}
    </FloatPanel>
  )
}
