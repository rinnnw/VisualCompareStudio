/**
 * Metrics over time: every (or every Nth) frame of the clip, each track against the reference,
 * on exactly decoded frames, honouring timeline offsets and alignments. Results are per-frame
 * series, so the panel can plot them and jump to a frame.
 */
import { activeAlignment, activeClip } from './scene'
import { analysisSize, grabPixels } from './pixels'
import { exactRegistry, mediaRegistry } from './media'
import { openFrameReader, type FrameReader } from './frameReader'
import { fillUncovered, iqa } from './iqa/client'
import { effectiveReference } from './modes'
import { masterFps, type AppState } from '../store'
import type { TrackMeta } from './types'
import type { MetricsRequest, MetricsResponse } from './metrics.worker'
import MetricsWorker from './metrics.worker?worker&inline'

export type VideoMetricKey = 'psnr' | 'ssim' | 'lpips' | 'de'
export const VIDEO_METRICS: VideoMetricKey[] = ['psnr', 'ssim', 'lpips', 'de']

export interface VideoMetricsOptions {
  /** Every Nth frame of the clock track. */
  stride: number
  metrics: Record<VideoMetricKey, boolean>
}

export interface VideoMetricsResult {
  referenceId: string
  trackIds: string[]
  /** Timeline time of each measured frame. */
  times: number[]
  /** Per track and metric, one value per measured frame (NaN where the track has no picture). */
  series: Record<string, Partial<Record<VideoMetricKey, number[]>>>
  /** Analysis size the frames were compared at. */
  width: number
  height: number
  options: VideoMetricsOptions
  total: number
  done: boolean
}

export interface SeriesSummary {
  mean: number
  min: number
  max: number
  /** Time of the worst value (lowest PSNR / SSIM, highest LPIPS / ΔE). */
  worstTime: number
  count: number
}

export const higherIsBetter = (k: VideoMetricKey): boolean => k === 'psnr' || k === 'ssim'

export function summarize(values: number[], times: number[], key: VideoMetricKey): SeriesSummary | null {
  let sum = 0
  let n = 0
  let min = Infinity
  let max = -Infinity
  let worst = -1
  for (let i = 0; i < values.length; i++) {
    const v = values[i]
    if (Number.isNaN(v)) continue
    // Infinity (identical frames) counts for min / max but not the mean
    if (Number.isFinite(v)) {
      sum += v
      n++
    }
    if (v < min) min = v
    if (v > max) max = v
    const worse = worst < 0 || (higherIsBetter(key) ? v < values[worst] : v > values[worst])
    if (worse) worst = i
  }
  if (worst < 0) return null
  return { mean: n ? sum / n : Infinity, min, max, worstTime: times[worst], count: n }
}

/** Frame times the measurement walks: the reference's frames, or the first video's if the reference is a still. */
function clockOf(s: AppState, ids: string[], refId: string): { track: TrackMeta; times: number[] } | null {
  const tracks = ids.map((id) => s.tracks.find((t) => t.id === id)!).filter(Boolean)
  const ref = tracks.find((t) => t.id === refId)
  const clock = ref?.kind === 'video' ? ref : tracks.find((t) => t.kind === 'video')
  if (!clock) return null
  const dec = exactRegistry.get(clock.id)
  const times: number[] = []
  if (dec) for (let i = 0; i < dec.frameCount; i++) times.push(dec.timeOf(i) + clock.offset)
  else {
    const fps = clock.fps || masterFps(s)
    for (let i = 0; i < Math.floor(clock.duration * fps); i++) times.push(i / fps + clock.offset)
  }
  return { track: clock, times }
}

