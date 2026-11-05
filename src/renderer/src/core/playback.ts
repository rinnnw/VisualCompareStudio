import { activeTracks } from './modes'
import { mediaRegistry, proxyRegistry } from './media'
import { frameSeekTime } from './time'
import { timelineDuration, useStore, type AppState } from '../store'

/** Seconds of drift before a follower is hard-seeked back onto the leader. */
const HARD_SYNC = 0.25
/** Drift below this is ignored; between this and HARD_SYNC the follower's rate is nudged. */
const SOFT_SYNC = 1 / 60
/** Maximum relative rate nudge used to catch up / slow down. */
const MAX_NUDGE = 0.25
const EPS = 1e-3

export interface ActiveVideo {
  id: string
  /** Element being played (the proxy when proxy playback is on). */
  v: HTMLVideoElement
  /** The original-resolution element. */
  orig: HTMLVideoElement
  fps: number
  offset: number
}

/** The element used for playback: the proxy when proxy playback is on and one exists. */
export function playbackElement(s: Pick<AppState, 'useProxies'>, id: string): HTMLVideoElement | null {
  const proxy = s.useProxies ? proxyRegistry.get(id) : undefined
  if (proxy) return proxy
  const el = mediaRegistry.get(id)
  return el instanceof HTMLVideoElement ? el : null
}

/**
 * Drives N video elements from one clock.
 *
 * While playing, the clock is the *leader* video's own currentTime: among the clips that cover the
 * current time, the one that ends last. Every other video follows it: small drift is absorbed by
 * nudging playbackRate, large drift by a hard seek. Using a real decoder as the clock means
 * start-up latency, buffering or a machine that cannot decode in real time slow everything down
 * together instead of tearing the tracks apart. In gaps where no clip covers the playhead (clips
 * offset on the timeline), a wall clock takes over.
 *
 * Each track has an `offset` on the shared timeline: its local time is `t - offset`; before its
 * start it shows its first frame, after its end its last.
 *
 * The engine reacts to store changes (play/pause, seek, rate, visibility, offsets, proxies) by
 * diffing against the previous tick, which keeps the store free of side effects.
 */
export class PlaybackEngine {
  private prevPlaying = false
  private prevSeekToken = -1
  private prevLayoutKey = ''
  private lastNow = 0

  tick(now: number): void {
    const s = useStore.getState()
    const videos = this.videos(s)
    const layoutKey = videos.map((x) => `${x.id}@${x.offset}:${x.v.src}`).join(',')
    const duration = timelineDuration(s)
    const dt = this.lastNow ? (now - this.lastNow) / 1000 : 0
    this.lastNow = now

    this.applyAudioAndPauseUnused(s, videos)

    if (s.seekToken !== this.prevSeekToken || layoutKey !== this.prevLayoutKey) {
      this.seekAll(videos, s.time, !s.playing)
      if (s.playing) for (const { v } of videos) if (!v.paused) v.pause()
    }

    if (s.playing !== this.prevPlaying) {
      if (s.playing) {
        if (s.time >= duration - EPS) {
          this.seekAll(videos, 0, false)
          s.setTime(0)
        }
      } else {
        for (const { v } of videos) if (!v.paused) v.pause()
        this.seekAll(videos, s.time, true)
      }
    }

    if (s.playing && duration > 0) this.playTick(useStore.getState(), videos, duration, dt)

    this.prevPlaying = useStore.getState().playing
    this.prevSeekToken = s.seekToken
    this.prevLayoutKey = layoutKey
  }

  private playTick(s: AppState, videos: ActiveVideo[], duration: number, dt: number): void {
    const covering = videos.filter((x) => s.time - x.offset >= -EPS && s.time - x.offset < x.v.duration - EPS)
    const leader = covering.length ? covering.reduce((a, b) => (b.offset + b.v.duration > a.offset + a.v.duration ? b : a)) : null

    let t: number
    if (leader) {
      const lv = leader.v
      if (lv.playbackRate !== s.rate) lv.playbackRate = s.rate
      if (lv.paused) {
        lv.currentTime = Math.max(0, s.time - leader.offset)
        void lv.play().catch(() => undefined)
      }
      t = leader.offset + lv.currentTime
    } else {
      t = s.time + dt * s.rate
    }

    if (t >= duration - EPS) {
      if (s.loop) {
        this.seekAll(videos, 0, false)
        for (const { v } of videos) if (!v.paused) v.pause()
        s.setTime(0)
      } else {
        for (const { v } of videos) if (!v.paused) v.pause()
        s.setTime(duration)
        s.setPlaying(false)
      }
      return
    }

    for (const x of videos) {
      if (leader && x.v === leader.v) continue
      const { v } = x
      const local = t - x.offset
      if (local < 0) {
        // Not started yet: hold the first frame.
        if (!v.paused) v.pause()
        if (v.currentTime > EPS && !v.seeking) v.currentTime = 0
        continue
      }
      if (local >= v.duration - EPS) {
        // Finished: hold the last frame while longer clips keep playing.
        if (!v.paused) v.pause()
        continue
      }
      if (v.seeking) continue
      const drift = v.currentTime - local
      let rate = s.rate
      if (v.paused || Math.abs(drift) > HARD_SYNC) {
        // Aim slightly ahead of the leader to compensate for the time the seek takes.
        v.currentTime = Math.min(v.duration, local + (v.paused ? 0 : 0.05 * s.rate))
      } else if (Math.abs(drift) > SOFT_SYNC) {
        rate = s.rate * Math.min(1 + MAX_NUDGE, Math.max(1 - MAX_NUDGE, 1 - drift * 2))
      }
      if (Math.abs(v.playbackRate - rate) > 1e-3) v.playbackRate = rate
      if (v.paused) void v.play().catch(() => undefined)
    }

    s.setTime(Math.min(t, duration))
  }

  private videos(s: AppState): ActiveVideo[] {
    const out: ActiveVideo[] = []
    for (const t of activeTracks(s.tracks)) {
      if (t.kind !== 'video') continue
      const v = playbackElement(s, t.id)
      const orig = mediaRegistry.get(t.id)
      if (v && orig instanceof HTMLVideoElement) out.push({ id: t.id, v, orig, fps: t.fps, offset: t.offset })
    }
    return out
  }

  private applyAudioAndPauseUnused(s: AppState, videos: ActiveVideo[]): void {
    const used = new Set(videos.map((x) => x.v))
    for (const reg of [mediaRegistry, proxyRegistry]) {
      for (const [id, el] of reg) {
        if (!(el instanceof HTMLVideoElement)) continue
        const muted = s.muted || s.audioId !== id || !used.has(el)
        if (el.muted !== muted) el.muted = muted
        if (!used.has(el) && !el.paused) el.pause()
      }
    }
  }

  /** Seeks every video to timeline time `t`; when `exactFrame`, lands mid-frame so the right frame is shown. */
  private seekAll(videos: ActiveVideo[], t: number, exactFrame: boolean): void {
    for (const { v, orig, fps, offset } of videos) {
      // When paused with proxies on, also park the original so the still frame is full resolution.
      for (const el of exactFrame && orig !== v ? [v, orig] : [v]) {
        const local = Math.min(Math.max(0, t - offset), el.duration)
        const target = exactFrame ? frameSeekTime(local, fps, el.duration) : local
        if (Math.abs(el.currentTime - target) > 1e-4) el.currentTime = target
      }
    }
  }
}
