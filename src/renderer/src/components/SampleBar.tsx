import { useStore } from '../store'
import { closeDataset, showSample, stepSample } from '../core/datasetRuntime'
import { Icon } from './Icon'
import { IconButton } from './ui'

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

  return (
    <div className="sample-bar" data-testid="sample-bar">
      <span className="sb-mode">
        <Icon name="dataset" size={14} />
        数据集
      </span>
      <IconButton icon="left" tip="上一个样本" kbd="[" disabled={index <= 0} onClick={() => stepSample(-1)} data-testid="sample-prev" />
      <button className="sb-key" onClick={() => setPanelTab('samples')} data-tip="在左侧列表中查找样本" data-testid="sample-key">
        {sample?.key ?? '—'}
      </button>
      <IconButton icon="right" tip="下一个样本" kbd="]" disabled={index >= n - 1} onClick={() => stepSample(1)} data-testid="sample-next" />
      <label className="sb-pos" data-tip="跳到第几个样本">
        <input
          type="number"
          min={n ? 1 : 0}
          max={n}
          value={n ? index + 1 : 0}
          onChange={(e) => {
            const v = Number(e.target.value)
            if (Number.isFinite(v)) void showSample(v - 1)
          }}
          aria-label="样本序号"
        />
        <span>/ {n}</span>
      </label>
      {loading && <Icon name="spinner" size={14} className="spin" />}
      {missing > 0 && !loading && (
        <span className="sb-missing" data-tip="这个样本有些方法没有对应的文件">
          <Icon name="warn" size={13} />缺 {missing} 种方法
        </span>
      )}
      <span className="grow" />
      <IconButton
        icon="image"
        label="对比图"
        tip="把选中的样本和方法排成一张对比图（论文 figure / PPT）"
        onClick={() => useStore.getState().setFigureOpen(true)}
        className="sm"
        data-testid="open-figure"
      />
      <IconButton
        icon="chart"
        label="数据集指标"
        tip="整个数据集的 PSNR / SSIM / LPIPS / NIQE，导入 CSV，导出 CSV / LaTeX"
        onClick={() => useStore.setState({ metricsTableOpen: true })}
        className="sm"
        data-testid="open-metrics-table"
      />
      <IconButton
        icon="close"
        label="退出数据集"
        tip="关闭数据集，回到普通对比"
        onClick={closeDataset}
        className="sm ghost"
        data-testid="dataset-close"
      />
    </div>
  )
}
