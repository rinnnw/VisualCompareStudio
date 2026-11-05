import { Icon, type IconName } from './Icon'
import { importClipboard, importFolders } from '../core/importing'
import { openProject, openProjectPath, restoreSession } from '../core/project'
import { useStore } from '../store'
import type { ProjectFile } from '../../../shared/media-types'

const MOD = /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'

const TIPS: { icon: IconName; title: string; text: string }[] = [
  { icon: 'grid', title: '2–16 路同时对比', text: '网格、并排、滑块、差异热力图，缩放平移全部同步' },
  { icon: 'align', title: '自动对齐', text: '裁切、缩放、轻微旋转过的画面一键对齐后再比较' },
  { icon: 'chart', title: '逐帧精确 + 指标', text: 'PSNR / SSIM / 色差，暂停时每一帧都精确解码' }
]

const timeAgo = (iso: string): string => {
  const d = (Date.now() - Date.parse(iso)) / 1000
  if (!Number.isFinite(d)) return ''
  if (d < 60) return '刚刚'
  if (d < 3600) return `${Math.floor(d / 60)} 分钟前`
  if (d < 86400) return `${Math.floor(d / 3600)} 小时前`
  if (d < 86400 * 30) return `${Math.floor(d / 86400)} 天前`
  return new Date(iso).toLocaleDateString()
}

const sessionSummary = (p: ProjectFile): string =>
  p.dataset
    ? `数据集 · ${p.dataset.methods.map((m) => m.name).join(' / ')}`
    : p.tracks
        .slice(0, 4)
        .map((t) => t.name)
        .join('、') + (p.tracks.length > 4 ? ` 等 ${p.tracks.length} 个` : '')

/** Recent projects and the last quick compare, shown on the start page. */
function Continue(): React.JSX.Element | null {
  const recent = useStore((s) => s.recent)
  const last = useStore((s) => s.lastSession)
  const shown = recent.filter((r) => !r.missing).slice(0, 5)
  if (!shown.length && !last) return null
  return (
    <section className="continue" data-testid="start-continue">
      <h4>继续</h4>
      <ul>
        {last && (
          <li>
            <button onClick={() => void restoreSession()} data-testid="restore-session">
              <Icon name="reset" size={16} />
              <span className="c-main">
                <strong>恢复上次的快速对比</strong>
                <small>{sessionSummary(last.project)}</small>
              </span>
              <span className="c-side">{timeAgo(last.project.savedAt)}</span>
            </button>
          </li>
        )}
        {shown.map((r) => (
          <li key={r.path}>
            <button onClick={() => void openProjectPath(r.path)} data-tip={r.path} data-testid="recent-project">
              <Icon name="folder" size={16} />
              <span className="c-main">
                <strong>{r.name}</strong>
                <small>{r.summary}</small>
              </span>
              <span className="c-side">{timeAgo(r.openedAt)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function EmptyState({ onImport, onImportUrl, hasHidden }: { onImport: () => void; onImportUrl: () => void; hasHidden: boolean }): React.JSX.Element {
  const hasContinue = useStore((s) => s.lastSession !== null || s.recent.some((r) => !r.missing))
  if (hasHidden) {
    return (
      <div className="empty" onPointerDown={(e) => e.stopPropagation()}>
        <div className="empty-hidden">
          <Icon name="eyeOff" size={22} />
          <p>所有素材都已隐藏，在左侧点眼睛图标重新显示。</p>
        </div>
      </div>
    )
  }
  return (
    <div className="empty" onPointerDown={(e) => e.stopPropagation()}>
      <button className="empty-drop" onClick={onImport}>
        <span className="empty-icon">
          <Icon name="upload" size={26} />
        </span>
        <strong>拖入图片或视频开始对比</strong>
        <span>或点击选择文件 · 可一次选多个</span>
      </button>
      <div className="empty-actions">
        <button className="btn btn-label" onClick={() => void importClipboard()}>
          <Icon name="paste" />
          <span className="btn-text">粘贴</span>
          <kbd className="kbd">{MOD}+V</kbd>
        </button>
        <button className="btn btn-label" onClick={onImportUrl}>
          <Icon name="link" />
          <span className="btn-text">从网址导入</span>
        </button>
        {window.vcs && (
          <button className="btn btn-label" onClick={() => void openProject()}>
            <Icon name="folder" />
            <span className="btn-text">打开项目</span>
          </button>
        )}
        {window.vcs && (
          <button className="btn btn-label" onClick={() => void importFolders()} data-tip="每个文件夹一种方法，按文件名自动配对">
            <Icon name="dataset" />
            <span className="btn-text">导入数据集文件夹</span>
          </button>
        )}
      </div>
      {hasContinue ? (
        <Continue />
      ) : (
      <ul className="empty-tips">
        {TIPS.map((t) => (
          <li key={t.title}>
            <Icon name={t.icon} size={18} />
            <div>
              <strong>{t.title}</strong>
              <span>{t.text}</span>
            </div>
          </li>
        ))}
      </ul>
      )}
      <p className="empty-formats">支持 MP4 · MOV · WebM · MKV · ProRes · PNG · JPEG · WebP · AVIF · HEIC · TIFF · EXR · PSD 等</p>
    </div>
  )
}
