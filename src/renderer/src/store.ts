import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { activeTracks, availableModes, effectiveReference, MAX_TRACKS, shuffled } from './core/modes'
import type { Alignment, DiffSettings, DisplaySettings, TrackMeta, ViewMode, ViewState } from './core/types'
import type { Dataset, FolderScan } from './core/dataset'
import type { MetricsTable } from './core/metricsTable'
import type { FigureSpec } from './core/figure'
import type { VideoMetricsResult } from './core/videoMetrics'
import type { ProjectFile, RecentProject } from '../../shared/media-types'
import type { MetricResult } from './core/metrics'
import { DEFAULT_VIEW } from './core/view'
import { getLang, setLang as setI18nLang, t as tr, type Lang } from '../../shared/i18n'

const LANG_KEY = 'vcs.lang'

/** Saved choice, else the system language (already detected by the i18n module). */
function initialLang(): Lang {
  let saved: string | null = null
  try {
    saved = localStorage.getItem(LANG_KEY)
  } catch {
    // storage unavailable
  }
  const lang = saved === 'zh' || saved === 'en' ? saved : getLang()
  setI18nLang(lang)
  return lang
}

export const PLAYBACK_RATES = [0.1, 0.25, 0.5, 1, 1.5, 2, 4]

export interface AppState {
  tracks: TrackMeta[]
  referenceId: string | null
  audioId: string | null

  mode: ViewMode
  modeBeforePair: ViewMode
  gridCols: number
  pair: [string, string] | null
  selection: string[]
  maximizedId: string | null

  view: ViewState
  sliderPos: number
  diff: DiffSettings
  display: DisplaySettings

  playing: boolean
  time: number
  rate: number
  loop: boolean
  muted: boolean
  /** Incremented on every explicit seek so the playback engine can react to it. */
  seekToken: number

  toast: string | null
  /** Background ffmpeg jobs (Electron), keyed by job id. */
  jobs: Record<string, { progress: number; label: string }>
  /** Whether the paused view shows exactly decoded frames. */
  exactState: 'exact' | 'pending' | 'none'
  /** Play low-resolution proxies instead of the originals (when they exist). */
  useProxies: boolean
  /** Blind test: tracks shown in a shuffled order with names hidden until revealed. */
  blind: { on: boolean; revealed: boolean; order: string[] }
  metricsOpen: boolean
  /** Per-track alignment onto the reference, and whether alignment is applied. */
  alignments: Record<string, Alignment>
  /** Dataset mode (one folder per method, files matched into samples), or null. */
  dataset: Dataset | null
  sampleIndex: number
  sampleLoading: boolean
  /** Folders waiting for confirmation in the dataset import dialog. */
  datasetDialog: FolderScan[] | null
  /** The image groups dialog (core/groups.ts) is open. */
  groupsOpen: boolean
  /** The guide (components/GuideDialog.tsx) is open. */
  guideOpen: boolean
  panelTab: 'tracks' | 'samples'
  /** Dataset metrics (computed over all samples and / or imported from CSV). */
  datasetMetrics: MetricsTable | null
  metricsTableOpen: boolean
  /** UI language (follows the system until the user picks one). */
  lang: Lang
  setLanguage: (lang: Lang) => void
  videoMetricsOpen: boolean
  /** Per-frame metrics of the whole clip (video metrics panel). */
  videoMetrics: VideoMetricsResult | null
  /** Comparison figure settings (saved with the project). */
  figure: FigureSpec | null
  figureOpen: boolean
  /** The open project file; null for a quick compare (autosaved as the last session only). */
  project: { path: string; name: string } | null
  saveStatus: 'idle' | 'dirty' | 'saving' | 'saved' | 'error'
  /** Files or folders of the opened project/session that couldn't be found. */
  relink: { missing: string[]; project: ProjectFile; path: string | null } | null
  recent: RecentProject[]
  lastSession: { project: ProjectFile; missing: string[] } | null
  /** Per-sample alignments (alignment depends on the images, so it is kept per sample). */
  datasetAlignments: Record<string, Record<string, Alignment>>
  alignOn: boolean
  alignOpen: boolean
  alignRotation: boolean
  /** Transient per-track state of automatic alignment (absent = idle). */
  alignStatus: Record<string, { state: 'running' | 'failed'; reason?: string }>
  inspectorOn: boolean
  infoOpen: boolean
  /** Latest metrics per target track (vs the reference), or null while stale. */
  metrics: { results: Record<string, MetricResult>; referenceId: string; width: number; height: number; frame: number } | null
  ssimGridOn: boolean
  /** Which learned / no-reference metrics the panel computes (they are slower). */
  iqaOn: { lpips: boolean; niqe: boolean }
  /** LPIPS (vs the reference) and NIQE (every track) for the frame in `metrics`; undefined = computing. */
  iqa: { generation: number; lpips: Record<string, number | undefined>; niqe: Record<string, number | undefined>; error?: string } | null

