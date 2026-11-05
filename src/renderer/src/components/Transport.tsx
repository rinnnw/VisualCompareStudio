import { masterFps, PLAYBACK_RATES, timelineDuration, useStore } from '../store'
import { useShallow } from 'zustand/react/shallow'
import { formatTimecode, frameIndex, stepFrame } from '../core/time'
import { Icon } from './Icon'

export function Transport(): React.JSX.Element {
  const { time, playing, rate, loop, muted, duration, fps, exactState } = useStore(
    useShallow((s) => ({
      exactState: s.exactState,
      time: s.time,
      playing: s.playing,
      rate: s.rate,
      loop: s.loop,
      muted: s.muted,
      duration: timelineDuration(s),
      fps: masterFps(s)
    }))
  )
  const s = useStore.getState()
  const disabled = duration <= 0

  const step = (delta: number): void => {
    s.setPlaying(false)
    s.seek(stepFrame(time, fps, delta, duration))
  }

  return (
    <footer className={`transport${disabled ? ' disabled' : ''}`}>
      <div className="t-buttons">
        <button onClick={() => s.seek(0)} disabled={disabled} title="开头（Home）">
          <Icon name="start" />
        </button>
        <button onClick={() => step(-1)} disabled={disabled} title="上一帧（←）">
          <Icon name="prev" />
        </button>
        <button className="play" onClick={s.togglePlay} disabled={disabled} title="播放 / 暂停（空格）" data-testid="play">
          <Icon name={playing ? 'pause' : 'play'} size={18} />
        </button>
        <button onClick={() => step(1)} disabled={disabled} title="下一帧（→）">
          <Icon name="next" />
        </button>
        <button onClick={() => s.seek(duration)} disabled={disabled} title="结尾（End）">
          <Icon name="end" />
        </button>
      </div>

      <div className="t-time" data-testid="timecode">
        <span className="tc">{formatTimecode(time, fps)}</span>
        <span className="frame">F {frameIndex(time, fps)}</span>
        <span className="dur">/ {formatTimecode(duration, fps)}</span>
        {exactState !== 'none' && (
          <span
            className={`exact ${exactState}`}
            title={exactState === 'exact' ? '当前画面是逐帧精确解码的结果' : '正在解码精确帧…'}
            data-testid="exact-state"
          >
            {exactState === 'exact' ? '帧精确' : '解码中'}
          </span>
        )}
      </div>

      <input
        className="scrub"
        type="range"
        min={0}
        max={duration || 1}
        step="any"
        value={time}
        disabled={disabled}
        onChange={(e) => s.seek(Number(e.target.value))}
        style={{ ['--p' as string]: `${duration ? (time / duration) * 100 : 0}%` }}
        aria-label="时间轴"
      />

      <div className="rates">
        {PLAYBACK_RATES.map((r) => (
          <button key={r} className={rate === r ? 'on' : ''} onClick={() => s.setRate(r)} disabled={disabled}>
            {r}×
          </button>
        ))}
      </div>

      <button className={loop ? 'on' : ''} onClick={s.toggleLoop} disabled={disabled} title="循环播放">
        <Icon name="loop" />
      </button>
      <button onClick={s.toggleMute} disabled={disabled} title="静音（M）">
        <Icon name={muted ? 'mute' : 'volume'} />
      </button>
      {disabled && <span className="t-note">仅图片时没有时间轴</span>}
    </footer>
  )
}
