import { disposeMedia, loadSources } from './media'
import { closeDataset, openDataset } from './datasetRuntime'
import { buildDataset, type Dataset, type FolderScan } from './dataset'
import { useStore, type AppState } from '../store'
import type { OpenedProject, ProjectDataset, ProjectFile } from '../../../shared/media-types'
import type { Alignment, DiffSettings, ViewMode, ViewState } from './types'
import type { MetricsTable } from './metricsTable'
import { remapFigureMethods, type FigureSpec } from './figure'
import { t as tr } from '../../../shared/i18n'

/** An alignment with its tracks named by stable keys: `#3` = 4th saved file, `ds-m1` = dataset method m1. */
interface SavedAlignment {
  key?: string
  refKey?: string
  /** v1 projects: saved track indices. */
  index?: number
  refIndex?: number
  m: Alignment['m']
  manual: boolean
  score: number | null
  clip?: Alignment['clip']
}

interface Settings {
  mode: ViewMode
  gridCols: number
  diff: DiffSettings
  view: ViewState
  sliderPos: number
  loop: boolean
  rate: number
  time: number
  pairIndices?: [number, number] | null
  pairKeys?: [string, string] | null
  alignOn?: boolean
  alignments?: SavedAlignment[]
}

const isDatasetTrack = (id: string): boolean => id.startsWith('ds-')

// ---------------------------------------------------------------- build

/** Serialisable snapshot of the comparison. Tracks without a path on disk cannot be saved. */
export function buildProject(s: AppState): { project: ProjectFile; skipped: string[] } {
  const plain = s.tracks.filter((t) => !t.methodId)
  const saved = plain.filter((t) => t.path)
  const skipped = plain.filter((t) => !t.path).map((t) => t.name)
  const keyOf = (id: string | null): string | null => {
    if (!id) return null
    if (isDatasetTrack(id) && s.dataset) return id
    const i = saved.findIndex((t) => t.id === id)
    return i >= 0 ? `#${i}` : null
  }
  const saveAlignments = (map: Record<string, Alignment>): SavedAlignment[] =>
    Object.entries(map).flatMap(([id, a]) => {
      const key = keyOf(id)
      const refKey = keyOf(a.refId)
      return key && refKey ? [{ key, refKey, m: a.m, manual: a.manual, score: a.score, clip: a.clip }] : []
    })
  const pairKeys = s.pair ? ([keyOf(s.pair[0]), keyOf(s.pair[1])] as const) : null

  const settings: Settings = {
    mode: s.pair ? s.modeBeforePair : s.mode,
    gridCols: s.gridCols,
    diff: s.diff,
    view: s.view,
    sliderPos: s.sliderPos,
    loop: s.loop,
    rate: s.rate,
    time: s.time,
    pairKeys: pairKeys?.[0] && pairKeys[1] ? [pairKeys[0], pairKeys[1]] : null,
    alignOn: s.alignOn,
    alignments: saveAlignments(s.alignments)
  }

  let dataset: ProjectDataset | undefined
  if (s.dataset) {
    const ds = s.dataset
    const current = ds.samples[s.sampleIndex]?.key ?? null
    const perSample: ProjectDataset['alignments'] = {}
    const all = { ...s.datasetAlignments, ...(current ? { [current]: s.alignments } : {}) }
    for (const [key, map] of Object.entries(all)) {
      // Only method→method alignments are per sample; individual files are aligned in settings.
      const list = saveAlignments(map).filter((a) => isDatasetTrack(a.key!) && isDatasetTrack(a.refKey!))
      if (list.length) perSample[key] = Object.fromEntries(list.map((a) => [a.key!, { refMethodId: a.refKey!, m: a.m, manual: a.manual, score: a.score, clip: a.clip }]))
    }
    const ref = s.referenceId && isDatasetTrack(s.referenceId) ? s.referenceId.slice(3) : undefined
    dataset = {
      methods: ds.methods.map((m) => {
        const t = s.tracks.find((x) => x.methodId === m.id)
        return { id: m.id, name: m.name, folder: m.folder, label: t?.label ?? '', color: t?.color ?? '', visible: t?.visible ?? true }
      }),
      referenceMethodId: ds.referenceMethodId,
      activeReferenceMethodId: ref,
      sampleKey: current,
      alignments: perSample,
      metricsTable: s.datasetMetrics ?? undefined,
      groups: ds.source === 'groups' ? ds.samples.map((x) => ({ key: x.key, files: x.files })) : undefined
    }
  }

  return {
    project: {
      app: 'VisualCompareStudio',
      version: 2,
      savedAt: new Date().toISOString(),
      tracks: [
        ...saved.map((t) => ({ path: t.path!, name: t.name, label: t.label, color: t.color, offset: t.offset, visible: t.visible })),
        // Files that couldn't be found stay in the project until they're relinked or dismissed.
        ...(s.relink?.project.tracks.filter((t) => s.relink!.missing.includes(t.path)) ?? [])
      ],
      referenceIndex: saved.findIndex((t) => t.id === s.referenceId),
      audioIndex: saved.findIndex((t) => t.id === s.audioId),
      settings: settings as unknown as Record<string, unknown>,
      dataset,
      figure: (s.figure && (s.dataset ? s.figure : remapFigureMethods(s.figure, keyOf))) ?? undefined
    },
    skipped
  }
}

