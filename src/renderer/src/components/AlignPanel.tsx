import { useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useStore } from '../store'
import { activeTracks, displayOrder, effectiveReference } from '../core/modes'
import { affineToParams, IDENTITY, paramsToAffine, type AlignParams } from '../core/alignmath'
import { autoAlign } from '../core/aligner'
import type { Alignment, TrackMeta } from '../core/types'
import { FloatPanel, IconButton } from './ui'
import { Icon } from './Icon'
import { t as tr } from '../../../shared/i18n'

const fmtPct = (v: number): string => `${(v * 100).toFixed(1)}%`

function NumberField({
  label,
  value,
  step,
  unit,
  onChange
}: {
  label: string
  value: number
  step: number
  unit: string
  onChange: (v: number) => void
}): React.JSX.Element {
  const [draft, setDraft] = useState<string | null>(null)
  const decimals = step < 0.1 ? 2 : 1
  const commit = (text: string): void => {
    const v = Number(text)
    if (Number.isFinite(v)) onChange(v)
    setDraft(null)
  }
  return (
    <label className="ap-field">
      <span>{label}</span>
      <button className="btn btn-icon xs" onClick={() => onChange(value - step)} aria-label={tr('align.decrease', { n: `${step}${unit}` })}>
        <Icon name="minus" size={13} />
      </button>
      <input
        value={draft ?? value.toFixed(decimals)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit((e.target as HTMLInputElement).value)
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            onChange(value + (e.key === 'ArrowUp' ? step : -step) * (e.shiftKey ? 10 : 1))
          }
        }}
      />
      <button className="btn btn-icon xs" onClick={() => onChange(value + step)} aria-label={tr('align.increase', { n: `${step}${unit}` })}>
        <Icon name="plus" size={13} />
      </button>
      <em>{unit}</em>
    </label>
  )
}

