import { useMemo, useState } from 'react'
import { useStaticState, useStore } from '../store'
import { activeTracks, displayOrder, MAX_TRACKS, SMOOTH_VIDEO_LIMIT, effectiveReference } from '../core/modes'
import { disableProxies, enableProxies, PROXY_SUGGEST_AT } from '../core/proxy'
import { disposeMedia } from '../core/media'
import { formatDuration } from '../core/time'
import { Icon } from './Icon'
import { IconButton } from './ui'
import { importClipboard } from '../core/importing'
import type { TrackMeta } from '../core/types'
import { showSample } from '../core/datasetRuntime'
import { relinkMissing } from '../core/project'
import type { Dataset } from '../core/dataset'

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
        <span key={g.text} className={`tag${g.tone ? ` ${g.tone}` : ''}`} data-tip={g.title}>
          {g.text}
        </span>
      ))}
    </div>
  )
}

/** Sample list for dataset mode: search by name, dots show which methods have a file. */
function SampleList({ ds }: { ds: Dataset }): React.JSX.Element {
  const index = useStore((s) => s.sampleIndex)
  const tracks = useStore((s) => s.tracks)
  const [q, setQ] = useState('')
  const colors = useMemo(() => new Map(tracks.map((t) => [t.methodId, t.color])), [tracks])
  const needle = q.trim().toLowerCase()
  const rows = ds.samples.map((s, i) => ({ s, i })).filter(({ s }) => !needle || s.key.toLowerCase().includes(needle))
  return (
    <>
      <label className="search">
        <Icon name="search" size={14} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`搜索 ${ds.samples.length} 个样本`} spellCheck={false} data-testid="sample-search" />
      </label>
      <ol className="samples" data-testid="sample-list">
        {rows.map(({ s, i }) => (
          <li key={s.key}>
            <button
              className={`sample${i === index ? ' on' : ''}`}
              onClick={() => void showSample(i)}
              ref={i === index ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
              data-testid="sample-row"
            >
              <span className="sample-idx">{i + 1}</span>
              <span className="sample-key" title={s.key}>
                {s.key}
              </span>
              <span className="sample-dots" aria-hidden="true">
                {ds.methods.map((m) => (
                  <i key={m.id} style={{ background: s.files[m.id] ? colors.get(m.id) : 'transparent' }} className={s.files[m.id] ? '' : 'none'} />
                ))}
              </span>
            </button>
          </li>
        ))}
        {rows.length === 0 && <li className="note empty-note">没有匹配的样本</li>}
      </ol>
    </>
  )
}

