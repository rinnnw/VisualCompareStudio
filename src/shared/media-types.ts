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
 * - convert: still image the browser can't display (TIFF, HEIC, EXR, PSD…) decoded to PNG losslessly
 */
export type PreparePlan = 'direct' | 'remux' | 'transcode' | 'convert'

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
  /** 1: tracks + settings. 2: adds relative paths, string track keys for alignments, datasets. */
  version: 1 | 2
  savedAt: string
  tracks: {
    path: string
    /** Path relative to the project file (written on save, used when the absolute path moved). */
    rel?: string
    name: string
    label: string
    color: string
    offset: number
    visible: boolean
  }[]
  referenceIndex: number
  audioIndex: number
  settings: Record<string, unknown>
  dataset?: ProjectDataset
  /** Comparison figure settings (renderer type FigureSpec). */
  figure?: unknown
}

export interface ProjectDataset {
  methods: { id: string; name: string; folder: string; rel?: string; label: string; color: string; visible: boolean }[]
  referenceMethodId: string
  /** Method whose track is the current reference (the user can star another method). */
  activeReferenceMethodId?: string
  sampleKey: string | null
  /** Per-sample alignments by method id. */
  alignments: Record<string, Record<string, { refMethodId: string; m: number[]; manual: boolean; score: number | null; clip?: unknown }>>
  /** Dataset metrics table (renderer type MetricsTable). */
  metricsTable?: unknown
  /**
   * Image groups (put together by hand): every sample with its files by method id. Present
   * instead of method folders, which are then empty.
   */
  groups?: { key: string; files: Record<string, string | null>; rel?: Record<string, string> }[]
}

export interface OpenedProject {
  path: string
  project: ProjectFile
  /** Files or folders that could not be found (neither absolute nor relative to the project). */
  missing: string[]
}

export interface RecentProject {
  path: string
  name: string
  openedAt: string
  summary: string
  /** Counts behind the summary (newer entries), so it can be shown in the current language. */
  methods?: number
  tracks?: number
  missing?: boolean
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
  /** Stores pasted / dropped data that has no file on disk, so it can be prepared and saved in projects. */
  saveTemp: (data: ArrayBuffer, name: string) => Promise<string>
  /** Folder picker for dataset mode (one folder per method). */
  pickFolders: () => Promise<string[]>
  /** Lists the media files directly inside each folder. */
  scanFolders: (
    folders: string[]
  ) => Promise<{ folder: string; name: string; files: { name: string; path: string; size: number }[]; subfolders: string[]; missing?: boolean }[]>
  /** Which of the given paths are directories (for drag and drop). */
  pathKinds: (paths: string[]) => Promise<{ path: string; directory: boolean }[]>
  /** First `maxBytes` of a file the user opened (for EXIF / ICC / PNG text metadata). */
  readHead: (path: string, maxBytes: number) => Promise<ArrayBuffer>
  /** Downloads an http(s) URL into the cache; resolves with the local path and a display name. */
  downloadUrl: (url: string) => Promise<{ path: string; name: string }>
  onJobProgress: (cb: (p: JobProgress) => void) => () => void
  /** Writes the project; with `path` null a save dialog asks where. Resolves with the path (null if cancelled). */
  saveProject: (project: ProjectFile, path: string | null, suggestedName: string) => Promise<string | null>
  openProject: () => Promise<OpenedProject | null>
  readProject: (path: string) => Promise<OpenedProject>
  relinkPaths: (missing: string[], folder: string) => Promise<Record<string, string>>
  recentProjects: () => Promise<RecentProject[]>
  forgetRecent: (path: string) => Promise<void>
  saveSession: (project: ProjectFile) => Promise<void>
  clearSession: () => Promise<void>
  loadSession: () => Promise<{ project: ProjectFile; missing: string[] } | null>
  /** A project the OS asked to open at launch (file association / argv), once. */
  takePendingOpen: () => Promise<string | null>
  onOpenRequest: (cb: (path: string) => void) => () => void
  saveFile: (data: ArrayBuffer, suggestedName: string, filters: { name: string; extensions: string[] }[]) => Promise<string | null>
  exportStart: (opts: ExportStartOptions) => Promise<{ exportId: string; path: string } | null>
  exportFrame: (exportId: string, rgba: ArrayBuffer) => Promise<void>
  exportFinish: (exportId: string) => Promise<{ path: string }>
  exportCancel: (exportId: string) => Promise<void>
  showItemInFolder: (path: string) => void
  /** LPIPS ONNX model and the onnxruntime wasm binary (shipped with the app). */
  iqaAssets: () => Promise<{ model: ArrayBuffer; wasm: ArrayBuffer }>
  /** LPIPS between two same-sized RGBA images, on the native runtime in a utility process. */
  lpips: (a: ArrayBuffer, b: ArrayBuffer, w: number, h: number) => Promise<number>
  /** Language for dialogs, errors and job labels from the main process. */
  setLanguage: (lang: 'zh' | 'en') => void
  /** Prints an SVG figure to a one-page PDF of the same size (px at 96 dpi). */
  figurePdf: (svg: string, width: number, height: number) => Promise<ArrayBuffer>
}
