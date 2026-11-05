import { useEffect, useRef, useState } from 'react'
import { useStaticState } from '../store'
import { openProject, saveProject } from '../core/project'
import { importClipboard } from '../core/importing'
import { activeTracks, availableModes, effectiveReference, resolveMode } from '../core/modes'
import { buildScene } from '../core/scene'
import { oneToOneZoom } from '../core/view'
import type { DisplaySettings, ViewMode } from '../core/types'
import { Icon, type IconName } from './Icon'

export const CHANNEL_LABEL: Record<DisplaySettings['channel'], string> = {
  rgb: 'RGB',
  r: 'R 通道',
  g: 'G 通道',
  b: 'B 通道',
  a: 'Alpha 通道',
  luma: '亮度'
}
const BG_LABEL: Record<DisplaySettings['background'], string> = { checker: '棋盘格', black: '黑色', white: '白色' }

const MODES: { mode: ViewMode; label: string; icon: IconName; key: string }[] = [
  { mode: 'grid', label: '网格', icon: 'grid', key: 'G' },
  { mode: 'side', label: '并排', icon: 'side', key: 'S' },
  { mode: 'slider', label: '滑块', icon: 'slider', key: 'V' },
  { mode: 'difference', label: '差异', icon: 'diff', key: 'D' }
]

type MenuItem = { label: string; hint?: string; onClick: () => void; checked?: boolean } | { section: string }

function Menu({
  label,
  icon,
  items,
  className
}: {
  label: string
  icon: IconName
  items: MenuItem[]
  className?: string
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent): void => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [open])
  return (
    <div className="menu" ref={ref}>
      <button className={`${className ?? ''}${open ? ' on' : ''}`} onClick={() => setOpen(!open)} aria-label={label || '更多'}>
        <Icon name={icon} />
        {label}
      </button>
      {open && (
        <div className="menu-list">
          {items.map((it) =>
            'section' in it ? (
              <div key={it.section} className="menu-section">
                {it.section}
              </div>
            ) : (
              <button
                key={it.label}
                className={it.checked ? 'checked' : ''}
                onClick={() => {
                  setOpen(false)
                  it.onClick()
                }}
              >
                <span>
                  {it.checked !== undefined && <span className="check">{it.checked ? '●' : ''}</span>}
                  {it.label}
                </span>
                {it.hint && <kbd>{it.hint}</kbd>}
              </button>
            )
          )}
        </div>
      )}
    </div>
  )
}

export function Toolbar({
  onImport,
  onImportUrl,
  onExport,
  stageSize
}: {
  onImport: () => void
  onImportUrl: () => void
  onExport: () => void
  stageSize: () => { w: number; h: number }
}): React.JSX.Element {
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
    s.setView({ zoom: oneToOneZoom(cell.rect, cell.geom.w, cell.geom.h, window.devicePixelRatio || 1), cx: 0.5, cy: 0.5 })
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

      <div className="tools">
        <Menu
          label={CHANNEL_LABEL[s.display.channel] === 'RGB' ? '显示' : CHANNEL_LABEL[s.display.channel]}
          icon="layers"
          className={s.display.channel !== 'rgb' ? 'on' : ''}
          items={[
            { section: '通道（C 切换）' },
            ...(Object.keys(CHANNEL_LABEL) as DisplaySettings['channel'][]).map((c) => ({
              label: CHANNEL_LABEL[c],
              checked: s.display.channel === c,
              onClick: () => s.setDisplay({ channel: c })
            })),
            { section: '透明区域背景' },
            ...(Object.keys(BG_LABEL) as DisplaySettings['background'][]).map((b) => ({
              label: BG_LABEL[b],
              checked: s.display.background === b,
              onClick: () => s.setDisplay({ background: b })
            }))
          ]}
        />
        <button className={s.inspectorOn ? 'on' : ''} onClick={() => s.setInspectorOn(!s.inspectorOn)} disabled={n === 0} title="像素检查：悬停查看同一位置在每一路的像素值和放大镜（P）" data-testid="inspector-toggle">
          <Icon name="pipette" />
          取色
        </button>
        <button className={s.infoOpen ? 'on' : ''} onClick={() => s.setInfoOpen(!s.infoOpen)} disabled={s.tracks.length === 0} title="文件信息、EXIF、生成参数和直方图（N）" data-testid="info-toggle">
          <Icon name="info" />
          信息
        </button>
        <button
          className={s.alignOpen ? 'on' : ''}
          onClick={() => s.setAlignOpen(!s.alignOpen)}
          disabled={n < 2}
          title="自动对齐裁切、缩放、平移或轻微旋转过的画面"
          data-testid="align-toggle"
        >
          <Icon name="align" />
          对齐
          {Object.keys(s.alignments).length > 0 && !s.alignOn && <span className="dot" />}
        </button>
        <button className={s.metricsOpen ? 'on' : ''} onClick={() => s.setMetricsOpen(!s.metricsOpen)} title="PSNR / SSIM / ΔE（I）" data-testid="metrics-toggle">
          <Icon name="chart" />
          指标
        </button>
        {!s.blind.on ? (
          <button onClick={s.startBlind} disabled={n < 2} title="打乱顺序并隐藏文件名，评估后再揭晓（B）" data-testid="blind-start">
            <Icon name="eyeOff" />
            盲测
          </button>
        ) : !s.blind.revealed ? (
          <button className="on" onClick={s.revealBlind} title="显示每一格对应的文件（B）" data-testid="blind-reveal">
            <Icon name="eye" />
            揭晓
          </button>
        ) : (
          <button className="on" onClick={s.stopBlind} title="恢复原始顺序（B）">
            <Icon name="close" />
            结束盲测
          </button>
        )}
        <Menu
          label="项目"
          icon="folder"
          items={[
            { label: '打开项目…', hint: 'Ctrl/⌘ + Shift + O', onClick: () => void openProject() },
            { label: '保存项目…', hint: 'Ctrl/⌘ + S', onClick: () => void saveProject() }
          ]}
        />
        <button onClick={onExport} disabled={n === 0} title="导出视频或截图（Ctrl/⌘ + E）" data-testid="export-open">
          <Icon name="download" />
          导出
        </button>
      </div>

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

      <div className="split">
        <button className="primary" onClick={onImport} title="导入文件（Ctrl/⌘ + O），也可以直接拖入窗口">
          <Icon name="upload" />
          导入
        </button>
        <Menu
          label=""
          icon="chevron"
          className="primary"
          items={[
            { label: '选择文件…', hint: 'Ctrl/⌘ + O', onClick: onImport },
            { label: '从剪贴板粘贴', hint: 'Ctrl/⌘ + V', onClick: () => void importClipboard() },
            { label: '从网址导入…', onClick: onImportUrl }
          ]}
        />
      </div>
    </header>
  )
}
