/// <reference lib="webworker" />
import { estimateAlignment, toGray, type AlignResult } from './align'

export interface AlignRequest {
  jobId: number
  ref: { w: number; h: number; data: ArrayBuffer }
  tgt: { w: number; h: number; data: ArrayBuffer }
  rotation: boolean
}

export interface AlignResponse {
  jobId: number
  result: AlignResult
  ms: number
}

self.onmessage = (e: MessageEvent<AlignRequest>) => {
  const { jobId, ref, tgt, rotation } = e.data
  const t0 = performance.now()
  const result = estimateAlignment(
    toGray(new Uint8ClampedArray(ref.data), ref.w, ref.h),
    toGray(new Uint8ClampedArray(tgt.data), tgt.w, tgt.h),
    { rotation }
  )
  ;(self as unknown as Worker).postMessage({ jobId, result, ms: performance.now() - t0 } satisfies AlignResponse)
}
