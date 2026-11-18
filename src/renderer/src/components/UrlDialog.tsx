import { useState } from 'react'
import { importUrls } from '../core/importing'
import { Icon } from './Icon'
import { IconButton } from './ui'
import { t as tr } from '../../../shared/i18n'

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
      <div className="modal" role="dialog" aria-label={tr('urlDialog.title')}>
        <header className="modal-head">
          <Icon name="link" />
          <h3>{tr('urlDialog.title')}</h3>
          <IconButton icon="close" tip={tr('common.close')} kbd="Esc" onClick={onClose} />
        </header>
        <textarea
          autoFocus
          placeholder={tr('urlDialog.placeholder')}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && urls.length) go()
            if (e.key === 'Escape') onClose()
          }}
          data-testid="url-input"
        />
        <p className="note">
          {window.vcs ? tr('urlDialog.desktopNote') : tr('urlDialog.webNote')}
        </p>
        <div className="actions">
          <button className="btn btn-label" onClick={onClose}>
            {tr('common.cancel')}
          </button>
          <button className="btn btn-label primary" disabled={!urls.length} onClick={go} data-testid="url-go" data-kbd="Ctrl/⌘+Enter">
            <Icon name="download" />
            <span className="btn-text">{urls.length > 1 ? tr('urlDialog.importN', { n: urls.length }) : tr('urlDialog.import')}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
