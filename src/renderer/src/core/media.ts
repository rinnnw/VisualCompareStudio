import type { MediaKind, SourceInfo, TrackMeta } from './types'
import type { PreparedMedia } from '../../../shared/media-types'
import { IMAGE_EXT, VIDEO_EXT } from '../../../shared/media-ext'
import { nextLabel } from './modes'
import { estimateFps } from './time'
import { ExactDecoder } from './exact'
import { fileSource, urlSource, type ByteSource } from './source'
import { forgetInfo } from './info'
import { t as tr } from '../../../shared/i18n'

export type MediaElement = HTMLVideoElement | HTMLImageElement

/**
 * Media objects live outside React state: they are mutable, heavy and owned by the playback /
 * render engines. The store only holds serialisable metadata.
 */
export const mediaRegistry = new Map<string, MediaElement>()
/** Frame-exact decoders, for videos whose container we can parse. */
export const exactRegistry = new Map<string, ExactDecoder>()
/** Original files in the browser build (no path on disk), for reading metadata. */
export const fileRegistry = new Map<string, Blob>()
/** Low-resolution proxies used for playback when many videos are active. */
export const proxyRegistry = new Map<string, HTMLVideoElement>()

const ISO_BMFF_EXT = /\.(mp4|m4v|mov)$/i

export function detectKind(file: { name: string; type: string }): MediaKind | null {
  if (file.type.startsWith('video/') || VIDEO_EXT.test(file.name)) return 'video'
  if (file.type.startsWith('image/') || IMAGE_EXT.test(file.name)) return 'image'
  return null
}

let idCounter = 0
const newId = (): string => `t${Date.now().toString(36)}${(idCounter++).toString(36)}`

function makeThumbnail(el: MediaElement, w: number, h: number): string {
  const tw = 96
  const th = Math.max(1, Math.round((tw * h) / Math.max(1, w)))
  const canvas = document.createElement('canvas')
  canvas.width = tw
  canvas.height = th
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''
  try {
    ctx.drawImage(el, 0, 0, tw, th)
    return canvas.toDataURL('image/jpeg', 0.7)
  } catch {
    return ''
  }
}

function once(el: EventTarget, ok: string, timeoutMs = 20000): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => cleanup(new Error('timeout')), timeoutMs)
    const onOk = (): void => cleanup()
    const onErr = (): void => cleanup(new Error('decode'))
    const cleanup = (err?: Error): void => {
      clearTimeout(timer)
      el.removeEventListener(ok, onOk)
      el.removeEventListener('error', onErr)
      if (err) reject(err)
      else resolve()
    }
    el.addEventListener(ok, onOk)
    el.addEventListener('error', onErr)
  })
}

export async function loadVideo(url: string): Promise<HTMLVideoElement> {
  const v = document.createElement('video')
  v.preload = 'auto'
  v.muted = true
  v.playsInline = true
  v.crossOrigin = 'anonymous'
  const ready = once(v, 'loadeddata')
  v.src = url
  await ready
  if (!v.videoWidth) throw new Error('no video')
  // Show the first frame rather than whatever the decoder parked on.
  if (v.currentTime !== 0) {
    const seeked = once(v, 'seeked')
    v.currentTime = 0
    await seeked
  }
  return v
}

/**
 * Fallback frame-rate measurement for files we cannot parse: briefly plays the (muted) video and
 * times presented frames with requestVideoFrameCallback.
 */
async function measureFps(v: HTMLVideoElement): Promise<number | null> {
  if (typeof v.requestVideoFrameCallback !== 'function') return null
  const intervals: number[] = []
  let last: { mediaTime: number; frames: number } | null = null
  const done = new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, 1500)
    const onFrame = (_now: number, meta: VideoFrameCallbackMetadata): void => {
      if (last && meta.presentedFrames - last.frames === 1) intervals.push(meta.mediaTime - last.mediaTime)
      last = { mediaTime: meta.mediaTime, frames: meta.presentedFrames }
      if (intervals.length >= 12) {
        clearTimeout(timer)
        resolve()
      } else {
        v.requestVideoFrameCallback(onFrame)
      }
    }
    v.requestVideoFrameCallback(onFrame)
  })
  try {
    await v.play()
    await done
  } catch {
    return null
  } finally {
    v.pause()
  }
  const seeked = once(v, 'seeked')
  v.currentTime = 0
  await seeked.catch(() => undefined)
  return estimateFps(intervals)
}

async function loadImage(url: string): Promise<HTMLImageElement> {
  const img = new Image()
  img.decoding = 'async'
  img.crossOrigin = 'anonymous'
  img.src = url
  await img.decode()
  return img
}

