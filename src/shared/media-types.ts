// Types shared by the Electron main process, the preload bridge and the renderer.

export interface ProbeInfo {
  /** ffmpeg demuxer name, e.g. "mov,mp4,m4a,3gp,3g2,mj2" or "matroska,webm". */
  container: string
  /** Seconds, 0 when unknown (images). */
  duration: number
  hasVideo: boolean
  hasAudio: boolean
  videoCodec: string | null
  audioCodec: string | null
  pixFmt: string | null
  width: number
  height: number
  fps: number | null
  /** Bits per colour component, from the pixel format (8 unless stated). */
  bitDepth: number
  colorRange: 'tv' | 'pc' | null
  /** Matrix coefficients, e.g. "bt709", "bt470bg", "smpte170m"; null when the file carries no tag. */
  colorSpace: string | null
  /** Display rotation in degrees (phone footage). */
  rotation: number
  isImage: boolean
}

/**
 * How a source is made playable / frame-exact:
 * - direct: used as-is (ISO-BMFF container with a codec Chromium decodes)
 * - remux: video stream copied into MP4 untouched (pixels identical)
 * - transcode: re-encoded to near-lossless H.264 (pixels change slightly)
 */
export type PreparePlan = 'direct' | 'remux' | 'transcode'

export interface PreparedMedia {
  /** Original file on disk. */
  path: string
  /** File actually played / decoded (the original or a cached MP4). */
  playPath: string
  /** URL the renderer loads `playPath` from. */
  url: string
  size: number
  plan: PreparePlan
  probe: ProbeInfo
}

export interface PrepareOptions {
  /** Force re-encoding, e.g. when the renderer could not decode a direct / remuxed file. */
  forceTranscode?: boolean
}

export interface JobProgress {
  jobId: string
  /** 0–1, or -1 when unknown. */
  progress: number
  label: string
}

export interface ProjectFile {
  app: 'VisualCompareStudio'
  version: 1
  savedAt: string
  tracks: {
    path: string
    name: string
    label: string
    color: string
    offset: number
    visible: boolean
  }[]
  referenceIndex: number
  audioIndex: number
  settings: Record<string, unknown>
}

export interface ExportStartOptions {
  width: number
  height: number
  fps: number
  /** Suggested file name; the user picks the final path in a save dialog. */
  suggestedName: string
  /** Audio to mux from the original files, if any. */
  audio?: { path: string; offset: number } | null
}

export interface VcsApi {
  platform: string
  isElectron: true
  getPathForFile: (file: File) => string
  prepareMedia: (path: string, opts?: PrepareOptions) => Promise<PreparedMedia>
  createProxy: (path: string) => Promise<PreparedMedia>
  onJobProgress: (cb: (p: JobProgress) => void) => () => void
  saveProject: (project: ProjectFile, suggestedName: string) => Promise<string | null>
  openProject: () => Promise<{ path: string; project: ProjectFile } | null>
  saveFile: (data: ArrayBuffer, suggestedName: string, filters: { name: string; extensions: string[] }[]) => Promise<string | null>
  exportStart: (opts: ExportStartOptions) => Promise<{ exportId: string; path: string } | null>
  exportFrame: (exportId: string, rgba: ArrayBuffer) => Promise<void>
  exportFinish: (exportId: string) => Promise<{ path: string }>
  exportCancel: (exportId: string) => Promise<void>
  showItemInFolder: (path: string) => void
}
