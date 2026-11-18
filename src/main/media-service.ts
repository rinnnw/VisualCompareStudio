import { app, net, protocol } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, open, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { choosePlan, DIRECT_IMAGE_EXT, ffmpegArgs, HEIF_EXT, imageConvertArgs, imagePlan, proxyArgs } from './probe'
import { probe, runFfmpeg } from './ffmpeg'
import type { JobProgress, PrepareOptions, PreparedMedia, ProbeInfo } from '../shared/media-types'
import { t as tr } from '../shared/i18n'

export const MEDIA_SCHEME = 'vcs-media'
const CACHE_VERSION = 'v2'
const MAX_DOWNLOAD_BYTES = 4 * 1024 ** 3

/** Probe result for images loaded straight by the browser (SVG, AVIF, ICO) without ffmpeg. */
function browserImageProbe(): ProbeInfo {
  return {
    container: 'image', duration: 0, hasVideo: true, hasAudio: false, videoCodec: null, audioCodec: null, pixFmt: null,
    width: 0, height: 0, fps: null, bitDepth: 8, colorRange: null, colorSpace: null, rotation: 0, isImage: true
  }
}
const CACHE_MAX_AGE_MS = 7 * 24 * 3600 * 1000

/** Must run before app `ready`: lets the renderer stream (with Range requests) from our scheme. */
export function registerMediaScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: MEDIA_SCHEME, privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true } }
  ])
}

const MIME: Record<string, string> = {
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.bmp': 'image/bmp', '.avif': 'image/avif'
}

/**
 * Serves files to the renderer. Only paths the user explicitly opened (and our cached derivatives)
 * are allow-listed, so a compromised renderer cannot read arbitrary files.
 */
export class MediaService {
  private allowed = new Map<string, string>() // token -> absolute path
  private byPath = new Map<string, string>() // absolute path -> token
  private inflight = new Map<string, Promise<PreparedMedia>>()
  /** Original files the user opened (or we stored for them); only these can be read raw. */
  private originals = new Set<string>()
  private cacheDir = join(app.getPath('userData'), 'media-cache')

  constructor(private emitProgress: (p: JobProgress) => void) {}

  async init(): Promise<void> {
    await mkdir(this.cacheDir, { recursive: true })
    void this.pruneCache()
    protocol.handle(MEDIA_SCHEME, (req) => this.handle(req))
  }

  /** Returns the URL serving `path`, allow-listing it. */
  urlFor(path: string): string {
    let token = this.byPath.get(path)
    if (!token) {
      token = randomUUID()
      this.byPath.set(path, token)
      this.allowed.set(token, path)
    }
    return `${MEDIA_SCHEME}://file/${token}/${encodeURIComponent(basename(path))}`
  }

  prepare(path: string, opts: PrepareOptions = {}): Promise<PreparedMedia> {
    const key = `${path}|${opts.forceTranscode ? 't' : ''}`
    let p = this.inflight.get(key)
    if (!p) {
      p = this.doPrepare(path, opts).finally(() => this.inflight.delete(key))
      this.inflight.set(key, p)
    }
    return p
  }

