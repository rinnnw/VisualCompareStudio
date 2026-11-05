import { activeTracks } from './modes'
import { mediaRegistry } from './media'
import { frameSeekTime } from './time'
import { timelineDuration, useStore, type AppState } from '../store'

/** Seconds of drift before a follower is hard-seeked back onto the leader. */
const HARD_SYNC = 0.25
/** Drift below this is ignored; between this and HARD_SYNC the follower's rate is nudged. */
const SOFT_SYNC = 1 / 60
/** Maximum relative rate nudge used to catch up / slow down. */
const MAX_NUDGE = 0.25

interface ActiveVideo {
  id: string
  v: HTMLVideoElement
  fps: number
}

/**
 * Drives N video elements from one clock.
 *
 * While playing, the clock is the *leader* video's own currentTime (the longest active video).
 * Every other video follows it: small drift is absorbed by nudging playbackRate, large drift by a
 * hard seek. Using a real decoder as the clock means start-up latency, buffering or a machine that
 * cannot decode in real time slow everything down together instead of tearing the tracks apart.
 *
 * The engine reacts to store changes (play/pause, seek, rate, visibility) by diffing against the
 * previous tick, which keeps the store free of side effects.
 */
export class PlaybackEngine {
  private prevPlaying = false
  private prevSeekToken = -1
  private prevActiveKey = ''

  tick(): void {
    const s = useStore.getState()
    const videos = this.videos(s)
    const activeIds = new Set(videos.map((x) => x.id))
    const activeKey = videos.map((x) => x.id).join(',')
    const duration = timelineDuration(s)

    this.applyAudioAndPauseInactive(s, activeIds)

    const seeked = s.seekToken !== this.prevSeekToken
    if (seeked || activeKey !== this.prevActiveKey) this.seekAll(videos, s.time, !s.playing)

    if (s.playing !== this.prevPlaying) {
      if (s.playing) {
        if (s.time >= duration - 1e-3) {
          this.seekAll(videos, 0, false)
          s.setTime(0)
        }
      } else {
        for (const { v } of videos) if (!v.paused) v.pause()
        this.seekAll(videos, s.time, true)
      }
    }

    if (s.playing && videos.length > 0) this.playTick(s, videos, duration)

    this.prevPlaying = useStore.getState().playing
    this.prevSeekToken = s.seekToken
    this.prevActiveKey = activeKey
  }

  private playTick(s: AppState, videos: ActiveVideo[], duration: number): void {
    const leader = videos.reduce((a, b) => (b.v.duration > a.v.duration ? b : a))
    const lv = leader.v

    if (lv.ended || lv.currentTime >= duration - 1e-3) {
      if (s.loop) {
        this.seekAll(videos, 0, false)
        s.setTime(0)
      } else {
        for (const { v } of videos) if (!v.paused) v.pause()
        s.setTime(duration)
        s.setPlaying(false)
        return
      }
    }

    if (lv.playbackRate !== s.rate) lv.playbackRate = s.rate
    if (lv.paused) void lv.play().catch(() => undefined)
    const t = lv.currentTime

    for (const { v } of videos) {
      if (v === lv) continue
      if (t >= v.duration - 1e-3) {
        // Shorter clips hold their last frame while longer ones keep playing.
        if (!v.paused) v.pause()
        continue
      }
      // Don't pile up seeks on a follower that is still catching up.
      if (v.seeking) continue
      const drift = v.currentTime - t
      let rate = s.rate
      if (Math.abs(drift) > HARD_SYNC) {
        // Aim slightly ahead of the leader to compensate for the time the seek takes.
        v.currentTime = Math.min(v.duration, t + 0.05 * s.rate)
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
      const el = mediaRegistry.get(t.id)
      if (el instanceof HTMLVideoElement) out.push({ id: t.id, v: el, fps: t.fps })
    }
    return out
  }

  private applyAudioAndPauseInactive(s: AppState, activeIds: Set<string>): void {
    for (const t of s.tracks) {
      const el = mediaRegistry.get(t.id)
      if (!(el instanceof HTMLVideoElement)) continue
      const muted = s.muted || s.audioId !== t.id || !activeIds.has(t.id)
      if (el.muted !== muted) el.muted = muted
      if (!activeIds.has(t.id) && !el.paused) el.pause()
    }
  }

  /** Seeks every video to `t`; when `exactFrame`, lands mid-frame so the right frame is shown. */
  private seekAll(videos: ActiveVideo[], t: number, exactFrame: boolean): void {
    for (const { v, fps } of videos) {
      const target = exactFrame ? frameSeekTime(t, fps, v.duration) : Math.min(t, v.duration)
      if (Math.abs(v.currentTime - target) > 1e-4) v.currentTime = target
    }
  }
}
