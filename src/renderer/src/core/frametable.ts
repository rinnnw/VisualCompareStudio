// Pure helpers for frame-exact access to an ISO-BMFF video track. Kept free of mp4box / WebCodecs
// types so they can be unit-tested.

export interface SampleLike {
  /** Composition (presentation) time, in `timescale` units. */
  cts: number
  dts: number
  duration: number
  is_sync: boolean
  offset: number
  size: number
}

export interface FrameEntry {
  /** Presentation time in seconds, starting at 0 for the first displayed frame. */
  time: number
  /** Index of the sample in decode order. */
  decodeIndex: number
  /** Timestamp handed to / returned by WebCodecs, in microseconds. */
  timestampUs: number
}

export interface FrameTable {
  /** Frames in presentation order. */
  frames: FrameEntry[]
  fps: number
  duration: number
}

/**
 * Builds the presentation-ordered frame list. Times are shifted so the first displayed frame is
 * at 0, which matches what <video> shows when the track has the usual edit list that hides the
 * B-frame reordering delay.
 */
export function buildFrameTable(samples: SampleLike[], timescale: number): FrameTable {
  if (samples.length === 0) return { frames: [], fps: 30, duration: 0 }
  const minCts = samples.reduce((m, s) => Math.min(m, s.cts), Infinity)
  const frames = samples
    .map((s, i) => ({
      time: (s.cts - minCts) / timescale,
      decodeIndex: i,
      timestampUs: Math.round(((s.cts - minCts) / timescale) * 1e6)
    }))
    .sort((a, b) => a.time - b.time)
  const durations = samples.map((s) => s.duration).filter((d) => d > 0).sort((a, b) => a - b)
  const median = durations.length ? durations[Math.floor(durations.length / 2)] : timescale / 30
  // Mean frame interval: unlike the median it is not biased by rounded timestamps (a WebM remuxed
  // to MP4 keeps millisecond ticks, so 30 fps arrives as 33, 33, 34, 33, … ms).
  const span = frames.length > 1 ? frames[frames.length - 1].time - frames[0].time : 0
  const fps = snapFps(span > 0 ? (frames.length - 1) / span : timescale / median)
  const last = frames[frames.length - 1]
  const lastSample = samples[last.decodeIndex]
  return { frames, fps, duration: last.time + (lastSample.duration || median) / timescale }
}

const COMMON_FPS = [23.976, 24, 25, 29.97, 30, 47.952, 48, 50, 59.94, 60, 119.88, 120]

export function snapFps(fps: number): number {
  for (const c of COMMON_FPS) if (Math.abs(fps - c) / c < 0.0005) return c
  return Math.round(fps * 1000) / 1000
}

/** Index of the frame displayed at time `t` (the last frame starting at or before `t`). */
export function frameIndexAt(table: FrameTable, t: number): number {
  const f = table.frames
  if (f.length === 0) return 0
  let lo = 0
  let hi = f.length - 1
  // Containers with a millisecond timebase (WebM, and MP4s remuxed from it) round frame starts to
  // ±0.5 ms; a slightly larger tolerance keeps "frame N of a 30 fps clip" at exactly N/30.
  const target = t + 6e-4
  if (target < f[0].time) return 0
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (f[mid].time <= target) lo = mid
    else hi = mid - 1
  }
  return lo
}

/**
 * Samples (decode order, inclusive) to feed the decoder so that presentation frame `k` is output,
 * plus up to `lookahead` following frames for cheap forward stepping. Starts at the closest
 * preceding sync sample.
 */
export function decodeRange(
  table: FrameTable,
  samples: SampleLike[],
  k: number,
  lookahead: number
): { start: number; end: number } {
  const d = table.frames[k].decodeIndex
  let start = d
  while (start > 0 && !samples[start].is_sync) start--
  // Every frame presented up to k + lookahead must have been fed.
  const lastWanted = Math.min(table.frames.length - 1, k + lookahead)
  let end = d
  for (let i = k; i <= lastWanted; i++) end = Math.max(end, table.frames[i].decodeIndex)
  // With B-frames, frames presented *before* k may be decoded after k's sample; include them.
  for (let i = 0; i <= k; i++) {
    const di = table.frames[i].decodeIndex
    if (di >= start) end = Math.max(end, di)
  }
  return { start, end }
}