const hasContent = (s: AppState): boolean => s.tracks.some((t) => t.path) || s.dataset !== null

// ---------------------------------------------------------------- apply

let applying = 0
export const isApplying = (): boolean => applying > 0

/** Replaces the current comparison with a saved project or session. */
export async function applyProject(opened: { project: ProjectFile; missing: string[]; path: string | null }): Promise<void> {
  const { project, missing } = opened
  const st = useStore.getState()
  applying++
  try {
    st.setPlaying(false)
    closeDataset()
    for (const t of st.tracks) disposeMedia(t.id)
    st.stopBlind()
    useStore.setState({
      tracks: [],
      referenceId: null,
      audioId: null,
      pair: null,
      selection: [],
      maximizedId: null,
      metrics: null,
      alignments: {},
      project: opened.path ? { path: opened.path, name: projectName(opened.path) } : null,
      relink: missing.length ? { missing, project, path: opened.path } : null,
      saveStatus: 'idle'
    })
    const settings = project.settings as unknown as Partial<Settings>
    const gone = new Set(missing)

    // Dataset first (it creates the method tracks), then the individual files.
    const keyToId = new Map<string, string>()
    const pd = project.dataset
    if (pd) {
      let ds: Dataset
      if (pd.groups) {
        ds = {
          source: 'groups',
          methods: pd.methods.map((m) => ({ id: m.id, name: m.name, folder: '' })),
          referenceMethodId: pd.referenceMethodId,
          samples: pd.groups.map((g) => ({ key: g.key, files: Object.fromEntries(pd.methods.map((m) => [m.id, g.files[m.id] ?? null])) })),
          unmatched: {}
        }
      } else {
        const scans = await window.vcs!.scanFolders(pd.methods.map((m) => m.folder))
        const folders: FolderScan[] = pd.methods.map((m, i) => ({ folder: m.folder, name: m.name, files: scans[i]?.files ?? [] }))
        const refIndex = Math.max(0, pd.methods.findIndex((m) => m.id === pd.referenceMethodId))
        ds = buildDataset(folders, refIndex, pd.methods.map((m) => m.id))
      }
      for (const m of pd.methods) keyToId.set(`ds-${m.id}`, `ds-${m.id}`)
      const restore = (map: ProjectDataset['alignments'][string]): Record<string, Alignment> => {
        const out: Record<string, Alignment> = {}
        for (const [key, a] of Object.entries(map)) {
          out[key] = { refId: a.refMethodId, m: a.m as Alignment['m'], manual: a.manual, score: a.score, overlap: null, inliers: null, clip: a.clip as Alignment['clip'] }
        }
        return out
      }
      const datasetAlignments = Object.fromEntries(Object.entries(pd.alignments ?? {}).map(([k, v]) => [k, restore(v)]))
      const start = Math.max(0, ds.samples.findIndex((x) => x.key === pd.sampleKey))
      await openDataset(ds, start, {
        styles: Object.fromEntries(pd.methods.filter((m) => m.label && m.color).map((m) => [m.id, { label: m.label, color: m.color, visible: m.visible }])),
        referenceMethodId: pd.activeReferenceMethodId,
        datasetAlignments,
        metricsTable: (pd.metricsTable as MetricsTable | undefined) ?? null
      })
    }

    const toLoad = project.tracks.map((t, i) => ({ t, i })).filter(({ t }) => !gone.has(t.path))
    const existing = useStore.getState().tracks
    const { tracks, errors } = await loadSources(
      toLoad.map(({ t }) => ({ name: t.name, path: t.path })),
      existing
    )
    // loadSources drops files that failed; map the survivors back to their saved entries by path.
    const restored = tracks.map((t) => {
      const hit = toLoad.find(({ t: p }) => p.path === t.path)
      if (!hit) return t
      keyToId.set(`#${hit.i}`, t.id)
      return { ...t, label: hit.t.label, color: hit.t.color, offset: hit.t.offset, visible: hit.t.visible }
    })
    const idOf = (key?: string | null, index?: number): string | null =>
      key != null ? (keyToId.get(key) ?? null) : index != null && index >= 0 ? (keyToId.get(`#${index}`) ?? null) : null

    const now = useStore.getState()
    const all = [...now.tracks, ...restored]
    const alignments: Record<string, Alignment> = {}
    for (const a of settings.alignments ?? []) {
      const id = idOf(a.key, a.index)
      const refId = idOf(a.refKey, a.refIndex)
      if (id && refId) alignments[id] = { refId, m: a.m, manual: a.manual, score: a.score, overlap: null, inliers: null, clip: a.clip }
    }
    useStore.setState({
      tracks: all,
      referenceId: pd ? now.referenceId : (idOf(null, project.referenceIndex) ?? all[0]?.id ?? null),
      audioId: idOf(null, project.audioIndex) ?? now.audioId,
      mode: settings.mode ?? 'grid',
      modeBeforePair: settings.mode ?? 'grid',
      gridCols: settings.gridCols ?? 0,
      diff: settings.diff ?? now.diff,
      view: settings.view ?? now.view,
      sliderPos: settings.sliderPos ?? 0.5,
      loop: settings.loop ?? true,
      rate: settings.rate ?? 1,
      alignments,
      alignOn: settings.alignOn ?? true,
      figure: project.figure ? (pd ? (project.figure as FigureSpec) : remapFigureMethods(project.figure as FigureSpec, (k) => idOf(k))) : null
    })
    const pair = settings.pairKeys
      ? [idOf(settings.pairKeys[0]), idOf(settings.pairKeys[1])]
      : settings.pairIndices
        ? [idOf(null, settings.pairIndices[0]), idOf(null, settings.pairIndices[1])]
        : null
    if (pair?.[0] && pair[1]) useStore.getState().openPair(pair[0], pair[1])
    useStore.getState().seek(settings.time ?? 0)
    if (errors.length) useStore.getState().showToast(tr('project.someFailed', { list: errors.join('\n') }))
  } finally {
    applying--
  }
  useStore.setState({ saveStatus: opened.path ? 'saved' : 'idle' })
}

