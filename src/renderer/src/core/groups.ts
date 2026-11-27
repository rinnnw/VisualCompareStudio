// Groups: hand-made datasets. In quick compare the user puts a few pictures into a group (one
// scene: GT, method A, method B…), adds more groups, and maps every picture to a column (a
// method). The result is an ordinary Dataset (one sample per group), so switching groups,
// dataset metrics and multi-sample figures work the same as for folder datasets.
// Pure functions, unit-tested.

import { containsKey, naturalCompare, stem, type Dataset } from './dataset'

export interface GroupFile {
  name: string
  path: string
}

export interface GroupColumn {
  id: string
  name: string
}

export interface Group {
  id: string
  /** Shown as the sample name (sample bar, figure row labels, metrics table). */
  key: string
  /** Every picture added to the group, assigned to a column or not. */
  files: GroupFile[]
  /** Column id → file path. */
  assign: Record<string, string | null>
}

const SEP = /[\s_\-.()[\]]+/

/**
 * Splits file names into what they share and what tells them apart: for "0801_GT", "0801_EDSR",
 * "0801_RCAN" the common part is "0801" and the names are GT, EDSR, RCAN. Only whole tokens
 * (between separators) are removed, so "car1" / "car2" keep their numbers.
 */
export function splitNames(names: string[]): { common: string; names: string[] } {
  const stems = names.map(stem)
  if (stems.length < 2) return { common: '', names: stems }
  const tokens = stems.map((s) => s.split(SEP).filter(Boolean))
  const min = Math.min(...tokens.map((t) => t.length))
  const same = (pick: (t: string[]) => string): boolean => tokens.every((t) => pick(t).toLowerCase() === pick(tokens[0]).toLowerCase())
  let pre = 0
  while (pre < min - 1 && same((t) => t[pre])) pre++
  let suf = 0
  while (suf < min - 1 - pre && same((t) => t[t.length - 1 - suf])) suf++
  // keep at least one token per name
  if (pre + suf >= min) return { common: '', names: stems }
  const common = [...tokens[0].slice(0, pre), ...tokens[0].slice(tokens[0].length - suf)].join('_')
  const out = tokens.map((t) => t.slice(pre, t.length - suf).join('_'))
  return { common, names: out.map((n, i) => n || stems[i]) }
}

const parentName = (path: string): string => path.split(/[\\/]/).slice(-2, -1)[0] ?? ''

/**
 * Column names and the group name for a set of files. Usually the file names tell the methods
 * apart (see splitNames); when they are all the same ("GT/0801.png", "EDSR/0801.png", common for
 * super-resolution results) the parent folders do, and the shared file name names the group.
 */
export function nameFiles(files: GroupFile[]): { common: string; names: string[] } {
  const stems = files.map((f) => stem(f.name))
  const distinct = new Set(stems.map((s) => s.toLowerCase())).size === stems.length
  if (distinct || files.length < 2) return splitNames(files.map((f) => f.name))
  const parents = files.map((f) => parentName(f.path))
  if (new Set(parents.map((p) => p.toLowerCase())).size === parents.length) {
    const common = new Set(stems.map((s) => s.toLowerCase())).size === 1 ? stems[0] : ''
    return { common, names: parents }
  }
  return { common: '', names: stems.map((st, i) => `${parents[i]}/${st}`) }
}

/** What a file is matched against: its name and its folder's name. */
const matchText = (f: GroupFile): string => `${parentName(f.path)} ${stem(f.name)}`

/**
 * Assigns a group's files to columns: a file goes to the column whose name it contains as a
 * token ("0802_EDSR.png" or "EDSR/0802.png" → EDSR; the longer name wins, so "EDSR+" beats "EDSR"), then the files
 * left over fill the empty columns in order. Files beyond the columns are returned as `extra`.
 */
