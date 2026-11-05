import { app, protocol } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { Readable } from 'node:stream'
import { choosePlan, ffmpegArgs, proxyArgs } from './probe'
import { probe, runFfmpeg } from './ffmpeg'
import type { JobProgress, PrepareOptions, PreparedMedia } from '../shared/media-types'

export const MEDIA_SCHEME = 'vcs-media'
const CACHE_VERSION = 'v1'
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
    const info = await probe(path)
    if (!info.hasVideo) throw new Error('文件中没有视频或图像')
    if (info.isImage) {
      return { path, playPath: path, url: this.urlFor(path), size: st.size, plan: 'direct', probe: info }
    }
    const plan = choosePlan(info, opts.forceTranscode)
    if (plan === 'direct') {
      return { path, playPath: path, url: this.urlFor(path), size: st.size, plan, probe: info }
    }
    const out = await this.cached(path, st, plan, (tmp) =>
      runFfmpeg(ffmpegArgs(plan, path, tmp, info), {
        duration: info.duration,
        onProgress: (f) =>
          this.emitProgress({ jobId: path, progress: f, label: `${plan === 'remux' ? '封装' : '转码'} ${basename(path)}` })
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
        onProgress: (f) => this.emitProgress({ jobId: `proxy:${path}`, progress: f, label: `生成代理 ${basename(path)}` })
      })
    )
    this.emitProgress({ jobId: `proxy:${path}`, progress: 1, label: '' })
    return { path, playPath: out, url: this.urlFor(out), size: st.size, plan: 'transcode', probe: info }
  }

  private async cached(
    path: string,
    st: { size: number; mtimeMs: number },
    kind: string,
    produce: (tmpPath: string) => Promise<void>
  ): Promise<string> {
    const hash = createHash('sha1').update(`${CACHE_VERSION}|${kind}|${path}|${st.size}|${st.mtimeMs}`).digest('hex').slice(0, 20)
    const out = join(this.cacheDir, `${hash}.mp4`)
    try {
      await stat(out)
      return out
    } catch {
      // not cached yet
    }
    const tmp = join(this.cacheDir, `${hash}.${process.pid}.partial.mp4`)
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
        if (name.includes('.partial.') || now - s.atimeMs > CACHE_MAX_AGE_MS) await rm(p, { force: true })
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

function stream(path: string, start: number, end: number): ReadableStream<Uint8Array> {
  return Readable.toWeb(createReadStream(path, { start, end })) as unknown as ReadableStream<Uint8Array>
}
