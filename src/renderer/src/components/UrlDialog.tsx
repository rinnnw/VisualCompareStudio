import { useState } from 'react'
import { importUrls } from '../core/importing'
import { Icon } from './Icon'
import { IconButton } from './ui'

export function UrlDialog({ onClose }: { onClose: () => void }): React.JSX.Element {
  const [text, setText] = useState('')
  const urls = text
    .split(/\s+/)
    .map((x) => x.trim())
    .filter((x) => /^https?:\/\/\S+$/i.test(x))
  const go = (): void => {
    onClose()
    void importUrls(urls)
  }
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label="从网址导入">
        <header className="modal-head">
          <Icon name="link" />
          <h3>从网址导入</h3>
          <IconButton icon="close" tip="关闭" kbd="Esc" onClick={onClose} />
        </header>
        <textarea
          autoFocus
          placeholder={'每行一个图片或视频网址，例如\nhttps://example.com/a.png'}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && urls.length) go()
            if (e.key === 'Escape') onClose()
          }}
          data-testid="url-input"
        />
        <p className="note">
          {window.vcs ? '文件会下载到本地缓存后再导入。' : '网页版只能导入允许跨域访问的网址；桌面版没有这个限制。'}
        </p>
        <div className="actions">
          <button className="btn btn-label" onClick={onClose}>取消</button>
          <button className="btn btn-label primary" disabled={!urls.length} onClick={go} data-testid="url-go" data-kbd="Ctrl/⌘+Enter">
            <Icon name="download" />
            <span className="btn-text">导入{urls.length > 1 ? ` ${urls.length} 个` : ''}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
