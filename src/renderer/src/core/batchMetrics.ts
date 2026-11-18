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
import { cropRgba, fitOf, type Fit } from './geometry'
import { imresizeBicubic } from './imresize'
import type { TexSource } from '../gl/renderer'
import { openFrameReader, type BorrowedFrame } from './frameReader'
import type { PaperOptions } from './metrics'
import type { PaperRequest, PaperResponse } from './metrics.worker'
import MetricsWorker from './metrics.worker?worker&inline'
import { t as tr } from '../../../shared/i18n'

export interface BatchOptions extends PaperOptions {
  metrics: { psnr: boolean; ssim: boolean; lpips: boolean; niqe: boolean; de: boolean }
  /** Warp methods with the per-sample alignments (when the user aligned them). */
  useAlignment: boolean
  /** Videos: measure every Nth frame and report the mean. */
  videoStride: number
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
  if (o.videoStride > 1) parts.push(tr('batch.videoStride', { n: o.videoStride }))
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

  // How each method's pictures were brought to the reference's size (shown in the table)
  const adjust: NonNullable<MetricsTable['adjust']> = {}
  const noteFit = (id: string, fit: Fit): void => {
    const prev = adjust[id]
    if (!prev || prev.kind === fit.kind) adjust[id] = { kind: fit.kind, k: fit.k, count: (prev?.count ?? 0) + 1 }
    else if (prev.kind !== 'scale') adjust[id] = { kind: fit.kind === 'scale' ? 'scale' : prev.kind, k: prev.k, count: prev.count + 1 }
  }
  table.adjust = adjust

  /** Every metric for one set of pictures (an image sample, or one video frame of each method). */
  const measure = async (
    pics: Map<string, TexSource>,
    size: (id: string) => { w: number; h: number },
    align: (id: string) => Alignment | undefined
  ): Promise<Record<string, Record<string, number>>> => {
    const out: Record<string, Record<string, number>> = {}
    const set = (methodId: string, key: string, v: number): void => {
      ;(out[methodId] ??= {})[key] = v
    }
    const tasks: Promise<void>[] = []
    // No-reference: every method on its own pixels
    if (opts.metrics.niqe) {
      for (const [id, src] of pics) {
        const { w, h } = capped(size(id).w, size(id).h)
        tasks.push(iqa.niqe(grabPixels(src, w, h), w, h, gen).then((v) => set(id, 'niqe', v), () => set(id, 'niqe', NaN)))
      }
    }
    // Full-reference: every method vs the reference, in the reference's frame
    const ref = pics.get(ds.referenceMethodId)
    if (ref) {
      const refSize = size(ds.referenceMethodId)
      const { w, h } = capped(refSize.w, refSize.h)
      const native = w === refSize.w && h === refSize.h
      const refPx = grabPixels(ref, w, h)
      for (const [id, src] of pics) {
        if (id === ds.referenceMethodId) continue
        const a = align(id)
        const fit = a ? null : fitOf(refSize, size(id))
        if (fit && fit.kind !== 'same') noteFit(id, fit)
        let refC: Uint8ClampedArray = refPx
        let target: Uint8ClampedArray
        let cw = w
        let ch = h
        if (fit && native && (fit.kind === 'crop' || fit.kind === 'upscale')) {
          // a few pixels off, or an integer factor smaller: compare the common top-left region
          // pixel for pixel (after MATLAB bicubic upsampling for LR), never resampled to fit
          const ss = size(id)
          let px: Uint8ClampedArray = grabPixels(src, ss.w, ss.h)
          let pw = ss.w
          if (fit.kind === 'upscale') {
            const up = imresizeBicubic(px, ss.w, ss.h, fit.k)
            px = up.data
            pw = up.w
          }
          cw = fit.common.w
          ch = fit.common.h
          target = cropRgba(px, pw, cw, ch)
          refC = cropRgba(refPx, w, cw, ch)
        } else {
          target = grabPixels(src, w, h, a?.m, a?.clip)
          fillUncovered(refPx, target)
        }
        const [rc, tc, rw2, rh2] = [refC, target, cw, ch]
        if (needPaper)
          tasks.push(
            paper(rc, tc, rw2, rh2).then((r) => {
              if (opts.metrics.psnr) set(id, 'psnr', r.psnr)
              if (opts.metrics.ssim) set(id, 'ssim', r.ssim)
              if (opts.metrics.de) set(id, 'de', r.de)
            })
          )
        if (opts.metrics.lpips && iqa.lpipsAvailable)
          tasks.push(iqa.lpips(new Uint8ClampedArray(rc), new Uint8ClampedArray(tc), rw2, rh2, gen).then((v) => set(id, 'lpips', v), () => set(id, 'lpips', NaN)))
      }
    }
    await Promise.all(tasks)
    return out
  }

