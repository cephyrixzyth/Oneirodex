import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Button, PageStatus } from '@oneirodex/ui'
import { getJson, putJson } from '../api/adminApi'
import { errorText } from '../utils/errorText'

const API = '/api/admin/features/settings'

/** Every household preference the features API stores, with its label. */
export const FEATURE_PREFERENCES = {
  enable_game_updates: 'Game updates folders',
  enable_game_extras: 'Game extras folders',
  attract_mode_enabled: 'Attract mode',
  enable_arr_module: 'Arr module preference',
  enable_ai_assist: 'AI assist preference',
  enable_malware_scan: 'Malware scanner preference',
  allow_children_in_household_lobby: 'Let child accounts join the household voice lobby',
} as const
export type FeaturePreferenceKey = keyof typeof FEATURE_PREFERENCES
type Preferences = Record<FeaturePreferenceKey, boolean>
const KEYS = Object.keys(FEATURE_PREFERENCES) as FeaturePreferenceKey[]

/**
 * Where each preference is switched now. Five of the seven were also on
 * another page that writes the same column (updates/extras folders in the
 * scan settings, Attract mode, the Arr module and AI assist), so each is only
 * switched on that page.
 */
export const FEATURE_PREFERENCE_HOMES: Record<FeaturePreferenceKey, string> = {
  enable_game_updates: '/admin/edit_filters',
  enable_game_extras: '/admin/edit_filters',
  attract_mode_enabled: '/admin/attract_mode_settings',
  enable_arr_module: '/admin/arr',
  enable_ai_assist: '/admin/ai',
  enable_malware_scan: '/admin/features',
  allow_children_in_household_lobby: '/admin/chat_emoji',
}

function readPreferences(data: Record<string, unknown> | undefined): Preferences {
  if (!data || KEYS.some((key) => typeof data[key] !== 'boolean'))
    throw new Error('Feature settings returned an invalid response.')
  return data as unknown as Preferences
}

/**
 * A few of the household feature preferences, with their own Save. The API
 * only accepts all seven at once, so Save re-reads the current values first
 * and changes just the ones shown here: a switch saved on another page in the
 * meantime is never put back.
 */
export function FeaturePreferencesPanel({
  keys,
  title,
  hint,
}: {
  keys: FeaturePreferenceKey[]
  title: string
  hint?: string
}) {
  const [draft, setDraft] = useState<Preferences | null>(null)
  const [saved, setSaved] = useState<Preferences | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [reload, setReload] = useState(0)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setLoadFailed(false)
    setError('')
    getJson(API)
      .then((data) => {
        if (cancelled) return
        const prefs = readPreferences(data?.preferences)
        setDraft(prefs)
        setSaved(prefs)
      })
      .catch((err) => {
        if (!cancelled) {
          setError(errorText(err))
          setLoadFailed(true)
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [reload])
  const changed = draft && saved ? keys.filter((key) => draft[key] !== saved[key]) : []
  async function save(event: FormEvent) {
    event.preventDefault()
    if (!draft || loading || loadFailed || lock.current || !changed.length) return
    lock.current = true
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const current = readPreferences((await getJson(API))?.preferences)
      const body = { ...current, ...Object.fromEntries(changed.map((key) => [key, draft[key]])) }
      const accepted = readPreferences((await putJson(API, body))?.preferences)
      setDraft(accepted)
      setSaved(accepted)
      setMessage(`${title} saved.`)
    } catch (err) {
      setError(errorText(err) || 'Could not save these preferences.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  const disabled = loading || loadFailed || busy
  return (
    <section className="od-admin-panel od-server-settings-panel" aria-label={title}>
      <PageStatus loading={loading} loadingMessage={`Loading ${title}…`} error={error || null} />
      {loadFailed ? (
        <Button onClick={() => setReload((value) => value + 1)}>Retry loading {title}</Button>
      ) : null}
      {message ? (
        <PageStatus announcement="status" className="od-admin-hint">
          {message}
        </PageStatus>
      ) : null}
      {draft ? (
        <form onSubmit={save}>
          <fieldset className="od-admin-fieldset" disabled={disabled}>
            <legend>{title}</legend>
            {keys.map((key) => (
              <label key={key} className="od-admin-field">
                <input
                  type="checkbox"
                  checked={draft[key]}
                  onChange={(event) => {
                    setDraft({ ...draft, [key]: event.target.checked })
                    setMessage('')
                  }}
                />{' '}
                {FEATURE_PREFERENCES[key]}
              </label>
            ))}
            {hint ? <p className="od-admin-hint">{hint}</p> : null}
          </fieldset>
          <Button type="submit" variant="primary" disabled={disabled || !changed.length}>
            {busy ? 'Saving…' : 'Save preferences'}
          </Button>
        </form>
      ) : null}
    </section>
  )
}
