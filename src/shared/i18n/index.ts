import { flatten, format, langForLocale, type Keys, type Lang, type Params } from './core'
import { messages } from './messages'

export type { Lang, Params } from './core'
export { LANGS, langForLocale, s } from './core'

export type MessageKey = Keys<typeof messages>

const flat = flatten(messages)
let current: Lang = langForLocale(typeof navigator !== 'undefined' ? navigator.language : undefined)
const listeners = new Set<(lang: Lang) => void>()

/** Text for `key` in the current language, with {placeholders} filled from `params`. */
export function t(key: MessageKey, params?: Params): string {
  const m = flat[key]
  if (!m) return key
  return format(m[current === 'zh' ? 0 : 1], params)
}

export const getLang = (): Lang => current

export function setLang(lang: Lang): void {
  if (lang === current) return
  current = lang
  for (const l of listeners) l(lang)
}

export function onLangChange(cb: (lang: Lang) => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

/** Every message, flattened (tests). */
export const allMessages = flat