  try {
    for (const sample of ds.samples) {
      if (signal.aborted) break
      progress.sample = sample.key
      onProgress(progress, table)
      const loaded = new Map<string, LoadedMedia>()
      try {
        await Promise.all(
          ds.methods.map(async (m) => {
            const p = sample.files[m.id]
            if (p) loaded.set(m.id, await loadMedia({ name: basename(p), path: p }))
          })
        )
        const row: MetricsTable['values'][string] = {}
        table.values[sample.key] = row
        const align = (id: string): Alignment | undefined => (opts.useAlignment ? alignments[sample.key]?.[`ds-${id}`] : undefined)
        const size = (id: string): { w: number; h: number } => ({ w: loaded.get(id)!.meta.width, h: loaded.get(id)!.meta.height })

        if (![...loaded.values()].some((l) => l.meta.kind === 'video')) {
          const pics = new Map([...loaded].map(([id, l]) => [id, l.el as TexSource]))
          Object.assign(row, await measure(pics, size, align))
        } else {
          // Videos: the mean over every Nth frame of the reference (or the first video), with
          // each method's frame at the same time.
          const readers = new Map([...loaded].map(([id, l]) => [id, openFrameReader(l.el, l.exact)]))
          try {
            const clockId = loaded.get(ds.referenceMethodId)?.meta.kind === 'video' ? ds.referenceMethodId : [...loaded].find(([, l]) => l.meta.kind === 'video')![0]
            const clock = loaded.get(clockId)!
            const fps = clock.meta.fps || 25
            const count = clock.exact ? clock.exact.frameCount : Math.floor(clock.meta.duration * fps)
            const stride = Math.max(1, Math.round(opts.videoStride))
            const sums: Record<string, Record<string, { s: number; n: number; inf: number }>> = {}
            for (let i = 0; i < count; i += stride) {
              if (signal.aborted) break
              const t = clock.exact ? clock.exact.timeOf(i) : i / fps
              const frames = new Map<string, BorrowedFrame>()
              for (const [id, r] of readers) {
                const f = await r.at(t)
                if (f) frames.set(id, f)
              }
              try {
                const res = await measure(new Map([...frames].map(([id, f]) => [id, f.src])), size, align)
                for (const [id, m] of Object.entries(res))
                  for (const [k, v] of Object.entries(m)) {
                    const acc = ((sums[id] ??= {})[k] ??= { s: 0, n: 0, inf: 0 })
                    if (Number.isFinite(v)) (acc.s += v), acc.n++
                    else if (v === Infinity) acc.inf++
                  }
              } finally {
                for (const f of frames.values()) f.release()
              }
              progress.sample = `${sample.key} · ${Math.min(count, i + 1)}/${count}`
              if ((i / stride) % 8 === 0) onProgress(progress, table)
            }
            // identical frames (infinite PSNR) are left out of the mean, unless every frame was
            for (const [id, m] of Object.entries(sums))
              for (const [k, acc] of Object.entries(m)) (row[id] ??= {})[k] = acc.n ? acc.s / acc.n : acc.inf ? Infinity : NaN
          } finally {
            for (const r of readers.values()) r.close()
          }
        }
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
