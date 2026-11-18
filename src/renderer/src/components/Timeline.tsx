import { useEffect, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { masterFps, timelineDuration, useStore } from '../store'
import { formatRulerTime, snapOffset, tickStep } from '../core/timeline'
import type { TrackMeta } from '../core/types'
import { Icon } from './Icon'
import { t as tr } from '../../../shared/i18n'

const ROW_H = 28
const RULER_H = 22
const PAD = 12

type Drag =
  | { kind: 'clip'; id: string; startX: number; startOffset: number; duration: number; span: number }
  | { kind: 'scrub' }

/**
 * One row per track. Clips can be dragged to offset them on the shared timeline (snapping to the
 * frame grid, the playhead and other clips' edges; hold Shift to disable anchor snapping).
 * Clicking or dragging on the ruler / empty space scrubs. Ctrl/⌘ + wheel zooms.
 */
export function Timeline(): React.JSX.Element | null {
  const { tracks, duration, fps, blind } = useStore(
    useShallow((s) => ({ tracks: s.tracks, duration: timelineDuration(s), fps: masterFps(s), blind: s.blind.on && !s.blind.revealed }))
  )
  const time = useStore((s) => s.time)
  const areaRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(600)
  const [zoom, setZoom] = useState(1)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [hint, setHint] = useState<string | null>(null)

  useEffect(() => {
    const el = areaRef.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Only videos have timing; still images would just add empty rows.
  const videos = tracks.filter((t) => t.kind === 'video')
  if (videos.length === 0) return null
  const rows = videos

  // Freeze the scale while a clip is dragged: moving it extends the timeline, and rescaling under
  // the pointer would make the clip run away from the cursor.
  const span = drag?.kind === 'clip' ? drag.span : Math.max(duration, 0.5) * 1.04
  const pps = ((width - PAD * 2) / span) * zoom
  const contentW = Math.max(width, span * pps + PAD * 2)
  const step = tickStep(pps)
  const ticks: number[] = []
  for (let t = 0; t <= span + 1e-9; t += step) ticks.push(t)
  const xOf = (t: number): number => PAD + t * pps
  const timeAt = (clientX: number): number => {
    const r = areaRef.current!.getBoundingClientRect()
    return Math.max(0, Math.min(duration, (clientX - r.left + areaRef.current!.scrollLeft - PAD) / pps))
  }

  const s = useStore.getState()

  const onPointerDown = (e: React.PointerEvent, clip?: TrackMeta): void => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    e.stopPropagation()
    if (clip) {
      setDrag({ kind: 'clip', id: clip.id, startX: e.clientX, startOffset: clip.offset, duration: clip.duration, span })
    } else {
      setDrag({ kind: 'scrub' })
      s.setPlaying(false)
      s.seek(timeAt(e.clientX))
    }
  }

  const onPointerMove = (e: React.PointerEvent): void => {
    if (!drag) return
    if (drag.kind === 'scrub') {
      s.seek(timeAt(e.clientX))
      return
    }
    const raw = drag.startOffset + (e.clientX - drag.startX) / pps
    const others = useStore.getState().tracks.filter((t) => t.kind === 'video' && t.id !== drag.id)
    const anchors = e.shiftKey ? [] : [0, useStore.getState().time, ...others.flatMap((t) => [t.offset, t.offset + t.duration])]
    const offset = snapOffset(raw, drag.duration, fps, anchors, pps)
    s.setTrackOffset(drag.id, offset)
    setHint(tr('timeline.offset', { sign: offset >= 0 ? '+' : '', s: offset.toFixed(3), frames: Math.round(offset * fps) }))
  }

  const onPointerUp = (): void => {
    setDrag(null)
    setHint(null)
  }

  const onWheel = (e: React.WheelEvent): void => {
    if (!(e.ctrlKey || e.metaKey)) return
    e.preventDefault()
    setZoom((z) => Math.min(200, Math.max(1, z * Math.exp(-e.deltaY * 0.002))))
  }

  return (
    <section className="timeline" style={{ height: Math.min(RULER_H + ROW_H * rows.length + 1, 190) }} data-testid="timeline">
      <div className="tl-heads">
        <div className="tl-head-ruler">
          <span>{tr('timeline.title')}</span>
          {zoom > 1 && (
            <button className="tl-zoom" onClick={() => setZoom(1)} data-tip={tr('timeline.fitWidth')}>
              {zoom.toFixed(1)}×
            </button>
          )}
        </div>
        {rows.map((t) => (
          <div key={t.id} className={`tl-head${t.visible ? '' : ' off'}`} style={{ height: ROW_H }}>
            <span className="badge" style={{ background: blind ? 'var(--blind)' : t.color }}>
              {blind ? '?' : t.label}
            </span>
            <span className="tl-name">{blind ? tr('timeline.blind') : t.name}</span>
            {t.kind === 'video' && t.offset > 0 && (
              <button className="tl-offset" data-tip={tr('timeline.resetOffset')} onClick={() => s.setTrackOffset(t.id, 0)}>
                +{t.offset.toFixed(2)}s
                <Icon name="close" size={11} />
              </button>
            )}
          </div>
        ))}
      </div>
      <div
        className="tl-area"
        ref={areaRef}
        onPointerDown={(e) => onPointerDown(e)}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onWheel={onWheel}
      >
        <div className="tl-content" style={{ width: contentW, height: RULER_H + ROW_H * rows.length }}>
          <div className="tl-ruler" style={{ height: RULER_H }}>
            {ticks.map((t) => (
              <span key={t.toFixed(4)} className="tl-tick" style={{ left: xOf(t) }}>
                {formatRulerTime(t, step)}
              </span>
            ))}
          </div>
          {rows.map((t, i) => (
            <div key={t.id} className={`tl-row${t.visible ? '' : ' off'}`} style={{ top: RULER_H + i * ROW_H, height: ROW_H }}>
              {t.kind === 'video' ? (
                <div
                  className={`tl-clip${drag?.kind === 'clip' && drag.id === t.id ? ' dragging' : ''}`}
                  style={{
                    left: xOf(t.offset),
                    width: Math.max(4, t.duration * pps),
                    ['--c' as string]: blind ? 'var(--blind)' : t.color,
                    backgroundImage: t.thumbnail && !blind ? `url(${t.thumbnail})` : undefined
                  }}
                  onPointerDown={(e) => onPointerDown(e, t)}
                  data-tip={tr('timeline.dragTip')}
                  data-testid="tl-clip"
                >
                  <span>{blind ? '' : t.name}</span>
                </div>
              ) : (
                <div className="tl-still" style={{ left: PAD, width: Math.max(4, span * pps) }}>
                  <span>{tr('timeline.stillImage')}</span>
                </div>
              )}
            </div>
          ))}
          <div className="tl-playhead" style={{ left: xOf(time) }} />
        </div>
      </div>
      {hint && <div className="tl-hint">{hint}</div>}
    </section>
  )
}
