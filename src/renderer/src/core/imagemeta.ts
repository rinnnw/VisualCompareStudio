// Parsers for image metadata that matters when comparing (AI-)generated images.

const PNG_SIG = [137, 80, 78, 71, 13, 10, 26, 10]

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

const latin1 = new TextDecoder('latin1')
const utf8 = new TextDecoder('utf-8')

/**
 * Text chunks (tEXt, zTXt, iTXt) of a PNG, keyed by keyword. Stable Diffusion WebUI writes its
 * settings to "parameters", ComfyUI to "prompt" / "workflow". Stops at IEND or the end of `bytes`
 * (so a file head is enough when the chunks precede the image data, as those tools write them).
 */
export async function readPngText(bytes: Uint8Array): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  if (bytes.length < 8 || PNG_SIG.some((b, i) => bytes[i] !== b)) return out
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let pos = 8
  while (pos + 8 <= bytes.length) {
    const len = view.getUint32(pos)
    const type = latin1.decode(bytes.subarray(pos + 4, pos + 8))
    const start = pos + 8
    const end = start + len
    if (end > bytes.length) break
    const data = bytes.subarray(start, end)
    try {
      if (type === 'tEXt') {
        const z = data.indexOf(0)
        out[latin1.decode(data.subarray(0, z))] = latin1.decode(data.subarray(z + 1))
      } else if (type === 'zTXt') {
        const z = data.indexOf(0)
        out[latin1.decode(data.subarray(0, z))] = latin1.decode(await inflate(data.subarray(z + 2)))
      } else if (type === 'iTXt') {
        const z = data.indexOf(0)
        const key = latin1.decode(data.subarray(0, z))
        const compressed = data[z + 1] === 1
        let p = z + 3
        p = data.indexOf(0, p) + 1 // language tag
        p = data.indexOf(0, p) + 1 // translated keyword
        const text = data.subarray(p)
        out[key] = utf8.decode(compressed ? await inflate(text) : text)
      } else if (type === 'IEND') break
    } catch {
      // malformed chunk: skip it
    }
    pos = end + 4 // skip CRC
  }
  return out
}

export interface GenerationInfo {
  source: 'Stable Diffusion WebUI' | 'ComfyUI' | 'NovelAI' | 'Midjourney / other'
  prompt: string | null
  negative: string | null
  /** Settings such as Steps, Sampler, CFG scale, Seed, Model. */
  settings: [string, string][]
  /** Raw text for copying. */
  raw: string
}

/** Splits "a: b, c: \"d, e\", f: g" into pairs, respecting quoted values. */
function splitSettings(line: string): [string, string][] {
  const out: [string, string][] = []
  const re = /\s*([^:,]+):\s*("(?:[^"\\]|\\.)*"|[^,]*)(?:,|$)/g
  for (let m = re.exec(line); m && m[0]; m = re.exec(line)) out.push([m[1].trim(), m[2].trim().replace(/^"|"$/g, '')])
  return out
}

/** Stable Diffusion WebUI / Forge "parameters" text. */
export function parseA1111(text: string): GenerationInfo {
  const lines = text.replace(/\r/g, '').split('\n')
  let settingsIdx = -1
  for (let i = lines.length - 1; i >= 0; i--) {
    if (/^Steps: \d+/.test(lines[i])) {
      settingsIdx = i
      break
    }
  }
  const body = settingsIdx >= 0 ? lines.slice(0, settingsIdx) : lines
  const negIdx = body.findIndex((l) => l.startsWith('Negative prompt:'))
  const prompt = (negIdx >= 0 ? body.slice(0, negIdx) : body).join('\n').trim()
  const negative = negIdx >= 0 ? body.slice(negIdx).join('\n').replace(/^Negative prompt:\s*/, '').trim() : null
  return {
    source: 'Stable Diffusion WebUI',
    prompt: prompt || null,
    negative,
    settings: settingsIdx >= 0 ? splitSettings(lines.slice(settingsIdx).join(', ')) : [],
    raw: text
  }
}

/** ComfyUI "prompt" (API graph): collects text inputs of prompt-encoding nodes and sampler settings. */
export function parseComfy(promptJson: string): GenerationInfo | null {
  let graph: Record<string, { class_type?: string; inputs?: Record<string, unknown> }>
  try {
    graph = JSON.parse(promptJson)
  } catch {
    return null
  }
  const texts: string[] = []
  const settings: [string, string][] = []
  for (const node of Object.values(graph)) {
    const inputs = node.inputs ?? {}
    const cls = node.class_type ?? ''
    if (/TextEncode|Prompt/i.test(cls)) {
      for (const k of ['text', 'text_g', 'text_l', 'prompt']) if (typeof inputs[k] === 'string' && inputs[k]) texts.push(inputs[k] as string)
    }
    if (/Sampler/i.test(cls)) {
      for (const k of ['seed', 'noise_seed', 'steps', 'cfg', 'sampler_name', 'scheduler', 'denoise'])
        if (inputs[k] !== undefined && typeof inputs[k] !== 'object') settings.push([k, String(inputs[k])])
    }
    if (/CheckpointLoader|UNETLoader/i.test(cls)) {
      const name = inputs['ckpt_name'] ?? inputs['unet_name']
      if (typeof name === 'string') settings.push(['model', name])
    }
  }
  return {
    source: 'ComfyUI',
    prompt: texts[0] ?? null,
    negative: texts.length > 1 ? texts.slice(1).join('\n---\n') : null,
    settings,
    raw: promptJson
  }
}

