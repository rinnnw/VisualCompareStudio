import { describe, expect, it } from 'vitest'
import { deflateSync } from 'node:zlib'
import { decodeUserComment, findGeneration, histogram, histogramPath, parseA1111, parseComfy, readPngText } from '../src/renderer/src/core/imagemeta'

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length)
  new DataView(out.buffer).setUint32(0, data.length)
  out.set(new TextEncoder().encode(type), 4)
  out.set(data, 8)
  return out // CRC left as zeros; the parser does not check it
}
const enc = (s: string): Uint8Array => new TextEncoder().encode(s)
const cat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) (out.set(p, o), (o += p.length))
  return out
}

const A1111 = `masterpiece, a cat in a hat
second line of prompt
Negative prompt: blurry, lowres
Steps: 28, Sampler: DPM++ 2M Karras, CFG scale: 7, Seed: 1234567, Size: 832x1216, Model hash: abc123, Model: sdxl_base, Lora hashes: "foo: 1a2b, bar: 3c4d", Version: v1.9.4`

describe('readPngText', () => {
  it('reads tEXt, zTXt and iTXt chunks', async () => {
    const png = cat(
      new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', new Uint8Array(13)),
      chunk('tEXt', cat(enc('parameters'), new Uint8Array([0]), enc(A1111))),
      chunk('zTXt', cat(enc('Comment'), new Uint8Array([0, 0]), new Uint8Array(deflateSync(Buffer.from('zipped text'))))),
      chunk('iTXt', cat(enc('Title'), new Uint8Array([0, 0, 0]), enc('zh'), new Uint8Array([0]), new Uint8Array([0]), enc('标题 ✓'))),
      chunk('IEND', new Uint8Array(0))
    )
    const t = await readPngText(png)
    expect(t['parameters']).toBe(A1111)
    expect(t['Comment']).toBe('zipped text')
    expect(t['Title']).toBe('标题 ✓')
  })

  it('ignores non-PNG data', async () => {
    expect(await readPngText(enc('GIF89a....'))).toEqual({})
  })
})

describe('parseA1111', () => {
  it('splits prompt, negative prompt and settings', () => {
    const g = parseA1111(A1111)
    expect(g.prompt).toBe('masterpiece, a cat in a hat\nsecond line of prompt')
    expect(g.negative).toBe('blurry, lowres')
    expect(Object.fromEntries(g.settings)).toMatchObject({
      Steps: '28',
      Sampler: 'DPM++ 2M Karras',
      'CFG scale': '7',
      Seed: '1234567',
      Model: 'sdxl_base',
      'Lora hashes': 'foo: 1a2b, bar: 3c4d'
    })
  })
})

describe('parseComfy', () => {
  it('collects prompts, sampler settings and the model', () => {
    const graph = {
      '3': { class_type: 'KSampler', inputs: { seed: 42, steps: 20, cfg: 8, sampler_name: 'euler', model: ['4', 0] } },
      '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'flux1-dev.safetensors' } },
      '6': { class_type: 'CLIPTextEncode', inputs: { text: 'a red fox' } },
      '7': { class_type: 'CLIPTextEncode', inputs: { text: 'ugly' } }
    }
    const g = parseComfy(JSON.stringify(graph))!
    expect(g.prompt).toBe('a red fox')
    expect(g.negative).toBe('ugly')
    expect(Object.fromEntries(g.settings)).toMatchObject({ seed: '42', steps: '20', cfg: '8', sampler_name: 'euler', model: 'flux1-dev.safetensors' })
  })
})

describe('findGeneration', () => {
  it('prefers PNG parameters, then EXIF user comments', () => {
    expect(findGeneration({ parameters: A1111 }, null)?.source).toBe('Stable Diffusion WebUI')
    const uc = cat(enc('ASCII\0\0\0'), enc(A1111))
    expect(findGeneration({}, { UserComment: uc })?.prompt).toContain('a cat in a hat')
    expect(findGeneration({}, null)).toBeNull()
  })
  it('decodes UNICODE user comments', () => {
    const body = Buffer.from('Steps: 5', 'utf16le')
    const swapped = Buffer.alloc(body.length)
    for (let i = 0; i < body.length; i += 2) (swapped[i] = body[i + 1], (swapped[i + 1] = body[i]))
    expect(decodeUserComment(cat(enc('UNICODE\0'), new Uint8Array(swapped)))).toBe('Steps: 5')
    expect(decodeUserComment(cat(enc('UNICODE\0'), new Uint8Array(body)))).toBe('Steps: 5')
  })
})

describe('histogram', () => {
  it('counts opaque pixels per channel and clipping', () => {
    const px = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 255, 9, 9, 9, 0])
    const h = histogram(px)
    expect(h.count).toBe(3)
    expect(h.r[255]).toBe(2)
    expect(h.l[255]).toBe(1)
    expect(h.l[0]).toBe(1)
    expect(h.clippedHigh).toBeCloseTo(1 / 3)
    expect(h.l[54]).toBe(1) // pure red: 0.2126 * 255
  })
  it('draws a closed area path', () => {
    const bins = new Uint32Array(256)
    bins[10] = 4
    const d = histogramPath(bins, 4, 50)
    expect(d.startsWith('M0 50')).toBe(true)
    expect(d).toContain('L10 0.0L11 0.0')
    expect(d.endsWith('Z')).toBe(true)
  })
})
