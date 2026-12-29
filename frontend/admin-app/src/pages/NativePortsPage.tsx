import { useEffect, useState, type FormEvent } from 'react'
import { Button, PageStatus, confirmAction } from '@oneirodex/ui'
import { showToast } from '../utils/toast'
import { Page } from '../components/Page'
import { getJson, putJson } from '../api/adminApi'
import { errorText } from '../utils/errorText'

/**
 * RECOMP-01: recompiled native ports as a way to play a ROM game. The curated
 * list ships with Oneirodex; librarians add their own here. A port names a
 * project and the dumps it accepts. Oneirodex never stores the port or any
 * game data, only the record (docs/dev/recomp-support.md).
 */

type HashAlgo = 'md5' | 'sha1' | 'crc32'

export interface NativePortRecord {
  slug: string
  name: string
  platform: string
  titles: string[]
  game_uuids?: string[]
  project_url: string
  license?: string | null
  requires?: string | null
  accepted_hashes: Array<{ algo: HashAlgo; value: string; region?: string }>
  os: string[]
}

interface NativePortsResponse {
  seed: NativePortRecord[]
  custom: NativePortRecord[]
  platforms: string[]
}

interface Draft {
  slug: string
  name: string
  platform: string
  titles: string
  game_uuids: string
  project_url: string
  license: string
  requires: string
  hashes: string
  os: string[]
}

const OS_CHOICES: Array<[string, string]> = [
  ['windows', 'Windows'],
  ['linux', 'Linux and Steam Deck'],
  ['macos', 'macOS'],
]

const EMPTY_DRAFT: Draft = {
  slug: '',
  name: '',
  platform: '',
  titles: '',
  game_uuids: '',
  project_url: 'https://',
  license: '',
  requires: '',
  hashes: '',
  os: ['windows', 'linux'],
}

