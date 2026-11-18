/**
 * Computes metrics over a whole dataset: every sample, every method vs the reference method, at
 * native resolution. PSNR / SSIM follow BasicSR (optionally Y channel and border crop), LPIPS and
 * NIQE match the lpips package and pyiqa. Results stream into a MetricsTable.
 */
import { disposeLoaded, loadMedia, type LoadedMedia } from './media'
import { grabPixels } from './pixels'
import { iqa, fillUncovered } from './iqa/client'
import { COMPUTED_METRICS, type MetricsTable } from './metricsTable'
import type { Dataset } from './dataset'
import type { Alignment } from './types'
import type { PaperOptions } from './metrics'
import type { PaperRequest, PaperResponse } from './metrics.worker'
import MetricsWorker from './metrics.worker?worker&inline'
import { t as tr } from '../../../shared/i18n'

export interface BatchOptions extends PaperOptions {
  metrics: { psnr: boolean; ssim: boolean; lpips: boolean; niqe: boolean; de: boolean }
  /** Warp methods with the per-sample alignments (when the user aligned them). */
  useAlignment: boolean
}

export interface BatchProgress {
  done: number
  total: number
  sample: string
  skipped: string[]
}

/** Images larger than this are scaled down (keeps memory bounded; noted in the table). */
const MAX_PIXELS = 16_000_000

const basename = (p: string): string => p.split(/[\\/]/).pop() ?? p

export function describeOptions(o: BatchOptions): string {
  const parts = [o.channel === 'y' ? tr('batch.yChannel') : tr('batch.rgb')]
  if (o.crop) parts.push(tr('batch.crop', { n: o.crop }))
  if (o.metrics.lpips) parts.push(tr('batch.lpips'))
  if (o.metrics.niqe) parts.push(tr('batch.niqe'))
  if (o.useAlignment) parts.push(tr('batch.aligned'))
  return parts.join(' · ')
}

export async function runBatch(
  ds: Dataset,
  opts: BatchOptions,
  alignments: Record<string, Record<string, Alignment>>,
  onProgress: (p: BatchProgress, table: MetricsTable) => void,
  signal: AbortSignal
): Promise<MetricsTable> {
  const metrics = COMPUTED_METRICS.filter((m) => opts.metrics[m.key as keyof BatchOptions['metrics']])
  const table: MetricsTable = { metrics, values: {}, note: describeOptions(opts) }
  const worker = new MetricsWorker()
  let job = 0
  const pending = new Map<number, (r: PaperResponse) => void>()
  worker.onmessage = (e: MessageEvent<PaperResponse>) => {
    pending.get(e.data.jobId)?.(e.data)
    pending.delete(e.data.jobId)
  }
  const paper = (ref: Uint8ClampedArray, target: Uint8ClampedArray, w: number, h: number): Promise<PaperResponse> =>
    new Promise((resolve) => {
      const jobId = ++job
      pending.set(jobId, resolve)
      const a = ref.slice().buffer
      const b = target.slice().buffer
      worker.postMessage({ paper: true, jobId, w, h, ref: a, target: b, opts: { channel: opts.channel, crop: opts.crop }, deltaE: opts.metrics.de } satisfies PaperRequest, [a, b])
    })
  const gen = iqa.newGeneration()
  const progress: BatchProgress = { done: 0, total: ds.samples.length, sample: '', skipped: [] }
  const needPaper = opts.metrics.psnr || opts.metrics.ssim || opts.metrics.de

  try {
    for (const sample of ds.samples) {
      if (signal.aborted) break
      progress.sample = sample.key
      onProgress(progress, table)
      const refPath = sample.files[ds.referenceMethodId]
      const loaded = new Map<string, LoadedMedia>()
      try {
        await Promise.all(
          ds.methods.map(async (m) => {
            const p = sample.files[m.id]
            if (p) loaded.set(m.id, await loadMedia({ name: basename(p), path: p }))
          })
        )
        if ([...loaded.values()].some((l) => l.meta.kind === 'video')) {
          progress.skipped.push(tr('metricsTable.skipVideo', { key: sample.key }))
          continue
        }
        const row: MetricsTable['values'][string] = {}
        table.values[sample.key] = row
        const tasks: Promise<void>[] = []
        const set = (methodId: string, key: string, v: number): void => {
          ;(row[methodId] ??= {})[key] = v
        }

        // No-reference: every method on its own pixels
        if (opts.metrics.niqe) {
          for (const [id, l] of loaded) {
            const { w, h } = capped(l.meta.width, l.meta.height)
            tasks.push(iqa.niqe(grabPixels(l.el, w, h), w, h, gen).then((v) => set(id, 'niqe', v), () => set(id, 'niqe', NaN)))
          }
        }

        // Full-reference: every method vs the reference, in the reference's frame
        const ref = refPath ? loaded.get(ds.referenceMethodId) : undefined
        if (ref) {
          const { w, h } = capped(ref.meta.width, ref.meta.height)
          const refPx = grabPixels(ref.el, w, h)
          for (const [id, l] of loaded) {
            if (id === ds.referenceMethodId) continue
            const a = opts.useAlignment ? alignments[sample.key]?.[`ds-${id}`] : undefined
            const target = grabPixels(l.el, w, h, a?.m, a?.clip)
            fillUncovered(refPx, target)
            if (needPaper)
              tasks.push(
                paper(refPx, target, w, h).then((r) => {
                  if (opts.metrics.psnr) set(id, 'psnr', r.psnr)
                  if (opts.metrics.ssim) set(id, 'ssim', r.ssim)
                  if (opts.metrics.de) set(id, 'de', r.de)
                })
              )
            if (opts.metrics.lpips && iqa.lpipsAvailable)
              tasks.push(iqa.lpips(new Uint8ClampedArray(refPx), target, w, h, gen).then((v) => set(id, 'lpips', v), () => set(id, 'lpips', NaN)))
          }
        }
        await Promise.all(tasks)
      } catch (e) {
        progress.skipped.push(`${sample.key}: ${e instanceof Error ? e.message : String(e)}`)
      } finally {
        for (const l of loaded.values()) disposeLoaded(l)
        progress.done++
        onProgress(progress, table)
      }
    }
  } finally {
    worker.terminate()
    if (signal.aborted) iqa.newGeneration()
  }
  return table
}

function capped(w: number, h: number): { w: number; h: number } {
  const s = Math.min(1, Math.sqrt(MAX_PIXELS / (w * h)))
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) }
}
