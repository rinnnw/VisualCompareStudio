import { GLRenderer, type TexSource } from '../gl/renderer'
import { buildScene, type SceneCell } from './scene'
import { displayOrder } from './modes'
import { exactRegistry, mediaRegistry } from './media'
import { currentSource } from './pixels'
import { nativeCanvasSize } from './layout'
import { DEFAULT_VIEW } from './view'
import { sourceSize } from '../gl/renderer'
import type { SequentialDecoder } from './exact'
import { isBlindHidden, masterFps, timelineDuration, useStore, type AppState } from '../store'
import type { TrackMeta } from './types'
import { t as tr } from '../../../shared/i18n'

export interface ExportSize {
  w: number
  h: number
}

const even = (n: number): number => Math.max(2, Math.round(n / 2) * 2)

/**
 * Layout at the sources' native resolution: same arrangement (rows × columns) as on screen, each
 * cell as large as the biggest source shown, whole images (no zoom / pan).
 */
export function nativeLayout(s: AppState, stage: { w: number; h: number }): { size: ExportSize; state: AppState } | null {
  const cells = buildScene(s, stage.w, stage.h)
  if (!cells.length) return null
  const cols = new Set(cells.map((c) => Math.round(c.rect.x))).size
  const rows = new Set(cells.map((c) => Math.round(c.rect.y))).size
  let cw = 0
  let ch = 0
  for (const cell of cells) {
    cw = Math.max(cw, cell.geom.w)
    ch = Math.max(ch, cell.geom.h)
  }
  const { w, h } = nativeCanvasSize(cols, rows, cw, ch)
  return { size: { w, h }, state: { ...s, view: DEFAULT_VIEW, gridCols: cols, maximizedId: s.maximizedId } }
}

export function exportSizes(stage: { w: number; h: number }): { id: string; label: string; size: ExportSize }[] {
  const dpr = window.devicePixelRatio || 1
  const native = nativeLayout(useStore.getState(), stage)
  return [
    ...(native ? [{ id: 'native', label: tr('exporter.nativeSize', { w: native.size.w, h: native.size.h }), size: native.size }] : []),
    { id: 'window', label: tr('exporter.windowSize', { w: even(stage.w * dpr), h: even(stage.h * dpr) }), size: { w: even(stage.w * dpr), h: even(stage.h * dpr) } },
    { id: '720', label: '1280×720', size: { w: 1280, h: 720 } },
    { id: '1080', label: '1920×1080', size: { w: 1920, h: 1080 } },
    { id: '2160', label: '3840×2160', size: { w: 3840, h: 2160 } }
  ]
}

/** Draws the cell labels (and the slider divider) the viewer shows as DOM overlays. */
export function drawLabels(ctx: CanvasRenderingContext2D, cells: SceneCell[], s: AppState, scale: number): void {
  const byId = new Map(s.tracks.map((t) => [t.id, t]))
  const hidden = isBlindHidden(s)
  const pos = new Map(displayOrder(s).map((t, i) => [t.id, i + 1]))
  const tag = (t: TrackMeta): string => (hidden ? `#${pos.get(t.id)}` : s.blind.on ? `#${pos.get(t.id)} ${t.label}` : t.label)
  const color = (t: TrackMeta): string => (hidden ? '#9a9aa4' : t.color)
  const font = (px: number, weight = 600): string => `${weight} ${px * scale}px Inter, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`

  const chip = (x: number, y: number, parts: { text: string; bg?: string }[], alignRight = false): void => {
    ctx.font = font(12)
    const pad = 5 * scale
    const widths = parts.map((p) => ctx.measureText(p.text).width + (p.bg ? pad * 2 : 0))
    const total = widths.reduce((a, b) => a + b, 0) + pad * (parts.length + 1)
    const h = 22 * scale
    let cx = alignRight ? x - total : x
    ctx.fillStyle = 'rgba(0,0,0,0.6)'
    ctx.beginPath()
    ctx.roundRect(cx, y, total, h, 6 * scale)
    ctx.fill()
    cx += pad
    parts.forEach((p, i) => {
      if (p.bg) {
        ctx.fillStyle = p.bg
        ctx.beginPath()
        ctx.roundRect(cx, y + 3 * scale, widths[i], h - 6 * scale, 3 * scale)
        ctx.fill()
        ctx.fillStyle = '#111'
        ctx.fillText(p.text, cx + pad, y + 15.5 * scale)
      } else {
        ctx.fillStyle = '#e8e8ea'
        ctx.fillText(p.text, cx, y + 15.5 * scale)
      }
      cx += widths[i] + pad
    })
  }

  for (const cell of cells) {
    const r = cell.rect
    ctx.save()
    ctx.beginPath()
    ctx.rect(r.x, r.y, r.w, r.h)
    ctx.clip()
    const m = 8 * scale
    if (cell.kind === 'slider') {
      const [a, b] = cell.trackIds.map((id) => byId.get(id)!)
      const x = r.x + r.w * s.sliderPos
      ctx.fillStyle = '#c6e83a'
      ctx.fillRect(x - scale, r.y, 2 * scale, r.h)
      chip(r.x + m, r.y + m, [{ text: tag(a), bg: color(a) }, ...(hidden ? [] : [{ text: a.name }])])
      chip(r.x + r.w - m, r.y + m, [{ text: tag(b), bg: color(b) }, ...(hidden ? [] : [{ text: b.name }])], true)
    } else if (cell.kind === 'diff') {
      const [ref, t] = cell.trackIds.map((id) => byId.get(id)!)
      chip(r.x + m, r.y + m, [{ text: tag(t), bg: color(t) }, { text: 'vs' }, { text: tag(ref), bg: color(ref) }, ...(hidden ? [] : [{ text: t.name }])])
    } else {
      const t = byId.get(cell.trackIds[0])!
      chip(r.x + m, r.y + m, [{ text: tag(t), bg: color(t) }, ...(hidden ? [] : [{ text: t.name }])])
    }
    ctx.restore()
  }
}

