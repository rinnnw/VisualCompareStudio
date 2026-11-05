import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../store'
import { GLRenderer } from '../gl/renderer'
import { PlaybackEngine, playbackElement } from '../core/playback'
import { mediaRegistry, proxyRegistry } from '../core/media'
import { ExactFrameManager } from '../core/exactframes'
import type { TexSource } from '../gl/renderer'
import { buildScene, cellAt, type SceneCell } from '../core/scene'
import { activeTracks, resolveMode, effectiveReference } from '../core/modes'
import { panBy, zoomAt } from '../core/view'
import { DiffPanel } from './DiffPanel'
import { EmptyState } from './EmptyState'
import type { TrackMeta } from '../core/types'

const SLIDER_GRAB_PX = 12
const HAS_RVFC = typeof HTMLVideoElement !== 'undefined' && 'requestVideoFrameCallback' in HTMLVideoElement.prototype

type Drag =
  | { kind: 'pan'; cell: SceneCell; lastX: number; lastY: number; moved: number; startX: number; startY: number }
  | { kind: 'slider'; cell: SceneCell }

export function Viewer({ onImport }: { onImport: () => void }): React.JSX.Element {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const sizeRef = useRef({ w: 0, h: 0 })
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [glError, setGlError] = useState<string | null>(null)
  const dragRef = useRef<Drag | null>(null)

  const tracks = useStore((s) => s.tracks)
  const mode = useStore((s) => s.mode)
  const referenceId = useStore((s) => s.referenceId)
  const pair = useStore((s) => s.pair)
  const maximizedId = useStore((s) => s.maximizedId)
  const gridCols = useStore((s) => s.gridCols)
  const view = useStore((s) => s.view)
  const selection = useStore((s) => s.selection)
  const sliderPos = useStore((s) => s.sliderPos)

  const sceneInputs = { tracks, mode, referenceId, pair, maximizedId, gridCols, view }
  const cells = useMemo(
    () => buildScene(sceneInputs, size.w, size.h),
    [tracks, mode, referenceId, pair, maximizedId, gridCols, view, size.w, size.h]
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
    const exact = new ExactFrameManager(() => (needsRender = true))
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
      renderer.render({ cells: scene, sliderPos: s.sliderPos, diff: s.diff }, sources, dpr)
    }
    raf = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(raf)
      unsub()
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
      const t = s.tracks.find((tr) => tr.id === cell.primaryId)!
      const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
      s.setView(zoomAt(s.view, cell.rect, t.width, t.height, x, y, Math.exp(-delta * 0.0015)))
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
      wrapRef.current!.style.cursor = near ? 'ew-resize' : cells.length ? 'grab' : 'default'
      return
    }
    const s = useStore.getState()
    if (d.kind === 'slider') {
      s.setSliderPos((x - d.cell.rect.x) / d.cell.rect.w)
      return
    }
    const t = byId.get(d.cell.primaryId)
    if (!t) return
    s.setView(panBy(s.view, d.cell.rect, t.width, t.height, x - d.lastX, y - d.lastY))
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

  return (
    <div className="viewer">
      <div
        ref={wrapRef}
        className="viewer-stage"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (dragRef.current = null)}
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
            refId={cells.length > 1 ? ref : null}
            sliderPos={sliderPos}
            maximized={maximizedId !== null}
          />
        ))}
        {!hasTracks && <EmptyState onImport={onImport} hasHidden={tracks.length > 0} />}
        {glError && <div className="viewer-error">无法初始化 WebGL2：{glError}</div>}
      </div>
      {resolved === 'difference' && hasTracks && <DiffPanel />}
    </div>
  )
}

function Chip({ t, suffix }: { t: TrackMeta; suffix?: string }): React.JSX.Element {
  return (
    <span className="chip">
      <span className="badge" style={{ background: t.color }}>
        {t.label}
      </span>
      <span className="chip-name">{t.name}</span>
      {suffix && <span className="chip-meta">{suffix}</span>}
    </span>
  )
}

function CellOverlay({
  cell,
  byId,
  selected,
  refId,
  sliderPos,
  maximized
}: {
  cell: SceneCell
  byId: Map<string, TrackMeta>
  selected: boolean
  refId: string | null
  sliderPos: number
  maximized: boolean
}): React.JSX.Element | null {
  const { rect } = cell
  const style: React.CSSProperties = { left: rect.x, top: rect.y, width: rect.w, height: rect.h }
  const res = (t: TrackMeta): string => `${t.width}×${t.height}`

  if (cell.kind === 'slider') {
    const [a, b] = cell.trackIds.map((id) => byId.get(id)!)
    return (
      <div className="cell-overlay" style={style}>
        <div className="cell-top left">
          <Chip t={a} suffix={res(a)} />
        </div>
        <div className="cell-top right">
          <Chip t={b} suffix={res(b)} />
        </div>
        <div className="slider-line" style={{ left: `${sliderPos * 100}%` }}>
          <div className="slider-knob" />
        </div>
      </div>
    )
  }

  if (cell.kind === 'diff') {
    const [r, t] = cell.trackIds.map((id) => byId.get(id)!)
    return (
      <div className="cell-overlay" style={style}>
        <div className="cell-top left">
          <span className="chip">
            <span className="badge" style={{ background: t.color }}>{t.label}</span>
            <span className="chip-vs">vs</span>
            <span className="badge" style={{ background: r.color }}>{r.label}</span>
            <span className="chip-name">{t.name}</span>
          </span>
        </div>
        {maximized && <div className="cell-hint">双击返回网格</div>}
      </div>
    )
  }

  const t = byId.get(cell.trackIds[0])!
  return (
    <div className={`cell-overlay${selected ? ' selected' : ''}`} style={{ ...style, ['--c' as string]: t.color }}>
      <div className="cell-top left">
        <Chip t={t} suffix={res(t)} />
        {refId === t.id && <span className="ref-tag">参考</span>}
      </div>
      <div className="cell-letter" style={{ background: t.color }}>
        {t.label}
      </div>
      {maximized && <div className="cell-hint">双击返回网格</div>}
    </div>
  )
}
