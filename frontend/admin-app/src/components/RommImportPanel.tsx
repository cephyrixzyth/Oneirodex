import { useEffect, useState, type FormEvent } from 'react'
import { Button, PageStatus } from '@oneirodex/ui'
import { getJson, postJson } from '../api/adminApi'
import { errorText } from '../utils/errorText'

interface RommPlatform {
  fs_slug: string
  name: string
  rom_count: number
  platform: string | null
  folder: string | null
  already_a_library: boolean
  ready: boolean
}

interface ImportResult {
  created: Array<{ fs_slug: string; name: string; folder: string; scan: string | null }>
  skipped: Array<{ fs_slug: string; reason: string }>
  match_hints: number
}

function whyNot(row: RommPlatform): string {
  if (row.already_a_library) return 'Already a library'
  if (!row.platform) return 'No matching system'
  if (!row.folder) return 'Folder not found'
  return 'Outside the allowed library locations'
}

/**
 * Move over from RomM: read its platforms, make one library per platform
 * (first scan queued), and keep its IGDB matches for folders the scan misses.
 * Nothing is written to RomM and the password is not stored.
 */
export function RommImportPanel() {
  const [form, setForm] = useState({ url: '', root: '', token: '', username: '', password: '' })
  const [platforms, setPlatforms] = useState<RommPlatform[] | null>(null)
  const [picked, setPicked] = useState<Set<string>>(() => new Set())
  const [result, setResult] = useState<ImportResult | null>(null)
  const [waiting, setWaiting] = useState(0)
  const [matched, setMatched] = useState<string>('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function loadWaiting() {
    getJson('/api/admin/romm/matches')
      .then((data) => setWaiting(Number((data as { waiting?: number })?.waiting || 0)))
      .catch(() => undefined)
  }

  useEffect(loadWaiting, [])

  function field(name: keyof typeof form, label: string, type = 'text', hint?: string) {
    return (
      <label className="od-admin-field">
        <span>{label}</span>
        <input
          className="od-input"
          name={name}
          type={type}
          value={form[name]}
          autoComplete={type === 'password' ? 'new-password' : 'off'}
          onChange={(event) => setForm({ ...form, [name]: event.target.value })}
        />
        {hint ? <small className="od-admin-muted">{hint}</small> : null}
      </label>
    )
  }

  async function connect(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setResult(null)
    try {
      const data = (await postJson('/api/admin/romm/preview', form)) as {
        platforms: RommPlatform[]
      }
      setPlatforms(data.platforms)
      setPicked(new Set(data.platforms.filter((row) => row.ready).map((row) => row.fs_slug)))
    } catch (cause) {
      setError(errorText(cause) || 'Could not read RomM.')
    } finally {
      setBusy(false)
    }
  }

  async function runImport() {
    setBusy(true)
    setError('')
    try {
      const data = (await postJson('/api/admin/romm/import', {
        ...form,
        platforms: [...picked],
      })) as ImportResult
      setResult(data)
      setPlatforms(null)
      loadWaiting()
    } catch (cause) {
      setError(errorText(cause) || 'The import did not finish.')
    } finally {
      setBusy(false)
    }
  }

  async function applyMatches() {
    setBusy(true)
    setError('')
    try {
      const data = (await postJson('/api/admin/romm/matches', {})) as {
        matched: number
        failed: unknown[]
      }
      setMatched(
        `Matched ${data.matched} folder${data.matched === 1 ? '' : 's'}${
          data.failed.length ? `; ${data.failed.length} could not be matched` : ''
        }.`,
      )
      loadWaiting()
    } catch (cause) {
      setError(errorText(cause) || 'Could not use the RomM matches.')
    } finally {
      setBusy(false)
    }
  }

  function toggle(slug: string) {
    const next = new Set(picked)
    if (next.has(slug)) next.delete(slug)
    else next.add(slug)
    setPicked(next)
  }

  return (
    <section className="od-admin-panel od-admin-panel--stacked" aria-labelledby="od-romm-import">
      <h3 id="od-romm-import" className="od-admin-panel-title">
        Import from RomM
      </h3>
      <p className="od-admin-lede">
        Moving over from RomM? Mount RomM&apos;s library folder into Oneirodex, then connect: each
        RomM platform becomes a library with its first scan queued, and RomM&apos;s matches are kept
        for anything the scan can&apos;t identify. Nothing is changed in RomM, and the password is
        not saved.
      </p>
      <form onSubmit={(event) => void connect(event)} className="od-admin-form">
        {field('url', 'RomM address', 'url', 'For example http://romm:8080')}
        {field(
          'root',
          'RomM library folder inside Oneirodex',
          'text',
          'Where RomM’s library is mounted here, for example /storage/romm/library',
        )}
        {field('token', 'RomM API token (or use a username and password)', 'password')}
        {field('username', 'RomM username')}
        {field('password', 'RomM password', 'password')}
        <div className="od-admin-actions">
          <Button type="submit" variant="primary" disabled={busy || !form.url}>
            {busy && !platforms ? 'Connecting…' : 'Connect and list platforms'}
          </Button>
        </div>
      </form>
      <PageStatus error={error || null} />
      {platforms ? (
        <>
          <ul className="od-admin-list">
            {platforms.map((row) => (
              <li key={row.fs_slug}>
                <label>
                  <input
                    type="checkbox"
                    checked={picked.has(row.fs_slug)}
                    disabled={!row.ready}
                    onChange={() => toggle(row.fs_slug)}
                  />{' '}
                  {row.name} ({row.rom_count} games)
                  {row.ready ? ` → ${row.folder}` : ` · ${whyNot(row)}`}
                </label>
              </li>
            ))}
          </ul>
          <div className="od-admin-actions">
            <Button
              type="button"
              variant="primary"
              disabled={busy || picked.size === 0}
              onClick={() => void runImport()}
            >
              {busy ? 'Creating…' : `Create ${picked.size} libraries and scan`}
            </Button>
          </div>
        </>
      ) : null}
      {result ? (
        <PageStatus announcement="status" className="od-admin-lede">
          Created {result.created.length} libraries
          {result.skipped.length ? `, skipped ${result.skipped.length}` : ''}. Kept{' '}
          {result.match_hints} RomM matches.
        </PageStatus>
      ) : null}
      {waiting ? (
        <div className="od-admin-actions">
          <Button type="button" disabled={busy} onClick={() => void applyMatches()}>
            Use RomM&apos;s matches for {waiting} unmatched folder{waiting === 1 ? '' : 's'}
          </Button>
        </div>
      ) : null}
      {matched ? (
        <PageStatus announcement="status" className="od-admin-lede">
          {matched}
        </PageStatus>
      ) : null}
    </section>
  )
}