function download(blob: Blob, name: string): void {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

const stamp = (): string => new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19)

/**
 * Saves a PNG with labels: either what the viewer shows (screen resolution, current zoom), or the
 * whole comparison at the sources' native resolution. Returns the saved path or file name.
 */
export async function exportScreenshot(withLabels: boolean, native = false, stageSize?: { w: number; h: number }): Promise<string | null> {
  const stage = document.querySelector<HTMLCanvasElement>('.viewer-canvas')
  if (!stage) return null
  const s = useStore.getState()
  let canvas: HTMLCanvasElement
  if (native) {
    const layout = nativeLayout(s, stageSize ?? { w: stage.clientWidth, h: stage.clientHeight })
    if (!layout) return null
    canvas = renderStill(layout.state, layout.size, withLabels)
  } else {
    canvas = document.createElement('canvas')
    canvas.width = stage.width
    canvas.height = stage.height
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(stage, 0, 0)
    if (withLabels) {
      const dpr = stage.width / stage.clientWidth
      const cells = buildScene(s, stage.clientWidth, stage.clientHeight).map((c) => scaleCell(c, dpr))
      drawLabels(ctx, cells, s, dpr)
    }
  }
  const blob = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), 'image/png'))
  const name = tr('files.screenshotName', { stamp: stamp() })
  if (window.vcs) return window.vcs.saveFile(await blob.arrayBuffer(), name, [{ name: tr('files.pngImage'), extensions: ['png'] }])
  download(blob, name)
  return name
}

/** Renders the current frame of every track offscreen at `size` (exact frames when paused). */
function renderStill(s: AppState, size: ExportSize, withLabels: boolean): HTMLCanvasElement {
  const glCanvas = document.createElement('canvas')
  glCanvas.width = size.w
  glCanvas.height = size.h
  const renderer = new GLRenderer(glCanvas)
  try {
    const cells = buildScene(s, size.w, size.h)
    const sources = new Map<string, TexSource>()
    for (const t of s.tracks) {
      const src = currentSource(t.id)
      if (src && sourceSize(src).w) sources.set(t.id, src)
    }
    renderer.render({ cells, sliderPos: s.sliderPos, diff: s.diff, display: s.display }, sources, 1)
    const out = document.createElement('canvas')
    out.width = size.w
    out.height = size.h
    const ctx = out.getContext('2d')!
    ctx.drawImage(glCanvas, 0, 0)
    if (withLabels) drawLabels(ctx, cells, s, labelScale(cells))
    return out
  } finally {
    renderer.dispose()
  }
}

/** Label size relative to the cells: readable on a 4K export without dwarfing a small one. */
function labelScale(cells: SceneCell[]): number {
  const h = Math.min(...cells.map((c) => c.rect.h))
  return Math.max(1, Math.min(4, h / 700))
}

