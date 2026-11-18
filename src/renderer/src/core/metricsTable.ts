/**
 * Dataset metrics: values per sample × method × metric, computed in the app or imported from a
 * CSV, with summaries for tables, figures and LaTeX.
 */
import { containsKey, stem, type Dataset } from './dataset'
import { t as tr } from '../../../shared/i18n'

export interface MetricDef {
  key: string
  label: string
  higherBetter: boolean
  digits: number
  source: 'computed' | 'imported'
  /** Full-reference metrics are meaningless for the reference method itself. */
  fullReference: boolean
}

/** Sample key used for values that only exist as a per-method summary (summary CSVs). */
export const SUMMARY_KEY = '__summary__'

export interface MetricsTable {
  metrics: MetricDef[]
  /** values[sampleKey][methodId][metricKey] */
  values: Record<string, Record<string, Record<string, number>>>
  /** How the computed metrics were measured (shown next to the table and in exports). */
  note?: string
  /** Methods whose pictures differ in size from the reference, and what was done about it. */
  adjust?: Record<string, { kind: 'same' | 'crop' | 'upscale' | 'scale'; k: number; count: number }>
}

export const COMPUTED_METRICS: MetricDef[] = [
  { key: 'psnr', label: 'PSNR', higherBetter: true, digits: 2, source: 'computed', fullReference: true },
  { key: 'ssim', label: 'SSIM', higherBetter: true, digits: 4, source: 'computed', fullReference: true },
  { key: 'lpips', label: 'LPIPS', higherBetter: false, digits: 4, source: 'computed', fullReference: true },
  { key: 'niqe', label: 'NIQE', higherBetter: false, digits: 3, source: 'computed', fullReference: false },
  { key: 'de', label: 'ΔE00', higherBetter: false, digits: 2, source: 'computed', fullReference: true }
]

// Direction and kind of common metrics, for imported columns.
const KNOWN: Record<string, { higherBetter: boolean; fullReference: boolean; digits: number }> = {
  psnr: { higherBetter: true, fullReference: true, digits: 2 },
  psnry: { higherBetter: true, fullReference: true, digits: 2 },
  ssim: { higherBetter: true, fullReference: true, digits: 4 },
  msssim: { higherBetter: true, fullReference: true, digits: 4 },
  lpips: { higherBetter: false, fullReference: true, digits: 4 },
  dists: { higherBetter: false, fullReference: true, digits: 4 },
  fid: { higherBetter: false, fullReference: true, digits: 2 },
  kid: { higherBetter: false, fullReference: true, digits: 4 },
  vif: { higherBetter: true, fullReference: true, digits: 4 },
  fsim: { higherBetter: true, fullReference: true, digits: 4 },
  ciede2000: { higherBetter: false, fullReference: true, digits: 2 },
  deltae: { higherBetter: false, fullReference: true, digits: 2 },
  mse: { higherBetter: false, fullReference: true, digits: 2 },
  mae: { higherBetter: false, fullReference: true, digits: 3 },
  niqe: { higherBetter: false, fullReference: false, digits: 3 },
  brisque: { higherBetter: false, fullReference: false, digits: 2 },
  pi: { higherBetter: false, fullReference: false, digits: 3 },
  piqe: { higherBetter: false, fullReference: false, digits: 2 },
  nrqm: { higherBetter: true, fullReference: false, digits: 3 },
  musiq: { higherBetter: true, fullReference: false, digits: 2 },
  maniqa: { higherBetter: true, fullReference: false, digits: 4 },
  clipiqa: { higherBetter: true, fullReference: false, digits: 4 },
  topiq: { higherBetter: true, fullReference: false, digits: 4 },
  qalign: { higherBetter: true, fullReference: false, digits: 3 },
  hyperiqa: { higherBetter: true, fullReference: false, digits: 4 },
  time: { higherBetter: false, fullReference: false, digits: 3 },
  runtime: { higherBetter: false, fullReference: false, digits: 3 },
  params: { higherBetter: false, fullReference: false, digits: 2 },
  flops: { higherBetter: false, fullReference: false, digits: 2 }
}

const norm = (s: string): string => s.toLowerCase().replace(/[\s_\-./()（）↑↓%]+/g, '') // i18n-ok: full-width brackets in user CSVs

