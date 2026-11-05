export type MediaKind = 'video' | 'image'

export interface TrackMeta {
  id: string
  /** Short letter label (A, B, C…) assigned on import, stable for the track's lifetime. */
  label: string
  color: string
  name: string
  kind: MediaKind
  width: number
  height: number
  /** Seconds; 0 for images. */
  duration: number
  /** Frames per second. Estimated during playback in P1 (exact parsing comes in P2). */
  fps: number
  fpsEstimated: boolean
  /** Included in the comparison. */
  visible: boolean
  thumbnail: string
  sizeBytes: number
}

export type ViewMode = 'grid' | 'side' | 'slider' | 'difference'

export type DiffMetric = 'perceptual' | 'absolute'

export interface DiffSettings {
  metric: DiffMetric
  /** Multiplier applied to the normalised difference before colour mapping. */
  amp: number
  /** Normalised differences below this (0–1) are not highlighted. */
  threshold: number
  /** Heatmap opacity over the dimmed target image (0–1). */
  opacity: number
}

/** Shared camera: `zoom` is relative to "fit"; (cx, cy) is the content point (0–1) at each cell's centre. */
export interface ViewState {
  zoom: number
  cx: number
  cy: number
}

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export type CellKind = 'single' | 'slider' | 'diff'

export interface Cell {
  key: string
  kind: CellKind
  rect: Rect
  /** single: [track]; slider: [left, right]; diff: [reference, target] */
  trackIds: string[]
}
