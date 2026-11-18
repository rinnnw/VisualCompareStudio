import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import * as ort from 'onnxruntime-web'
import { createNativeLpips } from '../src/main/lpips-native'
import { Lpips } from '../src/renderer/src/core/iqa/lpips'
import { loadPng, reference } from './iqa-util'

const MODEL = join(__dirname, '../resources/models/lpips_alex_v0.1.onnx')

describe('native LPIPS (the desktop app’s default)', () => {
  it('matches the lpips package and the WebAssembly fallback on every fixture pair', async () => {
    ort.env.wasm.numThreads = 1
    const native = await createNativeLpips(MODEL)
    const wasm = await Lpips.create(ort, readFileSync(MODEL))
    for (const [pair, expected] of Object.entries(reference.lpips)) {
      const [ra, rb] = pair.split('|')
      const a = loadPng(ra)
      const b = loadPng(rb)
      const v = await native.distance(a.data, b.data, a.width, a.height)
      const fallback = await wasm.distance(a.data, b.data, a.width, a.height)
      // measured: within 6e-8 of the lpips package
      expect(Math.abs(v - expected)).toBeLessThan(1e-6)
      expect(Math.abs(v - fallback)).toBeLessThan(1e-5)
    }
    expect(Number.isNaN(await native.distance(new Uint8Array(16 * 16 * 4), new Uint8Array(16 * 16 * 4), 16, 16))).toBe(true)
    await native.release()
    await wasm.release()
  }, 120_000)
})
