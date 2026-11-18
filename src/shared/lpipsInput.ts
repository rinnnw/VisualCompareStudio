/** RGBA 8-bit → float32 NCHW in [−1, 1], the LPIPS network's input. */
export function toLpipsInput(rgba: ArrayLike<number>, w: number, h: number): Float32Array {
  const n = w * h
  const out = new Float32Array(3 * n)
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    // lpips.im2tensor: x / 127.5 − 1 (== load as [0,1] then ×2 − 1)
    out[p] = rgba[i] / 127.5 - 1
    out[n + p] = rgba[i + 1] / 127.5 - 1
    out[2 * n + p] = rgba[i + 2] / 127.5 - 1
  }
  return out
}

/** The smallest input the AlexNet trunk accepts (five conv / pool stages). */
export const LPIPS_MIN_SIDE = 32
