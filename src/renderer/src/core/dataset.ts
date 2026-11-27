// Dataset mode: one folder per method (GT, method A, method B, …), files matched into samples by
// name. Pure functions, unit-tested; the scanning itself happens in the main process.

export interface DatasetFile {
  name: string
  path: string
  size: number
}

export interface FolderScan {
  folder: string
  /** Display name, by default the folder's name. */
  name: string
  files: DatasetFile[]
}

export interface DatasetMethod {
  id: string
  name: string
  folder: string
}

export interface DatasetSample {
  /** Matching key: the reference file's name without extension. */
  key: string
  /** Method id → file path (null when the method has no file for this sample). */
  files: Record<string, string | null>
}

export interface Dataset {
  methods: DatasetMethod[]
  referenceMethodId: string
  samples: DatasetSample[]
  /** Files that could not be matched to any reference sample, per method. */
  unmatched: Record<string, string[]>
  /** 'groups': put together by hand from loose files (core/groups.ts); samples list their files. */
  source?: 'folders' | 'groups'
}

const REFERENCE_NAMES = /^(gt|hr|hq|ground[\s_-]?truth|references?|ref|originals?|targets?|labels?|source|src|原图|参考)$/i // i18n-ok: matches folder names in either language

export const stem = (name: string): string => name.replace(/\.[^.]+$/, '')

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
export const naturalCompare = (a: string, b: string): number => collator.compare(a, b)

/** Whether a folder or column name says "reference" (GT, HR, original…). */
export const isReferenceName = (name: string): boolean => REFERENCE_NAMES.test(name.trim())

/** The folder that most likely holds the reference images (GT / HR / original…), else the first. */
export function guessReference(folders: FolderScan[]): number {
  const i = folders.findIndex((f) => REFERENCE_NAMES.test(f.name.trim()))
  return i >= 0 ? i : 0
}

type CharKind = 'digit' | 'alpha' | 'other'
const kind = (c: string | undefined): CharKind | null =>
  c === undefined ? null : /[0-9]/.test(c) ? 'digit' : /[\p{L}]/u.test(c) ? 'alpha' : 'other'

/**
 * Whether `key` occurs in `name` as a whole token: at a boundary on both sides, where a boundary
 * is the string edge, a separator, or a change between digits and letters ("0801" in "0801x4"
 * and "img_0801_SR", but not "1" in "10"). A scale suffix right after the key also counts as a
 * boundary, so "baby" matches "babyx4" and "BabyX2" (common for LR files), but not "babyxl".
 */
export function containsKey(name: string, key: string): boolean {
  if (!key) return false
  const n = name.toLowerCase()
  const k = key.toLowerCase()
  for (let i = n.indexOf(k); i >= 0; i = n.indexOf(k, i + 1)) {
    const before = kind(n[i - 1])
    const after = kind(n[i + k.length])
    const first = kind(k[0])
    const last = kind(k[k.length - 1])
    const okBefore = before === null || before === 'other' || before !== first
    const okAfter = after === null || after === 'other' || after !== last || /^x\d/.test(n.slice(i + k.length))
    if (okBefore && okAfter) return true
  }
  return false
}

/**
 * Matches every method's files to the reference folder's files. Exact name matches win; otherwise
 * a file matches the longest reference key it contains as a token. Ambiguous files (two equally
 * long keys) are left unmatched rather than guessed.
 */
export function buildDataset(folders: FolderScan[], referenceIndex = guessReference(folders), ids?: string[]): Dataset {
  const methods: DatasetMethod[] = folders.map((f, i) => ({ id: ids?.[i] ?? `m${i}`, name: f.name, folder: f.folder }))
  const ref = folders[referenceIndex]
  const refId = methods[referenceIndex].id
  const keys = [...new Set(ref.files.map((f) => stem(f.name)))].sort(naturalCompare)
  const keySet = new Map(keys.map((k) => [k.toLowerCase(), k]))
  const samples = new Map<string, DatasetSample>(
    keys.map((k) => [k, { key: k, files: Object.fromEntries(methods.map((m) => [m.id, null])) }])
  )
  for (const f of ref.files) samples.get(stem(f.name))!.files[refId] = f.path

  const unmatched: Record<string, string[]> = {}
  const byLength = [...keys].sort((a, b) => b.length - a.length)
  folders.forEach((folder, i) => {
    if (i === referenceIndex) return
    const id = methods[i].id
    unmatched[id] = []
    for (const f of folder.files) {
      const s = stem(f.name)
      let key = keySet.get(s.toLowerCase()) ?? null
      if (!key) {
        const hits = byLength.filter((k) => containsKey(s, k))
        if (hits.length && (hits.length === 1 || hits[0].length > hits[1].length)) key = hits[0]
      }
      const sample = key ? samples.get(key) : undefined
      if (sample && sample.files[id] === null) sample.files[id] = f.path
      else unmatched[id].push(f.name)
    }
  })
  return { methods, referenceMethodId: refId, samples: [...samples.values()], unmatched }
}

/** How many samples each method covers. */
export function coverage(ds: Dataset): Record<string, number> {
  const out: Record<string, number> = {}
  for (const m of ds.methods) out[m.id] = ds.samples.filter((s) => s.files[m.id]).length
  return out
}
