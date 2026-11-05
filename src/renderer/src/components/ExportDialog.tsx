import { useMemo, useRef, useState } from 'react'
import { exportScreenshot, exportSizes, exportVideo, nativeLayout } from '../core/export'
import { masterFps, timelineDuration, useStore } from '../store'
import { Icon } from './Icon'
import { IconButton } from './ui'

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
        if (path) useStore.getState().showToast(`截图已保存：${path}`)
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
        useStore.getState().showToast(`视频已导出：${path}`)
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
      <div className="modal" role="dialog" aria-label="导出" data-testid="export-dialog">
        <header className="modal-head">
          <Icon name="download" />
          <h3>导出</h3>
          {!progress && <IconButton icon="close" tip="关闭" kbd="Esc" onClick={onClose} />}
        </header>
        <div className="seg full">
          <button className={`seg-btn${kind === 'video' ? ' on' : ''}`} onClick={() => setKind('video')} disabled={!hasVideo || !isElectron || !!progress}
            data-tip={!isElectron ? '导出视频需要桌面版' : !hasVideo ? '没有视频' : undefined}>
            视频 MP4
          </button>
          <button className={`seg-btn${kind === 'image' ? ' on' : ''}`} onClick={() => setKind('image')} disabled={!!progress}>
            截图 PNG
          </button>
        </div>
        {kind === 'video' ? (
          <>
            <label className="row">
              <span>分辨率</span>
              <select value={sizeId} onChange={(e) => setSizeId(e.target.value)} disabled={!!progress}>
                {sizes.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.label}
                  </option>
                ))}
              </select>
            </label>
            <p className="note">
              按当前对比模式和布局逐帧渲染，共 {frames} 帧 · {fps} fps · H.264。每一帧都从原始文件精确解码；
              {s.audioId && !s.muted ? '包含当前选中轨道的声音。' : '不含声音。'}
            </p>
          </>
        ) : (
          <>
            <div className="seg full">
              <button className={`seg-btn${!shotNative ? ' on' : ''}`} onClick={() => setShotNative(false)}>
                当前画面
              </button>
              <button className={`seg-btn${shotNative ? ' on' : ''}`} onClick={() => setShotNative(true)} data-testid="shot-native">
                原始分辨率
              </button>
            </div>
            <p className="note">
              {shotNative
                ? `按当前布局拼接完整图像，每格按最大素材的原始尺寸 1:1 输出（${sizes.find((x) => x.id === 'native')?.label.replace(/^原始分辨率/, '') ?? ''}），不受缩放和窗口大小影响。`
                : '保存查看器当前看到的画面（屏幕分辨率，包含当前的缩放和平移）。'}
            </p>
          </>
        )}
        <label className="row check">
          <input type="checkbox" className="switch" checked={labels} onChange={(e) => setLabels(e.target.checked)} disabled={!!progress} />
          <span>画面上显示轨道标签和文件名</span>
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
            <span>导出失败：{error}</span>
          </div>
        )}
        <div className="actions">
          {progress ? (
            <button className="btn btn-label" onClick={() => abortRef.current?.abort()}>取消</button>
          ) : (
            <>
              <button className="btn btn-label" onClick={onClose}>取消</button>
              <button className="btn btn-label primary" onClick={() => void start()} data-testid="export-start">
                <Icon name="download" />
                <span className="btn-text">导出</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