/** Finds generation parameters in PNG text chunks or an EXIF/XMP description / user comment. */
export function findGeneration(pngText: Record<string, string>, exif: Record<string, unknown> | null): GenerationInfo | null {
  if (pngText['parameters']) return parseA1111(pngText['parameters'])
  if (pngText['prompt']) {
    const c = parseComfy(pngText['prompt'])
    if (c) return c
  }
  if (pngText['Comment'] && pngText['Software']?.includes('NovelAI')) {
    try {
      const c = JSON.parse(pngText['Comment']) as { prompt?: string; uc?: string; steps?: number; scale?: number; seed?: number; sampler?: string }
      return {
        source: 'NovelAI',
        prompt: pngText['Description'] ?? c.prompt ?? null,
        negative: c.uc ?? null,
        settings: (['steps', 'scale', 'seed', 'sampler'] as const).filter((k) => c[k] !== undefined).map((k) => [k, String(c[k])]),
        raw: pngText['Comment']
      }
    } catch {
      // fall through
    }
  }
  const comment = exif?.['UserComment'] ?? exif?.['userComment'] ?? exif?.['ImageDescription'] ?? exif?.['description']
  const text = typeof comment === 'string' ? comment : comment instanceof Uint8Array ? decodeUserComment(comment) : null
  if (text && /Steps: \d+/.test(text)) return parseA1111(text)
  if (text && text.length > 20) return { source: 'Midjourney / other', prompt: text, negative: null, settings: [], raw: text }
  return null
}

/** EXIF UserComment: 8-byte charset header ("ASCII\0\0\0", "UNICODE\0") followed by the text. */
export function decodeUserComment(bytes: Uint8Array): string {
  const head = latin1.decode(bytes.subarray(0, 8))
  const body = bytes.subarray(8)
  if (head.startsWith('UNICODE')) {
    // The spec says UCS-2 in the file's byte order; writers disagree. ASCII-range text decoded
    // with the wrong order turns into code units whose low byte is zero, so pick the other order.
    const be = new TextDecoder('utf-16be').decode(body)
    const wrong = [...be.slice(0, 64)].filter((ch) => (ch.charCodeAt(0) & 0xff) === 0).length
    return (wrong > be.slice(0, 64).length / 2 ? new TextDecoder('utf-16le').decode(body) : be).replace(/\0+$/, '')
  }
  return utf8.decode(body).replace(/\0+$/, '')
}

export interface Histogram {
  r: Uint32Array
  g: Uint32Array
  b: Uint32Array
  l: Uint32Array
  /** Number of opaque pixels counted. */
  count: number
  /** Share of pixels with luma at 0 / 255 (crushed shadows / blown highlights). */
  clippedLow: number
  clippedHigh: number
  meanLuma: number
}

/** 256-bin histograms of R, G, B and Rec.709 luma over pixels with alpha > 0. */
export function histogram(rgba: Uint8ClampedArray): Histogram {
  const r = new Uint32Array(256)
  const g = new Uint32Array(256)
  const b = new Uint32Array(256)
  const l = new Uint32Array(256)
  let count = 0
  let sum = 0
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] === 0) continue
    r[rgba[i]]++
    g[rgba[i + 1]]++
    b[rgba[i + 2]]++
    const y = Math.round(0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2])
    l[y]++
    sum += y
    count++
  }
  return { r, g, b, l, count, clippedLow: count ? l[0] / count : 0, clippedHigh: count ? l[255] / count : 0, meanLuma: count ? sum / count : 0 }
}

/** SVG path (filled area) of a histogram channel in a 256×`h` box, scaled to `max`. */
export function histogramPath(bins: Uint32Array, max: number, h: number): string {
  if (max <= 0) return `M0 ${h}H256Z`
  let d = `M0 ${h}`
  for (let i = 0; i < 256; i++) {
    const y = h - Math.min(1, bins[i] / max) * h
    d += `L${i} ${y.toFixed(1)}L${i + 1} ${y.toFixed(1)}`
  }
  return `${d}L256 ${h}Z`
}