const projectName = (path: string): string => (path.split(/[\\/]/).pop() ?? path).replace(/\.vcsproj$/i, '')

// ---------------------------------------------------------------- commands

const needDesktop = (): boolean => {
  if (window.vcs) return false
  useStore.getState().showToast(tr('project.desktopOnly'))
  return true
}

/** Saves to the open project's file, or asks where (Save As) for a quick compare. */
export async function saveProject(opts: { as?: boolean; auto?: boolean } = {}): Promise<boolean> {
  const s = useStore.getState()
  if (needDesktop()) return false
  if (!hasContent(s) && !(opts.auto && s.project)) {
    s.showToast(tr('project.nothingToSave'))
    return false
  }
  const { project, skipped } = buildProject(s)
  const base = s.project?.name ?? (s.dataset ? s.dataset.methods.map((m) => m.name).slice(0, 3).join('-') : (s.tracks[0]?.name.replace(/\.[^.]+$/, '') ?? tr('files.project')))
  const target = opts.as ? null : (s.project?.path ?? null)
  useStore.setState({ saveStatus: 'saving' })
  let path: string | null
  try {
    path = await window.vcs!.saveProject(project, target, `${base}${s.project ? '' : tr('files.projectSuffix')}.vcsproj`)
  } catch (e) {
    useStore.setState({ saveStatus: 'error' })
    if (!opts.auto || s.saveStatus !== 'error') s.showToast(tr('project.saveFailed', { error: e instanceof Error ? e.message : String(e) }))
    return false
  }
  if (!path) {
    useStore.setState({ saveStatus: s.project ? 'dirty' : 'idle' })
    return false
  }
  useStore.setState({ project: { path, name: projectName(path) }, saveStatus: 'saved' })
  if (!target) {
    // A quick compare that became a project no longer needs restoring from the start page.
    if (!s.project) void window.vcs!.clearSession()
    s.showToast(tr('project.saved', { path }) + (skipped.length ? tr('project.notSaved', { list: skipped.join(', ') }) : ''))
    void refreshRecent()
  }
  return true
}

