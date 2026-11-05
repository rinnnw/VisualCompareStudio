import { useStaticState } from '../store'
import { activeTracks, availableModes, effectiveReference, resolveMode } from '../core/modes'
import { buildScene } from '../core/scene'
import { oneToOneZoom } from '../core/view'
import type { ViewMode } from '../core/types'
import { Icon, type IconName } from './Icon'

const MODES: { mode: ViewMode; label: string; icon: IconName; key: string }[] = [
  { mode: 'grid', label: '网格', icon: 'grid', key: 'G' },
  { mode: 'side', label: '并排', icon: 'side', key: 'S' },
  { mode: 'slider', label: '滑块', icon: 'slider', key: 'V' },
  { mode: 'difference', label: '差异', icon: 'diff', key: 'D' }
]

export function Toolbar({ onImport, stageSize }: { onImport: () => void; stageSize: () => { w: number; h: number } }): React.JSX.Element {
  const s = useStaticState()
  const available = availableModes(s)
  const resolved = resolveMode(s)
  const n = activeTracks(s.tracks).length
  const pairActive = s.pair !== null && resolved === 'slider'

  const zoomBy = (f: number): void => s.setView({ ...s.view, zoom: Math.min(64, Math.max(0.1, s.view.zoom * f)) })
  const oneToOne = (): void => {
    const { w, h } = stageSize()
    const [cell] = buildScene(s, w, h)
    if (!cell) return
    const t = s.tracks.find((x) => x.id === cell.primaryId)!
    s.setView({ zoom: oneToOneZoom(cell.rect, t.width, t.height, window.devicePixelRatio || 1), cx: 0.5, cy: 0.5 })
  }

  const ref = effectiveReference(s)
  const refTrack = s.tracks.find((t) => t.id === ref)

  return (
    <header className="toolbar">
      <div className="brand">
        <span className="brand-mark" />
        VisualCompare <em>Studio</em>
      </div>

      <nav className="modes" aria-label="对比模式">
        {MODES.map((m) => {
          const disabled = !available[m.mode]
          const title =
            m.mode === 'slider' && disabled
              ? n > 2
                ? '滑块只比较两路：Ctrl/⌘ + 点击任意两格进入'
                : '至少需要两路素材'
              : m.mode === 'difference' && disabled
                ? '至少需要两路素材'
                : `${m.label}（${m.key}）`
          return (
            <button
              key={m.mode}
              className={`mode${resolved === m.mode ? ' on' : ''}`}
              disabled={disabled}
              title={title}
              onClick={() => s.setMode(m.mode)}
            >
              <Icon name={m.icon} />
              {m.label}
            </button>
          )
        })}
      </nav>

      {(resolved === 'grid' || resolved === 'difference') && (
        <select
          className="cols"
          value={s.gridCols}
          onChange={(e) => s.setGridCols(Number(e.target.value))}
          title="网格列数"
        >
          <option value={0}>自动列数</option>
          {[1, 2, 3, 4, 5, 6].map((c) => (
            <option key={c} value={c}>
              {c} 列
            </option>
          ))}
        </select>
      )}

      {pairActive && (
        <button className="pill" onClick={s.exitTransient} title="Esc">
          返回 {s.modeBeforePair === 'side' ? '并排' : s.modeBeforePair === 'difference' ? '差异' : '网格'}（Esc）
        </button>
      )}
      {resolved === 'difference' && refTrack && (
        <span className="hint">
          参考：<b style={{ color: refTrack.color }}>{refTrack.label}</b> {refTrack.name}
        </span>
      )}
      {s.selection.length === 1 && <span className="hint">再 Ctrl/⌘ + 点击一格，进入滑块对比</span>}

      <div className="spacer" />

      <div className="zoom">
        <button onClick={() => zoomBy(1 / 1.25)} title="缩小（-）">
          <Icon name="zoomOut" />
        </button>
        <span className="zoom-val">{Math.round(s.view.zoom * 100)}%</span>
        <button onClick={() => zoomBy(1.25)} title="放大（+）">
          <Icon name="zoomIn" />
        </button>
        <button onClick={s.resetView} title="适应窗口（0）">
          <Icon name="fit" />
        </button>
        <button onClick={oneToOne} title="1:1 像素（1）" className="txt">
          1:1
        </button>
      </div>

      <button className="primary" onClick={onImport}>
        <Icon name="upload" />
        导入
      </button>
    </header>
  )
}
