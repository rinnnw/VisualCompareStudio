/**
 * Tiny typed i18n. Every message is a [Chinese, English] pair written side by side, so a missing
 * translation is a type error. Values are strings with {name} placeholders, or functions for
 * grammar that a template can't express (English plurals).
 */
export type Lang = 'zh' | 'en'
export const LANGS: Lang[] = ['zh', 'en']

export type Params = Record<string, string | number>
export type Text = string | ((p: Params) => string)
export type Message = readonly [Text, Text]
export interface Tree {
  readonly [k: string]: Message | Tree
}

/** All dotted keys of a message tree whose leaves are pairs. */
export type Keys<T> = {
  [K in keyof T & string]: T[K] extends Message ? K : `${K}.${Keys<T[K]>}`
}[keyof T & string]

const isMessage = (v: unknown): v is Message => Array.isArray(v) && v.length === 2

/** Flattens a tree into dotted keys → pair. */
export function flatten(tree: Tree, prefix = '', out: Record<string, Message> = {}): Record<string, Message> {
  for (const [k, v] of Object.entries(tree)) {
    const key = prefix ? `${prefix}.${k}` : k
    if (isMessage(v)) out[key] = v
    else flatten(v, key, out)
  }
  return out
}

export function format(text: Text, params?: Params): string {
  if (typeof text === 'function') return text(params ?? {})
  if (!params) return text
  return text.replace(/\{(\w+)\}/g, (m, name: string) => (name in params ? String(params[name]) : m))
}

/** "s" when the count isn't one (English plurals). */
export const s = (n: number | string): string => (Number(n) === 1 ? '' : 's')

/** Chinese system / browser locales get Chinese; everything else English. */
export const langForLocale = (locale: string | undefined | null): Lang => (locale && /^zh\b/i.test(locale) ? 'zh' : 'en')