  addTracks: (tracks: TrackMeta[]) => void
  removeTrack: (id: string) => void
  toggleVisible: (id: string) => void
  moveTrack: (id: string, toIndex: number) => void
  setReference: (id: string) => void
  setAudio: (id: string) => void

  setMode: (mode: ViewMode) => void
  setGridCols: (cols: number) => void
  toggleSelect: (id: string) => void
  openPair: (a: string, b: string) => void
  setMaximized: (id: string | null) => void
  exitTransient: () => void

  setView: (view: ViewState) => void
  resetView: () => void
  setSliderPos: (pos: number) => void
  setDiff: (patch: Partial<DiffSettings>) => void
  setDisplay: (patch: Partial<DisplaySettings>) => void

  togglePlay: () => void
  setPlaying: (playing: boolean) => void
  seek: (time: number) => void
  setTime: (time: number) => void
  setRate: (rate: number) => void
  toggleLoop: () => void
  toggleMute: () => void

  showToast: (msg: string | null) => void
  setJob: (id: string, progress: number, label: string) => void
  startBlind: () => void
  revealBlind: () => void
  stopBlind: () => void
  setMetricsOpen: (open: boolean) => void
  setAlignment: (id: string, a: Alignment | null) => void
  setDataset: (ds: Dataset | null) => void
  setDatasetDialog: (scans: FolderScan[] | null) => void
  setPanelTab: (tab: 'tracks' | 'samples') => void
  setFigureOpen: (open: boolean) => void
  setAlignOn: (on: boolean) => void
  setAlignOpen: (open: boolean) => void
  setAlignRotation: (on: boolean) => void
  setAlignStatus: (id: string, st: { state: 'running' | 'failed'; reason?: string } | null) => void
  setInspectorOn: (on: boolean) => void
  setInfoOpen: (open: boolean) => void
  setMetrics: (m: AppState['metrics']) => void
  setSsimGridOn: (on: boolean) => void
  setUseProxies: (on: boolean) => void
  setTrackOffset: (id: string, offset: number) => void
  patchTrack: (id: string, patch: Partial<TrackMeta>) => void
}

/** Length of the timeline: the end of the last active video clip (offset + duration). */
export function timelineDuration(s: Pick<AppState, 'tracks'>): number {
  return activeTracks(s.tracks).reduce((m, t) => (t.kind === 'video' ? Math.max(m, t.offset + t.duration) : m), 0)
}

/** Frame rate used for stepping / timecode: the reference video, else the first active video. */
export function masterFps(s: Pick<AppState, 'tracks' | 'referenceId'>): number {
  const videos = activeTracks(s.tracks).filter((t) => t.kind === 'video')
  if (videos.length === 0) return 30
  const ref = effectiveReference(s)
  return (videos.find((t) => t.id === ref) ?? videos[0]).fps
}

function pairState(s: AppState, a: string, b: string): Partial<AppState> {
  return {
    selection: [],
    pair: [a, b],
    modeBeforePair: s.mode === 'slider' ? s.modeBeforePair : s.mode,
    mode: 'slider',
    maximizedId: null
  }
}