export async function openProject(): Promise<void> {
  if (needDesktop()) return
  let opened: OpenedProject | null
  try {
    opened = await window.vcs!.openProject()
  } catch (e) {
    useStore.getState().showToast(tr('project.openFailed', { error: e instanceof Error ? e.message : String(e) }))
    return
  }
  if (opened) await openOpened(opened)
}

export async function openProjectPath(path: string): Promise<void> {
  if (needDesktop()) return
  try {
    await openOpened(await window.vcs!.readProject(path))
  } catch (e) {
    useStore.getState().showToast(tr('project.openFailed', { error: e instanceof Error ? e.message : String(e) }))
    void refreshRecent()
  }
}

async function openOpened(opened: OpenedProject): Promise<void> {
  await flushAutosave()
  await applyProject(opened)
  void refreshRecent()
  const s = useStore.getState()
  s.showToast(opened.missing.length ? tr('project.openedMissing', { n: opened.missing.length }) : tr('project.opened', { name: s.project?.name ?? '' }))
}

/** Starts an empty quick compare (closing the project, if any; it's already autosaved). */
export async function newQuickCompare(): Promise<void> {
  await flushAutosave()
  await applyProject({ project: emptyProject(), missing: [], path: null })
  void refreshRecent()
}

export async function restoreSession(): Promise<void> {
  const last = useStore.getState().lastSession
  if (!last) return
  useStore.setState({ lastSession: null })
  await applyProject({ ...last, path: null })
}

