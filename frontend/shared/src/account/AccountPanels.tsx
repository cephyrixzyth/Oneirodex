import { apiFetch } from '../apiFetch.js'
import { useEffect, useState, type ReactNode } from 'react'
import { csrfHeaders } from '../csrf.js'
import type { AccountSummary } from '../accountApi.js'
import { PageStatus } from '../pageStatus.js'
import { avatarSrc } from './accountModalShared'

/* Note + ProfilePanel moved out of AccountModal (v11 cycle, H-D.2) — unchanged. */

export interface NoteProps {
  tone: 'error' | 'good' | 'warning'
  children?: ReactNode
}

export function Note({ tone, children }: NoteProps): ReactNode {
  if (!children) return null
  return (
    <p
      className={`od-acct__note od-acct__note--${tone}`}
      role={tone === 'error' ? 'alert' : 'status'}
    >
      {children}
    </p>
  )
}

/* ---------------------------------------------------------------- profile */

/**
 * Who you are, and nothing else.
 *
 * It used to carry a row apiece for Invites, Avatar and Password, each with a
 * button that switched to the tab sitting directly above it. Three rows to say
 * what three tabs already said, and the "3 of 5 invites left" line repeated
 * what the Invites panel opens with.
 */
export function ProfilePanel({ summary }: { summary: AccountSummary | null }): ReactNode {
  if (!summary) return <PageStatus loading inline className="od-acct__empty" />

  return (
    <>
      <div className="od-acct__avatar-row">
        <img className="od-acct__avatar" src={avatarSrc(summary, summary.avatar_path)} alt="" />
        <div className="od-acct__avatar-meta">
          <p className="od-acct__row-title">{summary.username}</p>
          <p className="od-acct__row-sub">{summary.role}</p>
          {/* An emailless household account shows what it is rather than a
            placeholder address nobody can write to. */}
          <p className="od-acct__row-sub">{summary.email || 'No email on this account'}</p>
        </div>
      </div>
      <LanguagePicker />
      <MyDataLinks />
    </>
  )
}

/** Download everything you've recorded: statuses, ratings, playtime, collections and more. */
export function MyDataLinks(): ReactNode {
  return (
    <div className="od-acct__data">
      <p className="od-acct__row-title">Your data</p>
      <p className="od-acct__row-sub">
        Play status, ratings, favorites, playtime and sessions, collections, store titles and
        requests. Sign-ins and passwords are never included.
      </p>
      <div className="od-acct__data-links">
        <a className="od-btn od-btn--sm" href="/api/me/export.json" download>
          Download JSON
        </a>
        <a className="od-btn od-btn--sm" href="/api/me/export.csv" download>
          Download CSV (one row per game)
        </a>
      </div>
    </div>
  )
}

/* ----------------------------------------------------------------- avatar */

/** Languages the member app speaks, in their own words. */
export const UI_LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'it', label: 'Italiano' },
  { code: 'pt', label: 'Português' },
]

/** Pick the app language; the page reloads in it. */
export function LanguagePicker({
  reload = () => window.location.reload(),
}: {
  reload?: () => void
}): ReactNode {
  const [locale, setLocale] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    apiFetch('/api/locale', { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (live && data?.locale) setLocale(String(data.locale))
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [])

  async function choose(next: string) {
    setLocale(next)
    setError('')
    try {
      const res = await apiFetch('/api/locale', {
        method: 'POST',
        credentials: 'same-origin',
        headers: csrfHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ locale: next }),
      })
      if (!res.ok) throw new Error(String(res.status))
      reload()
    } catch {
      setError('Could not change the language.')
    }
  }

  return (
    <div className="od-acct__data">
      <label className="od-acct__row-title" htmlFor="od-acct-language">
        Language
      </label>
      <select
        id="od-acct-language"
        className="od-select"
        value={locale || 'en'}
        onChange={(event) => void choose(event.target.value)}
      >
        {UI_LANGUAGES.map((row) => (
          <option key={row.code} value={row.code}>
            {row.label}
          </option>
        ))}
      </select>
      <Note tone="error">{error}</Note>
    </div>
  )
}
