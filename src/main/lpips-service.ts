import { app, utilityProcess, type UtilityProcess } from 'electron'
import { join } from 'node:path'
import type { LpipsProcessRequest, LpipsProcessResponse } from './lpips-process'

/** The LPIPS model, shipped under resources/models. */
export function lpipsModelPath(): string {
  return app.isPackaged ? join(process.resourcesPath, 'models', 'lpips_alex_v0.1.onnx') : join(app.getAppPath(), 'resources/models/lpips_alex_v0.1.onnx')
}

/** Frees the network's memory (hundreds of MB for large images) when LPIPS isn't used for a while. */
const IDLE_MS = 90_000

/**
 * Runs LPIPS in a utility process (src/main/lpips-process.ts) with the native onnxruntime. The
 * process starts on first use and exits when idle. If it can't start or crashes, requests fail
 * and the renderer falls back to its WebAssembly copy.
 */
export class LpipsService {
  private child: UtilityProcess | null = null
  private pending = new Map<number, { resolve: (v: number) => void; reject: (e: Error) => void }>()
  private nextId = 1
  private idle: NodeJS.Timeout | null = null

  distance(a: Uint8Array | ArrayBuffer, b: Uint8Array | ArrayBuffer, w: number, h: number): Promise<number> {
    const child = this.process()
    if (this.idle) clearTimeout(this.idle)
    this.idle = null
    return new Promise((resolve, reject) => {
      const id = this.nextId++
      this.pending.set(id, { resolve, reject })
      child.postMessage({ id, a, b, w, h } satisfies LpipsProcessRequest)
    })
  }

  dispose(): void {
    this.child?.kill()
    this.child = null
  }

  private process(): UtilityProcess {
    if (this.child) return this.child
    const child = utilityProcess.fork(join(__dirname, 'lpips-process.js'), [], {
      serviceName: 'VisualCompare LPIPS',
      env: { ...process.env, VCS_LPIPS_MODEL: lpipsModelPath() }
    })
    child.on('message', (r: LpipsProcessResponse) => {
      const p = this.pending.get(r.id)
      if (!p) return
      this.pending.delete(r.id)
      if ('error' in r) p.reject(new Error(r.error))
      else p.resolve(r.value)
      if (!this.pending.size) this.scheduleIdle()
    })
    child.on('exit', (code) => {
      if (this.child === child) this.child = null
      for (const p of this.pending.values()) p.reject(new Error(`LPIPS process exited (${code})`))
      this.pending.clear()
    })
    this.child = child
    return child
  }

  private scheduleIdle(): void {
    if (this.idle) clearTimeout(this.idle)
    this.idle = setTimeout(() => {
      if (!this.pending.size) this.dispose()
    }, IDLE_MS)
  }
}