  private async doPrepare(path: string, opts: PrepareOptions): Promise<PreparedMedia> {
    const st = await stat(path)
    this.originals.add(path)
    if (DIRECT_IMAGE_EXT.test(path)) {
      return { path, playPath: path, url: this.urlFor(path), size: st.size, plan: 'direct', probe: browserImageProbe() }
    }
    if (HEIF_EXT.test(path)) {
      const out = await this.cached(path, st, 'heif-png', async (tmp) => {
        // Loaded lazily: the wasm decoder is only needed for HEIF files.
        const { default: convert } = await import('heic-convert')
        await writeFile(tmp, Buffer.from(await convert({ buffer: await readFile(path), format: 'PNG' })))
      }, '.png')
      const info = await probe(out)
      return { path, playPath: out, url: this.urlFor(out), size: st.size, plan: 'convert', probe: { ...info, container: 'heif', videoCodec: 'hevc' } }
    }
    const info = await probe(path)
    if (!info.hasVideo) throw new Error(tr('main.noVideo'))
    if (info.isImage) {
      if (imagePlan(info) === 'direct') {
        return { path, playPath: path, url: this.urlFor(path), size: st.size, plan: 'direct', probe: info }
      }
      const out = await this.cached(path, st, 'image-png', (tmp) => runFfmpeg(imageConvertArgs(path, tmp, info), { duration: 0 }), '.png')
      return { path, playPath: out, url: this.urlFor(out), size: st.size, plan: 'convert', probe: info }
    }
    const plan = choosePlan(info, opts.forceTranscode)
    if (plan === 'direct') {
      return { path, playPath: path, url: this.urlFor(path), size: st.size, plan, probe: info }
    }
    const out = await this.cached(path, st, plan, (tmp) =>
      runFfmpeg(ffmpegArgs(plan, path, tmp, info), {
        duration: info.duration,
        onProgress: (f) =>
          this.emitProgress({ jobId: path, progress: f, label: tr(plan === 'remux' ? 'main.remuxing' : 'main.transcoding', { name: basename(path) }) })
      })
    )
    this.emitProgress({ jobId: path, progress: 1, label: '' })
    return { path, playPath: out, url: this.urlFor(out), size: st.size, plan, probe: info }
  }

  /** Low-resolution proxy for smooth playback of many tracks at once. */
  async createProxy(path: string): Promise<PreparedMedia> {
    const st = await stat(path)
    const info = await probe(path)
    const out = await this.cached(path, st, 'proxy540', (tmp) =>
      runFfmpeg(proxyArgs(path, tmp, info), {
        duration: info.duration,
        onProgress: (f) => this.emitProgress({ jobId: `proxy:${path}`, progress: f, label: tr('main.proxying', { name: basename(path) }) })
      })
    )
    this.emitProgress({ jobId: `proxy:${path}`, progress: 1, label: '' })
    return { path, playPath: out, url: this.urlFor(out), size: st.size, plan: 'transcode', probe: info }
  }

  /** First bytes of an opened file (metadata: EXIF, ICC, PNG text chunks). */
  async readHead(path: string, maxBytes: number): Promise<ArrayBuffer> {
    if (!this.originals.has(path)) throw new Error('not an opened file')
    const n = Math.max(0, Math.min(maxBytes, 8 << 20))
    const fh = await open(path, 'r')
    try {
      const buf = Buffer.alloc(n)
      const { bytesRead } = await fh.read(buf, 0, n, 0)
      return buf.buffer.slice(buf.byteOffset, buf.byteOffset + bytesRead)
    } finally {
      await fh.close()
    }
  }

  /** Writes data that has no file on disk (clipboard, drag from a browser) into the cache. */
  async saveTemp(data: ArrayBuffer, name: string): Promise<string> {
    const buf = Buffer.from(data)
    const hash = createHash('sha1').update(buf).digest('hex').slice(0, 16)
    const dir = join(this.cacheDir, 'pasted')
    await mkdir(dir, { recursive: true })
    const out = join(dir, `${hash}-${safeName(name)}`)
    await writeFile(out, buf)
    return out
  }