export function MediaPanel({ onImport, onShortcuts }: { onImport: () => void; onShortcuts: () => void }): React.JSX.Element {
  const s = useStaticState()
  const [dragId, setDragId] = useState<string | null>(null)
  const [overIndex, setOverIndex] = useState<number | null>(null)
  const ref = effectiveReference(s)
  const active = activeTracks(s.tracks).length
  const activeVideos = activeTracks(s.tracks).filter((t) => t.kind === 'video').length
  const blindHidden = s.blind.on && !s.blind.revealed
  // During a blind test list tracks in the shuffled display order so the panel can't give it away.
  const list = blindHidden ? [...displayOrder(s), ...s.tracks.filter((t) => !t.visible)] : s.tracks
  const pos = new Map(displayOrder(s).map((t, i) => [t.id, i + 1]))
  const [proxyBusy, setProxyBusy] = useState(false)
  const ds = s.dataset
  const tab = ds ? s.panelTab : 'tracks'

  const remove = (id: string): void => {
    s.removeTrack(id)
    disposeMedia(id)
  }

  return (
    <aside className="panel side-panel">
      <div className="panel-head">
        {ds ? (
          <div className="seg panel-tabs" role="tablist">
            <button className={`seg-btn${tab === 'tracks' ? ' on' : ''}`} onClick={() => s.setPanelTab('tracks')} role="tab" aria-selected={tab === 'tracks'}>
              方法
            </button>
            <button
              className={`seg-btn${tab === 'samples' ? ' on' : ''}`}
              onClick={() => s.setPanelTab('samples')}
              role="tab"
              aria-selected={tab === 'samples'}
              data-testid="tab-samples"
            >
              样本
            </button>
          </div>
        ) : (
          <h2>素材</h2>
        )}
        {s.tracks.length > 0 && tab === 'tracks' && (
          <span className="count-pill" data-tip={`显示中 ${active} 路，共 ${s.tracks.length} 路（上限 ${MAX_TRACKS}）`}>
            {active}/{s.tracks.length}
          </span>
        )}
        <span className="grow" />
        <IconButton icon="paste" tip="从剪贴板粘贴" kbd="Ctrl/⌘+V" onClick={() => void importClipboard()} />
        <IconButton icon="plus" tip="导入文件" kbd="Ctrl/⌘+O" onClick={onImport} />
      </div>

      {(window.vcs && (activeVideos >= PROXY_SUGGEST_AT || s.useProxies)) && (
        <div className="notice">
          <Icon name="bolt" size={15} />
          <span>{s.useProxies ? '代理播放中（540p），暂停时仍显示原片' : `${activeVideos} 路视频同时播放，可用低分辨率代理`}</span>
          <button
            className="btn btn-label sm"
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
        <div className="notice warn">
          <Icon name="warn" size={15} />
          <span>同时播放 {activeVideos} 路视频可能卡顿{window.vcs ? '，建议开启代理播放' : '，可先隐藏部分轨道'}。</span>
        </div>
      )}
      {s.relink && (
        <div className="notice warn" data-testid="relink-notice">
          <Icon name="warn" size={15} />
          <span data-tip={s.relink.missing.join('\n')}>
            {s.relink.missing.length} 个文件或文件夹找不到（可能被移动了）
          </span>
          <button className="btn btn-label sm" onClick={() => void relinkMissing()} data-tip="选择它们现在所在的文件夹，按名称自动找回" data-testid="relink">
            查找…
          </button>
          <IconButton icon="close" tip="忽略" className="xs" onClick={() => useStore.setState({ relink: null })} />
        </div>
      )}
      {blindHidden && (
        <div className="notice accent">
          <Icon name="blind" size={15} />
          <span>盲测中：顺序已打乱，文件名已隐藏。评估后点「揭晓」。</span>
        </div>
      )}

      {tab === 'samples' && ds && <SampleList ds={ds} />}

      <ol className="tracks" hidden={tab !== 'tracks'}>
        {list.map((t, i) => {
          const isRef = ref === t.id
          const color = blindHidden ? 'var(--blind)' : t.color
          return (
            <li
              key={t.id}
              className={`track${t.visible ? '' : ' hidden'}${isRef && !blindHidden ? ' is-ref' : ''}${overIndex === i && dragId ? ' drop-target' : ''}`}
              style={{ ['--c' as string]: color }}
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
              <span className="grip" aria-hidden="true">
                <Icon name="drag" size={14} />
              </span>
              <div className="thumb">
                {t.missing && <span className="thumb-missing">无文件</span>}
                {t.thumbnail && !blindHidden && !t.missing && <img src={t.thumbnail} alt="" draggable={false} />}
                <span className="badge">{blindHidden ? `#${pos.get(t.id) ?? '-'}` : s.blind.on ? `#${pos.get(t.id) ?? '-'} ${t.label}` : t.label}</span>
              </div>
              <div className="track-info">
                <div className="track-name">
                  <span className="tn-text" title={blindHidden ? '' : t.name}>
                    {blindHidden ? '已隐藏' : t.name}
                  </span>
                  {isRef && !blindHidden && <Icon name="star" size={12} className="tn-ref" />}
                  {s.audioId === t.id && t.kind === 'video' && !blindHidden && <Icon name="volume" size={12} className="tn-audio" />}
                  {!t.visible && <Icon name="eyeOff" size={12} className="tn-hidden" />}
                </div>
                {!blindHidden && t.methodId && (
                  <div className="track-file" title={t.fileName ?? ''}>
                    {t.missing
                      ? s.relink && ds?.methods.some((m) => m.id === t.methodId && s.relink!.missing.includes(m.folder))
                        ? '文件夹找不到'
                        : t.fileName
                          ? `无法打开 ${t.fileName}`
                          : '这个样本没有对应文件'
                      : t.fileName}
                  </div>
                )}
                {!blindHidden && !t.missing && (
                  <div className="track-meta">
                    {t.width}×{t.height}
                    {t.kind === 'video' && (
                      <>
                        <i>·</i>
                        {formatDuration(t.duration)}
                        <i>·</i>
                        {t.fpsSource === 'container' ? '' : '~'}
                        {t.fps} fps
                      </>
                    )}
                    <i>·</i>
                    {formatBytes(t.sizeBytes)}
                  </div>
                )}
              </div>
              <div className="track-actions">
                {!blindHidden && (
                  <IconButton
                    icon="star"
                    tip={isRef ? '参考轨道：差异、指标和对齐以它为基准' : '设为参考'}
                    active={isRef}
                    className="star"
                    onClick={() => s.setReference(t.id)}
                  />
                )}
                {t.kind === 'video' && !blindHidden && (
                  <IconButton
                    icon={s.audioId === t.id ? 'volume' : 'mute'}
                    tip={s.audioId === t.id ? '正在播放这一路的声音' : '播放这一路的声音'}
                    active={s.audioId === t.id}
                    onClick={() => s.setAudio(t.id)}
                  />
                )}
                <IconButton icon={t.visible ? 'eye' : 'eyeOff'} tip={t.visible ? '隐藏' : '显示'} onClick={() => s.toggleVisible(t.id)} />
                {!t.methodId && <IconButton icon="close" tip="移除" onClick={() => remove(t.id)} className="danger" />}
              </div>
              {!blindHidden && !t.missing && <TrackTags t={t} />}
            </li>
          )
        })}
        {s.tracks.length > 0 && s.tracks.length < MAX_TRACKS && !ds && (
          <li className="add-card">
            <button onClick={onImport}>
              <Icon name="plus" size={15} />
              <span>添加素材</span>
              <small>拖入、粘贴或点击选择</small>
            </button>
          </li>
        )}
      </ol>

      <div className="panel-foot">
        <button className="btn btn-label sm ghost" onClick={onShortcuts} data-tip="全部快捷键" data-kbd="?">
          <Icon name="keyboard" />
          <span className="btn-text">快捷键</span>
        </button>
      </div>
    </aside>
  )
}