/** A file to import: a browser File, a path on disk (Electron), or both. */
export interface SourceInput {
  name: string
  file?: File
  path?: string
}

export interface LoadResult {
  tracks: TrackMeta[]
  errors: string[]
}

interface Loaded {
  kind: MediaKind
  el: MediaElement
  bytes: ByteSource | null
  size: number
  path: string | null
  source: SourceInfo
  probeFps: number | null
}

const browserSource = (name: string): SourceInfo => ({
  container: /\.(\w+)$/.exec(name)?.[1]?.toLowerCase() ?? null,
  codec: null,
  plan: 'browser',
  colorSpace: null,
  bitDepth: 8,
  hasAudio: true
})

function sourceFromPrepared(p: PreparedMedia): SourceInfo {
  return {
    // ffmpeg demuxer names → plain format names ("png_pipe" → "png", "mov,mp4,…" → "mov")
    container: p.probe.container.split(',')[0].replace(/_pipe$|^image2$/, '') || null,
    codec: p.probe.videoCodec,
    plan: p.plan,
    colorSpace: p.probe.colorSpace,
    bitDepth: p.probe.bitDepth,
    hasAudio: p.probe.hasAudio
  }
}

/** Electron: ffmpeg probes the file and remuxes / transcodes it when needed. */
async function loadViaElectron(path: string): Promise<Loaded> {
  const vcs = window.vcs!
  let prepared = await vcs.prepareMedia(path)
  if (prepared.probe.isImage) {
    const el = await loadImage(prepared.url)
    return { kind: 'image', el, bytes: null, size: prepared.size, path, source: sourceFromPrepared(prepared), probeFps: null }
  }
  let el: HTMLVideoElement
  try {
    el = await loadVideo(prepared.url)
  } catch (e) {
    // e.g. HEVC without hardware support: re-encode and try once more.
    if (prepared.plan === 'transcode') throw e
    prepared = await vcs.prepareMedia(path, { forceTranscode: true })
    el = await loadVideo(prepared.url)
  }
  return {
    kind: 'video',
    el,
    bytes: await urlSource(prepared.url),
    size: prepared.size,
    path,
    source: sourceFromPrepared(prepared),
    probeFps: prepared.probe.fps
  }
}

async function loadViaBrowser(file: File): Promise<Loaded> {
  const kind = detectKind(file)
  if (!kind) throw new Error(tr('importing.unsupported'))
  const url = URL.createObjectURL(file)
  try {
    const el = kind === 'video' ? await loadVideo(url) : await loadImage(url)
    const bytes = kind === 'video' && (ISO_BMFF_EXT.test(file.name) || /mp4|quicktime/.test(file.type)) ? fileSource(file) : null
    return { kind, el, bytes, size: file.size, path: null, source: browserSource(file.name), probeFps: null }
  } catch (e) {
    URL.revokeObjectURL(url)
    throw e
  }
}

function describeError(input: SourceInput, e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e)
  if (msg === 'decode' || msg === 'no video')
    return tr(window.vcs ? 'importing.cannotDecode' : 'importing.cannotDecodeWeb', { name: input.name })
  if (msg === 'timeout') return tr('importing.timeout', { name: input.name })
  return tr('importing.error', { name: input.name, msg })
}

/** Loads files into media elements / decoders and returns their metadata (labels assigned after `existing`). */
/** A decoded file, ready to be attached to a track. */
export interface LoadedMedia {
  el: MediaElement
  exact: ExactDecoder | null
  file: Blob | null
  /** Track fields that depend on the file. */
  meta: Pick<TrackMeta, 'kind' | 'width' | 'height' | 'duration' | 'fps' | 'fpsSource' | 'thumbnail' | 'sizeBytes' | 'path' | 'exact' | 'source'>
}

