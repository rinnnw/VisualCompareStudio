import { useEffect, useRef, useState } from 'react'
import { useStaticState } from '../store'
import { newQuickCompare, openProject, openProjectPath, saveProject } from '../core/project'
import { importClipboard } from '../core/importing'
import { activeTracks, availableModes, effectiveReference, resolveMode } from '../core/modes'
import { buildScene } from '../core/scene'
import { oneToOneZoom } from '../core/view'
import type { DisplaySettings, ViewMode } from '../core/types'
import { Icon, type IconName } from './Icon'
import { IconButton } from './ui'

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

type MenuItem =
  | { label: string; hint?: string; icon?: IconName; onClick: () => void; checked?: boolean; disabled?: boolean }
  | { section: string }

export function Menu({
  label,
  icon,
  items,
  className,
  tip,
  kbd,
  align = 'right'
}: {
  label: string
  icon: IconName
  items: MenuItem[]
  className?: string
  tip: string
  kbd?: string
  align?: 'left' | 'right'
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent): void => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', esc)
    }
  }, [open])
  return (
    <div className="menu" ref={ref}>
      <button
        className={`btn ${label ? 'btn-label' : 'btn-icon'} ${className ?? ''}${open ? ' open' : ''}`}
        onClick={() => setOpen(!open)}
        aria-label={label || tip}
        aria-expanded={open}
        data-tip={open ? undefined : tip}
        data-kbd={kbd}
      >
        <Icon name={icon} />
        {label && <span className="btn-text">{label}</span>}
        {label && <Icon name="chevron" size={13} className="caret" />}
      </button>
      {open && (
        <div className={`menu-list ${align}`} role="menu">
          {items.map((it) =>
            'section' in it ? (
              <div key={it.section} className="menu-section">
                {it.section}
              </div>
            ) : (
              <button
                key={it.label}
                role="menuitem"
                disabled={it.disabled}
                className={it.checked ? 'checked' : ''}
                onClick={() => {
                  setOpen(false)
                  it.onClick()
                }}
              >
                <span className="mi-icon">{it.checked ? <Icon name="check" size={14} /> : it.icon ? <Icon name={it.icon} size={14} /> : null}</span>
                <span className="mi-label">{it.label}</span>
                {it.hint && <kbd className="kbd">{it.hint}</kbd>}
              </button>
            )
          )}
        </div>
      )}
    </div>
  )
}

const STATUS_TEXT: Record<string, string> = { dirty: '有未保存的修改', saving: '正在保存…', saved: '已自动保存', error: '保存失败', idle: '' }

/** Project / quick-compare switcher next to the brand. */
function ProjectMenu(): React.JSX.Element {
  const s = useStaticState()
  const recent = s.recent.filter((r) => !r.missing && r.path !== s.project?.path).slice(0, 6)
  const empty = s.tracks.length === 0 && !s.dataset
  return (
    <div className={`project-chip status-${s.project ? s.saveStatus : 'quick'}`} data-testid="project-chip">
      <Menu
        label={s.project ? s.project.name : '快速对比'}
        icon={s.project ? 'folder' : 'bolt'}
        tip={s.project ? `${s.project.path}${STATUS_TEXT[s.saveStatus] ? `\n${STATUS_TEXT[s.saveStatus]}` : ''}` : '快速对比：不需要建项目，关闭后可从开始页恢复'}
        align="left"
        items={[
          { label: '新建快速对比', icon: 'plus', onClick: () => void newQuickCompare(), disabled: empty && !s.project },
          { label: '打开项目…', icon: 'folder', hint: `${MOD}+Shift+O`, onClick: () => void openProject() },
          s.project
            ? { label: '另存为…', icon: 'save', hint: `${MOD}+Shift+S`, onClick: () => void saveProject({ as: true }), disabled: empty }
            : { label: '保存为项目…', icon: 'save', hint: `${MOD}+S`, onClick: () => void saveProject(), disabled: empty },
          ...(recent.length
            ? [{ section: '最近项目' }, ...recent.map((r) => ({ label: r.name, icon: 'folder' as const, onClick: () => void openProjectPath(r.path) }))]
            : [])
        ]}
      />
    </div>
  )
}

