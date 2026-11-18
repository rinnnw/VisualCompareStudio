import AlignWorker from './align.worker?worker&inline'
import type { AlignRequest, AlignResponse } from './align.worker'
import { activeTracks, effectiveReference } from './modes'
import { analysisSize, currentSource, grabPixels } from './pixels'
import { sourceSize } from '../gl/renderer'
import { useStore } from '../store'
import { t as tr } from '../../../shared/i18n'

const ANALYSIS_LONG_SIDE = 1024

let worker: Worker | null = null
let nextJob = 1
const pending = new Map<number, (r: AlignResponse) => void>()

function getWorker(): Worker {
  if (!worker) {
    worker = new AlignWorker()
    worker.onmessage = (e: MessageEvent<AlignResponse>) => {
      pending.get(e.data.jobId)?.(e.data)
      pending.delete(e.data.jobId)
    }
  }
  return worker
}

function frameData(id: string): { w: number; h: number; data: ArrayBuffer } | null {
  const src = currentSource(id)
  if (!src) return null
  const { w, h } = sourceSize(src)
  if (!w || !h) return null
  const k = Math.min(1, ANALYSIS_LONG_SIDE / Math.max(w, h))
  const size = analysisSize(w * k, h * k, Infinity)
  return { w: size.w, h: size.h, data: grabPixels(src, size.w, size.h).buffer }
}

/**
 * Aligns the given tracks (default: every visible track except the reference) onto the reference,
 * using the frame currently shown (the exact frame when paused). Runs in a worker, one at a time.
 */
export async function autoAlign(ids?: string[]): Promise<void> {
  const s = useStore.getState()
  s.setPlaying(false)
  const ref = effectiveReference(s)
  if (!ref) return
  const targets = ids ?? activeTracks(s.tracks).map((t) => t.id).filter((id) => id !== ref)
  for (const id of targets) useStore.getState().setAlignStatus(id, { state: 'running' })
  // let the paused exact frames settle before grabbing pixels
  await new Promise((r) => setTimeout(r, 150))
  const refData = frameData(ref)
  if (!refData) return
  for (const id of targets) {
    const tgt = frameData(id)
    if (!tgt) {
      useStore.getState().setAlignStatus(id, { state: 'failed', reason: tr('alignErrors.readFailed') })
      continue
    }
    const jobId = nextJob++
    const res = await new Promise<AlignResponse>((resolve) => {
      pending.set(jobId, resolve)
      const req: AlignRequest = { jobId, ref: { ...refData, data: refData.data.slice(0) }, tgt, rotation: useStore.getState().alignRotation }
      getWorker().postMessage(req, [req.ref.data, req.tgt.data])
    })
    const st = useStore.getState()
    if (!st.tracks.some((t) => t.id === id)) continue
    if (res.result.ok) {
      st.setAlignment(id, {
        refId: ref,
        m: res.result.m,
        score: res.result.score,
        overlap: res.result.overlap,
        inliers: res.result.inliers,
        manual: false,
        clip: res.result.clip
      })
      st.setAlignStatus(id, null)
    } else {
      st.setAlignStatus(id, { state: 'failed', reason: res.result.reason ?? tr('alignErrors.failed') })
    }
  }
  useStore.getState().setAlignOn(true)
}
