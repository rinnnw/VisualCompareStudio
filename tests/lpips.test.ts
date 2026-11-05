import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import * as ort from 'onnxruntime-web'
import { Lpips } from '../src/renderer/src/core/iqa/lpips'
import { loadPng, reference } from './iqa-util'

const MODEL = join(__dirname, '../resources/models/lpips_alex_v0.1.onnx')

describe('LPIPS matches the lpips package', () => {
  it('on every fixture pair', async () => {
    ort.env.wasm.numThreads = 1
    const net = await Lpips.create(ort, readFileSync(MODEL))
    for (const [pair, expected] of Object.entries(reference.lpips)) {
      const [ra, rb] = pair.split('|')
      const a = loadPng(ra)
      const b = loadPng(rb)
      const t0 = performance.now()
      const v = await net.distance(a.data, b.data, a.width, a.height)
      console.log(pair, v.toFixed(6), expected.toFixed(6), `${(performance.now() - t0).toFixed(0)} ms`)
      expect(Math.abs(v - expected)).toBeLessThan(1e-4)
    }
    await net.release()
  }, 120_000)
})