export async function runVideoMetrics(
  s: AppState,
  ids: string[],
  opts: VideoMetricsOptions,
  onProgress: (r: VideoMetricsResult) => void,
  signal: AbortSignal
): Promise<VideoMetricsResult | null> {
  const refId = effectiveReference(s)
  if (!refId) return null
  const clock = clockOf(s, ids, refId)
  if (!clock) return null
  const stride = Math.max(1, Math.round(opts.stride))
  const allTimes = clock.times.filter((_, i) => i % stride === 0)
  const refTrack = s.tracks.find((t) => t.id === refId)!
  const { w, h } = analysisSize(refTrack.width, refTrack.height)
  const targets = ids.filter((id) => id !== refId)
  const result: VideoMetricsResult = {
    referenceId: refId,
    trackIds: targets,
    times: [],
    series: Object.fromEntries(targets.map((id) => [id, {}])),
    width: w,
    height: h,
    options: { ...opts, stride },
    total: allTimes.length,
    done: false
  }
  const push = (id: string, key: VideoMetricKey, i: number, v: number): void => {
    const arr = (result.series[id][key] ??= [])
    while (arr.length < i) arr.push(NaN)
    arr[i] = v
  }

  const readers = new Map<string, FrameReader>()
  for (const id of ids) {
    const el = mediaRegistry.get(id)
    if (el) readers.set(id, openFrameReader(el, exactRegistry.get(id)))
  }
  const worker = new MetricsWorker()
  let job = 0
  const waiting = new Map<number, (r: MetricsResponse) => void>()
  worker.onmessage = (e: MessageEvent<MetricsResponse>) => {
    waiting.get(e.data.jobId)?.(e.data)
    waiting.delete(e.data.jobId)
  }
  const gen = iqa.newGeneration()
  const offsetOf = (id: string): number => s.tracks.find((t) => t.id === id)?.offset ?? 0
  const inFlight: Promise<void>[] = []

  try {
    for (let i = 0; i < allTimes.length; i++) {
      if (signal.aborted) break
      const t = allTimes[i]
      result.times[i] = t
      const ref = await readers.get(refId)?.at(t - offsetOf(refId))
      if (!ref) {
        for (const id of targets) for (const k of VIDEO_METRICS) if (opts.metrics[k]) push(id, k, i, NaN)
        continue
      }
      const refPx = grabPixels(ref.src, w, h)
      ref.release()
      const request: MetricsRequest = { jobId: ++job, w, h, ref: refPx.slice().buffer, targets: [] }
      const lpipsJobs: Promise<void>[] = []
      for (const id of targets) {
        const f = await readers.get(id)?.at(t - offsetOf(id))
        if (!f) {
          for (const k of VIDEO_METRICS) if (opts.metrics[k]) push(id, k, i, NaN)
          continue
        }
        const px = grabPixels(f.src, w, h, activeAlignment(s, id), activeClip(s, id))
        f.release()
        request.targets.push({ id, data: px.slice().buffer })
        if (opts.metrics.lpips && iqa.lpipsAvailable) {
          fillUncovered(refPx, px)
          lpipsJobs.push(
            iqa.lpips(new Uint8ClampedArray(refPx), px, w, h, gen).then(
              (v) => push(id, 'lpips', i, v),
              () => push(id, 'lpips', i, NaN)
            )
          )
        }
      }
      const fast = request.targets.length
        ? new Promise<void>((resolve) => {
            waiting.set(request.jobId, (r) => {
              for (const [id, m] of Object.entries(r.results)) {
                if (opts.metrics.psnr) push(id, 'psnr', i, m.psnr)
                if (opts.metrics.ssim) push(id, 'ssim', i, m.ssim)
                if (opts.metrics.de) push(id, 'de', i, m.deltaEMean)
              }
              resolve()
            })
            worker.postMessage(request, [request.ref, ...request.targets.map((x) => x.data)])
          })
        : Promise.resolve()
      // keep decoding while the workers compute; at most a few frames ahead
      inFlight.push(Promise.all([fast, ...lpipsJobs]).then(() => undefined))
      if (inFlight.length >= 3) await inFlight.shift()
      if (i % 4 === 0) onProgress({ ...result })
    }
    await Promise.all(inFlight)
  } finally {
    for (const r of readers.values()) r.close()
    worker.terminate()
    if (signal.aborted) iqa.newGeneration()
  }
  result.done = !signal.aborted
  onProgress({ ...result })
  return result
}

/** Per-frame CSV: frame time, then one column per track and metric. */
export function videoMetricsCsv(r: VideoMetricsResult, name: (id: string) => string): string {
  const keys = VIDEO_METRICS.filter((k) => r.options.metrics[k])
  const cols = r.trackIds.flatMap((id) => keys.map((k) => ({ id, k })))
  const cell = (s: string): string => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)
  const lines = [['time', ...cols.map((c) => `${name(c.id)} ${c.k.toUpperCase()}`)].map(cell).join(',')]
  r.times.forEach((t, i) => {
    lines.push(
      [t.toFixed(6), ...cols.map((c) => {
        const v = r.series[c.id][c.k]?.[i]
        return v === undefined || Number.isNaN(v) ? '' : Number.isFinite(v) ? String(v) : 'inf'
      })].join(',')
    )
  })
  return lines.join('\n') + '\n'
}
