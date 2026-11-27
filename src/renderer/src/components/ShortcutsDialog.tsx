import { useEffect } from 'react'
import { Icon } from './Icon'
import { IconButton, Kbd } from './ui'
import { t as tr } from '../../../shared/i18n'

const MOD = /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'

type K = Parameters<typeof tr>[0]
/** Keys are shown as typed, except the few that are words (looked up as messages). */
const k = (key: string): string => (key.startsWith('@') ? tr(`shortcuts.keys.${key.slice(1)}` as K) : key)

const GROUPS: { title: 'play' | 'view' | 'analyze' | 'file'; items: [string[], K][] }[] = [
  {
    title: 'play',
    items: [
      [['@space'], 'shortcuts.playPause'],
      [['K'], 'shortcuts.pause'],
      [['J', 'L'], 'shortcuts.speed'],
      [['←', '→'], 'shortcuts.frames'],
      [['Shift', '← →'], 'shortcuts.seconds'],
      [['Home', 'End'], 'shortcuts.startEnd'],
      [['M'], 'shortcuts.mute']
    ]
  },
  {
    title: 'view',
    items: [
      [['G', 'S', 'V', 'D'], 'shortcuts.modes'],
      [['@wheel'], 'shortcuts.zoom'],
      [['@drag'], 'shortcuts.pan'],
      [['0'], 'shortcuts.fit'],
      [['1'], 'shortcuts.oneToOne'],
      [['+', '−'], 'shortcuts.zoomInOut'],
      [['@dblclick'], 'shortcuts.maximize'],
      [[MOD, '@twoCells'], 'shortcuts.pair'],
      [['Esc'], 'shortcuts.back']
    ]
  },
  {
    title: 'analyze',
    items: [
      [['P'], 'shortcuts.inspect'],
      [['C'], 'shortcuts.channels'],
      [['A'], 'shortcuts.align'],
      [['I'], 'shortcuts.metrics'],
      [['N'], 'shortcuts.info'],
      [['B'], 'shortcuts.blind']
    ]
  },
  {
    title: 'file',
    items: [
      [[MOD, 'O'], 'shortcuts.importFiles'],
      [[MOD, 'Shift', 'D'], 'shortcuts.importFolders'],
      [['[', ']'], 'shortcuts.samples'],
      [[MOD, 'V'], 'shortcuts.paste'],
      [[MOD, 'S'], 'shortcuts.save'],
      [[MOD, 'Shift', 'S'], 'shortcuts.saveAs'],
      [[MOD, 'Shift', 'O'], 'shortcuts.openProject'],
      [[MOD, 'E'], 'shortcuts.export'],
      [['F1'], 'shortcuts.guide'],
      [['?'], 'shortcuts.help']
    ]
  }
]

export function ShortcutsDialog({ onClose }: { onClose: () => void }): React.JSX.Element {
  useEffect(() => {
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', esc, true)
    return () => window.removeEventListener('keydown', esc, true)
  }, [onClose])
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal wide" role="dialog" aria-label={tr('shortcuts.title')}>
        <header className="modal-head">
          <Icon name="keyboard" />
          <h3>{tr('shortcuts.title')}</h3>
          <IconButton icon="close" tip={tr('common.close')} kbd="Esc" onClick={onClose} />
        </header>
        <div className="shortcut-grid">
          {GROUPS.map((g) => (
            <section key={g.title}>
              <h4>{tr(`shortcuts.groups.${g.title}`)}</h4>
              <dl>
                {g.items.map(([keys, desc]) => (
                  <div key={desc}>
                    <dt>
                      {keys.map((key) => (
                        <Kbd key={key}>{k(key)}</Kbd>
                      ))}
                    </dt>
                    <dd>{tr(desc)}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}
