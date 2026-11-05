/// <reference lib="webworker" />
import { computeMetrics, deltaEStats, paperMetrics, type MetricResult, type PaperOptions } from './metrics'

/** Interactive metrics for the current frame (metrics panel). */
export interface MetricsRequest {
  jobId: number
  w: number
  h: number
  ref: ArrayBuffer
  targets: { id: string; data: ArrayBuffer }[]
}

export interface MetricsResponse {
  jobId: number
  results: Record<string, MetricResult>
}

/** Dataset metrics for one pair, in the BasicSR convention (batch dialog). */
export interface PaperRequest {
  paper: true
  jobId: number
  w: number
  h: number
  ref: ArrayBuffer
  target: ArrayBuffer
  opts: PaperOptions
  deltaE: boolean
}

export interface PaperResponse {
  jobId: number
  psnr: number
  ssim: number
  de: number
}

self.onmessage = (e: MessageEvent<MetricsRequest | PaperRequest>) => {
  const d = e.data
  if ('paper' in d) {
    const ref = new Uint8ClampedArray(d.ref)
    const target = new Uint8ClampedArray(d.target)
    const { psnr, ssim } = paperMetrics(ref, target, d.w, d.h, d.opts)
    const de = d.deltaE ? deltaEStats(ref, target, 1_000_000).mean : NaN
    ;(self as unknown as Worker).postMessage({ jobId: d.jobId, psnr, ssim, de } satisfies PaperResponse)
    return
  }
  const { jobId, w, h, ref, targets } = d
  const r = new Uint8ClampedArray(ref)
  const results: Record<string, MetricResult> = {}
  for (const t of targets) results[t.id] = computeMetrics(r, new Uint8ClampedArray(t.data), w, h)
  ;(self as unknown as Worker).postMessage({ jobId, results } satisfies MetricsResponse)
}
