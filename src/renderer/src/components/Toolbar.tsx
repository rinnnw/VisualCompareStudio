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
import { t as tr } from '../../../shared/i18n'

export const CHANNELS: DisplaySettings['channel'][] = ['rgb', 'r', 'g', 'b', 'a', 'luma']
const BACKGROUNDS: DisplaySettings['background'][] = ['checker', 'black', 'white']
export const channelLabel = (c: DisplaySettings['channel']): string => tr(`channels.${c}`)

const MODES: { mode: ViewMode; icon: IconName; key: string }[] = [
  { mode: 'grid', icon: 'grid', key: 'G' },
  { mode: 'side', icon: 'side', key: 'S' },
  { mode: 'slider', icon: 'slider', key: 'V' },
  { mode: 'difference', icon: 'diff', key: 'D' }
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

const statusText = (st: string): string => (st === 'idle' ? '' : tr(`toolbar.saveStatus.${st as 'dirty' | 'saving' | 'saved' | 'error'}`))

/** Project / quick-compare switcher next to the brand. */
function ProjectMenu(): React.JSX.Element {
  const s = useStaticState()
  const recent = s.recent.filter((r) => !r.missing && r.path !== s.project?.path).slice(0, 6)
  const empty = s.tracks.length === 0 && !s.dataset
  return (
    <div className={`project-chip status-${s.project ? s.saveStatus : 'quick'}`} data-testid="project-chip">
      <Menu
        label={s.project ? s.project.name : tr('toolbar.quickCompare')}
        icon={s.project ? 'folder' : 'bolt'}
        tip={s.project ? `${s.project.path}${statusText(s.saveStatus) ? `\n${statusText(s.saveStatus)}` : ''}` : tr('toolbar.quickCompareTip')}
        align="left"
        items={[
          { label: tr('toolbar.newQuickCompare'), icon: 'plus', onClick: () => void newQuickCompare(), disabled: empty && !s.project },
          { label: tr('toolbar.openProject'), icon: 'folder', hint: `${MOD}+Shift+O`, onClick: () => void openProject() },
          s.project
            ? { label: tr('toolbar.saveAs'), icon: 'save', hint: `${MOD}+Shift+S`, onClick: () => void saveProject({ as: true }), disabled: empty }
            : { label: tr('toolbar.saveAsProject'), icon: 'save', hint: `${MOD}+S`, onClick: () => void saveProject(), disabled: empty },
          ...(recent.length
            ? [{ section: tr('toolbar.recentProjects') }, ...recent.map((r) => ({ label: r.name, icon: 'folder' as const, onClick: () => void openProjectPath(r.path) }))]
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

      <nav className="seg modes" aria-label={tr('toolbar.modesLabel')}>
        {MODES.map((m) => {
          const disabled = !available[m.mode]
          const tip =
            m.mode === 'slider' && disabled
              ? n > 2
                ? tr('toolbar.sliderOnlyTwo', { mod: MOD })
                : tr('toolbar.needTwo')
              : m.mode === 'difference' && disabled
                ? tr('toolbar.needTwo')
                : tr(`modes.${m.mode}`)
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
              <span className="btn-text">{tr(`modes.${m.mode}`)}</span>
            </button>
          )
        })}
      </nav>

      <div className="context">
        {(resolved === 'grid' || resolved === 'difference') && n > 1 && (
          <label className="select" data-tip={tr('toolbar.gridColumns')}>
            <select value={s.gridCols} onChange={(e) => s.setGridCols(Number(e.target.value))} aria-label={tr('toolbar.gridColumns')}>
              <option value={0}>{tr('toolbar.autoColumns')}</option>
              {[1, 2, 3, 4, 5, 6].map((c) => (
                <option key={c} value={c}>
                  {tr('toolbar.columns', { n: c })}
                </option>
              ))}
            </select>
            <Icon name="chevron" size={13} />
          </label>
        )}
        {pairActive && (
          <button className="btn btn-label pill" onClick={s.exitTransient} data-tip={tr('toolbar.backTip')} data-kbd="Esc">
            <Icon name="back" />
            <span className="btn-text">{tr('toolbar.back', { mode: tr(`modes.${s.modeBeforePair === 'side' || s.modeBeforePair === 'difference' ? s.modeBeforePair : 'grid'}`) })}</span>
          </button>
        )}
        {(resolved === 'difference' || s.alignOpen) && refTrack && (
          <span className="ref-chip" data-tip={tr('toolbar.referenceTip')}>
            <Icon name="star" size={13} />
            {tr('common.reference')}
            <span className="badge" style={{ background: blindHidden ? 'var(--blind)' : refTrack.color }}>
              {blindHidden ? '?' : refTrack.label}
            </span>
            {!blindHidden && <span className="ref-name">{refTrack.name}</span>}
          </span>
        )}
        {s.selection.length === 1 && <span className="hint">{tr('toolbar.pairHint', { mod: MOD })}</span>}
      </div>

      <div className="tools">
        <Menu
          label={s.display.channel === 'rgb' ? tr('toolbar.display') : channelLabel(s.display.channel)}
          icon="layers"
          tip={tr('toolbar.displayTip')}
          kbd="C"
          className={s.display.channel !== 'rgb' ? 'on' : ''}
          items={[
            { section: tr('toolbar.channelSection') },
            ...CHANNELS.map((c) => ({
              label: channelLabel(c),
              checked: s.display.channel === c,
              onClick: () => s.setDisplay({ channel: c })
            })),
            { section: tr('toolbar.backgroundSection') },
            ...BACKGROUNDS.map((b) => ({
              label: tr(`backgrounds.${b}`),
              checked: s.display.background === b,
              onClick: () => s.setDisplay({ background: b })
            }))
          ]}
        />
        <IconButton
          icon="pipette"
          label={tr('toolbar.pick')}
          tip={tr('toolbar.pickTip')}
          kbd="P"
          active={s.inspectorOn}
          disabled={n === 0}
          onClick={() => s.setInspectorOn(!s.inspectorOn)}
          data-testid="inspector-toggle"
        />
        <IconButton
          icon="align"
          label={tr('toolbar.align')}
          tip={Object.keys(s.alignments).length && !s.alignOn ? tr('toolbar.alignOffTip') : tr('toolbar.alignTip')}
          kbd={Object.keys(s.alignments).length ? tr('toolbar.alignKbd') : undefined}
          active={s.alignOpen}
          className={Object.keys(s.alignments).length > 0 && !s.alignOn ? 'has-dot' : ''}
          disabled={n < 2}
          onClick={() => s.setAlignOpen(!s.alignOpen)}
          data-testid="align-toggle"
        />
        <IconButton
          icon="chart"
          label={tr('toolbar.metrics')}
          tip={tr('toolbar.metricsTip')}
          kbd="I"
          active={s.metricsOpen}
          onClick={() => s.setMetricsOpen(!s.metricsOpen)}
          data-testid="metrics-toggle"
        />
        {!s.blind.on ? (
          <IconButton icon="blind" label={tr('toolbar.blind')} tip={tr('toolbar.blindTip')} kbd="B" disabled={n < 2} onClick={s.startBlind} data-testid="blind-start" />
        ) : !s.blind.revealed ? (
          <IconButton icon="eye" label={tr('toolbar.reveal')} tip={tr('toolbar.revealTip')} kbd="B" active onClick={s.revealBlind} data-testid="blind-reveal" />
        ) : (
          <IconButton icon="close" label={tr('toolbar.endBlind')} tip={tr('toolbar.endBlindTip')} kbd="B" active onClick={s.stopBlind} />
        )}
        <IconButton
          icon="info"
          label={tr('toolbar.info')}
          tip={tr('toolbar.infoTip')}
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
          tip={tr('toolbar.figureTip')}
          disabled={n === 0 && !s.dataset}
          onClick={() => s.setFigureOpen(true)}
          data-testid="figure-open"
        />
        <IconButton icon="download" tip={tr('toolbar.exportTip')} kbd={`${MOD}+E`} disabled={n === 0} onClick={onExport} data-testid="export-open" />
      </div>

      <span className="divider" />

      <div className="zoom" role="group" aria-label={tr('toolbar.zoom')}>
        <IconButton icon="zoomOut" tip={tr('toolbar.zoomOut')} kbd="−" onClick={() => zoomBy(1 / 1.25)} />
        <button className="zoom-val" onClick={s.resetView} data-tip={tr('toolbar.fit')} data-kbd="0">
          {Math.round(s.view.zoom * 100)}%
        </button>
        <IconButton icon="zoomIn" tip={tr('toolbar.zoomIn')} kbd="+" onClick={() => zoomBy(1.25)} />
        <button className="btn btn-icon txt" onClick={oneToOne} data-tip={tr('toolbar.oneToOne')} data-kbd="1">
          1:1
        </button>
      </div>

      <div className="split">
        <button className="btn btn-label primary" onClick={onImport} data-tip={tr('toolbar.importTip')} data-kbd={`${MOD}+O`}>
          <Icon name="plus" />
          <span className="btn-text">{tr('toolbar.import')}</span>
        </button>
        <Menu
          label=""
          icon="chevron"
          tip={tr('toolbar.moreImport')}
          className="primary"
          items={[
            { label: tr('toolbar.chooseFiles'), icon: 'upload', hint: `${MOD}+O`, onClick: onImport },
            { label: tr('toolbar.paste'), icon: 'paste', hint: `${MOD}+V`, onClick: () => void importClipboard() },
            { label: tr('toolbar.fromUrl'), icon: 'link', onClick: onImportUrl },
            { section: tr('toolbar.datasetSection') },
            { label: tr('toolbar.importFolders'), icon: 'dataset', hint: `${MOD}+Shift+D`, onClick: onImportFolders, disabled: !window.vcs }
          ]}
        />
      </div>
    </header>
  )
}