  /** Downloads an http(s) URL into the cache (with progress), returning the local path. */
  async download(url: string): Promise<{ path: string; name: string }> {
    const u = new URL(url)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error(tr('main.onlyHttp'))
    const res = await net.fetch(u.toString(), { redirect: 'follow' })
    if (!res.ok || !res.body) throw new Error(tr('main.downloadFailed', { status: res.status }))
    const total = Number(res.headers.get('content-length') ?? 0)
    if (total > MAX_DOWNLOAD_BYTES) throw new Error(tr('main.tooLarge'))
    const type = res.headers.get('content-type') ?? ''
    let name = decodeURIComponent(basename(u.pathname)) || 'download'
    if (!extname(name)) name += extFromType(type)
    const dir = join(this.cacheDir, 'downloads')
    await mkdir(dir, { recursive: true })
    const out = join(dir, `${createHash('sha1').update(url).digest('hex').slice(0, 12)}-${safeName(name)}`)
    const tmp = `${out}.partial`
    let received = 0
    const jobId = `dl:${url}`
    const reader = Readable.fromWeb(res.body as never)
    reader.on('data', (chunk: Buffer) => {
      received += chunk.length
      if (received > MAX_DOWNLOAD_BYTES) reader.destroy(new Error(tr('main.tooLarge')))
      this.emitProgress({ jobId, progress: total ? received / total : -1, label: tr('main.downloading', { name }) })
    })
    try {
      await pipeline(reader, createWriteStream(tmp))
      await rename(tmp, out)
    } catch (e) {
      await rm(tmp, { force: true })
      throw e
    } finally {
      this.emitProgress({ jobId, progress: 1, label: '' })
    }
    return { path: out, name }
  }

  private async cached(
    path: string,
    st: { size: number; mtimeMs: number },
    kind: string,
    produce: (tmpPath: string) => Promise<void>,
    ext = '.mp4'
  ): Promise<string> {
    const hash = createHash('sha1').update(`${CACHE_VERSION}|${kind}|${path}|${st.size}|${st.mtimeMs}`).digest('hex').slice(0, 20)
    const out = join(this.cacheDir, `${hash}${ext}`)
    try {
      await stat(out)
      return out
    } catch {
      // not cached yet
    }
    const tmp = join(this.cacheDir, `${hash}.${process.pid}.partial${ext}`)
    try {
      await produce(tmp)
      await rename(tmp, out)
    } catch (e) {
      await rm(tmp, { force: true })
      throw e
    }
    return out
  }

  private async pruneCache(): Promise<void> {
    try {
      const now = Date.now()
      for (const name of await readdir(this.cacheDir)) {
        const p = join(this.cacheDir, name)
        const s = await stat(p)
        if (s.isDirectory()) continue
        if (name.includes('.partial') || now - s.atimeMs > CACHE_MAX_AGE_MS) await rm(p, { force: true })
      }
    } catch {
      // best effort
    }
  }

  private async handle(req: Request): Promise<Response> {
    const url = new URL(req.url)
    const token = url.pathname.split('/')[1] ?? ''
    const path = this.allowed.get(token)
    if (!path) return new Response('Not found', { status: 404 })
    let size: number
    try {
      size = (await stat(path)).size
    } catch {
      return new Response('Not found', { status: 404 })
    }
    const type = MIME[extname(path).toLowerCase()] ?? 'application/octet-stream'
    const headers: Record<string, string> = {
      'Content-Type': type,
      'Accept-Ranges': 'bytes',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store'
    }
    const range = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') ?? '')
    if (!range) {
      headers['Content-Length'] = String(size)
      return new Response(stream(path, 0, size - 1), { status: 200, headers })
    }
    let start = range[1] ? Number(range[1]) : NaN
    let end = range[2] ? Number(range[2]) : size - 1
    if (Number.isNaN(start)) {
      // suffix range: last N bytes
      start = Math.max(0, size - end)
      end = size - 1
    }
    end = Math.min(end, size - 1)
    if (start > end || start >= size) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
    }
    headers['Content-Length'] = String(end - start + 1)
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`
    return new Response(stream(path, start, end), { status: 206, headers })
  }
}

function safeName(name: string): string {
  return name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(-120) || 'file'
}

function extFromType(type: string): string {
  const map: Record<string, string> = {
    'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif', 'image/avif': '.avif',
    'image/tiff': '.tiff', 'image/heic': '.heic', 'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov'
  }
  return map[type.split(';')[0].trim()] ?? ''
}

function stream(path: string, start: number, end: number): ReadableStream<Uint8Array> {
  return Readable.toWeb(createReadStream(path, { start, end })) as unknown as ReadableStream<Uint8Array>
}
