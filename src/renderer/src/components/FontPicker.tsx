import { useEffect, useMemo, useRef, useState } from 'react'
import { fontStack, type FontFamily } from '../core/figure'
import { Icon } from './Icon'
import { t as tr } from '../../../shared/i18n'

interface LocalFont {
  family: string
}
declare global {
  interface Window {
    queryLocalFonts?: () => Promise<LocalFont[]>
  }
}

let families: Promise<string[]> | null = null
/** Installed font families (Local Font Access API), sorted, loaded once. */
export function localFonts(): Promise<string[]> {
  families ??= (async () => {
    try {
      const list = (await window.queryLocalFonts?.()) ?? []
      return [...new Set(list.map((f) => f.family))].sort((a, b) => a.localeCompare(b))
    } catch {
      return []
    }
  })()
  return families
}

export const fontLabel = (f: FontFamily): string => (f === 'serif' ? tr('figure.serif') : f === 'sans' ? tr('figure.sans') : f)

/**
 * Font menu: the two paper defaults (Times / Arial with fallbacks) and every installed font,
 * each shown in its own face, with a search box. `inherit` adds a "same as the figure" entry.
 */
export function FontPicker({
  value,
  onChange,
  inherit,
  className,
  testId
}: {
  value: FontFamily | undefined
  onChange: (f: FontFamily | undefined) => void
  inherit?: string
  className?: string
  testId?: string
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [list, setList] = useState<string[] | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    void localFonts().then(setList)
    const away = (e: PointerEvent): void => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(false)
      }
    }
    window.addEventListener('pointerdown', away, true)
    window.addEventListener('keydown', esc, true)
    return () => {
      window.removeEventListener('pointerdown', away, true)
      window.removeEventListener('keydown', esc, true)
    }
  }, [open])

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return (list ?? []).filter((f) => !needle || f.toLowerCase().includes(needle)).slice(0, 400)
  }, [list, q])
  const pick = (f: FontFamily | undefined): void => {
    onChange(f)
    setOpen(false)
    setQ('')
  }

  return (
    <div className={`font-picker${className ? ` ${className}` : ''}`} ref={ref}>
      <button type="button" className="fp-button" onClick={() => setOpen((o) => !o)} data-testid={testId} style={{ fontFamily: value ? fontStack(value) : undefined }}>
        <span>{value ? fontLabel(value) : (inherit ?? '')}</span>
        <Icon name="chevron" size={13} />
      </button>
      {open && (
        <div className="fp-pop" role="listbox">
          <label className="search sm">
            <Icon name="search" size={13} />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('figure.searchFonts')} spellCheck={false} data-testid="font-search" />
          </label>
          <ul>
            {inherit !== undefined && !q && (
              <li className={value === undefined ? 'on' : ''} onClick={() => pick(undefined)}>
                {inherit}
              </li>
            )}
            {!q &&
              (['serif', 'sans'] as const).map((f) => (
                <li key={f} className={value === f ? 'on' : ''} style={{ fontFamily: fontStack(f) }} onClick={() => pick(f)}>
                  {fontLabel(f)}
                </li>
              ))}
            {!q && <li className="fp-sep">{list === null ? tr('figure.loadingFonts') : list.length ? tr('figure.installedFonts', { n: list.length }) : tr('figure.noFonts')}</li>}
            {shown.map((f) => (
              <li key={f} className={value === f ? 'on' : ''} style={{ fontFamily: fontStack(f) }} onClick={() => pick(f)} data-testid="font-option">
                {f}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
