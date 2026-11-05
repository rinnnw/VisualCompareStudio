import { Icon } from './Icon'

export function EmptyState({ onImport, hasHidden }: { onImport: () => void; hasHidden: boolean }): React.JSX.Element {
  return (
    <div className="empty" onPointerDown={(e) => e.stopPropagation()}>
      {hasHidden ? (
        <p>所有素材都已隐藏，在左侧点眼睛图标重新显示。</p>
      ) : (
        <>
          <button className="empty-drop" onClick={onImport}>
            <Icon name="upload" size={28} />
            <strong>拖入图片或视频，可一次多个</strong>
            <span>或点击选择文件 · 支持 2–16 路同时对比</span>
          </button>
          <ul className="empty-tips">
            <li>2 路：网格、并排、滑块、差异都可用</li>
            <li>N 路：网格、并排、差异（每一路对比参考路）</li>
            <li>N 路时 Ctrl/⌘ + 点击任意两格，进入这两路的滑块对比</li>
          </ul>
        </>
      )}
    </div>
  )
}
