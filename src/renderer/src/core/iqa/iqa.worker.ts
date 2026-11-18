/// <reference lib="webworker" />
import * as ort from 'onnxruntime-web/wasm'
import { niqe } from './niqe'
import { Lpips } from './lpips'
import { t as tr } from '../../../../shared/i18n'

/** Messages to the IQA worker. Tasks run one at a time; `cancel` drops queued tasks of older generations. */
export type IqaRequest =
  | { type: 'assets'; model: ArrayBuffer; wasm: ArrayBuffer }
  | { type: 'cancel'; generation: number }
  | { type: 'niqe'; job: number; generation: number; rgba: ArrayBuffer; w: number; h: number }
  | { type: 'lpips'; job: number; generation: number; a: ArrayBuffer; b: ArrayBuffer; w: number; h: number }

export type IqaResponse = { job: number; value: number } | { job: number; error: string }

let assets: { model: ArrayBuffer; wasm: ArrayBuffer } | null = null
let net: Promise<Lpips> | null = null
let minGeneration = 0
let chain: Promise<void> = Promise.resolve()

function lpipsNet(): Promise<Lpips> {
  if (!assets) return Promise.reject(new Error(tr('importing.lpipsNotLoaded')))
  if (!net) {
    ort.env.wasm.wasmBinary = assets.wasm
    ort.env.wasm.numThreads = 1
    ort.env.wasm.proxy = false
    ort.env.logLevel = 'error'
    net = Lpips.create(ort, assets.model)
    net.catch(() => (net = null))
  }
  return net
}

const post = (r: IqaResponse): void => (self as unknown as Worker).postMessage(r)

self.onmessage = (e: MessageEvent<IqaRequest>) => {
  const m = e.data
  if (m.type === 'assets') {
    assets = { model: m.model, wasm: m.wasm }
    return
  }
  if (m.type === 'cancel') {
    minGeneration = Math.max(minGeneration, m.generation)
    return
  }
  chain = chain.then(async () => {
    if (m.generation < minGeneration) return post({ job: m.job, error: 'cancelled' })
    try {
      if (m.type === 'niqe') post({ job: m.job, value: niqe(new Uint8ClampedArray(m.rgba), m.w, m.h) })
      else post({ job: m.job, value: await (await lpipsNet()).distance(new Uint8ClampedArray(m.a), new Uint8ClampedArray(m.b), m.w, m.h) })
    } catch (err) {
      post({ job: m.job, error: err instanceof Error ? err.message : String(err) })
    }
  })
}
