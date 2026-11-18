import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../store'
import { GLRenderer } from '../gl/renderer'
import { PlaybackEngine, playbackElement } from '../core/playback'
import { mediaRegistry, proxyRegistry } from '../core/media'
import { exactFrames as exact } from '../core/exactframes'
import type { TexSource } from '../gl/renderer'
import { activeAlignment, activeClip, buildScene, cellAt, type SceneCell } from '../core/scene'
import { activeTracks, displayOrder, resolveMode, effectiveReference } from '../core/modes'
import type { MetricResult } from '../core/metrics'
import { panBy, zoomAt } from '../core/view'
import { DiffPanel } from './DiffPanel'
import { Icon } from './Icon'
import { AlignPanel } from './AlignPanel'
import { Inspector, type Hover } from './Inspector'
import { uvAt } from '../core/inspect'
import { channelLabel } from './Toolbar'
import { MetricsPanel } from './MetricsPanel'
import { EmptyState } from './EmptyState'
import type { TrackMeta } from '../core/types'
import { t as tr } from '../../../shared/i18n'

const SLIDER_GRAB_PX = 12
const HAS_RVFC = typeof HTMLVideoElement !== 'undefined' && 'requestVideoFrameCallback' in HTMLVideoElement.prototype

type Drag =
  | { kind: 'pan'; cell: SceneCell; lastX: number; lastY: number; moved: number; startX: number; startY: number }
  | { kind: 'slider'; cell: SceneCell }

