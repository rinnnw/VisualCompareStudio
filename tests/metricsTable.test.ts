import { describe, expect, it } from 'vitest'
import { buildDataset, type FolderScan } from '../src/renderer/src/core/dataset'
import { COMPUTED_METRICS, importCsv, mergeImport, parseCsv, summarize, SUMMARY_KEY, toCsv, toLatex, type MetricsTable } from '../src/renderer/src/core/metricsTable'

const scan = (name: string, files: string[]): FolderScan => ({ folder: `/d/${name}`, name, files: files.map((f) => ({ name: f, path: `/d/${name}/${f}`, size: 1 })) })
const ds = buildDataset(
  [scan('GT', ['0801.png', '0802.png']), scan('RCAN', ['0801_x4_SR.png', '0802_x4_SR.png']), scan('EDSR', ['0801x4.png', '0802x4.png'])],
  0
)
const [gt, rcan, edsr] = ds.methods.map((m) => m.id)

const table: MetricsTable = {
  metrics: COMPUTED_METRICS.filter((m) => ['psnr', 'lpips', 'niqe'].includes(m.key)),
  values: {
    '0801': { [gt]: { niqe: 3 }, [rcan]: { psnr: 30, lpips: 0.1, niqe: 4 }, [edsr]: { psnr: 29, lpips: 0.2, niqe: 5 } },
    '0802': { [gt]: { niqe: 3.2 }, [rcan]: { psnr: 32, lpips: 0.1, niqe: 4 }, [edsr]: { psnr: 31.5, lpips: 0.1, niqe: 3.5 } }
  }
}

describe('metrics table', () => {
  it('averages per method and ranks, ignoring the reference for full-reference metrics', () => {
    const s = summarize(table, ds)
    expect(s.mean[rcan].psnr).toBe(31)
    expect(s.mean[edsr].psnr).toBe(30.25)
    expect(s.best.psnr).toEqual([rcan])
    expect(s.best.lpips).toEqual([rcan])
    expect(s.mean[gt].psnr).toBeUndefined()
    // NIQE is no-reference: GT takes part in the ranking (3.1 < 4 < 4.25)
    expect(s.best.niqe).toEqual([gt])
    expect(s.second.niqe).toEqual([rcan])
  })

  it('exports tidy CSV with means', () => {
    const csv = toCsv(table, ds)
    const lines = csv.trim().split('\n')
    expect(lines[0]).toBe('sample,method,PSNR,LPIPS,NIQE')
    expect(lines).toContain('0801,RCAN,30,0.1,4')
    expect(lines.at(-1)).toBe('mean,EDSR,30.25,0.15000000000000002,4.25')
  })

  it('exports LaTeX with best bold and second underlined', () => {
    const tex = toLatex(table, ds)
    expect(tex).toContain('Method & PSNR$\\uparrow$ & LPIPS$\\downarrow$ & NIQE$\\downarrow$ \\\\')
    expect(tex).toContain('RCAN & \\textbf{31.00} & \\textbf{0.1000} & \\underline{4.000} \\\\')
    expect(tex).toContain('GT & -- & -- & \\textbf{3.100} \\\\')
  })

  it('parses quoted CSV and other delimiters', () => {
    expect(parseCsv('a,"b,c","d ""q"""\n1,2,3\n')).toEqual([
      ['a', 'b,c', 'd "q"'],
      ['1', '2', '3']
    ])
    expect(parseCsv('a\tb\n1\t2')).toEqual([
      ['a', 'b'],
      ['1', '2']
    ])
  })
})

describe('CSV import', () => {
  it('reads tidy CSVs and matches samples by file name', () => {
    const imp = importCsv('image,method,MUSIQ↑,DISTS\n0801_x4_SR.png,rcan,65.2,0.11\n0802.png,EDSR,60,0.2\nzzz.png,EDSR,1,1\n0801,Unknown,1,1\n', ds)
    expect(imp.report.layout).toBe('tidy')
    expect(imp.values['0801'][rcan]['csv:MUSIQ↑']).toBe(65.2)
    expect(imp.values['0802'][edsr]['csv:DISTS']).toBe(0.2)
    expect(imp.metrics.find((m) => m.label === 'DISTS')!.higherBetter).toBe(false)
    expect(imp.metrics.find((m) => m.label === 'MUSIQ')!.higherBetter).toBe(true)
    expect(imp.report.unmatchedSamples).toEqual(['zzz.png'])
    expect(imp.report.unmatchedMethods).toEqual(['Unknown'])
  })

  it('reads wide CSVs with method_metric columns', () => {
    const imp = importCsv('name,RCAN_PSNR,EDSR_PSNR,RCAN/LPIPS\n0801,30.1,29.9,0.12\n0802,31,30,0.1\n', ds)
    expect(imp.report.layout).toBe('wide')
    expect(imp.values['0801'][rcan]['csv:PSNR']).toBe(30.1)
    expect(imp.values['0802'][edsr]['csv:PSNR']).toBe(30)
    expect(imp.values['0801'][rcan]['csv:LPIPS']).toBe(0.12)
  })

  it('reads summary tables (one row per method)', () => {
    const imp = importCsv('Method,PSNR,FID\nRCAN,31.2,10.5\nEDSR,30.9,12\n', ds)
    expect(imp.report.layout).toBe('summary')
    expect(imp.values[SUMMARY_KEY][rcan]['csv:FID']).toBe(10.5)
    const merged = mergeImport(null, imp)
    const s = summarize(merged, ds)
    expect(s.mean[edsr]['csv:PSNR']).toBe(30.9)
    expect(s.best['csv:FID']).toEqual([rcan])
  })

  it('replaces a re-imported column and keeps computed values', () => {
    const a = mergeImport(table, importCsv('Method,FID\nRCAN,10\nEDSR,12\n', ds))
    const b = mergeImport(a, importCsv('Method,FID\nRCAN,9\nEDSR,12\n', ds))
    expect(b.metrics.filter((m) => m.key === 'csv:FID')).toHaveLength(1)
    expect(b.values[SUMMARY_KEY][rcan]['csv:FID']).toBe(9)
    expect(b.values['0801'][rcan].psnr).toBe(30)
  })

  it('explains when nothing matches', () => {
    expect(() => importCsv('Method,PSNR\nFoo,1\n', ds)).toThrow(/方法名/)
  })
})
