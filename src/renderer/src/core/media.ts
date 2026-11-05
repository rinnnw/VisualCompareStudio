import type { MediaKind, TrackMeta } from './types'
import { nextLabel } from './modes'
import { estimateFps } from './time'

export type MediaElement = HTMLVideoElement | HTMLImageElement

/**
 * Media elements live outside React state: they are mutable, heavy and owned by the
 * playback / render engines. The store only holds serialisable metadata.
 */
export const mediaRegistry = new Map<string, MediaElement>()

const VIDEO_EXT = /\.(mp4|m4v|mov|webm|mkv|ogv|avi)$/i
const IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i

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

function once(el: EventTarget, ok: string, timeoutMs = 15000): Promise<void> {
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

async function loadVideo(url: string): Promise<HTMLVideoElement> {
  const v = document.createElement('video')
  v.preload = 'auto'
  v.muted = true
  v.playsInline = true
  v.crossOrigin = 'anonymous'
  const ready = once(v, 'loadeddata')
  v.src = url
  await ready
  // Show the first frame rather than whatever the decoder parked on.
  if (v.currentTime !== 0) {
    const seeked = once(v, 'seeked')
    v.currentTime = 0
    await seeked
  }
  return v
}

/**
 * Measures the frame rate by briefly playing the (muted) video and timing presented frames
 * with requestVideoFrameCallback. Browsers expose no fps property; exact container parsing
 * arrives with the WebCodecs pipeline in P2.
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
  img.src = url
  await img.decode()
  return img
}

export interface LoadResult {
  tracks: TrackMeta[]
  errors: string[]
}

/** Loads files into media elements and returns their metadata (labels assigned after `existing`). */
export async function loadFiles(files: File[], existing: TrackMeta[]): Promise<LoadResult> {
  const tracks: TrackMeta[] = []
  const errors: string[] = []
  for (const file of files) {
    const kind = detectKind(file)
    if (!kind) {
      errors.push(`${file.name}：不支持的文件类型`)
      continue
    }
    const url = URL.createObjectURL(file)
    try {
      const el = kind === 'video' ? await loadVideo(url) : await loadImage(url)
      const width = el instanceof HTMLVideoElement ? el.videoWidth : el.naturalWidth
      const height = el instanceof HTMLVideoElement ? el.videoHeight : el.naturalHeight
      if (!width || !height) throw new Error('empty')
      const fps = el instanceof HTMLVideoElement ? await measureFps(el) : null
      const id = newId()
      const { label, color } = nextLabel([...existing, ...tracks])
      mediaRegistry.set(id, el)
      tracks.push({
        id,
        label,
        color,
        name: file.name,
        kind,
        width,
        height,
        duration: el instanceof HTMLVideoElement && Number.isFinite(el.duration) ? el.duration : 0,
        fps: fps ?? 30,
        fpsEstimated: fps === null,
        visible: true,
        thumbnail: makeThumbnail(el, width, height),
        sizeBytes: file.size
      })
    } catch {
      URL.revokeObjectURL(url)
      errors.push(
        kind === 'video'
          ? `${file.name}：无法解码（编码格式可能不受支持，ffmpeg 转码将在 P2 提供）`
          : `${file.name}：无法解码图片`
      )
    }
  }
  return { tracks, errors }
}

export function disposeMedia(id: string): void {
  const el = mediaRegistry.get(id)
  if (!el) return
  mediaRegistry.delete(id)
  if (el instanceof HTMLVideoElement) {
    el.pause()
    URL.revokeObjectURL(el.src)
    el.removeAttribute('src')
    el.load()
  } else {
    URL.revokeObjectURL(el.src)
  }
}
