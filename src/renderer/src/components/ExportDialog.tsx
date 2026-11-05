import { useMemo, useRef, useState } from 'react'
import { exportScreenshot, exportSizes, exportVideo } from '../core/export'
import { masterFps, timelineDuration, useStore } from '../store'

type Kind = 'video' | 'image'

export function ExportDialog({ onClose, stageSize }: { onClose: () => void; stageSize: () => { w: number; h: number } }): React.JSX.Element {
  const s = useStore.getState()
  const hasVideo = timelineDuration(s) > 0
  const isElectron = !!window.vcs
  const [kind, setKind] = useState<Kind>(hasVideo && isElectron ? 'video' : 'image')
  const sizes = useMemo(() => exportSizes(stageSize()), [stageSize])
  const [sizeId, setSizeId] = useState('1080')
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
        const path = await exportScreenshot(labels)
        if (path) useStore.getState().showToast(`截图已保存：${path}`)
        onClose()
        return
      }
      const ac = new AbortController()
      abortRef.current = ac
      setProgress({ done: 0, total: frames })
      const size = sizes.find((x) => x.id === sizeId)!.size
      const path = await exportVideo({ size, withLabels: labels, signal: ac.signal, onProgress: (done, total) => setProgress({ done, total }) })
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
        <h3>导出</h3>
        <div className="seg">
          <button className={kind === 'video' ? 'on' : ''} onClick={() => setKind('video')} disabled={!hasVideo || !isElectron || !!progress}
            title={!isElectron ? '导出视频需要桌面版' : !hasVideo ? '没有视频' : ''}>
            视频 MP4
          </button>
          <button className={kind === 'image' ? 'on' : ''} onClick={() => setKind('image')} disabled={!!progress}>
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
          <p className="note">保存查看器当前画面（屏幕分辨率）。</p>
        )}
        <label className="row check">
          <input type="checkbox" checked={labels} onChange={(e) => setLabels(e.target.checked)} disabled={!!progress} />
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
        {error && <div className="error">导出失败：{error}</div>}
        <div className="actions">
          {progress ? (
            <button onClick={() => abortRef.current?.abort()}>取消</button>
          ) : (
            <>
              <button onClick={onClose}>关闭</button>
              <button className="primary" onClick={() => void start()} data-testid="export-start">
                导出
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
