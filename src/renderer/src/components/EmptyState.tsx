import { Icon, type IconName } from './Icon'
import { importClipboard, importFolders } from '../core/importing'
import { openProject, openProjectPath, restoreSession } from '../core/project'
import { useStore } from '../store'
import type { ProjectFile } from '../../../shared/media-types'
import { t as tr } from '../../../shared/i18n'

const MOD = /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'

const TIPS: { icon: IconName; key: 'nway' | 'align' | 'exact' }[] = [
  { icon: 'grid', key: 'nway' },
  { icon: 'align', key: 'align' },
  { icon: 'chart', key: 'exact' }
]

const timeAgo = (iso: string): string => {
  const d = (Date.now() - Date.parse(iso)) / 1000
  if (!Number.isFinite(d)) return ''
  if (d < 60) return tr('empty.justNow')
  if (d < 3600) return tr('empty.minutesAgo', { n: Math.floor(d / 60) })
  if (d < 86400) return tr('empty.hoursAgo', { n: Math.floor(d / 3600) })
  if (d < 86400 * 30) return tr('empty.daysAgo', { n: Math.floor(d / 86400) })
  return new Date(iso).toLocaleDateString()
}

const sessionSummary = (p: ProjectFile): string =>
  p.dataset
    ? tr('empty.datasetSummary', { methods: p.dataset.methods.map((m) => m.name).join(' / ') })
    : p.tracks
        .slice(0, 4)
        .map((t) => t.name)
        .join(tr('empty.listSep')) + (p.tracks.length > 4 ? tr('empty.andMore', { n: p.tracks.length }) : '')

/** Recent projects and the last quick compare, shown on the start page. */
function Continue(): React.JSX.Element | null {
  const recent = useStore((s) => s.recent)
  const last = useStore((s) => s.lastSession)
  const shown = recent.filter((r) => !r.missing).slice(0, 5)
  if (!shown.length && !last) return null
  return (
    <section className="continue" data-testid="start-continue">
      <h4>{tr('empty.continue')}</h4>
      <ul>
        {last && (
          <li>
            <button onClick={() => void restoreSession()} data-testid="restore-session">
              <Icon name="reset" size={16} />
              <span className="c-main">
                <strong>{tr('empty.restore')}</strong>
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
                <small>
                  {r.methods !== undefined
                    ? tr('project.recentDataset', { n: r.methods })
                    : r.tracks !== undefined
                      ? tr('project.recentTracks', { n: r.tracks })
                      : r.summary}
                </small>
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
          <p>{tr('empty.allHidden')}</p>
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
        <strong>{tr('empty.drop')}</strong>
        <span>{tr('empty.dropHint')}</span>
      </button>
      <div className="empty-actions">
        <button className="btn btn-label" onClick={() => void importClipboard()}>
          <Icon name="paste" />
          <span className="btn-text">{tr('empty.paste')}</span>
          <kbd className="kbd">{MOD}+V</kbd>
        </button>
        <button className="btn btn-label" onClick={onImportUrl}>
          <Icon name="link" />
          <span className="btn-text">{tr('empty.fromUrl')}</span>
        </button>
        {window.vcs && (
          <button className="btn btn-label" onClick={() => void openProject()}>
            <Icon name="folder" />
            <span className="btn-text">{tr('empty.openProject')}</span>
          </button>
        )}
        {window.vcs && (
          <button className="btn btn-label" onClick={() => void importFolders()} data-tip={tr('empty.datasetTip')}>
            <Icon name="dataset" />
            <span className="btn-text">{tr('empty.dataset')}</span>
          </button>
        )}
        <button className="btn btn-label" onClick={() => useStore.setState({ guideOpen: true })} data-tip={tr('guide.openTip')} data-testid="empty-guide">
          <Icon name="info" />
          <span className="btn-text">{tr('guide.open')}</span>
        </button>
      </div>
      {hasContinue ? (
        <Continue />
      ) : (
      <ul className="empty-tips">
        {TIPS.map((t) => (
          <li key={t.key}>
            <Icon name={t.icon} size={18} />
            <div>
              <strong>{tr(`empty.tips.${t.key}`)}</strong>
              <span>{tr(`empty.tips.${t.key}Text`)}</span>
            </div>
          </li>
        ))}
      </ul>
      )}
      <p className="empty-formats">{tr('empty.formats')}</p>
    </div>
  )
}
