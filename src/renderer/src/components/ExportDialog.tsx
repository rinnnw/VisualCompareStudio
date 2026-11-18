import { useMemo, useRef, useState } from 'react'
import { exportScreenshot, exportSizes, exportVideo, nativeLayout } from '../core/export'
import { masterFps, timelineDuration, useStore } from '../store'
import { Icon } from './Icon'
import { IconButton } from './ui'
import { t as tr } from '../../../shared/i18n'

type Kind = 'video' | 'image'

export function ExportDialog({ onClose, stageSize }: { onClose: () => void; stageSize: () => { w: number; h: number } }): React.JSX.Element {
  const s = useStore.getState()
  const hasVideo = timelineDuration(s) > 0
  const isElectron = !!window.vcs
  const [kind, setKind] = useState<Kind>(hasVideo && isElectron ? 'video' : 'image')
  const sizes = useMemo(() => exportSizes(stageSize()), [stageSize])
  const [sizeId, setSizeId] = useState(sizes.some((x) => x.id === 'native' && x.size.w <= 3840 && x.size.h <= 2160) ? 'native' : '1080')
  const [shotNative, setShotNative] = useState(false)
  const [labels, setLabels] = useState(true)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const fps = masterFps(s)
  const frames = Math.round(timelineDuration(s) * fps)

  const start = async (): Promise<void> => {
    setError(null)
    try {
      if (kind === 'image') {
        const path = await exportScreenshot(labels, shotNative, stageSize())
        if (path) useStore.getState().showToast(tr('exporter.screenshotSaved', { path }))
        onClose()
        return
      }
      const ac = new AbortController()
      abortRef.current = ac
      setProgress({ done: 0, total: frames })
      const size = sizes.find((x) => x.id === sizeId)!.size
      const native = sizeId === 'native' ? nativeLayout(useStore.getState(), stageSize()) : null
      const path = await exportVideo({
        size,
        native: native ? { state: native.state } : undefined,
        withLabels: labels,
        signal: ac.signal,
        onProgress: (done, total) => setProgress({ done, total })
      })
      if (path) {
        useStore.getState().showToast(tr('exporter.videoSaved', { path }))
        window.vcs?.showItemInFolder(path)
      }
      onClose()
    } catch (e) {
      setProgress(null)
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && !progress && onClose()}>
      <div className="modal" role="dialog" aria-label={tr('exporter.title')} data-testid="export-dialog">
        <header className="modal-head">
          <Icon name="download" />
          <h3>{tr('exporter.title')}</h3>
          {!progress && <IconButton icon="close" tip={tr('common.close')} kbd="Esc" onClick={onClose} />}
        </header>
        <div className="seg full">
          <button className={`seg-btn${kind === 'video' ? ' on' : ''}`} onClick={() => setKind('video')} disabled={!hasVideo || !isElectron || !!progress}
            data-tip={!isElectron ? tr('exporter.videoDesktop') : !hasVideo ? tr('exporter.noVideo') : undefined}>
            {tr('exporter.video')}
          </button>
          <button className={`seg-btn${kind === 'image' ? ' on' : ''}`} onClick={() => setKind('image')} disabled={!!progress}>
            {tr('exporter.screenshot')}
          </button>
        </div>
        {kind === 'video' ? (
          <>
            <label className="row">
              <span>{tr('exporter.resolution')}</span>
              <select value={sizeId} onChange={(e) => setSizeId(e.target.value)} disabled={!!progress}>
                {sizes.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.label}
                  </option>
                ))}
              </select>
            </label>
            <p className="note">
              {tr('exporter.videoNote', { frames, fps })}
              {s.audioId && !s.muted ? tr('exporter.withAudio') : tr('exporter.noAudio')}
            </p>
          </>
        ) : (
          <>
            <div className="seg full">
              <button className={`seg-btn${!shotNative ? ' on' : ''}`} onClick={() => setShotNative(false)}>
                {tr('exporter.currentView')}
              </button>
              <button className={`seg-btn${shotNative ? ' on' : ''}`} onClick={() => setShotNative(true)} data-testid="shot-native">
                {tr('exporter.native')}
              </button>
            </div>
            <p className="note">
              {shotNative
                ? tr('exporter.nativeNote', { size: ((n) => (n ? `${n.size.w}×${n.size.h}` : ''))(sizes.find((x) => x.id === 'native')) })
                : tr('exporter.viewNote')}
            </p>
          </>
        )}
        <label className="row check">
          <input type="checkbox" className="switch" checked={labels} onChange={(e) => setLabels(e.target.checked)} disabled={!!progress} />
          <span>{tr('exporter.labels')}</span>
        </label>
        {progress && (
          <div className="progress">
            <div className="bar">
              <span style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} />
            </div>
            <span>
              {progress.done} / {progress.total}
            </span>
          </div>
        )}
        {error && (
          <div className="notice danger">
            <Icon name="warn" size={15} />
            <span>{tr('exporter.failed', { error })}</span>
          </div>
        )}
        <div className="actions">
          {progress ? (
            <button className="btn btn-label" onClick={() => abortRef.current?.abort()}>
              {tr('common.cancel')}
            </button>
          ) : (
            <>
              <button className="btn btn-label" onClick={onClose}>
              {tr('common.cancel')}
            </button>
              <button className="btn btn-label primary" onClick={() => void start()} data-testid="export-start">
                <Icon name="download" />
                <span className="btn-text">{tr('exporter.export')}</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
