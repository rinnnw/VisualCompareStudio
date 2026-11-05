/**
 * Time the media element should be seeked to so it displays the frame containing `t`.
 * Seeking to the middle of the frame avoids landing on the previous frame through
 * floating-point rounding, which is what makes naive `currentTime = t` off by one.
 */
export function frameSeekTime(t: number, fps: number, duration: number): number {
  if (!(fps > 0) || !(duration > 0)) return Math.max(0, t)
  const lastIndex = Math.max(0, Math.ceil(duration * fps - 1e-6) - 1)
  const idx = Math.min(lastIndex, Math.max(0, Math.floor(t * fps + 1e-6)))
  return Math.min(duration, (idx + 0.5) / fps)
}

/** Index of the frame shown at time `t`. */
export function frameIndex(t: number, fps: number): number {
  if (!(fps > 0)) return 0
  return Math.max(0, Math.floor(t * fps + 1e-6))
}

/** Start time of the frame `delta` frames away from the one shown at `t`. */
export function stepFrame(t: number, fps: number, delta: number, duration: number): number {
  if (!(fps > 0)) return t
  const lastIndex = Math.max(0, Math.ceil(duration * fps - 1e-6) - 1)
  const idx = Math.min(lastIndex, Math.max(0, frameIndex(t, fps) + delta))
  return idx / fps
}

/** "mm:ss.ff" where ff is the frame number within the second. */
export function formatTimecode(t: number, fps: number): string {
  const safe = Math.max(0, t)
  const totalSeconds = Math.floor(safe + 1e-6)
  const m = Math.floor(totalSeconds / 60)
  const s = totalSeconds % 60
  const f = fps > 0 ? Math.floor((safe - totalSeconds) * fps + 1e-6) : 0
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${pad(m)}:${pad(s)}.${pad(f)}`
}

export function formatDuration(t: number): string {
  const s = Math.max(0, Math.round(t))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/**
 * Frame intervals → fps. Uses the mean of intervals close to the median: the median alone is
 * biased when timestamps are rounded (WebM stores milliseconds, so 30 fps shows up as a mix of
 * 33 ms and 34 ms), while outliers from dropped frames are discarded. Snaps to the nearest
 * common rate when within 1%.
 */
export function estimateFps(intervals: number[]): number | null {
  const valid = intervals.filter((d) => d > 0.001 && d < 1).sort((a, b) => a - b)
  if (valid.length < 5) return null
  const median = valid[Math.floor(valid.length / 2)]
  const inliers = valid.filter((d) => Math.abs(d - median) <= median * 0.25)
  const mean = inliers.reduce((a, b) => a + b, 0) / inliers.length
  const fps = 1 / mean
  const common = [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 120]
  const nearest = common.reduce((best, c) => (Math.abs(fps - c) < Math.abs(fps - best) ? c : best))
  if (Math.abs(fps - nearest) / nearest < 0.01) return nearest
  return Math.round(fps * 100) / 100
}