function Row({
  t,
  refTrack: ref,
  a,
  status,
  tag,
  color,
  hidden
}: {
  t: TrackMeta
  refTrack: TrackMeta
  a: Alignment | undefined
  status: { state: 'running' | 'failed'; reason?: string } | undefined
  tag: string
  color: string
  hidden: boolean
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const s = useStore.getState()
  const refDims = { w: ref.width, h: ref.height }
  const tgtDims = { w: t.width, h: t.height }
  const valid = a && a.refId === ref.id
  const params = affineToParams(valid ? a.m : IDENTITY, refDims, tgtDims)
  const setParams = (p: AlignParams): void =>
    s.setAlignment(t.id, {
      refId: ref.id,
      m: paramsToAffine(p, refDims, tgtDims),
      score: null,
      overlap: null,
      inliers: null,
      manual: true,
      clip: valid ? a.clip : undefined
    })
  const quality = !valid || a.score === null ? null : a.score >= 0.9 ? 'good' : a.score >= 0.7 ? 'ok' : 'bad'

  return (
    <div className="ap-row" data-testid="align-row">
      <div className="ap-row-head">
        <span className="badge" style={{ background: color }}>
          {tag}
        </span>
        <span className="ap-name">{hidden ? '' : t.name}</span>
        {status?.state === 'running' ? (
          <span className="ap-state">{tr('common.computing')}</span>
        ) : status?.state === 'failed' ? (
          <span className="ap-state bad" data-tip={status.reason}>
            {tr('align.failed')}
          </span>
        ) : valid ? (
          <span className={`ap-state ${quality ?? ''}`} data-tip={a.manual ? tr('align.manualTip') : tr('align.scoreTip', { score: a.score?.toFixed(3) ?? '', inliers: a.inliers ?? '' })}>
            {a.manual ? tr('align.manual') : tr('align.score', { score: (a.score ?? 0).toFixed(2) })}
          </span>
        ) : (
          <span className="ap-state">{tr('align.notAligned')}</span>
        )}
        <IconButton icon="align" tip={tr('align.realignOne')} disabled={status?.state === 'running'} onClick={() => void autoAlign([t.id])} />
        <IconButton icon="crosshair" tip={tr('align.adjustTip')} label={tr('align.adjust')} active={open} onClick={() => setOpen(!open)} className="sm" />
        <IconButton icon="reset" tip={tr('align.resetOne')} disabled={!valid} onClick={() => (s.setAlignment(t.id, null), s.setAlignStatus(t.id, null))} />
      </div>
      {status?.state === 'failed' && <div className="ap-reason">{status.reason}</div>}
      {valid && !open && (
        <div className="ap-summary">
          {tr('align.summary', { scale: fmtPct(params.scale), rot: params.rotation.toFixed(2), dx: params.dx.toFixed(1), dy: params.dy.toFixed(1) })}
          {a.overlap !== null && a.overlap < 0.98 && tr('align.coverage', { pct: fmtPct(a.overlap) })}
        </div>
      )}
      {open && (
        <div className="ap-manual">
          <NumberField label={tr('align.scale')} unit="%" step={0.1} value={params.scale * 100} onChange={(v) => setParams({ ...params, scale: Math.max(1, v) / 100 })} />
          <NumberField label={tr('align.rotation')} unit="°" step={0.05} value={params.rotation} onChange={(v) => setParams({ ...params, rotation: v })} />
          <NumberField label={tr('align.dx')} unit="px" step={0.5} value={params.dx} onChange={(v) => setParams({ ...params, dx: v })} />
          <NumberField label={tr('align.dy')} unit="px" step={0.5} value={params.dy} onChange={(v) => setParams({ ...params, dy: v })} />
          <p className="ap-hint">{tr('align.manualHint')}</p>
        </div>
      )}
    </div>
  )
}

/** Automatic and manual geometric alignment of every track onto the reference. */
export function AlignPanel(): React.JSX.Element | null {
  const st = useStore(
    useShallow((s) => ({
      open: s.alignOpen,
      tracks: s.tracks,
      referenceId: s.referenceId,
      alignments: s.alignments,
      alignOn: s.alignOn,
      alignRotation: s.alignRotation,
      alignStatus: s.alignStatus,
      blind: s.blind
    }))
  )
  if (!st.open) return null
  const s = useStore.getState()
  const refId = effectiveReference(st)
  const ref = st.tracks.find((t) => t.id === refId)
  const order = displayOrder(st)
  const hidden = st.blind.on && !st.blind.revealed
  const pos = new Map(order.map((t, i) => [t.id, i + 1]))
  const tag = (t: TrackMeta): string => (hidden ? `#${pos.get(t.id)}` : t.label)
  const color = (t: TrackMeta): string => (hidden ? 'var(--blind)' : t.color)
  const rows = order.filter((t) => t.id !== refId)
  const running = Object.values(st.alignStatus).some((x) => x.state === 'running')

  return (
    <FloatPanel
      icon="align"
      title={tr('align.title')}
      className="align-panel"
      testid="align-panel"
      onClose={() => s.setAlignOpen(false)}
      extra={
        <label className="ap-toggle" data-tip={tr('align.applyTip')} data-kbd="A">
          <input type="checkbox" className="switch" checked={st.alignOn} onChange={(e) => s.setAlignOn(e.target.checked)} data-testid="align-on" />
          {tr('align.apply')}
        </label>
      }
    >
      {ref ? (
        <>
          <div className="mp-ref">
            <Icon name="star" size={13} />
            {tr('common.reference')}
            <span className="badge" style={{ background: color(ref) }}>
              {tag(ref)}
            </span>{' '}
            {hidden ? '' : ref.name}
          </div>
          <div className="ap-actions">
            <button className="btn btn-label primary" onClick={() => void autoAlign()} disabled={running || rows.length === 0} data-testid="align-auto">
              <Icon name={running ? 'spinner' : 'align'} className={running ? 'spin' : ''} />
              <span className="btn-text">{running ? tr('align.running') : tr('align.alignAll')}</span>
            </button>
            <label data-tip={tr('align.rotationTip')}>
              <input type="checkbox" className="switch" checked={st.alignRotation} onChange={(e) => s.setAlignRotation(e.target.checked)} />
              {tr('align.allowRotation')}
            </label>
          </div>
          {rows.map((t) => (
            <Row key={t.id} t={t} refTrack={ref} a={st.alignments[t.id]} status={st.alignStatus[t.id]} tag={tag(t)} color={color(t)} hidden={hidden} />
          ))}
          {activeTracks(st.tracks).some((t) => t.kind === 'video') && (
            <p className="ap-hint">{tr('align.videoHint')}</p>
          )}
          <p className="ap-hint">{tr('align.hint')}</p>
        </>
      ) : (
        <p className="ap-hint">{tr('align.needTwo')}</p>
      )}
    </FloatPanel>
  )
}
