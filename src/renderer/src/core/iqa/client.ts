import type { IqaRequest, IqaResponse } from './iqa.worker'
import IqaWorker from './iqa.worker?worker&inline'
import { t as tr } from '../../../../shared/i18n'

/**
 * Main-thread side of the IQA worker (NIQE, LPIPS). One shared worker; callers group their
 * requests in a generation and cancel it when the input changes (new frame, new sample).
 */
class IqaClient {
  private worker: Worker | null = null
  private jobs = new Map<number, { resolve: (v: number) => void; reject: (e: Error) => void }>()
  private nextJob = 1
  private generation = 0
  private assets: Promise<void> | null = null
  /**
   * Native LPIPS (utility process). If it fails before ever working (it can't load), the
   * WebAssembly copy in the worker takes over for good; a later failure only reroutes that request.
   */
  private native = true
  private nativeWorked = false
  private nativeBusy = 0
  private nativeWaiting: (() => void)[] = []

  /** LPIPS needs the model file, which only the desktop app ships. */
  get lpipsAvailable(): boolean {
    return !!window.vcs
  }

  private get w(): Worker {
    if (!this.worker) {
      this.worker = new IqaWorker()
      this.worker.onmessage = (e: MessageEvent<IqaResponse>) => {
        const j = this.jobs.get(e.data.job)
        if (!j) return
        this.jobs.delete(e.data.job)
        if ('error' in e.data) j.reject(new Error(e.data.error))
        else j.resolve(e.data.value)
      }
    }
    return this.worker
  }

  /** Starts a new generation, dropping work still queued from earlier ones. */
  newGeneration(): number {
    this.generation++
    // native requests still waiting for a slot see the new generation and drop themselves
    for (const wake of this.nativeWaiting.splice(0)) wake()
    this.w.postMessage({ type: 'cancel', generation: this.generation } satisfies IqaRequest)
    return this.generation
  }

  private send(msg: IqaRequest, transfer: ArrayBuffer[]): Promise<number> {
    return new Promise((resolve, reject) => {
      this.jobs.set((msg as { job: number }).job, { resolve, reject })
      this.w.postMessage(msg, transfer)
    })
  }

  niqe(rgba: Uint8ClampedArray<ArrayBuffer>, w: number, h: number, generation = this.generation): Promise<number> {
    const buf = rgba.buffer
    return this.send({ type: 'niqe', job: this.nextJob++, generation, rgba: buf, w, h }, [buf])
  }

  async lpips(a: Uint8ClampedArray<ArrayBuffer>, b: Uint8ClampedArray<ArrayBuffer>, w: number, h: number, generation = this.generation): Promise<number> {
    if (this.native && window.vcs?.lpips) {
      try {
        const v = await this.nativeLpips(a, b, w, h, generation)
        this.nativeWorked = true
        return v
      } catch (e) {
        if (e instanceof Error && e.message === 'cancelled') throw e
        console.warn('Native LPIPS failed, using WebAssembly:', e)
        if (!this.nativeWorked) this.native = false
      }
    }
    await this.loadAssets()
    return this.send({ type: 'lpips', job: this.nextJob++, generation, a: a.buffer, b: b.buffer, w, h }, [a.buffer, b.buffer])
  }

  /**
   * At most two requests at the main process (one computing, one being copied over); the rest
   * wait here, so a new generation can drop them before they are sent.
   */
  private async nativeLpips(a: Uint8ClampedArray<ArrayBuffer>, b: Uint8ClampedArray<ArrayBuffer>, w: number, h: number, generation: number): Promise<number> {
    while (this.nativeBusy >= 2) {
      await new Promise<void>((wake) => this.nativeWaiting.push(wake))
      if (generation < this.generation) {
        this.nativeWaiting.shift()?.()
        throw new Error('cancelled')
      }
    }
    if (generation < this.generation) throw new Error('cancelled')
    this.nativeBusy++
    try {
      return await window.vcs!.lpips(a.buffer, b.buffer, w, h)
    } finally {
      this.nativeBusy--
      this.nativeWaiting.shift()?.()
    }
  }

  private loadAssets(): Promise<void> {
    if (!this.lpipsAvailable) return Promise.reject(new Error(tr('importing.lpipsDesktop')))
    this.assets ??= window.vcs!.iqaAssets().then(({ model, wasm }) => {
      this.w.postMessage({ type: 'assets', model, wasm } satisfies IqaRequest, [model, wasm])
    })
    this.assets.catch(() => (this.assets = null))
    return this.assets
  }
}

export const iqa = new IqaClient()

/**
 * Where an aligned target has no data (alpha 0), copies the reference so those pixels add no
 * distance — the same treatment SSIM gets.
 */
export function fillUncovered(ref: Uint8ClampedArray, target: Uint8ClampedArray): void {
  for (let i = 0; i < target.length; i += 4) {
    if (target[i + 3] > 0) continue
    target[i] = ref[i]
    target[i + 1] = ref[i + 1]
    target[i + 2] = ref[i + 2]
    target[i + 3] = 255
  }
}
