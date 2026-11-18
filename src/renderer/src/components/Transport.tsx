import { masterFps, PLAYBACK_RATES, timelineDuration, useStore } from '../store'
import { useShallow } from 'zustand/react/shallow'
import { formatTimecode, frameIndex, stepFrame } from '../core/time'
import { Icon } from './Icon'
import { IconButton } from './ui'
import { t as tr } from '../../../shared/i18n'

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
        <span>{tr('transport.imagesOnly')}</span>
      </footer>
    )
  }

  return (
    <footer className="transport">
      <div className="t-buttons">
        <IconButton icon="start" tip={tr('transport.start')} kbd="Home" onClick={() => s.seek(0)} />
        <IconButton icon="prev" tip={tr('transport.prevFrame')} kbd="←" onClick={() => step(-1)} />
        <button className="play-btn" onClick={s.togglePlay} data-tip={playing ? tr('transport.pause') : tr('transport.play')} data-kbd={tr('transport.space')} data-testid="play" aria-label={playing ? tr('transport.pause') : tr('transport.play')}>
          <Icon name={playing ? 'pause' : 'play'} size={18} />
        </button>
        <IconButton icon="next" tip={tr('transport.nextFrame')} kbd="→" onClick={() => step(1)} />
        <IconButton icon="end" tip={tr('transport.end')} kbd="End" onClick={() => s.seek(duration)} />
      </div>

      <div className="t-time" data-testid="timecode">
        <span className="tc">{formatTimecode(time, fps)}</span>
        <span className="frame">F {frameIndex(time, fps)}</span>
        <span className="dur">/ {formatTimecode(duration, fps)}</span>
        {exactState !== 'none' && (
          <span
            className={`exact ${exactState}`}
            data-tip={exactState === 'exact' ? tr('transport.exactTip') : tr('transport.decodingTip')}
            data-testid="exact-state"
          >
            {exactState === 'exact' ? <Icon name="checkCircle" size={12} /> : <Icon name="spinner" size={12} className="spin" />}
            {exactState === 'exact' ? tr('transport.exact') : tr('transport.decoding')}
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
        aria-label={tr('transport.timeline')}
      />

      <label className="select rate" data-tip={tr('transport.speed')} data-kbd="J / L">
        <select value={rate} onChange={(e) => s.setRate(Number(e.target.value))} aria-label={tr('transport.speed')}>
          {PLAYBACK_RATES.map((r) => (
            <option key={r} value={r}>
              {r}×
            </option>
          ))}
        </select>
        <Icon name="chevron" size={13} />
      </label>

      <IconButton icon="loop" tip={loop ? tr('transport.loopOn') : tr('transport.loopOff')} active={loop} onClick={s.toggleLoop} />
      <IconButton icon={muted ? 'mute' : 'volume'} tip={muted ? tr('transport.unmute') : tr('transport.mute')} kbd="M" onClick={s.toggleMute} />
    </footer>
  )
}
