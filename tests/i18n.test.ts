import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { allMessages, getLang, langForLocale, onLangChange, setLang, t } from '../src/shared/i18n'

const placeholders = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

describe('messages', () => {
  it('have both languages, non-empty, with the same placeholders', () => {
    const keys = Object.keys(allMessages)
    expect(keys.length).toBeGreaterThan(400)
    for (const key of keys) {
      const [zh, en] = allMessages[key]
      for (const v of [zh, en]) {
        const text = typeof v === 'function' ? v({ n: 2, samples: 2, methods: 3, frames: 5, fps: 30, sign: '+', s: '0.1' }) : v
        expect(text, key).not.toBe('')
      }
      if (typeof zh === 'string' && typeof en === 'string') expect(placeholders(en), key).toEqual(placeholders(zh))
    }
  })

  it('English has no Chinese characters', () => {
    for (const [key, [, en]] of Object.entries(allMessages)) {
      const text = typeof en === 'function' ? en({ n: 1 }) : en
      // the language switch shows the other language's own name
      if (key === 'common.switchLanguage') continue
      expect(/[一-鿿]/.test(text), `${key}: ${text}`).toBe(false)
    }
  })
})

describe('t()', () => {
  afterEach(() => setLang('zh'))

  it('fills placeholders and follows the language', () => {
    expect(t('viewer.tooMany', { max: 16 })).toBe('最多支持 16 路素材，多出的文件已忽略')
    const seen: string[] = []
    const off = onLangChange((l) => seen.push(l))
    setLang('en')
    expect(getLang()).toBe('en')
    expect(t('viewer.tooMany', { max: 16 })).toBe('Up to 16 tracks are supported; the extra files were skipped')
    expect(t('media.searchSamples', { n: 1 })).toBe('Search 1 sample')
    expect(t('media.searchSamples', { n: 3 })).toBe('Search 3 samples')
    off()
    expect(seen).toEqual(['en'])
  })

  it('picks Chinese only for Chinese locales', () => {
    expect(langForLocale('zh-CN')).toBe('zh')
    expect(langForLocale('zh-Hant-TW')).toBe('zh')
    expect(langForLocale('en-US')).toBe('en')
    expect(langForLocale('ja')).toBe('en')
    expect(langForLocale(undefined)).toBe('en')
  })
})

describe('source code', () => {
  /** Every user-visible string goes through t(); Chinese text belongs in src/shared/i18n. */
  it('has no hard-coded Chinese outside the message files', () => {
    const root = join(__dirname, '..', 'src')
    const offenders: string[] = []
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name)
        if (statSync(p).isDirectory()) {
          if (relative(root, p) !== join('shared', 'i18n')) walk(p)
        } else if (/\.(ts|tsx)$/.test(name)) {
          const code = readFileSync(p, 'utf8').replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
          code.split('\n').forEach((line, i) => {
            const withoutComment = line.replace(/(^|\s)\/\/.*$/, '')
            if (/[一-鿿]/.test(withoutComment) && !/i18n-ok/.test(line)) offenders.push(`${relative(root, p)}:${i + 1}: ${line.trim()}`)
          })
        }
      }
    }
    walk(root)
    expect(offenders).toEqual([])
  })
})
