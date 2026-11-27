import { closeDataset, openDataset } from './datasetRuntime'
import { isReferenceName } from './dataset'
import { datasetToGroups, groupsToDataset, nameFiles, type Group, type GroupColumn } from './groups'
import { importSources } from './importing'
import type { Alignment } from './types'
import { useStore, type AppState } from '../store'
import { t as tr } from '../../../shared/i18n'

export interface GroupsDraft {
  columns: GroupColumn[]
  groups: Group[]
  referenceId: string
}

let nextId = 0
/** Ids for new columns / groups (unique within the session). */
export const newId = (prefix: string): string => `${prefix}${Date.now().toString(36)}${(nextId++).toString(36)}`

/** What the groups dialog starts with: the current groups, or the pictures of a quick compare as group 1. */
export function initialDraft(s: AppState): GroupsDraft {
  if (s.dataset?.source === 'groups') {
    const { columns, groups } = datasetToGroups(s.dataset)
    return { columns, groups, referenceId: s.dataset.referenceMethodId }
  }
  const tracks = s.tracks.filter((t) => t.path && !t.missing)
  if (!tracks.length) return { columns: [], groups: [], referenceId: '' }
  const files = tracks.map((t) => ({ name: t.name, path: t.path! }))
  const { common, names } = nameFiles(files)
  const columns = names.map((name, i) => ({ id: `c${i}`, name }))
  const refIndex = tracks.findIndex((t) => t.id === s.referenceId)
  const guess = names.findIndex(isReferenceName)
  const referenceId = columns[refIndex >= 0 ? refIndex : Math.max(0, guess)].id
  const group: Group = {
    id: newId('g'),
    key: common || tr('groups.groupN', { n: 1 }),
    files,
    assign: Object.fromEntries(columns.map((c, i) => [c.id, files[i].path]))
  }
  return { columns, groups: [group], referenceId }
}

const sameFiles = (a: Record<string, string | null>, b: Record<string, string | null>): boolean => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  return [...keys].every((k) => (a[k] ?? null) === (b[k] ?? null))
}

/**
 * Opens the groups as a dataset. Coming from a quick compare, the tracks' labels, colours and
 * alignments carry over to their columns; when editing groups, alignments, the metrics table and
 * the figure settings are kept for everything that didn't change.
 */
export async function applyGroups(draft: GroupsDraft): Promise<void> {
  const s = useStore.getState()
  const ds = groupsToDataset(draft.columns, draft.groups, draft.referenceId)
  const prev = s.dataset?.source === 'groups' ? s.dataset : null
  const styles: Record<string, { label: string; color: string; visible: boolean }> = {}
  let datasetAlignments: Record<string, Record<string, Alignment>> = {}
  let metricsTable = null
  let start = 0

  if (prev) {
    for (const t of s.tracks) if (t.methodId) styles[t.methodId] = { label: t.label, color: t.color, visible: t.visible }
    const current = prev.samples[s.sampleIndex]?.key
    const all = { ...s.datasetAlignments, ...(current ? { [current]: s.alignments } : {}) }
    for (const sample of ds.samples) {
      const old = prev.samples.find((x) => x.key === sample.key)
      if (old && sameFiles(old.files, sample.files) && all[sample.key]) datasetAlignments[sample.key] = all[sample.key]
    }
    const unchanged =
      prev.samples.length === ds.samples.length &&
      prev.samples.every((x, i) => x.key === ds.samples[i].key && sameFiles(x.files, ds.samples[i].files)) &&
      prev.referenceMethodId === ds.referenceMethodId
    if (unchanged) metricsTable = s.datasetMetrics
    start = Math.max(0, ds.samples.findIndex((x) => x.key === current))
  } else {
    // quick compare → group 1: the tracks become the columns they were assigned to
    const colOfTrack = new Map<string, string>()
    const first = ds.samples[0]
    for (const t of s.tracks) {
      const col = first && Object.entries(first.files).find(([, p]) => p && p === t.path)?.[0]
      if (!col) continue
      colOfTrack.set(t.id, col)
      styles[col] = { label: t.label, color: t.color, visible: t.visible }
    }
    if (first) {
      const moved: Record<string, Alignment> = {}
      for (const [id, a] of Object.entries(s.alignments)) {
        const col = colOfTrack.get(id)
        const ref = colOfTrack.get(a.refId)
        if (col && ref) moved[`ds-${col}`] = { ...a, refId: `ds-${ref}` }
      }
      if (Object.keys(moved).length) datasetAlignments = { [first.key]: moved }
    }
  }

  const figure = prev ? s.figure : null
  const figureOpen = prev ? s.figureOpen : false
  await openDataset(ds, start, { styles, datasetAlignments, metricsTable })
  if (figure) {
    const keys = new Set(ds.samples.map((x) => x.key))
    const ids = new Set(ds.methods.map((m) => m.id))
    useStore.setState({
      figure: { ...figure, samples: figure.samples.filter((k) => keys.has(k)), methods: figure.methods.filter((m) => ids.has(m)) },
      figureOpen
    })
  }
}

/** Leaves groups for a normal comparison of the current group's pictures. */
export async function ungroup(): Promise<void> {
  const s = useStore.getState()
  const ds = s.dataset
  if (!ds) return
  const sample = ds.samples[s.sampleIndex]
  const paths = ds.methods.map((m) => sample?.files[m.id]).filter((p): p is string => !!p)
  closeDataset()
  await importSources(paths.map((path) => ({ name: path.split(/[\\/]/).pop() ?? path, path })))
}
