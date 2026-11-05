// Reference (CPU) implementation of the colour maths used by the difference shader.
// The GLSL in gl/shaders.ts mirrors these functions; unit tests pin both to the
// published CIEDE2000 test data (Sharma, Wu & Dalal 2005).

export type Lab = [number, number, number]

const srgbToLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))

const labF = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)

/** sRGB (0–1 per channel) → CIE L*a*b* (D65). */
export function srgbToLab(r: number, g: number, b: number): Lab {
  const R = srgbToLinear(r)
  const G = srgbToLinear(g)
  const B = srgbToLinear(b)
  const x = (0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / 0.95047
  const y = 0.2126729 * R + 0.7151522 * G + 0.072175 * B
  const z = (0.0193339 * R + 0.119192 * G + 0.9503041 * B) / 1.08883
  const fx = labF(x)
  const fy = labF(y)
  const fz = labF(z)
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)]
}

const TWO_PI = Math.PI * 2
const deg = (d: number): number => (d * Math.PI) / 180
const POW25_7 = 6103515625 // 25^7

/** CIEDE2000 colour difference (kL = kC = kH = 1). */
export function deltaE2000(lab1: Lab, lab2: Lab): number {
  const [L1, a1, b1] = lab1
  const [L2, a2, b2] = lab2
  const C1 = Math.hypot(a1, b1)
  const C2 = Math.hypot(a2, b2)
  const Cb7 = Math.pow((C1 + C2) / 2, 7)
  const G = 0.5 * (1 - Math.sqrt(Cb7 / (Cb7 + POW25_7)))
  const a1p = (1 + G) * a1
  const a2p = (1 + G) * a2
  const C1p = Math.hypot(a1p, b1)
  const C2p = Math.hypot(a2p, b2)
  const hue = (b: number, ap: number): number => {
    if (b === 0 && ap === 0) return 0
    const h = Math.atan2(b, ap)
    return h < 0 ? h + TWO_PI : h
  }
  const h1p = hue(b1, a1p)
  const h2p = hue(b2, a2p)

  const dLp = L2 - L1
  const dCp = C2p - C1p
  let dhp = 0
  if (C1p * C2p !== 0) {
    dhp = h2p - h1p
    if (dhp > Math.PI) dhp -= TWO_PI
    else if (dhp < -Math.PI) dhp += TWO_PI
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(dhp / 2)

  const Lbp = (L1 + L2) / 2
  const Cbp = (C1p + C2p) / 2
  let hbp: number
  if (C1p * C2p === 0) hbp = h1p + h2p
  else if (Math.abs(h1p - h2p) <= Math.PI) hbp = (h1p + h2p) / 2
  else if (h1p + h2p < TWO_PI) hbp = (h1p + h2p + TWO_PI) / 2
  else hbp = (h1p + h2p - TWO_PI) / 2

  const T =
    1 -
    0.17 * Math.cos(hbp - deg(30)) +
    0.24 * Math.cos(2 * hbp) +
    0.32 * Math.cos(3 * hbp + deg(6)) -
    0.2 * Math.cos(4 * hbp - deg(63))
  const hbpDeg = (hbp * 180) / Math.PI
  const dTheta = deg(30) * Math.exp(-Math.pow((hbpDeg - 275) / 25, 2))
  const Cbp7 = Math.pow(Cbp, 7)
  const Rc = 2 * Math.sqrt(Cbp7 / (Cbp7 + POW25_7))
  const Lb50 = (Lbp - 50) * (Lbp - 50)
  const Sl = 1 + (0.015 * Lb50) / Math.sqrt(20 + Lb50)
  const Sc = 1 + 0.045 * Cbp
  const Sh = 1 + 0.015 * Cbp * T
  const Rt = -Math.sin(2 * dTheta) * Rc
  const l = dLp / Sl
  const c = dCp / Sc
  const h = dHp / Sh
  return Math.sqrt(l * l + c * c + h * h + Rt * c * h)
}
