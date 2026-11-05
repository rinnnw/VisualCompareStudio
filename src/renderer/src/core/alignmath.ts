/**
 * 2×3 affine [a, b, c, d, e, f]:  x' = a·x + b·y + c,  y' = d·x + e·y + f.
 * Alignment transforms are stored in normalised image coordinates (0–1, origin top-left), mapping a
 * point of the *reference* image to the same content in the *target* image. That is what the
 * renderer needs: for every reference-frame pixel it looks up the target texture.
 */
export type Affine = [number, number, number, number, number, number]

export const IDENTITY: Affine = [1, 0, 0, 0, 1, 0]

export function apply(m: Affine, x: number, y: number): [number, number] {
  return [m[0] * x + m[1] * y + m[2], m[3] * x + m[4] * y + m[5]]
}

/** m2 ∘ m1 (apply m1 first). */
export function compose(m2: Affine, m1: Affine): Affine {
  return [
    m2[0] * m1[0] + m2[1] * m1[3],
    m2[0] * m1[1] + m2[1] * m1[4],
    m2[0] * m1[2] + m2[1] * m1[5] + m2[2],
    m2[3] * m1[0] + m2[4] * m1[3],
    m2[3] * m1[1] + m2[4] * m1[4],
    m2[3] * m1[2] + m2[4] * m1[5] + m2[5]
  ]
}

export function invert(m: Affine): Affine {
  const det = m[0] * m[4] - m[1] * m[3]
  if (Math.abs(det) < 1e-12) throw new Error('singular transform')
  const a = m[4] / det
  const b = -m[1] / det
  const d = -m[3] / det
  const e = m[0] / det
  return [a, b, -(a * m[2] + b * m[5]), d, e, -(d * m[2] + e * m[5])]
}

/** Scales coordinates: (x, y) → (sx·x, sy·y). */
const scaleM = (sx: number, sy: number): Affine => [sx, 0, 0, 0, sy, 0]

export interface Dims {
  w: number
  h: number
}

/**
 * How the target sits in the reference frame, in reference pixels: the target is scaled by `scale`
 * (target px → reference px), rotated by `rotation` degrees (clockwise on screen) and its centre is
 * placed `dx`, `dy` reference pixels away from the reference centre.
 */
export interface AlignParams {
  scale: number
  rotation: number
  dx: number
  dy: number
}

/** Pixel-space map target px → reference px for the given params. */
function placement(p: AlignParams, ref: Dims, tgt: Dims): Affine {
  const r = (p.rotation * Math.PI) / 180
  const c = Math.cos(r) * p.scale
  const s = Math.sin(r) * p.scale
  const cx = ref.w / 2 + p.dx
  const cy = ref.h / 2 + p.dy
  // ref = R·S·(t − ct) + (cr + d)
  return [c, -s, cx - (c * tgt.w) / 2 + (s * tgt.h) / 2, s, c, cy - (s * tgt.w) / 2 - (c * tgt.h) / 2]
}

/** Normalised reference → target affine for display params. */
export function paramsToAffine(p: AlignParams, ref: Dims, tgt: Dims): Affine {
  const refToTgtPx = invert(placement(p, ref, tgt))
  return compose(scaleM(1 / tgt.w, 1 / tgt.h), compose(refToTgtPx, scaleM(ref.w, ref.h)))
}

/** Display params for a normalised reference → target affine (assumed to be a similarity in pixels). */
export function affineToParams(m: Affine, ref: Dims, tgt: Dims): AlignParams {
  const refToTgtPx = compose(scaleM(tgt.w, tgt.h), compose(m, scaleM(1 / ref.w, 1 / ref.h)))
  const place = invert(refToTgtPx) // target px → reference px
  const scale = Math.sqrt(Math.abs(place[0] * place[4] - place[1] * place[3]))
  const rotation = (Math.atan2(place[3], place[0]) * 180) / Math.PI
  const [cx, cy] = apply(place, tgt.w / 2, tgt.h / 2)
  return { scale, rotation, dx: cx - ref.w / 2, dy: cy - ref.h / 2 }
}

/** True when the transform is (numerically) the identity. */
export function isIdentity(m: Affine, eps = 1e-6): boolean {
  return m.every((v, i) => Math.abs(v - IDENTITY[i]) < eps)
}