function scaleCell(c: SceneCell, k: number): SceneCell {
  const sc = (r: SceneCell['rect']): SceneCell['rect'] => ({ x: r.x * k, y: r.y * k, w: r.w * k, h: r.h * k })
  return { ...c, rect: sc(c.rect), media: sc(c.media) }
}

/** Waits until a <video> shows the frame at `t` (fallback for tracks without an exact decoder). */
export async function seekElement(v: HTMLVideoElement, t: number): Promise<void> {
  if (Math.abs(v.currentTime - t) < 1e-4 && !v.seeking) return
  await new Promise<void>((resolve) => {
    const done = (): void => {
      v.removeEventListener('seeked', done)
      resolve()
    }
    v.addEventListener('seeked', done)
    v.currentTime = t
    setTimeout(done, 3000)
  })
}

export interface VideoExportOptions {
  size: ExportSize
  /** Use the native-resolution layout (whole frames, no zoom) instead of the current view. */
  native?: { state: AppState }
  withLabels: boolean
  onProgress: (done: number, total: number) => void
  signal: AbortSignal
}

/** Renders the comparison frame by frame (exactly decoded) and encodes it with ffmpeg. */
export async function exportVideo(opts: VideoExportOptions): Promise<string | null> {
  const vcs = window.vcs
  if (!vcs) throw new Error(tr('files.videoDesktop'))
  useStore.getState().setPlaying(false)
  const s = opts.native ? { ...useStore.getState(), ...opts.native.state, time: useStore.getState().time } : useStore.getState()
  const fps = masterFps(s)
  const duration = timelineDuration(s)
  const total = Math.max(1, Math.round(duration * fps))
  const { w, h } = opts.size
  const audioTrack = s.tracks.find((t) => t.id === s.audioId && t.visible && t.path && t.source.hasAudio)
  const started = await vcs.exportStart({
    width: w,
    height: h,
    fps,
    suggestedName: tr('files.videoName', { stamp: stamp() }),
    audio: audioTrack && !s.muted ? { path: audioTrack.path!, offset: audioTrack.offset } : null
  })
  if (!started) return null

  const glCanvas = document.createElement('canvas')
  glCanvas.width = w
  glCanvas.height = h
  const renderer = new GLRenderer(glCanvas)
  const out = document.createElement('canvas')
  out.width = w
  out.height = h
  const ctx = out.getContext('2d', { willReadFrequently: true })!
  const cells = buildScene(s, w, h)
  const tracks = displayOrder(s)
  const readers = new Map<string, SequentialDecoder>()
  for (const t of tracks) {
    const dec = t.kind === 'video' ? exactRegistry.get(t.id) : undefined
    if (dec) readers.set(t.id, dec.sequential(0))
  }

  try {
    for (let i = 0; i < total; i++) {
      if (opts.signal.aborted) throw new DOMException('aborted', 'AbortError')
      const t = i / fps
      const sources = new Map<string, TexSource>()
      const frames: VideoFrame[] = []
      for (const tr of tracks) {
        const el = mediaRegistry.get(tr.id)
        if (!el) continue
        if (tr.kind !== 'video') {
          sources.set(tr.id, el)
          continue
        }
        const reader = readers.get(tr.id)
        const dec = exactRegistry.get(tr.id)
        const local = Math.max(0, t - tr.offset)
        if (reader && dec) {
          const f = await reader.frameAt(dec.indexAt(Math.min(local, dec.table.duration)))
          frames.push(f)
          sources.set(tr.id, f)
        } else if (el instanceof HTMLVideoElement) {
          await seekElement(el, Math.min(local, el.duration - 1e-3))
          sources.set(tr.id, el)
        }
      }
      for (const tr of tracks) renderer.markDirty(tr.id)
      renderer.render({ cells, sliderPos: s.sliderPos, diff: s.diff, display: s.display }, sources, 1)
      ctx.drawImage(glCanvas, 0, 0)
      if (opts.withLabels) drawLabels(ctx, cells, s, labelScale(cells))
      for (const f of frames) f.close()
      const data = ctx.getImageData(0, 0, w, h).data
      await vcs.exportFrame(started.exportId, data.buffer)
      opts.onProgress(i + 1, total)
    }
    await vcs.exportFinish(started.exportId)
    return started.path
  } catch (e) {
    await vcs.exportCancel(started.exportId)
    if (e instanceof DOMException && e.name === 'AbortError') return null
    throw e
  } finally {
    for (const r of readers.values()) r.close()
    renderer.dispose()
  }
}
