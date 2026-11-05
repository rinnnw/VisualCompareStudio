import { useState } from 'react'
import { useStaticState } from '../store'
import { activeTracks, MAX_TRACKS, SMOOTH_VIDEO_LIMIT, effectiveReference } from '../core/modes'
import { disposeMedia } from '../core/media'
import { formatDuration } from '../core/time'
import { Icon } from './Icon'

const formatBytes = (b: number): string =>
  b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`

export function MediaPanel({ onImport }: { onImport: () => void }): React.JSX.Element {
  const s = useStaticState()
  const [dragId, setDragId] = useState<string | null>(null)
  const [overIndex, setOverIndex] = useState<number | null>(null)
  const ref = effectiveReference(s)
  const activeVideos = activeTracks(s.tracks).filter((t) => t.kind === 'video').length

  const remove = (id: string): void => {
    s.removeTrack(id)
    disposeMedia(id)
  }

  return (
    <aside className="panel">
      <div className="panel-head">
        <span>素材</span>
        <span className="count">
          {activeTracks(s.tracks).length} / {s.tracks.length}
          <small> · 上限 {MAX_TRACKS}</small>
        </span>
      </div>

      <button className="dropzone" onClick={onImport}>
        <Icon name="upload" size={18} />
        <span>拖入或点击导入（可多选）</span>
      </button>

      {activeVideos > SMOOTH_VIDEO_LIMIT && (
        <div className="warn">同时播放 {activeVideos} 路视频可能卡顿。可先隐藏部分轨道（P2 将提供低分辨率代理）。</div>
      )}

      <ol className="tracks">
        {s.tracks.map((t, i) => (
          <li
            key={t.id}
            className={`track${t.visible ? '' : ' hidden'}${overIndex === i && dragId ? ' drop-target' : ''}`}
            draggable
            onDragStart={(e) => {
              setDragId(t.id)
              e.dataTransfer.effectAllowed = 'move'
              e.dataTransfer.setData('application/x-vcs-track', t.id)
            }}
            onDragOver={(e) => {
              if (!dragId) return
              e.preventDefault()
              e.stopPropagation()
              setOverIndex(i)
            }}
            onDrop={(e) => {
              if (!dragId) return
              e.preventDefault()
              e.stopPropagation()
              s.moveTrack(dragId, i)
              setDragId(null)
              setOverIndex(null)
            }}
            onDragEnd={() => {
              setDragId(null)
              setOverIndex(null)
            }}
            data-testid="track"
          >
            <span className="grip">
              <Icon name="drag" size={14} />
            </span>
            <div className="thumb" style={{ borderColor: t.color }}>
              {t.thumbnail && <img src={t.thumbnail} alt="" />}
              <span className="badge" style={{ background: t.color }}>
                {t.label}
              </span>
            </div>
            <div className="track-info">
              <div className="track-name" title={t.name}>
                {t.name}
              </div>
              <div className="track-meta">
                {t.kind === 'video' ? '视频' : '图片'} · {t.width}×{t.height}
                {t.kind === 'video' && (
                  <>
                    {' '}
                    · {formatDuration(t.duration)} · {t.fpsEstimated ? '~' : ''}
                    {t.fps}fps
                  </>
                )}
                {' '}· {formatBytes(t.sizeBytes)}
              </div>
            </div>
            <div className="track-actions">
              <button
                className={ref === t.id ? 'on star' : 'star'}
                title={ref === t.id ? '参考轨道（差异模式以它为基准）' : '设为参考'}
                onClick={() => s.setReference(t.id)}
              >
                <Icon name="star" size={14} />
              </button>
              {t.kind === 'video' && (
                <button
                  className={s.audioId === t.id ? 'on' : ''}
                  title={s.audioId === t.id ? '正在播放这一路的声音' : '播放这一路的声音'}
                  onClick={() => s.setAudio(t.id)}
                >
                  <Icon name={s.audioId === t.id ? 'volume' : 'mute'} size={14} />
                </button>
              )}
              <button title={t.visible ? '隐藏' : '显示'} onClick={() => s.toggleVisible(t.id)}>
                <Icon name={t.visible ? 'eye' : 'eyeOff'} size={14} />
              </button>
              <button title="移除" onClick={() => remove(t.id)}>
                <Icon name="close" size={14} />
              </button>
            </div>
          </li>
        ))}
      </ol>

      <details className="shortcuts">
        <summary>快捷键</summary>
        <dl>
          <dt>空格 / K</dt><dd>播放 / 暂停</dd>
          <dt>← →</dt><dd>上 / 下一帧</dd>
          <dt>Shift + ← →</dt><dd>后退 / 前进 1 秒</dd>
          <dt>J / L</dt><dd>减速 / 加速</dd>
          <dt>G S V D</dt><dd>网格 / 并排 / 滑块 / 差异</dd>
          <dt>滚轮 / 拖动</dt><dd>同步缩放 / 平移</dd>
          <dt>0 · 1</dt><dd>适应窗口 · 1:1 像素</dd>
          <dt>双击</dt><dd>放大单格 / 返回</dd>
          <dt>Ctrl/⌘ + 点两格</dt><dd>这两路进入滑块</dd>
          <dt>Esc</dt><dd>返回</dd>
        </dl>
      </details>
    </aside>
  )
}