export function assignFiles(files: GroupFile[], columns: GroupColumn[]): { assign: Record<string, string | null>; extra: GroupFile[] } {
  const assign: Record<string, string | null> = Object.fromEntries(columns.map((c) => [c.id, null]))
  const left = [...files]
  const byLength = [...columns].filter((c) => c.name.trim()).sort((a, b) => b.name.length - a.name.length)
  for (const c of byLength) {
    const hits = left.filter((f) => containsKey(matchText(f), c.name.trim()))
    if (hits.length !== 1) continue
    assign[c.id] = hits[0].path
    left.splice(left.indexOf(hits[0]), 1)
  }
  for (const c of columns) {
    if (assign[c.id] || !left.length) continue
    assign[c.id] = left.shift()!.path
  }
  return { assign, extra: left }
}

/** Builds the dataset: one sample per group, one method per column. */
export function groupsToDataset(columns: GroupColumn[], groups: Group[], referenceId: string): Dataset {
  const keys = uniqueKeys(groups.map((g) => g.key))
  return {
    source: 'groups',
    methods: columns.map((c) => ({ id: c.id, name: c.name.trim() || c.id, folder: '' })),
    referenceMethodId: columns.some((c) => c.id === referenceId) ? referenceId : columns[0].id,
    samples: groups.map((g, i) => ({ key: keys[i], files: Object.fromEntries(columns.map((c) => [c.id, g.assign[c.id] ?? null])) })),
    unmatched: {}
  }
}

/** The groups of a groups dataset, for editing. */
export function datasetToGroups(ds: Dataset): { columns: GroupColumn[]; groups: Group[] } {
  const columns = ds.methods.map((m) => ({ id: m.id, name: m.name }))
  const groups = ds.samples.map((s, i) => {
    const files = Object.values(s.files)
      .filter((p): p is string => !!p)
      .map((path) => ({ name: path.split(/[\\/]/).pop() ?? path, path }))
    return { id: `g${i}`, key: s.key, files, assign: { ...s.files } }
  })
  return { columns, groups }
}

/** Group names must be unique (they key alignments and metrics); "a", "a" → "a", "a (2)". */
export function uniqueKeys(keys: string[]): string[] {
  const seen = new Map<string, number>()
  return keys.map((k) => {
    const base = k.trim() || '—'
    const n = (seen.get(base.toLowerCase()) ?? 0) + 1
    seen.set(base.toLowerCase(), n)
    return n === 1 ? base : `${base} (${n})`
  })
}

/** Files in a stable, natural order (img2 before img10). */
export const sortFiles = (files: GroupFile[]): GroupFile[] => [...files].sort((a, b) => naturalCompare(a.name, b.name))

/**
 * Adds files to a group (`target`), or as a new group when `target` is null. Files go to the
 * columns their names mention, then to empty columns; any left over become new columns.
 */
export function addFiles(
  columns: GroupColumn[],
  groups: Group[],
  files: GroupFile[],
  target: string | null,
  make: { id: (prefix: string) => string; groupName: (n: number) => string }
): { columns: GroupColumn[]; groups: Group[] } {
  const existing = target ? groups.find((g) => g.id === target) : undefined
  const known = new Set(existing?.files.map((f) => f.path))
  const added = files.filter((f) => !known.has(f.path))
  if (!added.length) return { columns, groups }
  const all = [...(existing?.files ?? []), ...added]
  const { common, names } = nameFiles(all)
  const open = existing ? columns.filter((c) => !existing.assign[c.id]) : columns
  const { assign, extra } = assignFiles(added, open)
  const taken = new Set(columns.map((c) => c.name.toLowerCase()))
  const fresh = extra.map((f) => {
    const base = names[all.indexOf(f)] || stem(f.name)
    let name = base
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} ${n}`
    taken.add(name.toLowerCase())
    const col = { id: make.id('c'), name }
    assign[col.id] = f.path
    return col
  })
  const nextColumns = [...columns, ...fresh]
  if (existing) {
    const merged = { ...existing.assign }
    for (const [id, p] of Object.entries(assign)) if (p) merged[id] = p
    return { columns: nextColumns, groups: groups.map((g) => (g === existing ? { ...g, files: all, assign: merged } : g)) }
  }
  const group: Group = { id: make.id('g'), key: common || make.groupName(groups.length + 1), files: added, assign }
  return { columns: nextColumns, groups: [...groups, group] }
}
