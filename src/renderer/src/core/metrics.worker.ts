/// <reference lib="webworker" />
import { computeMetrics, type MetricResult } from './metrics'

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

self.onmessage = (e: MessageEvent<MetricsRequest>) => {
  const { jobId, w, h, ref, targets } = e.data
  const r = new Uint8ClampedArray(ref)
  const results: Record<string, MetricResult> = {}
  for (const t of targets) results[t.id] = computeMetrics(r, new Uint8ClampedArray(t.data), w, h)
  ;(self as unknown as Worker).postMessage({ jobId, results } satisfies MetricsResponse)
}
