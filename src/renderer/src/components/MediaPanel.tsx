import { useState } from 'react'
import { useStaticState } from '../store'
import { activeTracks, displayOrder, MAX_TRACKS, SMOOTH_VIDEO_LIMIT, effectiveReference } from '../core/modes'
import { disableProxies, enableProxies, PROXY_SUGGEST_AT } from '../core/proxy'
import { disposeMedia } from '../core/media'
import { formatDuration } from '../core/time'
import { Icon } from './Icon'
import type { TrackMeta } from '../core/types'

const formatBytes = (b: number): string =>
  b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`

const PLAN_LABEL: Record<string, string> = { remux: '重封装', transcode: '已转码', convert: '已转换' }

/** Small badges describing how faithfully the track is shown. */
function TrackTags({ t }: { t: TrackMeta }): React.JSX.Element | null {
  const tags: { text: string; title: string; tone?: 'ok' | 'warn' }[] = []
  if (t.kind === 'video') {
    if (t.exact) tags.push({ text: '帧精确', title: '暂停和步进时逐帧精确解码（WebCodecs）', tone: 'ok' })
    const plan = PLAN_LABEL[t.source.plan]
    if (plan)
      tags.push({
        text: plan,
        title:
          t.source.plan === 'remux'
            ? '视频流原样复制到 MP4，像素不变'
            : `原格式（${t.source.codec ?? '未知'}${t.source.bitDepth > 8 ? `，${t.source.bitDepth} bit` : ''}）无法直接解码，已转为近无损 H.264（8 bit 4:2:0），像素会有细微变化`,
        tone: t.source.plan === 'transcode' ? 'warn' : undefined
      })
    if (t.source.codec) tags.push({ text: t.source.codec.toUpperCase(), title: '视频编码' })
  }
  if (t.source.plan !== 'browser' && t.kind === 'video') {
    tags.push(
      t.source.colorSpace
        ? { text: t.source.colorSpace.toUpperCase(), title: '文件标注的色彩矩阵' }
        : { text: '无色彩标签', title: '文件没有标注色彩空间，播放器会按分辨率猜测（标清 BT.601，高清 BT.709）', tone: 'warn' }
    )
  }
  if (t.kind === 'image') {
    const fmt = (t.source.codec ?? t.source.container ?? '').replace('mjpeg', 'jpeg')
    if (fmt && fmt !== 'image') tags.push({ text: fmt.toUpperCase(), title: '图片格式' })
    if (t.source.bitDepth > 8) tags.push({ text: `${t.source.bitDepth} bit`, title: '每通道位深（显示时按 8 bit 渲染）' })
    if (t.source.plan === 'convert')
      tags.push({ text: '已转换', title: '浏览器不能直接显示这种格式，已无损转为 PNG（保留 16 bit）' })
  }
  if (!tags.length) return null
  return (
    <div className="tags">
      {tags.map((g) => (
        <span key={g.text} className={`tag${g.tone ? ` ${g.tone}` : ''}`} title={g.title}>
          {g.text}
        </span>
      ))}
    </div>
  )
}

export function MediaPanel({ onImport }: { onImport: () => void }): React.JSX.Element {
  const s = useStaticState()
  const [dragId, setDragId] = useState<string | null>(null)
  const [overIndex, setOverIndex] = useState<number | null>(null)
  const ref = effectiveReference(s)
  const activeVideos = activeTracks(s.tracks).filter((t) => t.kind === 'video').length
  const blindHidden = s.blind.on && !s.blind.revealed
  // During a blind test list tracks in the shuffled display order so the panel can't give it away.
  const list = blindHidden ? [...displayOrder(s), ...s.tracks.filter((t) => !t.visible)] : s.tracks
  const pos = new Map(displayOrder(s).map((t, i) => [t.id, i + 1]))
  const [proxyBusy, setProxyBusy] = useState(false)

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

      {window.vcs && (activeVideos >= PROXY_SUGGEST_AT || s.useProxies) && (
        <div className="proxy-toggle">
          <Icon name="bolt" size={14} />
          <span>{s.useProxies ? '代理播放中（540p），暂停时仍显示原片' : `${activeVideos} 路视频同时播放，可用低分辨率代理`}</span>
          <button
            disabled={proxyBusy}
            onClick={async () => {
              if (s.useProxies) return disableProxies()
              setProxyBusy(true)
              await enableProxies()
              setProxyBusy(false)
            }}
            data-testid="proxy-toggle"
          >
            {proxyBusy ? '生成中…' : s.useProxies ? '关闭' : '开启'}
          </button>
        </div>
      )}
      {activeVideos > SMOOTH_VIDEO_LIMIT && !s.useProxies && (
        <div className="warn">同时播放 {activeVideos} 路视频可能卡顿{window.vcs ? '，建议开启代理播放' : '，可先隐藏部分轨道'}。</div>
      )}
      {blindHidden && <div className="warn">盲测中：顺序已打乱，文件名已隐藏。评估完成后点「揭晓」。</div>}

      <ol className="tracks">
        {list.map((t, i) => (
          <li
            key={t.id}
            className={`track${t.visible ? '' : ' hidden'}${overIndex === i && dragId ? ' drop-target' : ''}`}
            draggable={!blindHidden}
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
            <div className="thumb" style={{ borderColor: blindHidden ? '#9a9aa4' : t.color }}>
              {t.thumbnail && !blindHidden && <img src={t.thumbnail} alt="" />}
              <span className="badge" style={{ background: blindHidden ? '#9a9aa4' : t.color }}>
                {blindHidden ? `#${pos.get(t.id) ?? '-'}` : s.blind.on ? `#${pos.get(t.id) ?? '-'} ${t.label}` : t.label}
              </span>
            </div>
            <div className="track-info">
              <div className="track-name" title={blindHidden ? '' : t.name}>
                {blindHidden ? '（已隐藏）' : t.name}
              </div>
              {!blindHidden && (
                <div className="track-meta">
                  {t.kind === 'video' ? '视频' : '图片'} · {t.width}×{t.height}
                  {t.kind === 'video' && (
                    <>
                      {' '}
                      · {formatDuration(t.duration)} · {t.fpsSource === 'container' ? '' : '~'}
                      {t.fps}fps
                    </>
                  )}
                  {' '}· {formatBytes(t.sizeBytes)}
                </div>
              )}
            </div>
            {!blindHidden && <TrackTags t={t} />}
            <div className="track-actions">
              {!blindHidden && (
                <button
                  className={ref === t.id ? 'on star' : 'star'}
                  title={ref === t.id ? '参考轨道（差异模式以它为基准）' : '设为参考'}
                  onClick={() => s.setReference(t.id)}
                >
                  <Icon name="star" size={14} />
                </button>
              )}
              {t.kind === 'video' && !blindHidden && (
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
          <dt>A</dt><dd>开 / 关画面对齐（对比对齐前后）</dd>
          <dt>P · N</dt><dd>取色（像素检查） · 文件信息</dd>
          <dt>C</dt><dd>切换通道：RGB → R → G → B → Alpha → 亮度</dd>
          <dt>I · B</dt><dd>指标面板 · 盲测 / 揭晓 / 结束</dd>
          <dt>Ctrl/⌘ + V</dt><dd>粘贴图片、文件或网址</dd>
          <dt>Ctrl/⌘ + S</dt><dd>保存项目</dd>
          <dt>Ctrl/⌘ + Shift + O</dt><dd>打开项目</dd>
          <dt>Ctrl/⌘ + E</dt><dd>导出</dd>
        </dl>
      </details>
    </aside>
  )
}
