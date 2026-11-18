import exifr from 'exifr'
import { fileRegistry } from './media'
import { findGeneration, readPngText, type GenerationInfo } from './imagemeta'
import type { TrackMeta } from './types'
import { t as tr } from '../../../shared/i18n'

const HEAD_BYTES = 4 << 20

export interface TrackInfo {
  camera: [string, string][]
  /** ICC profile description, e.g. "Display P3". */
  iccProfile: string | null
  pngText: Record<string, string>
  generation: GenerationInfo | null
  software: string | null
}

const cache = new Map<string, Promise<TrackInfo>>()

async function headBytes(t: TrackMeta): Promise<Uint8Array | null> {
  try {
    if (t.path && window.vcs) return new Uint8Array(await window.vcs.readHead(t.path, HEAD_BYTES))
    const blob = fileRegistry.get(t.id)
    return blob ? new Uint8Array(await blob.slice(0, HEAD_BYTES).arrayBuffer()) : null
  } catch {
    return null
  }
}

const fmtExposure = (v: number): string => (v >= 1 ? `${v}s` : `1/${Math.round(1 / v)}s`)

/** Reads EXIF / ICC / XMP and PNG text chunks of a track's original file (cached per track). */
export function trackInfo(t: TrackMeta): Promise<TrackInfo> {
  let p = cache.get(t.id)
  if (!p) {
    p = (async (): Promise<TrackInfo> => {
      const bytes = await headBytes(t)
      const empty: TrackInfo = { camera: [], iccProfile: null, pngText: {}, generation: null, software: null }
      if (!bytes) return empty
      const pngText = await readPngText(bytes)
      let exif: Record<string, unknown> | null = null
      try {
        exif = (await exifr.parse(bytes, {
          tiff: true,
          exif: true,
          xmp: true,
          icc: true,
          iptc: false,
          gps: false,
          ihdr: false,
          mergeOutput: true,
          translateValues: true,
          reviveValues: true
        })) as Record<string, unknown> | null
      } catch {
        exif = null
      }
      const camera: [string, string][] = []
      const add = (label: string, v: unknown, f: (x: never) => string = (x) => String(x)): void => {
        if (v !== undefined && v !== null && v !== '') camera.push([label, f(v as never)])
      }
      if (exif) {
        add(tr('exif.camera'), [exif['Make'], exif['Model']].filter(Boolean).join(' ') || undefined)
        add(tr('exif.lens'), exif['LensModel'])
        add(tr('exif.shutter'), exif['ExposureTime'], fmtExposure)
        add(tr('exif.aperture'), exif['FNumber'], (x: number) => `f/${x}`)
        add('ISO', exif['ISO'])
        add(tr('exif.focal'), exif['FocalLength'], (x: number) => `${x}mm`)
        add(tr('exif.taken'), exif['DateTimeOriginal'], (x: Date | string) => (x instanceof Date ? x.toLocaleString() : String(x)))
      }
      const icc = exif?.['ProfileDescription'] ?? exif?.['description']
      return {
        camera,
        iccProfile: typeof icc === 'string' ? icc : null,
        pngText,
        generation: findGeneration(pngText, exif),
        software: (exif?.['Software'] as string | undefined) ?? (exif?.['CreatorTool'] as string | undefined) ?? pngText['Software'] ?? null
      }
    })()
    cache.set(t.id, p)
  }
  return p
}

export function forgetInfo(id: string): void {
  cache.delete(id)
}
