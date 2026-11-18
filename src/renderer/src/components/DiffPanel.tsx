import { useStore } from '../store'
import { FloatPanel } from './ui'
import { t as tr } from '../../../shared/i18n'

/** Floating controls + legend for the difference heatmap. */
export function DiffPanel(): React.JSX.Element {
  const diff = useStore((s) => s.diff)
  const setDiff = useStore((s) => s.setDiff)
  const scaleMax = diff.metric === 'perceptual' ? `ΔE ${(100 / diff.amp).toFixed(1)}` : tr('diff.levels', { n: Math.round(255 / diff.amp) })

  return (
    <FloatPanel icon="diff" title={tr('diff.title')} className="diff-panel">
      <div className="seg full">
        <button className={`seg-btn${diff.metric === 'perceptual' ? ' on' : ''}`} onClick={() => setDiff({ metric: 'perceptual' })} data-tip={tr('diff.perceptualTip')}>
          {tr('diff.perceptual')}
        </button>
        <button className={`seg-btn${diff.metric === 'absolute' ? ' on' : ''}`} onClick={() => setDiff({ metric: 'absolute' })} data-tip={tr('diff.absoluteTip')}>
          {tr('diff.absolute')}
        </button>
      </div>
      <label>
        <span>{tr('diff.amp')}</span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.001}
          value={Math.log(diff.amp) / Math.log(100)}
          onChange={(e) => setDiff({ amp: Math.round(Math.pow(100, Number(e.target.value)) * 10) / 10 })}
        />
        <output>{diff.amp.toFixed(1)}×</output>
      </label>
      <label>
        <span>{tr('diff.threshold')}</span>
        <input
          type="range"
          min={0}
          max={0.5}
          step={0.005}
          value={diff.threshold}
          onChange={(e) => setDiff({ threshold: Number(e.target.value) })}
        />
        <output>{Math.round(diff.threshold * 100)}%</output>
      </label>
      <label>
        <span>{tr('diff.opacity')}</span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={diff.opacity}
          onChange={(e) => setDiff({ opacity: Number(e.target.value) })}
        />
        <output>{Math.round(diff.opacity * 100)}%</output>
      </label>
      <div className="legend">
        <div className="legend-bar" />
        <div className="legend-labels">
          <span>0</span>
          <span>≥ {scaleMax}</span>
        </div>
      </div>
    </FloatPanel>
  )
}
