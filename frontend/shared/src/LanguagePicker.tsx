import { useEffect, useState, type ReactNode } from 'react'
import { apiFetch } from './apiFetch.js'
import { csrfHeaders } from './csrf.js'
import './LanguagePicker.css'

export interface Language {
  code: string
  name: string
  regions: Array<{ code: string; name: string }>
}

/** Languages the apps speak, in their own words. Same list as `utils/locale_core.py`. */
export const LANGUAGES: Language[] = [
  {
    code: 'en',
    name: 'English',
    regions: [
      { code: 'en-US', name: 'United States' },
      { code: 'en-GB', name: 'United Kingdom' },
    ],
  },
  {
    code: 'es',
    name: 'Español',
    regions: [
      { code: 'es-ES', name: 'España' },
      { code: 'es-MX', name: 'México' },
    ],
  },
  {
    code: 'fr',
    name: 'Français',
    regions: [
      { code: 'fr-FR', name: 'France' },
      { code: 'fr-CA', name: 'Canada' },
    ],
  },
  {
    code: 'de',
    name: 'Deutsch',
    regions: [
      { code: 'de-DE', name: 'Deutschland' },
      { code: 'de-CH', name: 'Schweiz' },
    ],
  },
  { code: 'it', name: 'Italiano', regions: [{ code: 'it-IT', name: 'Italia' }] },
  {
    code: 'pt',
    name: 'Português',
    regions: [
      { code: 'pt-BR', name: 'Brasil' },
      { code: 'pt-PT', name: 'Portugal' },
    ],
  },
  { code: 'nl', name: 'Nederlands', regions: [{ code: 'nl-NL', name: 'Nederland' }] },
  { code: 'pl', name: 'Polski', regions: [{ code: 'pl-PL', name: 'Polska' }] },
  { code: 'ru', name: 'Русский', regions: [{ code: 'ru-RU', name: 'Россия' }] },
  { code: 'ja', name: '日本語', regions: [{ code: 'ja-JP', name: '日本' }] },
  { code: 'ko', name: '한국어', regions: [{ code: 'ko-KR', name: '대한민국' }] },
  {
    code: 'zh',
    name: '中文',
    regions: [
      { code: 'zh-CN', name: '简体中文' },
      { code: 'zh-TW', name: '繁體中文' },
    ],
  },
]

const languageOf = (locale: string): Language =>
  LANGUAGES.find((row) => row.code === locale.split('-')[0]) ?? LANGUAGES[0]

/** The full code for a saved value; accounts from before regions hold just "es". */
export function fullLocale(locale: string): string {
  const { regions } = languageOf(locale)
  return (regions.find((region) => region.code === locale) ?? regions[0]).code
}

export async function readLocale(signal?: AbortSignal): Promise<string> {
  const res = await apiFetch('/api/locale', { credentials: 'same-origin', signal })
  const data = res.ok ? await res.json() : null
  return data?.locale ? fullLocale(String(data.locale)) : ''
}

export async function saveLocale(locale: string): Promise<void> {
  const res = await apiFetch('/api/locale', {
    method: 'POST',
    credentials: 'same-origin',
    headers: csrfHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ locale }),
  })
  if (!res.ok) throw new Error('Could not change the language.')
}

const reloadPage = () => window.location.reload()

/** Two selects: the language, then which version of it when there are several. */
export function LanguageFields({
  id,
  value,
  onChange,
  className = '',
}: {
  id: string
  value: string
  onChange: (locale: string) => void
  className?: string
}): ReactNode {
  const locale = fullLocale(value)
  const language = languageOf(locale)
  return (
    <div className={`od-language ${className}`.trim()}>
      <label className="od-language__field" htmlFor={id}>
        <span>Language</span>
        <select
          id={id}
          className="od-select"
          value={language.code}
          onChange={(event) => onChange(fullLocale(event.target.value))}
        >
          {LANGUAGES.map((row) => (
            <option key={row.code} value={row.code} lang={row.code}>
              {row.name}
            </option>
          ))}
        </select>
      </label>
      {language.regions.length > 1 ? (
        <label className="od-language__field" htmlFor={`${id}-region`}>
          <span>Regional version</span>
          <select
            id={`${id}-region`}
            className="od-select"
            value={locale}
            onChange={(event) => onChange(event.target.value)}
          >
            {language.regions.map((region) => (
              <option key={region.code} value={region.code} lang={region.code}>
                {region.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
    </div>
  )
}

/** Pick the app language for this account; the page reloads in it. */
export function LanguagePicker({
  id = 'od-acct-language',
  reload = reloadPage,
}: {
  id?: string
  reload?: () => void
}): ReactNode {
  const [locale, setLocale] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    readLocale()
      .then((current) => {
        if (live) setLocale(current)
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [])

  async function choose(next: string) {
    const before = locale
    setLocale(next)
    setError('')
    try {
      await saveLocale(next)
      reload()
    } catch {
      setLocale(before)
      setError('Could not change the language.')
    }
  }

  return (
    <>
      <LanguageFields id={id} value={locale || 'en-US'} onChange={(next) => void choose(next)} />
      {error ? (
        <p className="od-language__error" role="alert">
          {error}
        </p>
      ) : null}
    </>
  )
}

/** The same choice before anybody signed in: kept in this browser only. */
export function VisitorLanguagePicker({ reload = reloadPage }: { reload?: () => void }): ReactNode {
  return (
    <LanguageFields
      id="od-visitor-language"
      className="od-language--visitor"
      value={document.documentElement.lang || 'en-US'}
      onChange={(next) => {
        document.cookie = `gt_locale=${next}; path=/; max-age=31536000; samesite=lax`
        reload()
      }}
    />
  )
}
