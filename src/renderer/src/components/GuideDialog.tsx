import { useEffect, useState } from 'react'
import { useStore } from '../store'
import { importFolders } from '../core/importing'
import { Icon, type IconName } from './Icon'
import { IconButton } from './ui'
import { t as tr } from '../../../shared/i18n'

type Key = Parameters<typeof tr>[0]

interface Topic {
  id: 'quick' | 'video' | 'align' | 'metrics' | 'dataset' | 'figure' | 'profile' | 'project'
  icon: IconName
  steps: number
  action?: { label: Key; run: () => void; enabled: () => boolean }
}

/**
 * The guide: one topic per task, a few numbered steps each, with a button to try it where that
 * makes sense. Texts live in the "guide" messages, in both languages.
 */
export function GuideDialog({ onClose, onImport, onShortcuts }: { onClose: () => void; onImport: () => void; onShortcuts: () => void }): React.JSX.Element {
  const hasTracks = useStore((s) => s.tracks.some((t) => !t.missing))
  const topics: Topic[] = [
    { id: 'quick', icon: 'grid', steps: 5, action: { label: 'guide.quick.action', run: () => (onClose(), onImport()), enabled: () => true } },
    { id: 'video', icon: 'play', steps: 5 },
    { id: 'align', icon: 'align', steps: 4 },
    { id: 'metrics', icon: 'chart', steps: 4 },
    { id: 'dataset', icon: 'dataset', steps: 4, action: { label: 'guide.dataset.action', run: () => (onClose(), void importFolders()), enabled: () => !!window.vcs } },
    { id: 'figure', icon: 'image', steps: 6, action: { label: 'guide.figure.action', run: () => (onClose(), useStore.getState().setFigureOpen(true)), enabled: () => hasTracks } },
    { id: 'profile', icon: 'layers', steps: 3 },
    { id: 'project', icon: 'save', steps: 3 }
  ]
  const [current, setCurrent] = useState<Topic['id']>('quick')
  const topic = topics.find((t) => t.id === current)!

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal guide" role="dialog" aria-label={tr('guide.title')} data-testid="guide">
        <header className="modal-head">
          <Icon name="info" />
          <h3>{tr('guide.title')}</h3>
          <IconButton icon="close" tip={tr('common.close')} kbd="Esc" onClick={onClose} />
        </header>
        <div className="guide-body">
          <nav className="guide-nav">
            {topics.map((t) => (
              <button key={t.id} className={t.id === current ? 'on' : ''} onClick={() => setCurrent(t.id)} data-testid={`guide-${t.id}`}>
                <Icon name={t.icon} size={15} />
                <span>{tr(`guide.${t.id}.title` as Key)}</span>
              </button>
            ))}
            <span className="grow" />
            <button onClick={() => (onClose(), onShortcuts())} data-testid="guide-shortcuts">
              <Icon name="keyboard" size={15} />
              <span>{tr('guide.shortcuts')}</span>
            </button>
          </nav>
          <article className="guide-content">
            <p className="note">{tr('guide.intro')}</p>
            <h2>
              <Icon name={topic.icon} size={20} />
              {tr(`guide.${topic.id}.title` as Key)}
            </h2>
            <ol>
              {Array.from({ length: topic.steps }, (_, i) => (
                <li key={i}>{tr(`guide.${topic.id}.s${i + 1}` as Key)}</li>
              ))}
            </ol>
            {topic.action && (
              <button className="btn btn-label primary" disabled={!topic.action.enabled()} onClick={topic.action.run} data-testid="guide-action">
                <Icon name="right" />
                <span className="btn-text">{tr(topic.action.label)}</span>
              </button>
            )}
          </article>
        </div>
      </div>
    </div>
  )
}