export const useStore = create<AppState>()((set, get) => ({
  tracks: [],
  referenceId: null,
  audioId: null,

  mode: 'grid',
  modeBeforePair: 'grid',
  gridCols: 0,
  pair: null,
  selection: [],
  maximizedId: null,

  view: DEFAULT_VIEW,
  sliderPos: 0.5,
  diff: { metric: 'perceptual', amp: 5, threshold: 0.02, opacity: 1 },
  display: { channel: 'rgb', background: 'checker' },

  playing: false,
  time: 0,
  rate: 1,
  loop: true,
  muted: false,
  seekToken: 0,

  toast: null,
  jobs: {},
  exactState: 'none',
  useProxies: false,
  blind: { on: false, revealed: false, order: [] },
  metricsOpen: false,
  alignments: {},
  dataset: null,
  sampleIndex: 0,
  sampleLoading: false,
  datasetDialog: null,
  groupsOpen: false,
  guideOpen: false,
  panelTab: 'tracks',
  datasetMetrics: null,
  metricsTableOpen: false,
  figure: null,
  figureOpen: false,
  videoMetricsOpen: false,
  videoMetrics: null,
  lang: initialLang(),
  setLanguage: (lang) => {
    try {
      localStorage.setItem(LANG_KEY, lang)
    } catch {
      // private mode / blocked storage: the choice just isn't remembered
    }
    setI18nLang(lang)
    window.vcs?.setLanguage(lang)
    set({ lang })
  },
  project: null,
  saveStatus: 'idle',
  relink: null,
  recent: [],
  lastSession: null,
  datasetAlignments: {},
  alignOn: true,
  alignOpen: false,
  alignRotation: true,
  alignStatus: {},
  inspectorOn: false,
  infoOpen: false,
  metrics: null,
  ssimGridOn: false,
  iqaOn: { lpips: true, niqe: true },
  iqa: null,

  addTracks: (incoming) =>
    set((s) => {
      const room = MAX_TRACKS - s.tracks.length
      const added = incoming.slice(0, Math.max(0, room))
      const tracks = [...s.tracks, ...added]
      const firstVideo = tracks.find((t) => t.kind === 'video')
      return {
        tracks,
        referenceId: s.referenceId ?? tracks[0]?.id ?? null,
        audioId: s.audioId ?? firstVideo?.id ?? null,
        toast: incoming.length > added.length ? tr('viewer.tooMany', { max: MAX_TRACKS }) : s.toast
      }
    }),

  removeTrack: (id) =>
    set((s) => {
      const tracks = s.tracks.filter((t) => t.id !== id)
      const alignments = { ...s.alignments }
      delete alignments[id]
      return {
        tracks,
        alignments,
        referenceId: s.referenceId === id ? (tracks[0]?.id ?? null) : s.referenceId,
        audioId: s.audioId === id ? (tracks.find((t) => t.kind === 'video')?.id ?? null) : s.audioId,
        pair: s.pair?.includes(id) ? null : s.pair,
        selection: s.selection.filter((x) => x !== id),
        maximizedId: s.maximizedId === id ? null : s.maximizedId,
        mode: s.pair?.includes(id) ? s.modeBeforePair : s.mode
      }
    }),

  toggleVisible: (id) =>
    set((s) => ({
      tracks: s.tracks.map((t) => (t.id === id ? { ...t, visible: !t.visible } : t)),
      selection: s.selection.filter((x) => x !== id)
    })),

  moveTrack: (id, toIndex) =>
    set((s) => {
      const from = s.tracks.findIndex((t) => t.id === id)
      if (from < 0) return {}
      const tracks = [...s.tracks]
      const [t] = tracks.splice(from, 1)
      tracks.splice(Math.max(0, Math.min(toIndex, tracks.length)), 0, t)
      return { tracks }
    }),

  setReference: (id) => set({ referenceId: id }),
  setAudio: (id) => set((s) => ({ audioId: s.audioId === id ? null : id })),
  setMode: (mode) =>
    set((s) => {
      if (!availableModes(s)[mode]) return {}
      // Choosing a mode explicitly drops a Ctrl-click pair unless we are staying in the slider.
      return { mode, pair: mode === 'slider' ? s.pair : null, selection: [], maximizedId: null }
    }),

  setGridCols: (gridCols) => set({ gridCols }),

  toggleSelect: (id) =>
    set((s) => {
      const selection = s.selection.includes(id) ? s.selection.filter((x) => x !== id) : [...s.selection, id].slice(-2)
      if (selection.length === 2) return pairState(s, selection[0], selection[1])
      return { selection }
    }),

  openPair: (a, b) => set((s) => pairState(s, a, b)),

  setMaximized: (maximizedId) => set({ maximizedId }),

  exitTransient: () =>
    set((s) => {
      if (s.maximizedId) return { maximizedId: null }
      if (s.pair) return { pair: null, mode: s.modeBeforePair }
      if (s.selection.length) return { selection: [] }
      return {}
    }),

  setView: (view) => set({ view }),
  resetView: () => set({ view: DEFAULT_VIEW }),
  setSliderPos: (pos) => set({ sliderPos: Math.min(1, Math.max(0, pos)) }),
  setDiff: (patch) => set((s) => ({ diff: { ...s.diff, ...patch } })),
  setDisplay: (patch) => set((s) => ({ display: { ...s.display, ...patch } })),

  togglePlay: () => {
    const s = get()
    if (timelineDuration(s) <= 0) return
    set({ playing: !s.playing })
  },
  setPlaying: (playing) => set({ playing }),
  seek: (time) =>
    set((s) => ({ time: Math.min(Math.max(0, time), timelineDuration(s)), seekToken: s.seekToken + 1 })),
  setTime: (time) => set({ time }),
  setRate: (rate) => set({ rate }),
  toggleLoop: () => set((s) => ({ loop: !s.loop })),
  toggleMute: () => set((s) => ({ muted: !s.muted })),

  showToast: (toast) => set({ toast }),
  setJob: (id, progress, label) =>
    set((s) => {
      const jobs = { ...s.jobs }
      if (progress >= 1 || progress < 0 && !label) delete jobs[id]
      else jobs[id] = { progress, label }
      return { jobs }
    }),
  startBlind: () =>
    set((s) => ({
      blind: { on: true, revealed: false, order: shuffled(activeTracks(s.tracks).map((t) => t.id)) },
      selection: [],
      maximizedId: null
    })),
  revealBlind: () => set((s) => ({ blind: { ...s.blind, revealed: true } })),
  stopBlind: () => set({ blind: { on: false, revealed: false, order: [] } }),
  setMetricsOpen: (metricsOpen) => set({ metricsOpen }),
  setAlignment: (id, a) =>
    set((s) => {
      const alignments = { ...s.alignments }
      if (a) alignments[id] = a
      else delete alignments[id]
      return { alignments }
    }),
  setAlignOn: (alignOn) => set({ alignOn }),
  setDataset: (dataset) => set({ dataset, sampleIndex: 0, datasetAlignments: {} }),
  setDatasetDialog: (datasetDialog) => set({ datasetDialog }),
  setPanelTab: (panelTab) => set({ panelTab }),
  setFigureOpen: (figureOpen) => set({ figureOpen }),
  setAlignOpen: (alignOpen) => set({ alignOpen }),
  setAlignRotation: (alignRotation) => set({ alignRotation }),
  setAlignStatus: (id, st) =>
    set((s) => {
      const alignStatus = { ...s.alignStatus }
      if (st) alignStatus[id] = st
      else delete alignStatus[id]
      return { alignStatus }
    }),
  setInspectorOn: (inspectorOn) => set({ inspectorOn }),
  setInfoOpen: (infoOpen) => set({ infoOpen }),
  setMetrics: (metrics) => set({ metrics }),
  setSsimGridOn: (ssimGridOn) => set({ ssimGridOn }),
  setUseProxies: (useProxies) => set({ useProxies }),
  setTrackOffset: (id, offset) =>
    set((s) => ({ tracks: s.tracks.map((t) => (t.id === id ? { ...t, offset: Math.max(0, offset) } : t)) })),
  patchTrack: (id, patch) => set((s) => ({ tracks: s.tracks.map((t) => (t.id === id ? { ...t, ...patch } : t)) }))
}))

/** Whole store except the playback clock, so panels don't re-render on every frame. */
export function useStaticState(): Omit<AppState, 'time'> {
  return useStore(useShallow(({ time: _time, ...rest }) => rest))
}

/** True while names must stay hidden. */
export const isBlindHidden = (s: Pick<AppState, 'blind'>): boolean => s.blind.on && !s.blind.revealed
