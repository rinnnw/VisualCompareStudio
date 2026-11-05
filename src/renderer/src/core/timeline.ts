const TICK_STEPS = [1 / 30, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600]

/** Ruler tick spacing (seconds) so that labelled ticks are at least `minPx` apart. */
export function tickStep(pxPerSec: number, minPx = 64): number {
  for (const s of TICK_STEPS) if (s * pxPerSec >= minPx) return s
  return TICK_STEPS[TICK_STEPS.length - 1]
}

export function formatRulerTime(t: number, step: number): string {
  const m = Math.floor(t / 60)
  const s = t - m * 60
  const decimals = step < 0.1 ? 2 : step < 1 ? 1 : 0
  const sec = s.toFixed(decimals).padStart(decimals ? 3 + decimals : 2, '0')
  return `${m}:${sec}`
}

/**
 * Snaps a dragged clip offset: first to nearby anchors (0, the playhead, other clips' starts and
 * ends) within `thresholdPx`, otherwise to the frame grid. Never negative.
 */
export function snapOffset(
  raw: number,
  duration: number,
  fps: number,
  anchors: number[],
  pxPerSec: number,
  thresholdPx = 8
): number {
  const limit = thresholdPx / pxPerSec
  let best: number | null = null
  let bestDist = limit
  for (const a of anchors) {
    // the clip's start or its end may snap onto an anchor
    for (const candidate of [a, a - duration]) {
      const d = Math.abs(raw - candidate)
      if (d <= bestDist) {
        best = candidate
        bestDist = d
      }
    }
  }
  const snapped = best ?? (fps > 0 ? Math.round(raw * fps) / fps : raw)
  return Math.max(0, snapped)
}
