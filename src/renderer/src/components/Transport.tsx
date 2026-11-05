import { masterFps, PLAYBACK_RATES, timelineDuration, useStore } from '../store'
import { useShallow } from 'zustand/react/shallow'
import { formatTimecode, frameIndex, stepFrame } from '../core/time'
import { Icon } from './Icon'
import { IconButton } from './ui'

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

  if (disabled) {
    return (
      <footer className="transport idle">
        <Icon name="image" size={15} />
        <span>只有图片：没有时间轴。导入视频后可以同步播放和逐帧对比。</span>
      </footer>
    )
  }

  return (
    <footer className="transport">
      <div className="t-buttons">
        <IconButton icon="start" tip="开头" kbd="Home" onClick={() => s.seek(0)} />
        <IconButton icon="prev" tip="上一帧" kbd="←" onClick={() => step(-1)} />
        <button className="play-btn" onClick={s.togglePlay} data-tip={playing ? '暂停' : '播放'} data-kbd="空格" data-testid="play" aria-label={playing ? '暂停' : '播放'}>
          <Icon name={playing ? 'pause' : 'play'} size={18} />
        </button>
        <IconButton icon="next" tip="下一帧" kbd="→" onClick={() => step(1)} />
        <IconButton icon="end" tip="结尾" kbd="End" onClick={() => s.seek(duration)} />
      </div>

      <div className="t-time" data-testid="timecode">
        <span className="tc">{formatTimecode(time, fps)}</span>
        <span className="frame">F {frameIndex(time, fps)}</span>
        <span className="dur">/ {formatTimecode(duration, fps)}</span>
        {exactState !== 'none' && (
          <span
            className={`exact ${exactState}`}
            data-tip={exactState === 'exact' ? '当前画面是逐帧精确解码的结果' : '正在解码精确帧…'}
            data-testid="exact-state"
          >
            {exactState === 'exact' ? <Icon name="checkCircle" size={12} /> : <Icon name="spinner" size={12} className="spin" />}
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
        onChange={(e) => s.seek(Number(e.target.value))}
        style={{ ['--p' as string]: `${duration ? (time / duration) * 100 : 0}%` }}
        aria-label="时间轴"
      />

      <label className="select rate" data-tip="播放速度" data-kbd="J / L">
        <select value={rate} onChange={(e) => s.setRate(Number(e.target.value))} aria-label="播放速度">
          {PLAYBACK_RATES.map((r) => (
            <option key={r} value={r}>
              {r}×
            </option>
          ))}
        </select>
        <Icon name="chevron" size={13} />
      </label>

      <IconButton icon="loop" tip={loop ? '循环播放：开' : '循环播放：关'} active={loop} onClick={s.toggleLoop} />
      <IconButton icon={muted ? 'mute' : 'volume'} tip={muted ? '取消静音' : '静音'} kbd="M" onClick={s.toggleMute} />
    </footer>
  )
}