/** Imported metric definition from a column name ("PSNR↑", "LPIPS (alex)", "MUSIQ"…). */
export function importedMetric(name: string): MetricDef {
  const n = norm(name)
  const known = KNOWN[n] ?? Object.entries(KNOWN).find(([k]) => n.startsWith(k))?.[1]
  const arrow = /↓/.test(name) ? false : /↑/.test(name) ? true : undefined
  return {
    key: `csv:${name.trim()}`,
    label: name.trim().replace(/\s*[↑↓]\s*$/, ''),
    higherBetter: arrow ?? known?.higherBetter ?? true,
    digits: known?.digits ?? 3,
    source: 'imported',
    fullReference: known?.fullReference ?? false
  }
}

// ---------------------------------------------------------------- summaries

export interface Summary {
  /** mean[methodId][metricKey] over the samples that have a value */
  mean: Record<string, Record<string, number>>
  count: Record<string, Record<string, number>>
  /** best / second best method ids per metric */
  best: Record<string, string[]>
  second: Record<string, string[]>
}

export function summarize(table: MetricsTable, ds: Dataset): Summary {
  const mean: Summary['mean'] = {}
  const count: Summary['count'] = {}
  for (const m of ds.methods) {
    mean[m.id] = {}
    count[m.id] = {}
    for (const def of table.metrics) {
      const summary = table.values[SUMMARY_KEY]?.[m.id]?.[def.key]
      let s = 0
      let n = 0
      for (const sample of ds.samples) {
        const v = table.values[sample.key]?.[m.id]?.[def.key]
        if (v !== undefined && Number.isFinite(v)) {
          s += v
          n++
        }
      }
      if (n) {
        mean[m.id][def.key] = s / n
        count[m.id][def.key] = n
      } else if (summary !== undefined && Number.isFinite(summary)) {
        mean[m.id][def.key] = summary
        count[m.id][def.key] = 0
      }
    }
  }
  const best: Summary['best'] = {}
  const second: Summary['second'] = {}
  for (const def of table.metrics) {
    const ranked = ds.methods
      .filter((m) => !(def.fullReference && m.id === ds.referenceMethodId))
      .map((m) => ({ id: m.id, v: roundTo(mean[m.id][def.key], def.digits) }))
      .filter((x) => x.v !== undefined && Number.isFinite(x.v))
    const values = [...new Set(ranked.map((x) => x.v!))].sort((a, b) => (def.higherBetter ? b - a : a - b))
    best[def.key] = values.length > 1 ? ranked.filter((x) => x.v === values[0]).map((x) => x.id) : []
    second[def.key] = values.length > 2 ? ranked.filter((x) => x.v === values[1]).map((x) => x.id) : []
  }
  return { mean, count, best, second }
}

/** Ranks use the displayed precision, so ties shown as equal are equal. */
const roundTo = (v: number | undefined, digits: number): number | undefined =>
  v === undefined || !Number.isFinite(v) ? v : Number(v.toFixed(digits))

export const formatValue = (v: number | undefined, def: MetricDef): string =>
  v === undefined || Number.isNaN(v) ? '—' : Number.isFinite(v) ? v.toFixed(def.digits) : '∞'

// ---------------------------------------------------------------- export

const csvCell = (s: string): string => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)

/** Tidy CSV: one row per sample × method, then the per-method means (sample = "mean"). */
export function toCsv(table: MetricsTable, ds: Dataset, metrics = table.metrics): string {
  const head = ['sample', 'method', ...metrics.map((m) => m.label)]
  const lines = [head.map(csvCell).join(',')]
  const val = (v: number | undefined): string => (v === undefined || Number.isNaN(v) ? '' : Number.isFinite(v) ? String(v) : 'inf')
  for (const s of ds.samples) {
    for (const m of ds.methods) {
      const row = table.values[s.key]?.[m.id]
      if (!row) continue
      lines.push([s.key, m.name, ...metrics.map((d) => val(row[d.key]))].map(csvCell).join(','))
    }
  }
  const sum = summarize(table, ds)
  for (const m of ds.methods) lines.push(['mean', m.name, ...metrics.map((d) => val(sum.mean[m.id][d.key]))].map(csvCell).join(','))
  return lines.join('\n') + '\n'
}

