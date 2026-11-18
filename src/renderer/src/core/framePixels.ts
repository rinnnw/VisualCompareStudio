import { grabPixels } from './pixels'
import { activeAlignment, activeClip, explicitAlignment, type AlignInputs } from './scene'
import { effectiveReference } from './modes'
import { fitOf, type Fit } from './geometry'
import { imresizeBicubic } from './imresize'
import type { TexSource } from '../gl/renderer'

/** How a track meets the reference when it isn't aligned: same size, cropped, upsampled or scaled. */
export function trackFit(s: AlignInputs, id: string): Fit | null {
  const ref = effectiveReference(s)
  if (!ref || ref === id || explicitAlignment(s, id)) return null
  const t = s.tracks.find((x) => x.id === id)
  const r = s.tracks.find((x) => x.id === ref)
  if (!t || !r || t.missing || r.missing) return null
  return fitOf({ w: r.width, h: r.height }, { w: t.width, h: t.height })
}

/**
 * A track's picture in the reference frame (w × h), as metrics compare it: its alignment if any;
 * LR pictures upsampled with MATLAB bicubic (when measuring at native size); otherwise the
 * pixel-for-pixel / scaled mapping of activeAlignment. Pixels without content are transparent.
 */
export function referenceFramePixels(s: AlignInputs, id: string, src: TexSource, w: number, h: number): Uint8ClampedArray<ArrayBuffer> {
  const fit = trackFit(s, id)
  const ref = s.tracks.find((x) => x.id === effectiveReference(s))
  const t = s.tracks.find((x) => x.id === id)
  if (fit?.kind === 'upscale' && ref && t && w === ref.width && h === ref.height) {
    const up = imresizeBicubic(grabPixels(src, t.width, t.height), t.width, t.height, fit.k)
    const out = new Uint8ClampedArray(w * h * 4)
    const cw = Math.min(w, up.w)
    for (let y = 0; y < Math.min(h, up.h); y++) out.set(up.data.subarray(y * up.w * 4, (y * up.w + cw) * 4), y * w * 4)
    return out
  }
  return grabPixels(src, w, h, activeAlignment(s, id), activeClip(s, id))
}
