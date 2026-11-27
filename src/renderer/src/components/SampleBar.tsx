import { useStore } from '../store'
import { closeDataset, showSample, stepSample } from '../core/datasetRuntime'
import { ungroup } from '../core/groupsRuntime'
import { Icon } from './Icon'
import { IconButton } from './ui'
import { t as tr } from '../../../shared/i18n'

/** Sample navigator shown above the viewer in dataset mode. */
export function SampleBar(): React.JSX.Element | null {
  const ds = useStore((s) => s.dataset)
  const index = useStore((s) => s.sampleIndex)
  const loading = useStore((s) => s.sampleLoading)
  const setPanelTab = useStore((s) => s.setPanelTab)
  if (!ds) return null
  const n = ds.samples.length
  const sample = ds.samples[index]
  const missing = sample ? ds.methods.filter((m) => !sample.files[m.id]).length : 0
  const grouped = ds.source === 'groups'

  return (
    <div className="sample-bar" data-testid="sample-bar">
      <span className="sb-mode">
        <Icon name={grouped ? 'group' : 'dataset'} size={14} />
        {grouped ? tr('sampleBar.groups') : tr('sampleBar.dataset')}
      </span>
      <IconButton icon="left" tip={grouped ? tr('sampleBar.prevGroup') : tr('sampleBar.prev')} kbd="[" disabled={index <= 0} onClick={() => stepSample(-1)} data-testid="sample-prev" />
      <button className="sb-key" onClick={() => setPanelTab('samples')} data-tip={tr('sampleBar.findTip')} data-testid="sample-key">
        {sample?.key ?? '—'}
      </button>
      <IconButton icon="right" tip={grouped ? tr('sampleBar.nextGroup') : tr('sampleBar.next')} kbd="]" disabled={index >= n - 1} onClick={() => stepSample(1)} data-testid="sample-next" />
      <label className="sb-pos" data-tip={tr('sampleBar.jumpTip')}>
        <input
          type="number"
          min={n ? 1 : 0}
          max={n}
          value={n ? index + 1 : 0}
          onChange={(e) => {
            const v = Number(e.target.value)
            if (Number.isFinite(v)) void showSample(v - 1)
          }}
          aria-label={tr('sampleBar.number')}
        />
        <span>/ {n}</span>
      </label>
      {loading && <Icon name="spinner" size={14} className="spin" />}
      {missing > 0 && !loading && (
        <span className="sb-missing" data-tip={tr('sampleBar.missingTip')}>
          <Icon name="warn" size={13} />
          {tr('sampleBar.missing', { n: missing })}
        </span>
      )}
      <span className="grow" />
      {grouped && (
        <IconButton
          icon="group"
          label={tr('sampleBar.editGroups')}
          tip={tr('sampleBar.editGroupsTip')}
          onClick={() => useStore.setState({ groupsOpen: true })}
          className="sm"
          data-testid="edit-groups"
        />
      )}
      <IconButton
        icon="image"
        label={tr('sampleBar.figure')}
        tip={tr('sampleBar.figureTip')}
        onClick={() => useStore.getState().setFigureOpen(true)}
        className="sm"
        data-testid="open-figure"
      />
      <IconButton
        icon="chart"
        label={tr('sampleBar.metrics')}
        tip={tr('sampleBar.metricsTip')}
        onClick={() => useStore.setState({ metricsTableOpen: true })}
        className="sm"
        data-testid="open-metrics-table"
      />
      <IconButton
        icon="close"
        label={grouped ? tr('sampleBar.ungroup') : tr('sampleBar.exit')}
        tip={grouped ? tr('sampleBar.ungroupTip') : tr('sampleBar.exitTip')}
        onClick={grouped ? () => void ungroup() : closeDataset}
        className="sm ghost"
        data-testid="dataset-close"
      />
    </div>
  )
}