/** Loads one file (ffmpeg pipeline in Electron, the browser otherwise). */
export async function loadMedia(input: SourceInput): Promise<LoadedMedia> {
  let path = input.path ?? (input.file && window.vcs ? window.vcs.getPathForFile(input.file) : '')
  // Pasted / browser-dragged data has no file on disk: store it so ffmpeg can read it and
  // projects can refer to it.
  if (!path && input.file && window.vcs) path = await window.vcs.saveTemp(await input.file.arrayBuffer(), input.name)
  let l: Loaded
  if (path && window.vcs) l = await loadViaElectron(path)
  else if (input.file) l = await loadViaBrowser(input.file)
  else throw new Error(tr('importing.notFound'))

  const width = l.el instanceof HTMLVideoElement ? l.el.videoWidth : l.el.naturalWidth
  const height = l.el instanceof HTMLVideoElement ? l.el.videoHeight : l.el.naturalHeight
  let fps = 30
  let fpsSource: TrackMeta['fpsSource'] = 'default'
  let exact: ExactDecoder | null = null
  if (l.el instanceof HTMLVideoElement) {
    exact = l.bytes ? await ExactDecoder.open(l.bytes).catch(() => null) : null
    if (exact) {
      fps = exact.fps
      fpsSource = 'container'
    } else if (l.probeFps) {
      fps = l.probeFps
      fpsSource = 'container'
    } else {
      const measured = await measureFps(l.el)
      if (measured) {
        fps = measured
        fpsSource = 'measured'
      }
    }
  }
  return {
    el: l.el,
    exact,
    file: !l.path && input.file ? input.file : null,
    meta: {
      kind: l.kind,
      width,
      height,
      duration: l.el instanceof HTMLVideoElement && Number.isFinite(l.el.duration) ? l.el.duration : 0,
      fps,
      fpsSource,
      thumbnail: makeThumbnail(l.el, width, height),
      sizeBytes: l.size,
      path: l.path,
      exact: exact !== null,
      source: l.source
    }
  }
}

/** Puts loaded media into the registries under track `id` (replacing whatever was there). */
export function attachMedia(id: string, m: LoadedMedia): void {
  detachMedia(id)
  mediaRegistry.set(id, m.el)
  if (m.exact) exactRegistry.set(id, m.exact)
  if (m.file) fileRegistry.set(id, m.file)
}

/** Removes track `id` from the registries and returns what was attached (without disposing it). */
export function detachMedia(id: string): LoadedMedia | null {
  const el = mediaRegistry.get(id)
  if (!el) return null
  const out: LoadedMedia = { el, exact: exactRegistry.get(id) ?? null, file: fileRegistry.get(id) ?? null, meta: null as never }
  mediaRegistry.delete(id)
  exactRegistry.delete(id)
  fileRegistry.delete(id)
  const proxy = proxyRegistry.get(id)
  if (proxy) {
    proxyRegistry.delete(id)
    disposeElement(proxy)
  }
  forgetInfo(id)
  if (el instanceof HTMLVideoElement) el.pause()
  return out
}

function disposeElement(el: MediaElement): void {
  if (el.src.startsWith('blob:')) URL.revokeObjectURL(el.src)
  if (el instanceof HTMLVideoElement) {
    el.pause()
    el.removeAttribute('src')
    el.load()
  }
}

/** Frees decoded media that is no longer attached anywhere. */
export function disposeLoaded(m: LoadedMedia): void {
  m.exact?.close()
  disposeElement(m.el)
}

/** Loads files into media elements / decoders and returns their metadata (labels assigned after `existing`). */
export async function loadSources(inputs: SourceInput[], existing: TrackMeta[]): Promise<LoadResult> {
  const tracks: TrackMeta[] = []
  const errors: string[] = []
  // Load in parallel (ffmpeg jobs and decoders work concurrently), but keep the input order.
  const results = await Promise.allSettled(inputs.map((input) => loadMedia(input)))
  for (let i = 0; i < inputs.length; i++) {
    const r = results[i]
    if (r.status === 'rejected') {
      errors.push(describeError(inputs[i], r.reason))
      continue
    }
    const id = newId()
    attachMedia(id, r.value)
    const { label, color } = nextLabel([...existing, ...tracks])
    tracks.push({ id, label, color, name: inputs[i].name, visible: true, offset: 0, ...r.value.meta })
  }
  return { tracks, errors }
}

export { describeError }

export function disposeMedia(id: string): void {
  const m = detachMedia(id)
  if (m) disposeLoaded(m)
}

/** Names a pasted file that came without one (screenshots in the clipboard are all "image.png"). */
export function pastedName(file: File, index: number): string {
  const stamp = new Date().toTimeString().slice(0, 8).replace(/:/g, '')
  const ext = /\.[^.]+$/.exec(file.name)?.[0] ?? `.${file.type.split('/')[1] ?? 'png'}`
  return !file.name || /^image\.(png|jpe?g|webp|gif)$/i.test(file.name) ? `${tr('files.pasted', { stamp })}${index ? `-${index + 1}` : ''}${ext}` : file.name
}

/** Downloads a URL (Electron: main process, no CORS limits; web: fetch, needs CORS) into a source. */
export async function sourceFromUrl(url: string): Promise<SourceInput> {
  if (window.vcs) {
    const { path, name } = await window.vcs.downloadUrl(url)
    return { name, path }
  }
  const res = await fetch(url)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const blob = await res.blob()
  const name = decodeURIComponent(new URL(url).pathname.split('/').pop() || 'download')
  return { name, file: new File([blob], name, { type: blob.type }) }
}
