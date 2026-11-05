import { activeTracks } from './modes'
import { exactRegistry } from './media'
import type { AppState } from '../store'

interface Shown {
  index: number
  frame: VideoFrame
}

/**
 * While paused, replaces each video's <video> frame with the exactly decoded frame for the
 * playhead (WebCodecs). <video> seeking is only "close enough"; this is what makes pixel diffs
 * and metrics trustworthy.
 */
export class ExactFrameManager {
  private shown = new Map<string, Shown>()
  private wanted = new Map<string, number>()
  private listeners = new Set<() => void>()

  /** Subscribes to "a new exact frame is ready"; returns the unsubscribe function. */
  subscribe(cb: () => void): () => void {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }

  private onChange(): void {
    for (const cb of this.listeners) cb()
  }

  update(s: AppState): void {
    if (s.playing) {
      if (this.shown.size || this.wanted.size) this.clear()
      return
    }
    const live = new Set<string>()
    for (const t of activeTracks(s.tracks)) {
      const dec = t.kind === 'video' ? exactRegistry.get(t.id) : undefined
      if (!dec) continue
      live.add(t.id)
      const local = Math.min(Math.max(0, s.time - t.offset), dec.table.duration)
      const idx = dec.indexAt(local)
      if (this.wanted.get(t.id) === idx) continue
      this.wanted.set(t.id, idx)
      void dec.getFrame(idx).then((frame) => {
        if (!frame) return
        if (this.wanted.get(t.id) !== idx) {
          frame.close()
          return
        }
        this.shown.get(t.id)?.frame.close()
        this.shown.set(t.id, { index: idx, frame })
        this.onChange()
      })
    }
    for (const id of [...this.wanted.keys()]) {
      if (!live.has(id)) {
        this.wanted.delete(id)
        this.shown.get(id)?.frame.close()
        this.shown.delete(id)
      }
    }
  }

  /** The exact frame to display for a track, if it is current. */
  frameFor(id: string): VideoFrame | undefined {
    const s = this.shown.get(id)
    return s && this.wanted.get(id) === s.index ? s.frame : undefined
  }

  /** True when every active video with a decoder shows its exact frame and there is at least one. */
  allExact(s: AppState): 'exact' | 'pending' | 'none' {
    const vids = activeTracks(s.tracks).filter((t) => t.kind === 'video')
    if (vids.length === 0 || s.playing) return 'none'
    if (vids.some((t) => !exactRegistry.has(t.id))) return 'none'
    return vids.every((t) => this.frameFor(t.id)) ? 'exact' : 'pending'
  }

  clear(): void {
    for (const s of this.shown.values()) s.frame.close()
    this.shown.clear()
    this.wanted.clear()
  }
}

/** Shared instance: the viewer displays its frames, metrics and export read them. */
export const exactFrames = new ExactFrameManager()
