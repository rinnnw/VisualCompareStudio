import { useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useStore } from '../store'
import { activeTracks, displayOrder, effectiveReference } from '../core/modes'
import { affineToParams, IDENTITY, paramsToAffine, type AlignParams } from '../core/alignmath'
import { autoAlign } from '../core/aligner'
import type { Alignment, TrackMeta } from '../core/types'
import { FloatPanel, IconButton } from './ui'
import { Icon } from './Icon'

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
      <button className="btn btn-icon xs" onClick={() => onChange(value - step)} aria-label={`减少 ${step}${unit}`}>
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
      <button className="btn btn-icon xs" onClick={() => onChange(value + step)} aria-label={`增加 ${step}${unit}`}>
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
          <span className="ap-state">计算中…</span>
        ) : status?.state === 'failed' ? (
          <span className="ap-state bad" data-tip={status.reason}>
            失败
          </span>
        ) : valid ? (
          <span className={`ap-state ${quality ?? ''}`} data-tip={a.manual ? '手动调整' : `相似度 ${a.score?.toFixed(3)} · 匹配点 ${a.inliers}`}>
            {a.manual ? '手动' : `相似度 ${(a.score ?? 0).toFixed(2)}`}
          </span>
        ) : (
          <span className="ap-state">未对齐</span>
        )}
        <IconButton icon="align" tip="只重新对齐这一路" disabled={status?.state === 'running'} onClick={() => void autoAlign([t.id])} />
        <IconButton icon="crosshair" tip="手动微调" label="微调" active={open} onClick={() => setOpen(!open)} className="sm" />
        <IconButton icon="reset" tip="取消这一路的对齐" disabled={!valid} onClick={() => (s.setAlignment(t.id, null), s.setAlignStatus(t.id, null))} />
      </div>
      {status?.state === 'failed' && <div className="ap-reason">{status.reason}</div>}
      {valid && !open && (
        <div className="ap-summary">
          缩放 {fmtPct(params.scale)} · 旋转 {params.rotation.toFixed(2)}° · 偏移 {params.dx.toFixed(1)}, {params.dy.toFixed(1)} px
          {a.overlap !== null && a.overlap < 0.98 && ` · 覆盖参考 ${fmtPct(a.overlap)}`}
        </div>
      )}
      {open && (
        <div className="ap-manual">
          <NumberField label="缩放" unit="%" step={0.1} value={params.scale * 100} onChange={(v) => setParams({ ...params, scale: Math.max(1, v) / 100 })} />
          <NumberField label="旋转" unit="°" step={0.05} value={params.rotation} onChange={(v) => setParams({ ...params, rotation: v })} />
          <NumberField label="水平" unit="px" step={0.5} value={params.dx} onChange={(v) => setParams({ ...params, dx: v })} />
          <NumberField label="垂直" unit="px" step={0.5} value={params.dy} onChange={(v) => setParams({ ...params, dy: v })} />
          <p className="ap-hint">以参考画面像素为单位。输入框里按 ↑↓ 微调，Shift 加快。</p>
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
      title="画面对齐"
      className="align-panel"
      testid="align-panel"
      onClose={() => s.setAlignOpen(false)}
      extra={
        <label className="ap-toggle" data-tip="对比对齐前后" data-kbd="A">
          <input type="checkbox" className="switch" checked={st.alignOn} onChange={(e) => s.setAlignOn(e.target.checked)} data-testid="align-on" />
          应用
        </label>
      }
    >
      {ref ? (
        <>
          <div className="mp-ref">
            <Icon name="star" size={13} />
            参考
            <span className="badge" style={{ background: color(ref) }}>
              {tag(ref)}
            </span>{' '}
            {hidden ? '' : ref.name}
          </div>
          <div className="ap-actions">
            <button className="btn btn-label primary" onClick={() => void autoAlign()} disabled={running || rows.length === 0} data-testid="align-auto">
              <Icon name={running ? 'spinner' : 'align'} className={running ? 'spin' : ''} />
              <span className="btn-text">{running ? '对齐中…' : '自动对齐全部'}</span>
            </button>
            <label data-tip="关闭后只估计缩放和平移">
              <input type="checkbox" className="switch" checked={st.alignRotation} onChange={(e) => s.setAlignRotation(e.target.checked)} />
              允许旋转
            </label>
          </div>
          {rows.map((t) => (
            <Row key={t.id} t={t} refTrack={ref} a={st.alignments[t.id]} status={st.alignStatus[t.id]} tag={tag(t)} color={color(t)} hidden={hidden} />
          ))}
          {activeTracks(st.tracks).some((t) => t.kind === 'video') && (
            <p className="ap-hint">视频按当前帧计算对齐，结果用于整段视频。</p>
          )}
          <p className="ap-hint">对齐后各路都以参考画面为准显示，参考画面外没有内容的区域显示为背景（差异模式下为斜纹）。</p>
        </>
      ) : (
        <p className="ap-hint">先导入至少两路素材。</p>
      )}
    </FloatPanel>
  )
}