const MOD = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'

export function Toolbar({
  onImport,
  onImportUrl,
  onImportFolders,
  onExport,
  stageSize
}: {
  onImport: () => void
  onImportUrl: () => void
  onImportFolders: () => void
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
  const blindHidden = s.blind.on && !s.blind.revealed

  return (
    <header className="toolbar">
      <div className="brand" aria-label="VisualCompare Studio">
        <span className="brand-mark" aria-hidden="true">
          <i />
          <i />
        </span>
        <span className="brand-name">
          VisualCompare <em>Studio</em>
        </span>
      </div>

      <ProjectMenu />

      <nav className="seg modes" aria-label="对比模式">
        {MODES.map((m) => {
          const disabled = !available[m.mode]
          const tip =
            m.mode === 'slider' && disabled
              ? n > 2
                ? `滑块只比较两路：${MOD} + 点击任意两格进入`
                : '至少需要两路素材'
              : m.mode === 'difference' && disabled
                ? '至少需要两路素材'
                : m.label
          return (
            <button
              key={m.mode}
              className={`seg-btn${resolved === m.mode ? ' on' : ''}`}
              disabled={disabled}
              data-tip={tip}
              data-kbd={disabled ? undefined : m.key}
              aria-pressed={resolved === m.mode}
              onClick={() => s.setMode(m.mode)}
            >
              <Icon name={m.icon} />
              <span className="btn-text">{m.label}</span>
            </button>
          )
        })}
      </nav>

      <div className="context">
        {(resolved === 'grid' || resolved === 'difference') && n > 1 && (
          <label className="select" data-tip="网格列数">
            <select value={s.gridCols} onChange={(e) => s.setGridCols(Number(e.target.value))} aria-label="网格列数">
              <option value={0}>自动列数</option>
              {[1, 2, 3, 4, 5, 6].map((c) => (
                <option key={c} value={c}>
                  {c} 列
                </option>
              ))}
            </select>
            <Icon name="chevron" size={13} />
          </label>
        )}
        {pairActive && (
          <button className="btn btn-label pill" onClick={s.exitTransient} data-tip="回到之前的模式" data-kbd="Esc">
            <Icon name="back" />
            <span className="btn-text">返回{s.modeBeforePair === 'side' ? '并排' : s.modeBeforePair === 'difference' ? '差异' : '网格'}</span>
          </button>
        )}
        {(resolved === 'difference' || s.alignOpen) && refTrack && (
          <span className="ref-chip" data-tip="差异、指标和对齐都以参考轨道为基准；在素材列表点星标更换">
            <Icon name="star" size={13} />
            参考
            <span className="badge" style={{ background: blindHidden ? 'var(--blind)' : refTrack.color }}>
              {blindHidden ? '?' : refTrack.label}
            </span>
            {!blindHidden && <span className="ref-name">{refTrack.name}</span>}
          </span>
        )}
        {s.selection.length === 1 && <span className="hint">再 {MOD} + 点击一格进入滑块对比</span>}
      </div>

      <div className="tools">
        <Menu
          label={s.display.channel === 'rgb' ? '显示' : CHANNEL_LABEL[s.display.channel]}
          icon="layers"
          tip="通道和透明背景"
          kbd="C"
          className={s.display.channel !== 'rgb' ? 'on' : ''}
          items={[
            { section: '通道' },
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
        <IconButton
          icon="pipette"
          label="取色"
          tip="像素检查：悬停查看每一路同一位置的像素值和放大镜"
          kbd="P"
          active={s.inspectorOn}
          disabled={n === 0}
          onClick={() => s.setInspectorOn(!s.inspectorOn)}
          data-testid="inspector-toggle"
        />
        <IconButton
          icon="align"
          label="对齐"
          tip={Object.keys(s.alignments).length && !s.alignOn ? '对齐已关闭（按 A 恢复）' : '自动对齐裁切、缩放、平移或轻微旋转过的画面'}
          kbd={Object.keys(s.alignments).length ? 'A 开关' : undefined}
          active={s.alignOpen}
          className={Object.keys(s.alignments).length > 0 && !s.alignOn ? 'has-dot' : ''}
          disabled={n < 2}
          onClick={() => s.setAlignOpen(!s.alignOpen)}
          data-testid="align-toggle"
        />
        <IconButton
          icon="chart"
          label="指标"
          tip="PSNR / SSIM / 色差"
          kbd="I"
          active={s.metricsOpen}
          onClick={() => s.setMetricsOpen(!s.metricsOpen)}
          data-testid="metrics-toggle"
        />
        {!s.blind.on ? (
          <IconButton icon="blind" label="盲测" tip="打乱顺序并隐藏文件名，评估后再揭晓" kbd="B" disabled={n < 2} onClick={s.startBlind} data-testid="blind-start" />
        ) : !s.blind.revealed ? (
          <IconButton icon="eye" label="揭晓" tip="显示每一格对应的文件" kbd="B" active onClick={s.revealBlind} data-testid="blind-reveal" />
        ) : (
          <IconButton icon="close" label="结束盲测" tip="恢复原始顺序" kbd="B" active onClick={s.stopBlind} />
        )}
        <IconButton
          icon="info"
          label="信息"
          tip="文件信息、EXIF、生成参数和直方图"
          kbd="N"
          active={s.infoOpen}
          disabled={s.tracks.length === 0}
          onClick={() => s.setInfoOpen(!s.infoOpen)}
          data-testid="info-toggle"
        />
      </div>

      <span className="divider" />

      <div className="tools">
        <IconButton
          icon="image"
          tip="对比图：行 = 样本、列 = 方法，局部放大、指标，导出 PNG / SVG / PDF / PPTX"
          disabled={n === 0 && !s.dataset}
          onClick={() => s.setFigureOpen(true)}
          data-testid="figure-open"
        />
        <IconButton icon="download" tip="导出视频或截图" kbd={`${MOD}+E`} disabled={n === 0} onClick={onExport} data-testid="export-open" />
      </div>

      <span className="divider" />

      <div className="zoom" role="group" aria-label="缩放">
        <IconButton icon="zoomOut" tip="缩小" kbd="−" onClick={() => zoomBy(1 / 1.25)} />
        <button className="zoom-val" onClick={s.resetView} data-tip="适应窗口" data-kbd="0">
          {Math.round(s.view.zoom * 100)}%
        </button>
        <IconButton icon="zoomIn" tip="放大" kbd="+" onClick={() => zoomBy(1.25)} />
        <button className="btn btn-icon txt" onClick={oneToOne} data-tip="1:1 像素" data-kbd="1">
          1:1
        </button>
      </div>

      <div className="split">
        <button className="btn btn-label primary" onClick={onImport} data-tip="导入文件，也可以直接拖入窗口" data-kbd={`${MOD}+O`}>
          <Icon name="plus" />
          <span className="btn-text">导入</span>
        </button>
        <Menu
          label=""
          icon="chevron"
          tip="更多导入方式"
          className="primary"
          items={[
            { label: '选择文件…', icon: 'upload', hint: `${MOD}+O`, onClick: onImport },
            { label: '从剪贴板粘贴', icon: 'paste', hint: `${MOD}+V`, onClick: () => void importClipboard() },
            { label: '从网址导入…', icon: 'link', onClick: onImportUrl },
            { section: '数据集' },
            { label: '导入文件夹（每个文件夹一种方法）…', icon: 'dataset', hint: `${MOD}+Shift+D`, onClick: onImportFolders, disabled: !window.vcs }
          ]}
        />
      </div>
    </header>
  )
}
