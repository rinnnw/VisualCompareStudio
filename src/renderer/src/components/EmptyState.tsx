import { Icon, type IconName } from './Icon'
import { importClipboard, importFolders } from '../core/importing'

const MOD = /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'

const TIPS: { icon: IconName; title: string; text: string }[] = [
  { icon: 'grid', title: '2–16 路同时对比', text: '网格、并排、滑块、差异热力图，缩放平移全部同步' },
  { icon: 'align', title: '自动对齐', text: '裁切、缩放、轻微旋转过的画面一键对齐后再比较' },
  { icon: 'chart', title: '逐帧精确 + 指标', text: 'PSNR / SSIM / 色差，暂停时每一帧都精确解码' }
]

export function EmptyState({ onImport, onImportUrl, hasHidden }: { onImport: () => void; onImportUrl: () => void; hasHidden: boolean }): React.JSX.Element {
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
          <button className="btn btn-label" onClick={() => void importFolders()} data-tip="每个文件夹一种方法，按文件名自动配对">
            <Icon name="dataset" />
            <span className="btn-text">导入数据集文件夹</span>
          </button>
        )}
      </div>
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
      <p className="empty-formats">支持 MP4 · MOV · WebM · MKV · ProRes · PNG · JPEG · WebP · AVIF · HEIC · TIFF · EXR · PSD 等</p>
    </div>
  )
}
