/**
 * LPIPS (Zhang et al., "The Unreasonable Effectiveness of Deep Features as a Perceptual Metric",
 * 2018), AlexNet backbone with the v0.1 linear layers — the configuration most papers report
 * (`lpips.LPIPS(net='alex')`). The model (resources/models/lpips_alex_v0.1.onnx) was exported
 * from the official package and checked against it. Lower is better.
 *
 * The desktop app normally runs it natively (src/main/lpips-process.ts, many times faster); this
 * WebAssembly version is the fallback when the native runtime can't load.
 */
import type { InferenceSession, Tensor } from 'onnxruntime-web'
import { LPIPS_MIN_SIDE, toLpipsInput } from '../../../../shared/lpipsInput'

type Ort = typeof import('onnxruntime-web')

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
