/**
 * LPIPS on the native onnxruntime (multithreaded CPU): about 4× faster than the WebAssembly build
 * per core, and it uses every core (a 1080p pair: ~0.3 s on 4 cores instead of ~4 s). Runs in a
 * utility process (lpips-process.ts); kept separate so the tests can run it directly.
 */
import * as ort from 'onnxruntime-node'
import { LPIPS_MIN_SIDE, toLpipsInput } from '../shared/lpipsInput'

export interface NativeLpips {
  /** Distance between two same-sized RGBA images. NaN when they are too small. */
  distance(a: Uint8Array, b: Uint8Array, w: number, h: number): Promise<number>
  release(): Promise<void>
}

/**
 * onnxruntime's memory arena grows in power-of-two blocks (and memory patterns plan one block for
 * all intermediates). Above ~8 MP that becomes a single allocation of 2 GB or more, which
 * Electron's allocator refuses by killing the process. So larger images use a second session
 * that allocates every tensor at its exact size: slower to allocate (fresh pages every run), but
 * the arena's speed matters most for the many smaller frames of video metrics anyway.
 */
export const ARENA_MAX_PIXELS = 2560 * 1600

export async function createNativeLpips(model: string | Uint8Array): Promise<NativeLpips> {
  const base: ort.InferenceSession.SessionOptions = { executionProviders: ['cpu'], graphOptimizationLevel: 'all' }
  const open = (opts: ort.InferenceSession.SessionOptions): Promise<ort.InferenceSession> =>
    typeof model === 'string' ? ort.InferenceSession.create(model, opts) : ort.InferenceSession.create(model, opts)
  const small = await open(base)
  let large: Promise<ort.InferenceSession> | null = null
  return {
    async distance(a, b, w, h) {
      if (w < LPIPS_MIN_SIDE || h < LPIPS_MIN_SIDE) return NaN
      const session = w * h <= ARENA_MAX_PIXELS ? small : await (large ??= open({ ...base, enableCpuMemArena: false, enableMemPattern: false }))
      const ta = new ort.Tensor('float32', toLpipsInput(a, w, h), [1, 3, h, w])
      const tb = new ort.Tensor('float32', toLpipsInput(b, w, h), [1, 3, h, w])
      const out = await session.run({ a: ta, b: tb })
      return Number((out['distance'].data as Float32Array)[0])
    },
    async release() {
      await small.release()
      if (large) await (await large).release()
    }
  }
}
