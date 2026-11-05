/**
 * LPIPS (Zhang et al., "The Unreasonable Effectiveness of Deep Features as a Perceptual Metric",
 * 2018), AlexNet backbone with the v0.1 linear layers — the configuration most papers report
 * (`lpips.LPIPS(net='alex')`). The network runs in onnxruntime-web (WebAssembly); the model
 * (resources/models/lpips_alex_v0.1.onnx) was exported from the official package and checked
 * against it. Lower is better.
 */
import type { InferenceSession, Tensor } from 'onnxruntime-web'

type Ort = typeof import('onnxruntime-web')

/** RGBA 8-bit → float32 NCHW in [−1, 1], the network's input. */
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

export class Lpips {
  private constructor(
    private readonly ort: Ort,
    private readonly session: InferenceSession
  ) {}

  static async create(ort: Ort, model: ArrayBuffer | Uint8Array): Promise<Lpips> {
    const session = await ort.InferenceSession.create(model instanceof Uint8Array ? model : new Uint8Array(model), {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all'
    })
    return new Lpips(ort, session)
  }

  /** Distance between two same-sized RGBA images. NaN when they are too small. */
  async distance(a: ArrayLike<number>, b: ArrayLike<number>, w: number, h: number): Promise<number> {
    if (w < LPIPS_MIN_SIDE || h < LPIPS_MIN_SIDE) return NaN
    const ta: Tensor = new this.ort.Tensor('float32', toLpipsInput(a, w, h), [1, 3, h, w])
    const tb: Tensor = new this.ort.Tensor('float32', toLpipsInput(b, w, h), [1, 3, h, w])
    try {
      const out = await this.session.run({ a: ta, b: tb })
      return Number((out.distance.data as Float32Array)[0])
    } finally {
      ta.dispose()
      tb.dispose()
    }
  }

  async release(): Promise<void> {
    await this.session.release()
  }
}
