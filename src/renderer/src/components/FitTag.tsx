import type { Fit } from '../core/geometry'
import { t as tr } from '../../../shared/i18n'

/** Small tag saying how a picture of another size was compared with the reference. */
export function FitTag({ fit, samples }: { fit: Pick<Fit, 'kind' | 'k'> & { common?: Fit['common'] }; samples?: number }): React.JSX.Element | null {
  if (fit.kind === 'same') return null
  const size = { w: fit.common?.w ?? '?', h: fit.common?.h ?? '?' }
  const extra = samples !== undefined ? tr('fit.samples', { n: samples }) : ''
  const [text, tip, tone] =
    fit.kind === 'crop'
      ? [tr('fit.crop'), tr('fit.cropTip', size), '']
      : fit.kind === 'upscale'
        ? [tr('fit.upscale', { k: fit.k }), tr('fit.upscaleTip', { k: fit.k, ...size }), '']
        : [tr('fit.scale'), tr('fit.scaleTip'), ' warn']
  return (
    <span className={`tag fit-tag${tone}`} data-tip={tip + extra} data-testid="fit-tag">
      {text}
    </span>
  )
}
