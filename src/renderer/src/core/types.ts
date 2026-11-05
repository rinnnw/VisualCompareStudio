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
  /** Frames per second. */
  fps: number
  /** container: read from the file's sample table; measured: timed during a short play; default: guessed. */
  fpsSource: 'container' | 'measured' | 'default'
  /** Included in the comparison. */
  visible: boolean
  thumbnail: string
  sizeBytes: number
  /** Absolute path on disk (Electron only); needed to save projects and export audio. */
  path: string | null
  /** Where the clip starts on the shared timeline, in seconds. */
  offset: number
  /** Frame-exact decoding (WebCodecs) is available for this track. */
  exact: boolean
  source: SourceInfo
  /** Dataset mode: the method (folder) this track shows, and the current sample's file name. */
  methodId?: string
  fileName?: string | null
  /** Dataset mode: the method has no file for the current sample. */
  missing?: boolean
}

export interface SourceInfo {
  container: string | null
  codec: string | null
  /** How the file was made playable: browser = loaded directly by the browser without ffmpeg. */
  plan: 'browser' | 'direct' | 'remux' | 'transcode' | 'convert'
  colorSpace: string | null
  bitDepth: number
  hasAudio: boolean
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

export interface DisplaySettings {
  /** Show all channels, a single one (as grey), alpha, or luma. */
  channel: 'rgb' | 'r' | 'g' | 'b' | 'a' | 'luma'
  /** What shows through transparent pixels. */
  background: 'checker' | 'black' | 'white'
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

/** Result of aligning a track onto the reference (automatic or manual). */
export interface Alignment {
  /** Reference the transform was computed against; ignored once another reference is chosen. */
  refId: string
  /** Normalised reference → target affine (see core/alignmath.ts). */
  m: [number, number, number, number, number, number]
  /** NCC after alignment (automatic only). */
  score: number | null
  /** Share of the reference covered by the target. */
  overlap: number | null
  inliers: number | null
  manual: boolean
  /** Target content rectangle (normalised) excluding black bars; outside it counts as no data. */
  clip?: [number, number, number, number]
}