const texEscape = (s: string): string => s.replace(/\\/g, '\\textbackslash{}').replace(/([&%$#_{}])/g, '\\$1').replace(/~/g, '\\textasciitilde{}').replace(/\^/g, '\\textasciicircum{}')

const texLabel = (def: MetricDef): string => `${texEscape(def.label).replace('ΔE00', '$\\Delta E_{00}$')}${def.higherBetter ? '$\\uparrow$' : '$\\downarrow$'}`

/** booktabs table of the per-method means: best in bold, second best underlined. */
export function toLatex(table: MetricsTable, ds: Dataset, metrics = table.metrics, caption = ''): string {
  const sum = summarize(table, ds)
  const rows = ds.methods.map((m) => {
    const cells = metrics.map((def) => {
      const v = sum.mean[m.id][def.key]
      if (def.fullReference && m.id === ds.referenceMethodId) return '--'
      const text = formatValue(v, def).replace('—', '--').replace('∞', '$\\infty$')
      if (sum.best[def.key]?.includes(m.id)) return `\\textbf{${text}}`
      if (sum.second[def.key]?.includes(m.id)) return `\\underline{${text}}`
      return text
    })
    return `${texEscape(m.name)} & ${cells.join(' & ')} \\\\`
  })
  return [
    '% \\usepackage{booktabs}',
    '\\begin{table}[t]',
    '\\centering',
    caption ? `\\caption{${texEscape(caption)}}` : '% \\caption{}',
    `\\begin{tabular}{l${'c'.repeat(metrics.length)}}`,
    '\\toprule',
    `Method & ${metrics.map(texLabel).join(' & ')} \\\\`,
    '\\midrule',
    ...rows,
    '\\bottomrule',
    '\\end{tabular}',
    '\\end{table}',
    ''
  ].join('\n')
}

// ---------------------------------------------------------------- CSV import

/** RFC 4180-ish parser; detects comma, tab or semicolon. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '')
  const first = src.split(/\r?\n/, 1)[0] ?? ''
  const delim = [',', '\t', ';'].map((d) => ({ d, n: first.split(d).length })).sort((a, b) => b.n - a.n)[0].d
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"'
        i++
      } else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"') quoted = true
    else if (c === delim) {
      row.push(cell)
      cell = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += c
  }
  if (cell !== '' || row.length) {
    row.push(cell)
    rows.push(row)
  }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ''))
}

const SAMPLE_COL = /^(sample|image|img|file|filename|name|image_?name|img_?name|id|样本|图像|图片|文件|文件名)$/i // i18n-ok: CSV headers in either language
const METHOD_COL = /^(method|methods|model|models|algorithm|approach|net|network|方法|模型|算法)$/i // i18n-ok: CSV headers in either language

export interface CsvImport {
  metrics: MetricDef[]
  values: MetricsTable['values']
  /** What matched, for the import summary. */
  report: { rows: number; matched: number; unmatchedMethods: string[]; unmatchedSamples: string[]; layout: 'tidy' | 'wide' | 'summary' }
}

const numberOf = (s: string): number => {
  const t = s.replace(/[%\s]/g, '').replace(/^\+/, '')
  if (/^-?inf(inity)?$/i.test(t)) return t.startsWith('-') ? -Infinity : Infinity
  return t === '' ? NaN : Number(t)
}

/**
 * Reads metrics from a CSV and matches them to the dataset's samples (by file name) and
 * methods (by name or folder name). Understands three layouts:
 *  - tidy:    sample, method, PSNR, SSIM…        (one row per sample × method)
 *  - wide:    sample, RCAN_PSNR, RCAN_SSIM, EDSR_PSNR… (or "PSNR/RCAN", "RCAN-PSNR")
 *  - summary: method, PSNR, SSIM…                (one row per method, e.g. a results table)
 */
export function importCsv(text: string, ds: Dataset): CsvImport {
  const rows = parseCsv(text)
  if (rows.length < 2) throw new Error(tr('csv.tooShort'))
  const head = rows[0]
  const body = rows.slice(1)
  const methodIndex = new Map<string, string>()
  for (const m of ds.methods) {
    methodIndex.set(norm(m.name), m.id)
    methodIndex.set(norm(m.folder.split(/[\\/]/).pop() ?? ''), m.id)
  }
  const methodOf = (s: string): string | undefined => methodIndex.get(norm(s))
  const sampleOf = (s: string): string | undefined => {
    const k = stem(s.split(/[\\/]/).pop() ?? s)
    const exact = ds.samples.find((x) => x.key.toLowerCase() === k.toLowerCase())
    if (exact) return exact.key
    const hits = ds.samples.filter((x) => containsKey(k, x.key))
    return hits.length === 1 ? hits[0].key : undefined
  }

  const sCol = head.findIndex((h) => SAMPLE_COL.test(h))
  const mCol = head.findIndex((h) => METHOD_COL.test(h))
  const values: MetricsTable['values'] = {}
  const metrics = new Map<string, MetricDef>()
  const unmatchedMethods = new Set<string>()
  const unmatchedSamples = new Set<string>()
  let matched = 0
  const put = (sample: string, method: string, metricName: string, raw: string): void => {
    const v = numberOf(raw)
    if (Number.isNaN(v)) return
    const def = metrics.get(metricName) ?? importedMetric(metricName)
    metrics.set(metricName, def)
    ;((values[sample] ??= {})[method] ??= {})[def.key] = v
  }

  let layout: CsvImport['report']['layout']
  if (mCol >= 0) {
    layout = sCol >= 0 && sCol !== mCol ? 'tidy' : 'summary'
    const metricCols = head.map((h, i) => ({ h, i })).filter(({ i }) => i !== mCol && i !== sCol && body.some((r) => !Number.isNaN(numberOf(r[i] ?? ''))))
    for (const r of body) {
      const method = methodOf(r[mCol] ?? '')
      if (!method) {
        if (r[mCol]) unmatchedMethods.add(r[mCol])
        continue
      }
      let sample: string | undefined = SUMMARY_KEY
      if (layout === 'tidy') {
        const label = r[sCol] ?? ''
        if (/^(mean|avg|average|平均|均值)$/i.test(label)) sample = SUMMARY_KEY // i18n-ok: CSV rows in either language
        else sample = sampleOf(label)
        if (!sample) {
          if (label) unmatchedSamples.add(label)
          continue
        }
      }
      matched++
      for (const { h, i } of metricCols) put(sample, method, h, r[i] ?? '')
    }
  } else {
    // wide: the first column (or the sample column) names the sample, the others are method × metric
    layout = 'wide'
    const sc = sCol >= 0 ? sCol : 0
    const cols = head
      .map((h, i) => ({ h, i }))
      .filter(({ i }) => i !== sc)
      .map(({ h, i }) => {
        const parts = h.split(/\s*[_/|:\-@]\s*|\s+/).filter(Boolean)
        for (let k = 1; k < parts.length; k++) {
          const a = parts.slice(0, k).join(' ')
          const b = parts.slice(k).join(' ')
          if (methodOf(a)) return { i, method: methodOf(a)!, metric: b }
          if (methodOf(b)) return { i, method: methodOf(b)!, metric: a }
        }
        // a bare method name: a single unnamed metric
        if (methodOf(h)) return { i, method: methodOf(h)!, metric: 'value' }
        unmatchedMethods.add(h)
        return null
      })
      .filter((c): c is { i: number; method: string; metric: string } => c !== null)
    for (const r of body) {
      const label = r[sc] ?? ''
      const sample = /^(mean|avg|average|平均|均值)$/i.test(label) ? SUMMARY_KEY : sampleOf(label) // i18n-ok: CSV rows in either language
      if (!sample) {
        if (label) unmatchedSamples.add(label)
        continue
      }
      matched++
      for (const c of cols) put(sample, c.method, c.metric, r[c.i] ?? '')
    }
  }
  if (!metrics.size) throw new Error(tr('csv.noMatch'))
  return {
    metrics: [...metrics.values()],
    values,
    report: { rows: body.length, matched, unmatchedMethods: [...unmatchedMethods], unmatchedSamples: [...unmatchedSamples], layout }
  }
}

/** Adds imported metrics to a table (re-importing a column replaces it). */
export function mergeImport(table: MetricsTable | null, imp: CsvImport): MetricsTable {
  const base: MetricsTable = table ?? { metrics: [], values: {} }
  const keys = new Set(imp.metrics.map((m) => m.key))
  const values: MetricsTable['values'] = {}
  for (const [s, byMethod] of Object.entries(base.values)) {
    values[s] = {}
    for (const [m, row] of Object.entries(byMethod)) values[s][m] = Object.fromEntries(Object.entries(row).filter(([k]) => !keys.has(k)))
  }
  for (const [s, byMethod] of Object.entries(imp.values)) for (const [m, row] of Object.entries(byMethod)) Object.assign(((values[s] ??= {})[m] ??= {}), row)
  return { ...base, metrics: [...base.metrics.filter((m) => !keys.has(m.key)), ...imp.metrics], values }
}