/** Lets the user point at the folder the missing files moved to, then reopens with the new paths. */
export async function relinkMissing(): Promise<void> {
  const s = useStore.getState()
  const r = s.relink
  if (!r || !window.vcs) return
  const [folder] = await window.vcs.pickFolders()
  if (!folder) return
  const found = await window.vcs.relinkPaths(r.missing, folder)
  const n = Object.keys(found).length
  if (!n) {
    s.showToast(tr('project.relinkNone'))
    return
  }
  const swap = (p: string): string => found[p] ?? p
  const project: ProjectFile = {
    ...r.project,
    tracks: r.project.tracks.map((t) => ({ ...t, path: swap(t.path), rel: found[t.path] ? undefined : t.rel })),
    dataset: r.project.dataset && {
      ...r.project.dataset,
      methods: r.project.dataset.methods.map((m) => ({ ...m, folder: swap(m.folder) })),
      groups: r.project.dataset.groups?.map((g) => ({
        ...g,
        files: Object.fromEntries(Object.entries(g.files).map(([k, p]) => [k, p && swap(p)])),
        rel: g.rel && Object.fromEntries(Object.entries(g.rel).filter(([k]) => !(g.files[k] && found[g.files[k]!])))
      }))
    }
  }
  // Keep the current view state (the user may have changed things since opening).
  const live = buildProject(useStore.getState()).project
  await applyProject({ project: { ...project, settings: live.settings }, missing: r.missing.filter((p) => !found[p]), path: r.path })
  useStore.getState().showToast(r.missing.length - n ? tr('project.relinkSome', { n, left: r.missing.length - n }) : tr('project.relinkAll', { n }))
  if (r.path) void saveProject()
}

const emptyProject = (): ProjectFile => ({
  app: 'VisualCompareStudio',
  version: 2,
  savedAt: new Date().toISOString(),
  tracks: [],
  referenceIndex: -1,
  audioIndex: -1,
  settings: {}
})

export async function refreshRecent(): Promise<void> {
  if (!window.vcs) return
  const recent = await window.vcs.recentProjects()
  useStore.setState({ recent })
}

// ---------------------------------------------------------------- autosave

const AUTOSAVE_MS = 1000
let timer: ReturnType<typeof setTimeout> | null = null
let pending: Promise<unknown> = Promise.resolve()

const persisted = (s: AppState): unknown[] => [
  s.tracks,
  s.referenceId,
  s.audioId,
  s.mode,
  s.gridCols,
  s.diff,
  s.view,
  s.sliderPos,
  s.loop,
  s.rate,
  s.alignments,
  s.alignOn,
  s.pair,
  s.dataset,
  s.sampleIndex,
  s.datasetAlignments,
  s.datasetMetrics,
  s.figure
]

async function autosaveNow(): Promise<void> {
  timer = null
  const s = useStore.getState()
  if (!window.vcs || isApplying() || s.sampleLoading) return
  if (s.project) {
    pending = saveProject({ auto: true })
  } else if (hasContent(s)) {
    pending = window.vcs.saveSession(buildProject(s).project).catch(() => undefined)
  }
  await pending
}

/** Writes any scheduled autosave right away (before switching projects or quitting). */
export async function flushAutosave(): Promise<void> {
  if (timer) {
    clearTimeout(timer)
    await autosaveNow()
  }
  await pending
}

/** Watches the store and autosaves the open project (or the quick-compare session). */
export function startAutosave(): () => void {
  let prev = persisted(useStore.getState())
  const unsub = useStore.subscribe((s) => {
    const next = persisted(s)
    if (next.every((v, i) => v === prev[i])) return
    prev = next
    if (isApplying() || s.sampleLoading) return
    if (s.project && s.saveStatus !== 'dirty') useStore.setState({ saveStatus: 'dirty' })
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => void autosaveNow(), AUTOSAVE_MS)
  })
  const onUnload = (): void => void flushAutosave()
  window.addEventListener('beforeunload', onUnload)
  return () => {
    unsub()
    window.removeEventListener('beforeunload', onUnload)
  }
}

/** Startup: recent projects, last session, and a project the OS asked us to open. */
export async function initProjects(): Promise<() => void> {
  const vcs = window.vcs
  if (!vcs) return () => undefined
  void refreshRecent()
  const stop = startAutosave()
  const off = vcs.onOpenRequest((path) => void openProjectPath(path))
  const pendingPath = await vcs.takePendingOpen()
  if (pendingPath) await openProjectPath(pendingPath)
  else {
    const last = await vcs.loadSession()
    if (last && (last.project.tracks.length || last.project.dataset) && !hasContent(useStore.getState())) useStore.setState({ lastSession: last })
  }
  return () => {
    stop()
    off()
  }
}
