/**
 * Entry of the LPIPS utility process (started by lpips-service.ts). Requests are handled one at
 * a time, each using every core.
 */
import { createNativeLpips, type NativeLpips } from './lpips-native'

export type LpipsProcessRequest = { id: number; a: Uint8Array | ArrayBuffer; b: Uint8Array | ArrayBuffer; w: number; h: number }
export type LpipsProcessResponse = { id: number; value: number } | { id: number; error: string }

const parent = process.parentPort
let net: Promise<NativeLpips> | null = null
let chain: Promise<void> = Promise.resolve()

const bytes = (x: Uint8Array | ArrayBuffer): Uint8Array => (x instanceof Uint8Array ? x : new Uint8Array(x))

parent.on('message', (e: Electron.MessageEvent) => {
  const m = e.data as LpipsProcessRequest
  chain = chain.then(async () => {
    try {
      net ??= createNativeLpips(process.env['VCS_LPIPS_MODEL']!)
      const value = await (await net).distance(bytes(m.a), bytes(m.b), m.w, m.h)
      parent.postMessage({ id: m.id, value } satisfies LpipsProcessResponse)
    } catch (err) {
      parent.postMessage({ id: m.id, error: err instanceof Error ? err.message : String(err) } satisfies LpipsProcessResponse)
    }
  })
})
