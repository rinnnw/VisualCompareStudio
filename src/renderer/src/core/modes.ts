import { bestGridShape, gridShape, layoutCells } from './layout'
import type { Cell, TrackMeta, ViewMode } from './types'

export const MAX_TRACKS = 16
/** Above this many simultaneous videos playback may stutter without proxies. */
export const SMOOTH_VIDEO_LIMIT = 9

export interface ModeInputs {
  tracks: TrackMeta[]
  mode: ViewMode
  referenceId: string | null
  /** Two tracks picked from N (Ctrl/⌘-click) to compare with the slider. */
  pair: [string, string] | null
  maximizedId: string | null
  gridCols: number // 0 = auto
  /** Blind test: shuffled display order of track ids (used while `on`). */
  blind?: { on: boolean; order: string[] }
}

export const activeTracks = (tracks: TrackMeta[]): TrackMeta[] => tracks.filter((t) => t.visible && !t.missing)

/** Active tracks in display order (shuffled during a blind test). */
export function displayOrder(s: Pick<ModeInputs, 'tracks' | 'blind'>): TrackMeta[] {
  const active = activeTracks(s.tracks)
  if (!s.blind?.on) return active
  const rank = new Map(s.blind.order.map((id, i) => [id, i]))
  return [...active].sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9))
}

/** Fisher–Yates shuffle that is guaranteed to change the order when there is more than one item. */
export function shuffled<T>(items: T[], random: () => number = Math.random): T[] {
  if (items.length < 2) return [...items]
  for (let attempt = 0; attempt < 8; attempt++) {
    const out = [...items]
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1))
      ;[out[i], out[j]] = [out[j], out[i]]
    }
    if (out.some((x, i) => x !== items[i])) return out
  }
  return [...items.slice(1), items[0]]
}

/** The two tracks the slider compares, or null when the slider is not available. */
export function sliderTracks(s: Pick<ModeInputs, 'tracks' | 'pair'>): [string, string] | null {
  const active = activeTracks(s.tracks)
  if (s.pair) {
    const ids = new Set(active.map((t) => t.id))
    if (ids.has(s.pair[0]) && ids.has(s.pair[1])) return s.pair
  }
  if (active.length === 2) return [active[0].id, active[1].id]
  return null
}

/** Reference track for difference mode: the chosen one if it is active, else the first active track. */
export function effectiveReference(s: Pick<ModeInputs, 'tracks' | 'referenceId'>): string | null {
  const active = activeTracks(s.tracks)
  if (active.length === 0) return null
  return active.find((t) => t.id === s.referenceId)?.id ?? active[0].id
}

export function availableModes(s: Pick<ModeInputs, 'tracks' | 'pair'>): Record<ViewMode, boolean> {
  const n = activeTracks(s.tracks).length
  return {
    grid: true,
    side: true,
    slider: sliderTracks(s) !== null,
    difference: n >= 2
  }
}

/** The mode actually rendered: falls back to grid when the requested mode is not available. */
export function resolveMode(s: ModeInputs): ViewMode {
  return availableModes(s)[s.mode] ? s.mode : 'grid'
}

/** Builds the list of cells (with on-screen rects) to render for the current state. */
export function buildCells(s: ModeInputs, width: number, height: number): Cell[] {
  const active = displayOrder(s)
  if (active.length === 0 || width <= 0 || height <= 0) return []
  const full = { x: 0, y: 0, w: width, h: height }
  const mode = resolveMode(s)
  const aspectOf = (t: TrackMeta): number => (t.height > 0 ? t.width / t.height : 16 / 9)

  if (mode === 'slider') {
    const pair = sliderTracks(s)!
    return [{ key: `slider:${pair[0]}:${pair[1]}`, kind: 'slider', rect: full, trackIds: [...pair] }]
  }

  let items: { key: string; kind: Cell['kind']; trackIds: string[] }[]
  if (mode === 'difference') {
    const ref = effectiveReference(s)!
    items = active
      .filter((t) => t.id !== ref)
      .map((t) => ({ key: `diff:${ref}:${t.id}`, kind: 'diff' as const, trackIds: [ref, t.id] }))
  } else {
    items = active.map((t) => ({ key: `single:${t.id}`, kind: 'single' as const, trackIds: [t.id] }))
  }

  if (s.maximizedId) {
    const hit = items.find((it) => it.trackIds[it.trackIds.length - 1] === s.maximizedId)
    if (hit) return [{ ...hit, rect: full }]
  }

  const n = items.length
  const shape =
    mode === 'side'
      ? { cols: n, rows: 1 }
      : s.gridCols > 0
        ? gridShape(n, s.gridCols)
        : bestGridShape(n, width, height, aspectOf(active[0]))
  const rects = layoutCells(n, width, height, shape)
  return items.map((it, i) => ({ ...it, rect: rects[i] }))
}

const LABELS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
export const TRACK_COLORS = [
  '#ff6b35', '#c6e83a', '#3ab0ff', '#ff4fa3', '#9b7bff', '#2fd4b5', '#ffc23a', '#ff5a5a',
  '#7ad35a', '#5a8bff', '#e07bff', '#3ae0e0', '#ff9a5a', '#b8b8b8', '#a0ff7a', '#ffd6a0'
]

/** First label/colour not used by existing tracks, so labels stay stable when tracks are removed. */
export function nextLabel(tracks: TrackMeta[]): { label: string; color: string } {
  const used = new Set(tracks.map((t) => t.label))
  for (let i = 0; i < LABELS.length; i++) {
    if (!used.has(LABELS[i])) return { label: LABELS[i], color: TRACK_COLORS[i % TRACK_COLORS.length] }
  }
  return { label: '?', color: '#888' }
}
