import { useEffect, useReducer, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useStore } from '../store'
import { displayOrder, effectiveReference } from '../core/modes'
import { exactFrames } from '../core/exactframes'
import { analysisSize, currentSource, grabPixels } from '../core/pixels'
import { histogram, histogramPath, type Histogram } from '../core/imagemeta'
import { trackInfo, type TrackInfo } from '../core/info'
import { formatDuration } from '../core/time'
import { sourceSize } from '../gl/renderer'
import { IconButton } from './ui'
import type { TrackMeta } from '../core/types'
import { t as tr } from '../../../shared/i18n'

const PLANS = ['browser', 'direct', 'remux', 'transcode', 'convert'] as const
const planText = (plan: string): string =>
  (PLANS as readonly string[]).includes(plan) ? tr(`info.plan.${plan as (typeof PLANS)[number]}`) : plan

/** "MP4 · H264", or just "PNG" when container and codec say the same thing. */
function formatName(t: TrackMeta): string {
  const parts = [t.source.container, t.source.codec?.replace('mjpeg', 'jpeg')]
    .filter((x): x is string => !!x && x !== 'image')
    .map((x) => x.toUpperCase())
  const unique = parts.filter((x, i) => parts.indexOf(x) === i && !(i > 0 && parts[0].startsWith(x)))
  return unique.join(' · ') || (t.kind === 'video' ? tr('info.video') : tr('info.image'))
}

