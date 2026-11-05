import { attachMedia, detachMedia, disposeLoaded, loadMedia, describeError, type LoadedMedia } from './media'
import { nextLabel } from './modes'
import { disposeMedia } from './media'
import type { Dataset } from './dataset'
import type { MetricsTable } from './metricsTable'
import type { Alignment, TrackMeta } from './types'
import { useStore } from '../store'

/**
 * Loaded media by file path. Switching samples swaps each method track's media; recently used
 * and neighbouring samples stay decoded so stepping back and forth is instant.
 */
const cache = new Map<string, Promise<LoadedMedia>>()
const KEEP_SAMPLES = 1 // neighbours kept on each side of the current sample

const basename = (p: string): string => p.split(/[\\/]/).pop() ?? p

function getMedia(path: string): Promise<LoadedMedia> {
  let p = cache.get(path)
  if (!p) {
    p = loadMedia({ name: basename(path), path })
    p.catch(() => cache.delete(path))
    cache.set(path, p)
  }
  return p
}

/** Frees cached media that belongs to samples far from `index`. */
function evict(ds: Dataset, index: number): void {
  const keep = new Set<string>()
  for (let i = index - KEEP_SAMPLES; i <= index + KEEP_SAMPLES; i++) {
    const s = ds.samples[i]
    if (s) for (const p of Object.values(s.files)) if (p) keep.add(p)
  }
  for (const [path, p] of cache) {
    if (keep.has(path)) continue
    cache.delete(path)
    void p.then(disposeLoaded, () => undefined)
  }
}

function prefetch(ds: Dataset, index: number): void {
  for (const i of [index + 1, index - 1]) {
    const s = ds.samples[i]
    if (!s) continue
    for (const p of Object.values(s.files)) if (p) void getMedia(p).catch(() => undefined)
  }
}

/** Replaces the current comparison with one track per method and shows the first sample. */
export interface OpenDatasetOptions {
  /** Saved per-method track styles (projects). */
  styles?: Record<string, { label: string; color: string; visible: boolean }>
  /** Method whose track becomes the reference instead of the dataset's reference folder. */
  referenceMethodId?: string
  datasetAlignments?: Record<string, Record<string, Alignment>>
  metricsTable?: MetricsTable | null
}

export async function openDataset(ds: Dataset, startIndex = 0, opts: OpenDatasetOptions = {}): Promise<void> {
  closeDataset()
  shownIndex = -1
  const st = useStore.getState()
  st.setPlaying(false)
  for (const t of st.tracks) disposeMedia(t.id)
  const tracks: TrackMeta[] = []
  for (const m of ds.methods) {
    const style = opts.styles?.[m.id] ?? nextLabel(tracks)
    tracks.push({
      id: `ds-${m.id}`,
      label: style.label,
      color: style.color,
      name: m.name,
      methodId: m.id,
      fileName: null,
      missing: true,
      kind: 'image',
      width: 1,
      height: 1,
      duration: 0,
      fps: 30,
      fpsSource: 'default',
      visible: opts.styles?.[m.id]?.visible ?? true,
      thumbnail: '',
      sizeBytes: 0,
      path: null,
      offset: 0,
      exact: false,
      source: { container: null, codec: null, plan: 'direct', colorSpace: null, bitDepth: 8, hasAudio: false }
    })
  }
  useStore.setState({
    tracks,
    dataset: ds,
    sampleIndex: 0,
    datasetAlignments: opts.datasetAlignments ?? {},
    datasetMetrics: opts.metricsTable ?? null,
    alignments: {},
    referenceId: `ds-${opts.referenceMethodId && ds.methods.some((m) => m.id === opts.referenceMethodId) ? opts.referenceMethodId : ds.referenceMethodId}`,
    audioId: null,
    pair: null,
    selection: [],
    maximizedId: null,
    metrics: null,
    blind: { on: false, revealed: false, order: [] }
  })
  await showSample(startIndex)
}

let switching = 0
/** Sample whose media is currently attached (sampleIndex moves ahead immediately while loading). */
let shownIndex = -1

/** Shows sample `index`: every method track gets that sample's file. */
export async function showSample(index: number): Promise<void> {
  const st = useStore.getState()
  const ds = st.dataset
  if (!ds || ds.samples.length === 0) return
  const i = Math.max(0, Math.min(ds.samples.length - 1, index))
  const token = ++switching
  const sample = ds.samples[i]
  st.setPlaying(false)
  // Move the navigator right away so rapid stepping accumulates; media follows once loaded.
  useStore.setState({ sampleIndex: i, sampleLoading: true })

  const errors: string[] = []
  const loaded = await Promise.all(
    ds.methods.map(async (m) => {
      const path = sample.files[m.id]
      if (!path) return null
      try {
        return await getMedia(path)
      } catch (e) {
        errors.push(describeError({ name: basename(path), path }, e))
        return null
      }
    })
  )
  if (token !== switching) return // a newer switch superseded this one

  const now = useStore.getState()
  // keep alignments per sample
  const prev = ds.samples[shownIndex]
  const datasetAlignments = prev && prev.key !== sample.key ? { ...now.datasetAlignments, [prev.key]: now.alignments } : now.datasetAlignments
  shownIndex = i
  const tracks = now.tracks.map((t) => {
    const mi = ds.methods.findIndex((m) => `ds-${m.id}` === t.id)
    if (mi < 0) return t
    const media = loaded[mi]
    if (!media) {
      detachMedia(t.id)
      return { ...t, missing: true, fileName: sample.files[ds.methods[mi].id] ? basename(sample.files[ds.methods[mi].id]!) : null }
    }
    attachMedia(t.id, media)
    return { ...t, ...media.meta, missing: false, fileName: basename(media.meta.path ?? '') }
  })
  const firstVideo = tracks.find((t) => t.kind === 'video' && !t.missing)
  useStore.setState({
    tracks,
    sampleIndex: i,
    sampleLoading: false,
    datasetAlignments,
    alignments: prev?.key === sample.key ? now.alignments : (datasetAlignments[sample.key] ?? {}),
    audioId: now.audioId && tracks.some((t) => t.id === now.audioId && t.kind === 'video') ? now.audioId : (firstVideo?.id ?? null),
    metrics: null,
    toast: errors.length ? errors.join('\n') : now.toast
  })
  useStore.getState().seek(0)
  evict(ds, i)
  prefetch(ds, i)
}

export function stepSample(delta: number): void {
  const st = useStore.getState()
  if (!st.dataset) return
  void showSample(st.sampleIndex + delta)
}

/** Leaves dataset mode, freeing every cached sample. */
export function closeDataset(): void {
  const st = useStore.getState()
  if (!st.dataset) return
  for (const t of st.tracks) detachMedia(t.id)
  for (const p of cache.values()) void p.then(disposeLoaded, () => undefined)
  cache.clear()
  shownIndex = -1
  switching++
  useStore.setState({ dataset: null, datasetMetrics: null, metricsTableOpen: false, figure: null, figureOpen: false, tracks: [], sampleIndex: 0, datasetAlignments: {}, alignments: {}, referenceId: null, audioId: null, metrics: null })
}
