import { disposeMedia, loadSources } from './media'
import { useStore, type AppState } from '../store'
import type { ProjectFile } from '../../../shared/media-types'
import type { Alignment, DiffSettings, ViewMode, ViewState } from './types'

interface Settings {
  mode: ViewMode
  gridCols: number
  diff: DiffSettings
  view: ViewState
  sliderPos: number
  loop: boolean
  rate: number
  time: number
  pairIndices: [number, number] | null
  alignOn?: boolean
  /** Alignment per saved track index (the reference is stored as an index too). */
  alignments?: { index: number; refIndex: number; m: Alignment['m']; manual: boolean; score: number | null; clip?: Alignment['clip'] }[]
}

/** Serialisable snapshot of the comparison. Tracks without a path on disk cannot be saved. */
export function buildProject(s: AppState): { project: ProjectFile; skipped: string[] } {
  const saved = s.tracks.filter((t) => t.path)
  const skipped = s.tracks.filter((t) => !t.path).map((t) => t.name)
  const index = (id: string | null): number => saved.findIndex((t) => t.id === id)
  const settings: Settings = {
    mode: s.pair ? s.modeBeforePair : s.mode,
    gridCols: s.gridCols,
    diff: s.diff,
    view: s.view,
    sliderPos: s.sliderPos,
    loop: s.loop,
    rate: s.rate,
    time: s.time,
    pairIndices: s.pair ? [index(s.pair[0]), index(s.pair[1])] : null,
    alignOn: s.alignOn,
    alignments: Object.entries(s.alignments)
      .map(([id, a]) => ({ index: index(id), refIndex: index(a.refId), m: a.m, manual: a.manual, score: a.score, clip: a.clip }))
      .filter((a) => a.index >= 0 && a.refIndex >= 0)
  }
  return {
    project: {
      app: 'VisualCompareStudio',
      version: 1,
      savedAt: new Date().toISOString(),
      tracks: saved.map((t) => ({ path: t.path!, name: t.name, label: t.label, color: t.color, offset: t.offset, visible: t.visible })),
      referenceIndex: index(s.referenceId),
      audioIndex: index(s.audioId),
      settings: settings as unknown as Record<string, unknown>
    },
    skipped
  }
}

export async function saveProject(): Promise<void> {
  const s = useStore.getState()
  if (!window.vcs) {
    s.showToast('网页版无法保存项目（读不到文件在磁盘上的位置），请使用桌面版')
    return
  }
  if (!s.tracks.length) {
    s.showToast('还没有素材，无需保存')
    return
  }
  const { project, skipped } = buildProject(s)
  const name = `${s.tracks[0].name.replace(/\.[^.]+$/, '')}-对比.vcsproj`
  const path = await window.vcs.saveProject(project, name)
  if (!path) return
  s.showToast(`项目已保存：${path}${skipped.length ? `\n未保存（不在磁盘上）：${skipped.join('、')}` : ''}`)
}

export async function openProject(): Promise<void> {
  const s = useStore.getState()
  if (!window.vcs) {
    s.showToast('打开项目需要桌面版')
    return
  }
  let opened: Awaited<ReturnType<NonNullable<Window['vcs']>['openProject']>>
  try {
    opened = await window.vcs.openProject()
  } catch (e) {
    s.showToast(`无法打开项目：${e instanceof Error ? e.message : e}`)
    return
  }
  if (!opened) return
  const { project } = opened
  s.setPlaying(false)
  for (const t of s.tracks) disposeMedia(t.id)
  useStore.setState({ tracks: [], referenceId: null, audioId: null, pair: null, selection: [], maximizedId: null, metrics: null, alignments: {} })
  s.stopBlind()
  s.showToast(`正在打开项目（${project.tracks.length} 路）…`)

  const { tracks, errors } = await loadSources(
    project.tracks.map((t) => ({ name: t.name, path: t.path })),
    []
  )
  // loadSources drops files that failed; map the survivors back to their saved entries by path.
  const restored = tracks.map((t) => {
    const saved = project.tracks.find((p) => p.path === t.path)
    return saved ? { ...t, label: saved.label, color: saved.color, offset: saved.offset, visible: saved.visible } : t
  })
  const idAt = (i: number): string | null => {
    const path = project.tracks[i]?.path
    return restored.find((t) => t.path === path)?.id ?? null
  }
  const st = project.settings as unknown as Partial<Settings>
  useStore.setState({
    tracks: restored,
    referenceId: idAt(project.referenceIndex) ?? restored[0]?.id ?? null,
    audioId: idAt(project.audioIndex),
    mode: st.mode ?? 'grid',
    modeBeforePair: st.mode ?? 'grid',
    gridCols: st.gridCols ?? 0,
    diff: st.diff ?? useStore.getState().diff,
    view: st.view ?? useStore.getState().view,
    sliderPos: st.sliderPos ?? 0.5,
    loop: st.loop ?? true,
    rate: st.rate ?? 1
  })
  const alignments: Record<string, Alignment> = {}
  for (const a of st.alignments ?? []) {
    const id = idAt(a.index)
    const refId = idAt(a.refIndex)
    if (id && refId) alignments[id] = { refId, m: a.m, manual: a.manual, score: a.score, overlap: null, inliers: null, clip: a.clip }
  }
  useStore.setState({ alignments, alignOn: st.alignOn ?? true })
  const pair = st.pairIndices ? ([idAt(st.pairIndices[0]), idAt(st.pairIndices[1])] as const) : null
  if (pair?.[0] && pair[1]) useStore.getState().openPair(pair[0], pair[1])
  useStore.getState().seek(st.time ?? 0)
  useStore
    .getState()
    .showToast(errors.length ? `部分文件无法打开：\n${errors.join('\n')}` : `已打开项目：${opened.path}`)
}