const bytes = (b: number): string => (b > 1e9 ? `${(b / 1e9).toFixed(2)} GB` : b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`)

function HistogramView({ h }: { h: Histogram }): React.JSX.Element {
  const H = 64
  // Scale to the 99th-percentile bin so one huge spike (e.g. a flat background) doesn't flatten the rest.
  const all = [...h.r, ...h.g, ...h.b].sort((a, b) => a - b)
  const max = Math.max(1, all[Math.floor(all.length * 0.99)])
  return (
    <div className="histo">
      <svg viewBox={`0 0 256 ${H}`} preserveAspectRatio="none">
        <path d={histogramPath(h.r, max, H)} fill="#ff4d4d" />
        <path d={histogramPath(h.g, max, H)} fill="#3ddc5a" />
        <path d={histogramPath(h.b, max, H)} fill="#4d8bff" />
        <path d={histogramPath(h.l, max, H)} fill="none" stroke="#fff" strokeWidth="0.8" strokeOpacity="0.8" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="histo-stats">
        <span>{tr('info.meanLuma', { v: h.meanLuma.toFixed(0) })}</span>
        <span className={h.clippedLow > 0.01 ? 'warn' : ''}>{tr('info.clippedLow', { v: (h.clippedLow * 100).toFixed(1) })}</span>
        <span className={h.clippedHigh > 0.01 ? 'warn' : ''}>{tr('info.clippedHigh', { v: (h.clippedHigh * 100).toFixed(1) })}</span>
      </div>
    </div>
  )
}

function Card({
  t,
  info,
  hist,
  hidden,
  tag,
  refInfo,
  isRef
}: {
  t: TrackMeta
  info: TrackInfo | undefined
  hist: Histogram | undefined
  hidden: boolean
  tag: string
  refInfo: TrackInfo | undefined
  isRef: boolean
}): React.JSX.Element {
  const [expanded, setExpanded] = useState(false)
  const g = info?.generation
  const refSettings = new Map(refInfo?.generation?.settings ?? [])
  const rows: [string, string][] = hidden
    ? []
    : [
        [tr('info.format'), formatName(t)],
        [tr('info.size'), `${t.width} × ${t.height}`],
        [tr('info.file'), bytes(t.sizeBytes)],
        ...(t.source.bitDepth > 8 ? ([[tr('info.depth'), tr('info.depthValue', { n: t.source.bitDepth })]] as [string, string][]) : []),
        ...(t.kind === 'video' ? ([[tr('info.duration'), `${formatDuration(t.duration)} · ${t.fps} fps`]] as [string, string][]) : []),
        [tr('info.color'), info?.iccProfile ?? t.source.colorSpace?.toUpperCase() ?? (t.kind === 'image' ? tr('info.srgbNoProfile') : tr('info.untagged'))],
        [tr('info.processing'), planText(t.source.plan)],
        ...(info?.software ? ([[tr('info.software'), info.software]] as [string, string][]) : []),
        ...(info?.camera ?? [])
      ]
  return (
    <section className="info-card" data-testid="info-card">
      <header>
        <span className="badge" style={{ background: hidden ? 'var(--blind)' : t.color }}>
          {tag}
        </span>
        <span className="info-name" title={hidden ? '' : (t.path ?? t.name)}>
          {hidden ? tr('info.hiddenBlind') : t.name}
        </span>
        {isRef && !hidden && <span className="ref-tag">{tr('common.reference')}</span>}
      </header>
      {rows.length > 0 && (
        <dl>
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {!hidden && g && (
        <div className="gen">
          <div className="gen-head">
            <strong>{tr('info.generation')}</strong>
            <span>{g.source}</span>
            <IconButton icon="copy" tip={tr('info.copyRaw')} onClick={() => void navigator.clipboard.writeText(g.raw)} />
          </div>
          {g.prompt && (
            <p className={`gen-prompt${expanded ? ' open' : ''}`} onClick={() => setExpanded(!expanded)} title={tr('info.expand')}>
              {g.prompt}
            </p>
          )}
          {g.negative && (
            <p className="gen-neg">
              <span>{tr('info.negative')}</span>
              {g.negative}
            </p>
          )}
          {g.settings.length > 0 && (
            <div className="gen-settings">
              {g.settings.map(([k, v]) => {
                const differs = !isRef && refSettings.size > 0 && refSettings.get(k) !== v
                return (
                  <span key={k} className={differs ? 'differs' : ''} title={differs ? tr('info.refValue', { v: refSettings.get(k) ?? tr('info.none') }) : ''}>
                    <b>{k}</b> {v}
                  </span>
                )
              })}
            </div>
          )}
        </div>
      )}
      {hist ? <HistogramView h={hist} /> : <div className="histo-empty">{tr('info.histogramPending')}</div>}
    </section>
  )
}

/** Right-hand drawer: file details, camera EXIF, AI generation parameters and histograms per track. */
export function InfoPanel(): React.JSX.Element | null {
  const { open, tracks, blind, referenceId, time, exactState } = useStore(
    useShallow((s) => ({ open: s.infoOpen, tracks: s.tracks, blind: s.blind, referenceId: s.referenceId, time: s.time, exactState: s.exactState }))
  )
  const [infos, setInfos] = useState<Record<string, TrackInfo>>({})
  const [hists, setHists] = useState<Record<string, Histogram>>({})
  const [tick, bump] = useReducer((x: number) => x + 1, 0)
  useEffect(() => exactFrames.subscribe(bump), [])

  const order = displayOrder({ tracks, blind })
  const ref = effectiveReference({ tracks, referenceId })
  const hidden = blind.on && !blind.revealed
  const pos = new Map(order.map((t, i) => [t.id, i + 1]))

  useEffect(() => {
    if (!open) return
    let alive = true
    for (const t of tracks) void trackInfo(t).then((info) => alive && setInfos((m) => (m[t.id] === info ? m : { ...m, [t.id]: info })))
    return () => {
      alive = false
    }
  }, [open, tracks])

  useEffect(() => {
    if (!open) return
    const id = window.setTimeout(() => {
      const next: Record<string, Histogram> = {}
      for (const t of order) {
        const src = currentSource(t.id)
        if (!src) continue
        const { w, h } = sourceSize(src)
        if (!w || !h) continue
        const size = analysisSize(w, h, 512 * 512)
        next[t.id] = histogram(grabPixels(src, size.w, size.h))
      }
      setHists(next)
    }, 150)
    return () => window.clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, tracks, blind, time, exactState, tick])

  if (!open) return null
  return (
    <aside className="info-panel" data-testid="info-panel">
      <div className="panel-head">
        <h2>{tr('info.title')}</h2>
        <span className="grow" />
        <IconButton icon="close" tip={tr('common.close')} kbd="N" onClick={() => useStore.getState().setInfoOpen(false)} />
      </div>
      <div className="info-list">
        {order.map((t) => (
          <Card
            key={t.id}
            t={t}
            info={infos[t.id]}
            hist={hists[t.id]}
            hidden={hidden}
            tag={hidden ? `#${pos.get(t.id)}` : blind.on ? `#${pos.get(t.id)} ${t.label}` : t.label}
            refInfo={ref ? infos[ref] : undefined}
            isRef={t.id === ref}
          />
        ))}
        {order.length === 0 && <p className="note">{tr('info.noTracks')}</p>}
      </div>
    </aside>
  )
}