export function Viewer({ onImport, onImportUrl }: { onImport: () => void; onImportUrl: () => void }): React.JSX.Element {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const sizeRef = useRef({ w: 0, h: 0 })
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [glError, setGlError] = useState<string | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const [hover, setHover] = useState<Hover | null>(null)
  const inspectorOn = useStore((s) => s.inspectorOn)

  const tracks = useStore((s) => s.tracks)
  const dataset = useStore((s) => s.dataset)
  const mode = useStore((s) => s.mode)
  const referenceId = useStore((s) => s.referenceId)
  const pair = useStore((s) => s.pair)
  const maximizedId = useStore((s) => s.maximizedId)
  const gridCols = useStore((s) => s.gridCols)
  const view = useStore((s) => s.view)
  const selection = useStore((s) => s.selection)
  const sliderPos = useStore((s) => s.sliderPos)
  const blind = useStore((s) => s.blind)
  const alignOn = useStore((s) => s.alignOn)
  const alignments = useStore((s) => s.alignments)
  const display = useStore((s) => s.display)

  const sceneInputs = { tracks, mode, referenceId, pair, maximizedId, gridCols, view, blind, alignOn, alignments }
  const cells = useMemo(
    () => buildScene(sceneInputs, size.w, size.h),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tracks, mode, referenceId, pair, maximizedId, gridCols, view, blind, alignOn, alignments, size.w, size.h]
  )
  const byId = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks])
  const resolved = resolveMode(sceneInputs)
  const ref = effectiveReference(sceneInputs)

  // Resize tracking
  useEffect(() => {
    const el = wrapRef.current!
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      sizeRef.current = { w: width, h: height }
      setSize({ w: width, h: height })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Render + playback loop
  useEffect(() => {
    // Playback must keep working even if WebGL is unavailable, so the renderer is optional.
    let renderer: GLRenderer | null = null
    try {
      renderer = new GLRenderer(canvasRef.current!)
    } catch (e) {
      setGlError(String(e instanceof Error ? e.message : e))
    }
    const engine = new PlaybackEngine()
    let needsRender = true
    const unsubExact = exact.subscribe(() => (needsRender = true))
    let raf = 0
    const unsub = useStore.subscribe(() => (needsRender = true))

    const watched = new Map<HTMLVideoElement, string>()
    const watchVideos = (): void => {
      for (const [id, el] of [...mediaRegistry, ...proxyRegistry]) {
        if (!(el instanceof HTMLVideoElement) || watched.has(el)) continue
        watched.set(el, id)
        const onFrame = (): void => {
          renderer?.markDirty(id)
          needsRender = true
          if (watched.has(el)) el.requestVideoFrameCallback(onFrame)
        }
        el.requestVideoFrameCallback?.(onFrame)
        el.addEventListener('seeked', () => {
          renderer?.markDirty(id)
          needsRender = true
        })
      }
      for (const [el, id] of [...watched]) if (mediaRegistry.get(id) !== el && proxyRegistry.get(id) !== el) watched.delete(el)
    }

    const sources = new Map<string, TexSource>()
    const loop = (now: number): void => {
      raf = requestAnimationFrame(loop)
      watchVideos()
      engine.tick(now)
      let s = useStore.getState()
      exact.update(s)
      const exactState = exact.allExact(s)
      if (exactState !== s.exactState) {
        useStore.setState({ exactState })
        s = useStore.getState()
      }
      if (s.playing && !HAS_RVFC) {
        // Without requestVideoFrameCallback we can't tell when a new frame arrives: re-upload each tick.
        for (const t of activeTracks(s.tracks)) if (t.kind === 'video') renderer?.markDirty(t.id)
        needsRender = true
      }
      if (!needsRender || !renderer) return
      needsRender = false
      const { w, h } = sizeRef.current
      const dpr = window.devicePixelRatio || 1
      renderer.resize(w, h, dpr)
      renderer.prune(new Set(s.tracks.map((t) => t.id)))
      const scene = buildScene(s, w, h)
      sources.clear()
      for (const t of s.tracks) {
        const el = mediaRegistry.get(t.id)
        if (!el) continue
        if (t.kind !== 'video') sources.set(t.id, el)
        else if (s.playing) sources.set(t.id, playbackElement(s, t.id) ?? el)
        else sources.set(t.id, exact.frameFor(t.id) ?? el)
      }
      renderer.render({ cells: scene, sliderPos: s.sliderPos, diff: s.diff, display: s.display }, sources, dpr)
    }
    raf = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(raf)
      unsub()
      unsubExact()
      watched.clear()
      exact.clear()
      renderer?.dispose()
    }
  }, [])

  // Re-render on resize even when the store is unchanged.
  useEffect(() => {
    useStore.setState({})
  }, [size.w, size.h])

  // Wheel zoom (non-passive so we can preventDefault)
  useEffect(() => {
    const el = wrapRef.current!
    const onWheel = (e: WheelEvent): void => {
      const s = useStore.getState()
      const rect = el.getBoundingClientRect()
      const x = e.clientX - rect.left
      const y = e.clientY - rect.top
      const scene = buildScene(s, rect.width, rect.height)
      const cell = cellAt(scene, x, y)
      if (!cell) return
      e.preventDefault()
      const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
      s.setView(zoomAt(s.view, cell.rect, cell.geom.w, cell.geom.h, x, y, Math.exp(-delta * 0.0015)))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const local = (e: React.PointerEvent | React.MouseEvent): { x: number; y: number } => {
    const r = wrapRef.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  const onPointerDown = (e: React.PointerEvent): void => {
    if (e.button !== 0) return
    const { x, y } = local(e)
    const cell = cellAt(cells, x, y)
    if (!cell) return
    wrapRef.current!.setPointerCapture(e.pointerId)
    if (cell.kind === 'slider') {
      const splitX = cell.rect.x + cell.rect.w * sliderPos
      if (Math.abs(x - splitX) <= SLIDER_GRAB_PX) {
        dragRef.current = { kind: 'slider', cell }
        return
      }
    }
    dragRef.current = { kind: 'pan', cell, lastX: x, lastY: y, moved: 0, startX: x, startY: y }
  }

  const onPointerMove = (e: React.PointerEvent): void => {
    const d = dragRef.current
    const { x, y } = local(e)
    if (!d) {
      // Cursor feedback near the slider divider
      const cell = cellAt(cells, x, y)
      const near = cell?.kind === 'slider' && Math.abs(x - (cell.rect.x + cell.rect.w * sliderPos)) <= SLIDER_GRAB_PX
      wrapRef.current!.style.cursor = near ? 'ew-resize' : !cells.length ? 'default' : inspectorOn ? 'crosshair' : 'grab'
      if (inspectorOn) setHover(cell ? uvAt(cell.media, x, y) : null)
      return
    }
    const s = useStore.getState()
    if (d.kind === 'slider') {
      s.setSliderPos((x - d.cell.rect.x) / d.cell.rect.w)
      return
    }
    s.setView(panBy(s.view, d.cell.rect, d.cell.geom.w, d.cell.geom.h, x - d.lastX, y - d.lastY))
    d.moved = Math.max(d.moved, Math.hypot(x - d.startX, y - d.startY))
    d.lastX = x
    d.lastY = y
    wrapRef.current!.style.cursor = 'grabbing'
  }

  const onPointerUp = (e: React.PointerEvent): void => {
    const d = dragRef.current
    dragRef.current = null
    wrapRef.current!.style.cursor = 'grab'
    if (!d || d.kind !== 'pan' || d.moved > 4) return
    if (e.ctrlKey || e.metaKey) {
      const s = useStore.getState()
      if (d.cell.kind === 'single') s.toggleSelect(d.cell.trackIds[0])
      else if (d.cell.kind === 'diff') s.openPair(d.cell.trackIds[0], d.cell.trackIds[1])
    }
  }

  const onDoubleClick = (e: React.MouseEvent): void => {
    const { x, y } = local(e)
    const cell = cellAt(cells, x, y)
    if (!cell || cell.kind === 'slider') return
    const s = useStore.getState()
    s.setMaximized(s.maximizedId ? null : cell.primaryId)
  }

  const hasTracks = activeTracks(tracks).length > 0
  const transformFor = useCallback(
    (id: string) => {
      const st = { alignOn, alignments, referenceId, tracks }
      const m = activeAlignment(st, id)
      return m ? { m, clip: activeClip(st, id) } : null
    },
    [alignOn, alignments, referenceId, tracks]
  )
  const metrics = useStore((s) => s.metrics)
  const ssimGridOn = useStore((s) => s.ssimGridOn && s.metricsOpen)
  const ssimGrid = ssimGridOn && metrics && metrics.referenceId === ref ? metrics.results : null
  const blindInfo: BlindInfo | null = blind.on
    ? { hidden: !blind.revealed, pos: new Map(displayOrder(sceneInputs).map((t, i) => [t.id, i + 1])) }
    : null

  return (
    <div className="viewer">
      <div
        ref={wrapRef}
        className="viewer-stage"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (dragRef.current = null)}
        onPointerLeave={() => setHover(null)}
        onDoubleClick={onDoubleClick}
        data-testid="viewer"
      >
        <canvas ref={canvasRef} className="viewer-canvas" />
        {cells.map((cell) => (
          <CellOverlay
            key={cell.key}
            cell={cell}
            byId={byId}
            selected={cell.kind === 'single' && selection.includes(cell.trackIds[0])}
            refId={cells.length > 1 || resolved === 'difference' ? ref : null}
            sliderPos={sliderPos}
            maximized={maximizedId !== null}
            blind={blindInfo}
            grid={ssimGrid}
          />
        ))}
        {inspectorOn && !dragRef.current && (
          <Inspector
            cells={cells}
            hover={hover}
            byId={byId}
            order={displayOrder(sceneInputs)}
            refId={ref}
            blindHidden={!!blindInfo?.hidden}
            blindPos={blindInfo?.pos ?? null}
            transformFor={transformFor}
          />
        )}
        {!hasTracks && !dataset && <EmptyState onImport={onImport} onImportUrl={onImportUrl} hasHidden={tracks.length > 0} />}
        {glError && <div className="viewer-error">{tr('viewer.webglFailed', { error: glError })}</div>}
      </div>
      {display.channel !== 'rgb' && hasTracks && (
        <div className="channel-badge">
          <Icon name="layers" size={14} />
          {tr('viewer.viewingChannel', { channel: channelLabel(display.channel) })}
          <button className="btn btn-label sm" onClick={() => useStore.getState().setDisplay({ channel: 'rgb' })} data-kbd="C">
            {tr('viewer.backToRgb')}
          </button>
        </div>
      )}
      <div className="float-right">
        <AlignPanel />
        {resolved === 'difference' && hasTracks && <DiffPanel />}
      </div>
      <MetricsPanel />
    </div>
  )
}

interface BlindInfo {
  /** Names hidden (not yet revealed). */
  hidden: boolean
  /** 1-based display position of each track. */
  pos: Map<string, number>
}

function Badge({ t, blind }: { t: TrackMeta; blind: BlindInfo | null }): React.JSX.Element {
  if (blind?.hidden)
    return (
      <span className="badge" style={{ background: 'var(--blind)' }}>
        #{blind.pos.get(t.id)}
      </span>
    )
  return (
    <span className="badge" style={{ background: t.color }}>
      {blind ? `#${blind.pos.get(t.id)} ${t.label}` : t.label}
    </span>
  )
}

function Chip({ t, suffix, blind }: { t: TrackMeta; suffix?: string; blind: BlindInfo | null }): React.JSX.Element {
  return (
    <span className="chip">
      <Badge t={t} blind={blind} />
      {!blind?.hidden && <span className="chip-name">{t.name}</span>}
      {suffix && !blind?.hidden && <span className="chip-meta">{suffix}</span>}
    </span>
  )
}

/** Coarse SSIM map drawn over the media rect: low-similarity regions are tinted and labelled. */
function SsimGrid({ cell, m }: { cell: SceneCell; m: MetricResult }): React.JSX.Element {
  const left = cell.media.x - cell.rect.x
  const top = cell.media.y - cell.rect.y
  return (
    <div
      className="ssim-grid"
      style={{
        left,
        top,
        width: cell.media.w,
        height: cell.media.h,
        gridTemplateColumns: `repeat(${m.gridCols}, 1fr)`,
        gridTemplateRows: `repeat(${m.gridRows}, 1fr)`
      }}
    >
      {m.ssimGrid.map((v, i) => {
        const bad = Math.min(1, Math.max(0, (0.99 - v) / 0.2))
        return (
          <span key={i} style={{ background: `rgba(255, 60, 40, ${bad * 0.45})` }}>
            {v.toFixed(3)}
          </span>
        )
      })}
    </div>
  )
}

function CellOverlay({
  cell,
  byId,
  selected,
  refId,
  sliderPos,
  maximized,
  blind,
  grid
}: {
  cell: SceneCell
  byId: Map<string, TrackMeta>
  selected: boolean
  refId: string | null
  sliderPos: number
  maximized: boolean
  blind: BlindInfo | null
  grid: Record<string, MetricResult> | null
}): React.JSX.Element | null {
  const { rect } = cell
  const style: React.CSSProperties = { left: rect.x, top: rect.y, width: rect.w, height: rect.h }
  const res = (t: TrackMeta): string => `${t.width}×${t.height}`

  if (cell.kind === 'slider') {
    const [a, b] = cell.trackIds.map((id) => byId.get(id)!)
    return (
      <div className="cell-overlay" style={style}>
        <div className="cell-top left">
          <Chip t={a} suffix={res(a)} blind={blind} />
        </div>
        <div className="cell-top right">
          <Chip t={b} suffix={res(b)} blind={blind} />
        </div>
        <div className="slider-line" style={{ left: `${sliderPos * 100}%` }}>
          <div className="slider-knob" />
        </div>
      </div>
    )
  }

  if (cell.kind === 'diff') {
    const [r, t] = cell.trackIds.map((id) => byId.get(id)!)
    const m = grid?.[t.id]
    return (
      <div className="cell-overlay" style={style}>
        {m && <SsimGrid cell={cell} m={m} />}
        <div className="cell-top left">
          <span className="chip">
            <Badge t={t} blind={blind} />
            <span className="chip-vs">vs</span>
            <Badge t={r} blind={blind} />
            {!blind?.hidden && <span className="chip-name">{t.name}</span>}
          </span>
        </div>
        {maximized && <div className="cell-hint">{tr('viewer.doubleClickBack')}</div>}
      </div>
    )
  }

  const t = byId.get(cell.trackIds[0])!
  const m = grid?.[t.id]
  return (
    <div className={`cell-overlay${selected ? ' selected' : ''}`} style={{ ...style, ['--c' as string]: blind?.hidden ? 'var(--blind)' : t.color }}>
      {m && <SsimGrid cell={cell} m={m} />}
      <div className="cell-top left">
        <Chip t={t} suffix={res(t)} blind={blind} />
        {refId === t.id && !blind?.hidden && <span className="ref-tag">{tr('common.reference')}</span>}
      </div>
      <div className="cell-letter" style={{ background: blind?.hidden ? 'var(--blind)' : t.color }}>
        {blind ? `#${blind.pos.get(t.id)}` : t.label}
      </div>
      {maximized && <div className="cell-hint">{tr('viewer.doubleClickBack')}</div>}
    </div>
  )
}
