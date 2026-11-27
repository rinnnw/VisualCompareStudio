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
import { trackFit } from '../core/framePixels'
import type { Fit } from '../core/geometry'
import { FitTag } from './FitTag'
import { relinkMissing } from '../core/project'
import type { Dataset } from '../core/dataset'
import { t as tr } from '../../../shared/i18n'

const formatBytes = (b: number): string =>
  b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`

const PLANS = ['remux', 'transcode', 'convert'] as const
const planLabel = (plan: string): string | null => ((PLANS as readonly string[]).includes(plan) ? tr(`media.plan.${plan as (typeof PLANS)[number]}`) : null)

/** Small badges describing how faithfully the track is shown. */
function TrackTags({ t, fit }: { t: TrackMeta; fit: Fit | null }): React.JSX.Element | null {
  const tags: { text: string; title: string; tone?: 'ok' | 'warn' }[] = []
  if (t.kind === 'video') {
    if (t.exact) tags.push({ text: tr('media.exact'), title: tr('media.exactTip'), tone: 'ok' })
    const plan = planLabel(t.source.plan)
    if (plan)
      tags.push({
        text: plan,
        title:
          t.source.plan === 'remux'
            ? tr('media.remuxTip')
            : tr('media.transcodeTip', {
                codec: t.source.codec ?? tr('media.unknown'),
                depth: t.source.bitDepth > 8 ? tr('media.depthSuffix', { n: t.source.bitDepth }) : ''
              }),
        tone: t.source.plan === 'transcode' ? 'warn' : undefined
      })
    if (t.source.codec) tags.push({ text: t.source.codec.toUpperCase(), title: tr('media.codecTip') })
  }
  if (t.source.plan !== 'browser' && t.kind === 'video') {
    tags.push(
      t.source.colorSpace
        ? { text: t.source.colorSpace.toUpperCase(), title: tr('media.colorTip') }
        : { text: tr('media.noColorTag'), title: tr('media.noColorTagTip'), tone: 'warn' }
    )
  }
  if (t.kind === 'image') {
    const fmt = (t.source.codec ?? t.source.container ?? '').replace('mjpeg', 'jpeg')
    if (fmt && fmt !== 'image') tags.push({ text: fmt.toUpperCase(), title: tr('media.formatTip') })
    if (t.source.bitDepth > 8) tags.push({ text: `${t.source.bitDepth} bit`, title: tr('media.depthTip') })
    if (t.source.plan === 'convert')
      tags.push({ text: tr('media.converted'), title: tr('media.convertedTip') })
  }
  if (!tags.length && (!fit || fit.kind === 'same')) return null
  return (
    <div className="tags">
      {fit && <FitTag fit={fit} />}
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
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('media.searchSamples', { n: ds.samples.length })} spellCheck={false} data-testid="sample-search" />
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
        {rows.length === 0 && <li className="note empty-note">{tr('media.noMatchingSamples')}</li>}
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
              {tr('media.tabMethods')}
            </button>
            <button
              className={`seg-btn${tab === 'samples' ? ' on' : ''}`}
              onClick={() => s.setPanelTab('samples')}
              role="tab"
              aria-selected={tab === 'samples'}
              data-testid="tab-samples"
            >
              {ds.source === 'groups' ? tr('media.tabGroups') : tr('media.tabSamples')}
            </button>
          </div>
        ) : (
          <h2>{tr('media.title')}</h2>
        )}
        {s.tracks.length > 0 && tab === 'tracks' && (
          <span className="count-pill" data-tip={tr('media.countTip', { active, total: s.tracks.length, max: MAX_TRACKS })}>
            {active}/{s.tracks.length}
          </span>
        )}
        <span className="grow" />
        {!ds && window.vcs && s.tracks.some((t) => t.path) && (
          <IconButton icon="group" label={tr('media.group')} tip={tr('media.groupTip')} className="sm" onClick={() => useStore.setState({ groupsOpen: true })} data-testid="make-group" />
        )}
        <IconButton icon="paste" tip={tr('media.paste')} kbd="Ctrl/⌘+V" onClick={() => void importClipboard()} />
        <IconButton icon="plus" tip={tr('media.importFiles')} kbd="Ctrl/⌘+O" onClick={onImport} />
      </div>

      {(window.vcs && (activeVideos >= PROXY_SUGGEST_AT || s.useProxies)) && (
        <div className="notice">
          <Icon name="bolt" size={15} />
          <span>{s.useProxies ? tr('media.proxyOn') : tr('media.proxySuggest', { n: activeVideos })}</span>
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
            {proxyBusy ? tr('media.proxyBusy') : s.useProxies ? tr('media.turnOff') : tr('media.turnOn')}
          </button>
        </div>
      )}
      {activeVideos > SMOOTH_VIDEO_LIMIT && !s.useProxies && (
        <div className="notice warn">
          <Icon name="warn" size={15} />
          <span>{tr(window.vcs ? 'media.tooManyVideos' : 'media.tooManyVideosWeb', { n: activeVideos })}</span>
        </div>
      )}
      {s.relink && (
        <div className="notice warn" data-testid="relink-notice">
          <Icon name="warn" size={15} />
          <span data-tip={s.relink.missing.join('\n')}>
            {tr('media.missingFiles', { n: s.relink.missing.length })}
          </span>
          <button className="btn btn-label sm" onClick={() => void relinkMissing()} data-tip={tr('media.relinkTip')} data-testid="relink">
            {tr('media.relink')}
          </button>
          <IconButton icon="close" tip={tr('media.ignore')} className="xs" onClick={() => useStore.setState({ relink: null })} />
        </div>
      )}
      {blindHidden && (
        <div className="notice accent">
          <Icon name="blind" size={15} />
          <span>{tr('media.blindNotice')}</span>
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
                {t.missing && <span className="thumb-missing">{tr('media.noFile')}</span>}
                {t.thumbnail && !blindHidden && !t.missing && <img src={t.thumbnail} alt="" draggable={false} />}
                <span className="badge">{blindHidden ? `#${pos.get(t.id) ?? '-'}` : s.blind.on ? `#${pos.get(t.id) ?? '-'} ${t.label}` : t.label}</span>
              </div>
              <div className="track-info">
                <div className="track-name">
                  <span className="tn-text" title={blindHidden ? '' : t.name}>
                    {blindHidden ? tr('media.hidden') : t.name}
                  </span>
                  {isRef && !blindHidden && <Icon name="star" size={12} className="tn-ref" />}
                  {s.audioId === t.id && t.kind === 'video' && !blindHidden && <Icon name="volume" size={12} className="tn-audio" />}
                  {!t.visible && <Icon name="eyeOff" size={12} className="tn-hidden" />}
                </div>
                {!blindHidden && t.methodId && (
                  <div className="track-file" title={t.fileName ?? ''}>
                    {t.missing
                      ? s.relink && ds?.methods.some((m) => m.id === t.methodId && s.relink!.missing.includes(m.folder))
                        ? tr('media.folderMissing')
                        : t.fileName
                          ? tr('media.cannotOpen', { name: t.fileName })
                          : tr('media.noFileForSample')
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
                    tip={isRef ? tr('media.refTip') : tr('media.setRef')}
                    active={isRef}
                    className="star"
                    onClick={() => s.setReference(t.id)}
                  />
                )}
                {t.kind === 'video' && !blindHidden && (
                  <IconButton
                    icon={s.audioId === t.id ? 'volume' : 'mute'}
                    tip={s.audioId === t.id ? tr('media.audioOn') : tr('media.audioOff')}
                    active={s.audioId === t.id}
                    onClick={() => s.setAudio(t.id)}
                  />
                )}
                <IconButton icon={t.visible ? 'eye' : 'eyeOff'} tip={t.visible ? tr('common.hide') : tr('common.show')} onClick={() => s.toggleVisible(t.id)} />
                {!t.methodId && <IconButton icon="close" tip={tr('common.remove')} onClick={() => remove(t.id)} className="danger" />}
              </div>
              {!blindHidden && !t.missing && <TrackTags t={t} fit={trackFit(s, t.id)} />}
            </li>
          )
        })}
        {s.tracks.length > 0 && s.tracks.length < MAX_TRACKS && !ds && (
          <li className="add-card">
            <button onClick={onImport}>
              <Icon name="plus" size={15} />
              <span>{tr('media.add')}</span>
              <small>{tr('media.addHint')}</small>
            </button>
          </li>
        )}
      </ol>

      <div className="panel-foot">
        <button
          className="btn btn-label sm ghost"
          onClick={() => s.setLanguage(s.lang === 'zh' ? 'en' : 'zh')}
          data-tip={tr('common.languageTip')}
          data-testid="lang-toggle"
        >
          <Icon name="language" />
          <span className="btn-text">{tr('common.switchLanguage')}</span>
        </button>
        <button className="btn btn-label sm ghost" onClick={() => useStore.setState({ guideOpen: true })} data-tip={tr('guide.openTip')} data-kbd="F1" data-testid="guide-open">
          <Icon name="info" />
          <span className="btn-text">{tr('guide.open')}</span>
        </button>
        <button className="btn btn-label sm ghost" onClick={onShortcuts} data-tip={tr('media.shortcutsTip')} data-kbd="?">
          <Icon name="keyboard" />
          <span className="btn-text">{tr('media.shortcuts')}</span>
        </button>
      </div>
    </aside>
  )
}