function lines(value: string): string[] {
  return value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

/** "md5 2a0a… USA" per line; the kind is guessed from the length when left out. */
export function parseHashes(value: string): NativePortRecord['accepted_hashes'] {
  return lines(value).map((line) => {
    const parts = line.split(/\s+/)
    let algo = parts[0].toLowerCase()
    let rest = parts.slice(1)
    if (!['md5', 'sha1', 'crc32'].includes(algo)) {
      const guess = { 32: 'md5', 40: 'sha1', 8: 'crc32' }[parts[0].length]
      algo = guess || 'md5'
      rest = parts
    }
    const [hash = '', ...region] = rest
    const entry: NativePortRecord['accepted_hashes'][number] = {
      algo: algo as HashAlgo,
      value: hash.toLowerCase(),
    }
    if (region.length) entry.region = region.join(' ')
    return entry
  })
}

function toDraft(port: NativePortRecord): Draft {
  return {
    slug: port.slug,
    name: port.name,
    platform: port.platform,
    titles: port.titles.join('\n'),
    game_uuids: (port.game_uuids || []).join('\n'),
    project_url: port.project_url,
    license: port.license || '',
    requires: port.requires || '',
    hashes: port.accepted_hashes
      .map((h) => [h.algo, h.value, h.region].filter(Boolean).join(' '))
      .join('\n'),
    os: port.os,
  }
}

function fromDraft(draft: Draft): NativePortRecord {
  return {
    slug: draft.slug,
    name: draft.name.trim(),
    platform: draft.platform,
    titles: lines(draft.titles),
    game_uuids: lines(draft.game_uuids),
    project_url: draft.project_url.trim(),
    license: draft.license.trim() || null,
    requires: draft.requires.trim() || null,
    accepted_hashes: parseHashes(draft.hashes),
    os: draft.os,
  }
}

function PortSummary({ port }: { port: NativePortRecord }) {
  return (
    <>
      <strong>{port.name}</strong> · {port.platform}
      <span className="od-admin-hint">
        {' '}
        {port.titles.join(', ') || `${port.game_uuids?.length || 0} games by ID`}
        {port.requires ? ` · needs the ${port.requires}` : ''}
        {port.accepted_hashes.length
          ? ` · ${port.accepted_hashes.length} accepted dump${port.accepted_hashes.length === 1 ? '' : 's'}`
          : ' · any dump'}
      </span>
    </>
  )
}

export function NativePortsPage() {
  const [data, setData] = useState<NativePortsResponse | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    setError(null)
    getJson('/api/admin/native-ports')
      .then((body: NativePortsResponse) => {
        if (!cancelled) setData(body)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err)
      })
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  async function saveList(custom: NativePortRecord[], success: string) {
    setBusy(true)
    setFormError('')
    try {
      const body = (await putJson('/api/admin/native-ports', { custom })) as {
        custom: NativePortRecord[]
      }
      setData((prev) => (prev ? { ...prev, custom: body.custom } : prev))
      setDraft(null)
      setEditing(null)
      showToast(success, 'success')
    } catch (err) {
      const text = errorText(err) || 'Could not save native ports.'
      setFormError(text)
      showToast(text, 'error')
    } finally {
      setBusy(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft || !data || busy) return
    const record = fromDraft(draft)
    const others = data.custom.filter((port) => port.slug !== editing)
    const next = editing
      ? data.custom.map((port) => (port.slug === editing ? record : port))
      : [...others, record]
    void saveList(next, editing ? `Saved ${record.name}.` : `Added ${record.name}.`)
  }

  async function remove(port: NativePortRecord) {
    if (!data || busy) return
    const ok = await confirmAction({
      title: `Remove ${port.name}?`,
      body: 'Game pages stop showing this port. Nothing on disk changes.',
      confirmLabel: 'Remove',
      tone: 'danger',
    })
    if (!ok) return
    void saveList(
      data.custom.filter((item) => item.slug !== port.slug),
      `Removed ${port.name}.`,
    )
  }

  function update<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((prev) => (prev ? { ...prev, [key]: value } : prev))
  }

  return (
    <Page
      title="Native ports"
      lede="Recompiled PC ports that play a ROM game natively with the household's own dump. Game pages name the project and say whether your dump is the one it accepts."
    >
      <PageStatus
        loading={!data && !error}
        loadingMessage="Loading native ports…"
        error={error}
        errorMessage="Could not load native ports."
        onRetry={() => setReloadKey((key) => key + 1)}
      />
      {data ? (
        <>
          <section className="od-admin-panel" aria-labelledby="native-ports-yours">
            <h2 id="native-ports-yours">Your ports</h2>
            {data.custom.length === 0 ? (
              <p className="od-admin-hint">
                None yet. Add a port the release list does not cover, or attach one to a game whose
                title differs.
              </p>
            ) : (
              <ul className="od-admin-list" data-testid="custom-ports">
                {data.custom.map((port) => (
                  <li key={port.slug} className="od-admin-list__row">
                    <span>
                      <PortSummary port={port} />
                    </span>
                    <span className="od-admin-actions-row">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setEditing(port.slug)
                          setFormError('')
                          setDraft(toDraft(port))
                        }}
                        aria-label={`Edit ${port.name}`}
                      >
                        Edit
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void remove(port)}
                        aria-label={`Remove ${port.name}`}
                      >
                        Remove
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {draft ? null : (
              <div className="od-admin-actions-row">
                <Button
                  onClick={() => {
                    setEditing(null)
                    setFormError('')
                    setDraft({
                      ...EMPTY_DRAFT,
                      platform: data.platforms.includes('N64') ? 'N64' : '',
                    })
                  }}
                >
                  Add a port
                </Button>
              </div>
            )}
          </section>
          {draft ? (
            <form className="od-admin-panel" onSubmit={submit} aria-labelledby="native-port-form">
              <h2 id="native-port-form">{editing ? `Edit ${draft.name}` : 'Add a port'}</h2>
              <label className="od-admin-field">
                Name
                <input
                  className="od-admin-input"
                  value={draft.name}
                  onChange={(e) => update('name', e.target.value)}
                  placeholder="Zelda 64: Recompiled"
                  required
                />
              </label>
              <label className="od-admin-field">
                System
                <select
                  className="od-admin-input"
                  value={draft.platform}
                  onChange={(e) => update('platform', e.target.value)}
                  required
                >
                  <option value="">Pick a system</option>
                  {data.platforms.map((platform) => (
                    <option key={platform} value={platform}>
                      {platform}
                    </option>
                  ))}
                </select>
              </label>
              <label className="od-admin-field">
                Project page (https)
                <input
                  className="od-admin-input"
                  type="url"
                  value={draft.project_url}
                  onChange={(e) => update('project_url', e.target.value)}
                  required
                />
              </label>
              <label className="od-admin-field">
                Game titles it recompiles, one per line
                <textarea
                  className="od-admin-input"
                  rows={3}
                  value={draft.titles}
                  onChange={(e) => update('titles', e.target.value)}
                />
              </label>
              <label className="od-admin-field">
                Or attach to games by ID, one per line (from the game page address)
                <textarea
                  className="od-admin-input"
                  rows={2}
                  value={draft.game_uuids}
                  onChange={(e) => update('game_uuids', e.target.value)}
                />
              </label>
              <label className="od-admin-field">
                Dumps it accepts, one per line: kind, hash, region (for example{' '}
                <code>md5 2a0a8acb61538235bc1094d297fb6556 USA</code>). Leave empty if the project
                publishes none.
                <textarea
                  className="od-admin-input"
                  rows={3}
                  value={draft.hashes}
                  onChange={(e) => update('hashes', e.target.value)}
                />
              </label>
              <label className="od-admin-field">
                What it needs (shown to members)
                <input
                  className="od-admin-input"
                  value={draft.requires}
                  onChange={(e) => update('requires', e.target.value)}
                  placeholder="USA 1.0 ROM"
                />
              </label>
              <label className="od-admin-field">
                License
                <input
                  className="od-admin-input"
                  value={draft.license}
                  onChange={(e) => update('license', e.target.value)}
                  placeholder="GPL-3.0"
                />
              </label>
              <fieldset className="od-admin-field">
                <legend>Runs on</legend>
                {OS_CHOICES.map(([value, label]) => (
                  <label key={value}>
                    <input
                      type="checkbox"
                      checked={draft.os.includes(value)}
                      onChange={(e) =>
                        update(
                          'os',
                          e.target.checked
                            ? [...draft.os, value]
                            : draft.os.filter((item) => item !== value),
                        )
                      }
                    />{' '}
                    {label}
                  </label>
                ))}
              </fieldset>
              {formError ? <PageStatus error={formError} /> : null}
              <div className="od-admin-actions-row">
                <Button variant="primary" type="submit" disabled={busy}>
                  {busy ? 'Saving…' : editing ? 'Save port' : 'Add port'}
                </Button>
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    setDraft(null)
                    setEditing(null)
                  }}
                >
                  Cancel
                </Button>
              </div>
            </form>
          ) : null}
          <section className="od-admin-panel" aria-labelledby="native-ports-release">
            <h2 id="native-ports-release">In this release</h2>
            <p className="od-admin-hint">
              Curated with Oneirodex and updated with releases. These can&apos;t be edited here.
            </p>
            <ul className="od-admin-list" data-testid="seed-ports">
              {data.seed.map((port) => (
                <li key={port.slug} className="od-admin-list__row">
                  <span>
                    <PortSummary port={port} />
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </>
      ) : null}
    </Page>
  )
}
