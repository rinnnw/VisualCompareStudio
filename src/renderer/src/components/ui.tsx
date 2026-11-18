import { useEffect, useState } from 'react'
import { Icon, type IconName } from './Icon'
import { t as tr } from '../../../shared/i18n'

/**
 * Icon button with a tooltip. The tooltip (and optional shortcut) is read by <TooltipLayer/> from
 * data attributes, so it works the same on every button and never gets clipped by scroll areas.
 */
export function IconButton({
  icon,
  tip,
  kbd,
  label,
  active,
  className,
  ...rest
}: {
  icon: IconName
  tip: string
  kbd?: string
  label?: string
  active?: boolean
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'>): React.JSX.Element {
  return (
    <button
      {...rest}
      className={`btn ${label ? 'btn-label' : 'btn-icon'}${active ? ' on' : ''}${className ? ` ${className}` : ''}`}
      data-tip={tip}
      data-kbd={kbd}
      aria-label={label ?? tip}
      aria-pressed={active}
    >
      <Icon name={icon} />
      {label && <span className="btn-text">{label}</span>}
    </button>
  )
}

/** Shared chrome for the floating panels over the viewer. */
export function FloatPanel({
  icon,
  title,
  extra,
  onClose,
  className,
  children,
  testid
}: {
  icon: IconName
  title: string
  extra?: React.ReactNode
  onClose?: () => void
  className?: string
  children: React.ReactNode
  testid?: string
}): React.JSX.Element {
  return (
    <section className={`float-panel${className ? ` ${className}` : ''}`} onPointerDown={(e) => e.stopPropagation()} data-testid={testid}>
      <header className="fp-head">
        <Icon name={icon} size={15} className="fp-icon" />
        <h3>{title}</h3>
        <div className="fp-extra">{extra}</div>
        {onClose && <IconButton icon="close" tip={tr('common.close')} onClick={onClose} className="fp-close" />}
      </header>
      <div className="fp-body">{children}</div>
    </section>
  )
}

/** Global tooltip: shows `data-tip` (and `data-kbd`) of the hovered element after a short delay. */
export function TooltipLayer(): React.JSX.Element | null {
  const [tip, setTip] = useState<{ text: string; kbd?: string; x: number; y: number; below: boolean } | null>(null)
  useEffect(() => {
    let timer = 0
    let current: Element | null = null
    const show = (el: HTMLElement): void => {
      const r = el.getBoundingClientRect()
      const below = r.top < 80
      setTip({ text: el.dataset.tip!, kbd: el.dataset.kbd, x: r.left + r.width / 2, y: below ? r.bottom + 8 : r.top - 8, below })
    }
    const over = (e: PointerEvent): void => {
      const el = (e.target as Element | null)?.closest?.('[data-tip]') as HTMLElement | null
      if (el === current) return
      current = el
      window.clearTimeout(timer)
      setTip(null)
      if (el?.dataset.tip) timer = window.setTimeout(() => current === el && document.contains(el) && show(el), 450)
    }
    const hide = (): void => {
      window.clearTimeout(timer)
      current = null
      setTip(null)
    }
    document.addEventListener('pointerover', over)
    document.addEventListener('pointerdown', hide, true)
    window.addEventListener('blur', hide)
    window.addEventListener('wheel', hide, { passive: true })
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('pointerover', over)
      document.removeEventListener('pointerdown', hide, true)
      window.removeEventListener('blur', hide)
      window.removeEventListener('wheel', hide)
    }
  }, [])
  if (!tip) return null
  // keep the bubble on screen horizontally
  const x = Math.min(window.innerWidth - 12, Math.max(12, tip.x))
  return (
    <div className={`tooltip${tip.below ? ' below' : ''}`} style={{ left: x, top: tip.y }} role="tooltip">
      <span>{tip.text}</span>
      {tip.kbd && <kbd>{tip.kbd}</kbd>}
    </div>
  )
}

export function Kbd({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <kbd className="kbd">{children}</kbd>
}
