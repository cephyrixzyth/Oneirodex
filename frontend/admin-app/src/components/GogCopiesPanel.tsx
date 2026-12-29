import { useCallback, useEffect, useState } from 'react'
import { Button, PageStatus } from '@oneirodex/ui'
import { deleteJson, getJson, postJson } from '../api/adminApi'
import { errorText } from '../utils/errorText'
import { formatBytes } from './opsFormat'
import { CollapsibleAdminCard } from './CollapsibleAdminCard'

const ENDPOINT = '/api/admin/gog-copies'
const SYSTEM: Record<string, string> = { windows: 'Windows', mac: 'macOS', linux: 'Linux' }

interface GogCopy {
  id: number
  product_id: string
  title: string
  system: string
  language: string
  status: 'waiting' | 'downloading' | 'done' | 'failed'
  error: string | null
  version: string | null
  newer: string | null
  done_bytes: number
  total_bytes: number
  folder: string
  files: number
  unchecked: number
}

interface Overview {
  enabled: boolean
  folder: string
  ready: boolean
  connected: boolean
  free_bytes: number | null
  copies: GogCopy[]
  titles: Array<{ product_id: string; name: string }>
}

interface Offer {
  title: string
  installers: Array<{
    system: string
    language: string
    language_name: string
    version: string | null
    size: number
  }>
  extras: number
  extras_size: number
}

function describe(copy: GogCopy) {
  if (copy.status === 'waiting') return 'Waiting its turn'
  if (copy.status === 'failed') return copy.error || 'Failed'
  if (copy.status === 'downloading') {
    const share = copy.total_bytes ? Math.floor((copy.done_bytes / copy.total_bytes) * 100) : 0
    return `Copying, ${Math.min(share, 100)}% of ${formatBytes(copy.total_bytes)}`
  }
  const checked = copy.unchecked
    ? `${copy.files - copy.unchecked} of ${copy.files} checked against GOG`
    : 'all checked against GOG'
  return `${copy.files} files, ${formatBytes(copy.done_bytes)}, ${checked}`
}

/** Store connections: copies of the signed-in admin's own GOG installers. */
export function GogCopiesPanel() {
  const [data, setData] = useState<Overview | null>(null)
  const [search, setSearch] = useState('')
  const [picked, setPicked] = useState('')
  const [offer, setOffer] = useState<Offer | null>(null)
  const [choice, setChoice] = useState(0)
  const [extras, setExtras] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(
    (signal?: AbortSignal) =>
      getJson(`${ENDPOINT}?q=${encodeURIComponent(search)}`, { signal }).then((body: Overview) =>
        setData(body),
      ),
    [search],
  )

  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(() => {
      load(controller.signal).catch((cause) => {
        if (!controller.signal.aborted) setError(errorText(cause) || 'Could not load GOG copies.')
      })
    }, 200)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [load])

  const moving = data?.copies.some((c) => c.status === 'waiting' || c.status === 'downloading')
  useEffect(() => {
    if (!moving) return undefined
    const timer = setInterval(() => void load().catch(() => {}), 4000)
    return () => clearInterval(timer)
  }, [moving, load])

  async function run(work: () => Promise<unknown>) {
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (cause) {
      setError(errorText(cause) || 'That did not work. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const pick = (productId: string) => {
    setPicked(productId)
    setOffer(null)
    setChoice(0)
    if (!productId) return
    void run(async () =>
      setOffer(await getJson(`${ENDPOINT}/offer/${encodeURIComponent(productId)}`)),
    )
  }

  const keep = () =>
    run(async () => {
      const item = offer?.installers[choice]
      if (!item) return
      await postJson(ENDPOINT, {
        product_id: picked,
        system: item.system,
        language: item.language,
        extras,
      })
      setOffer(null)
      setPicked('')
      await load()
    })

  const act = (work: () => Promise<unknown>) =>
    run(async () => {
      await work()
      await load()
    })

  const size = offer ? (offer.installers[choice]?.size || 0) + (extras ? offer.extras_size : 0) : 0

  return (
    <CollapsibleAdminCard title="GOG installer copies">
      <PageStatus error={error || null} loading={!data && !error} loadingMessage="Loading…" />
      {data && !data.enabled ? (
        <p className="od-admin-muted">
          Oneirodex can keep copies of the installers of games you bought on GOG. This is off. To
          turn it on, mount a folder at <code>{data.folder}</code> and set{' '}
          <code>ENABLE_GOG_COPIES=true</code>.
        </p>
      ) : null}
      {data?.enabled ? (
        <>
          <p className="od-admin-muted">
            Copies go to <code>{data.folder}</code>
            {data.free_bytes !== null ? `, with ${formatBytes(data.free_bytes)} free` : ''}. Files
            are checked against GOG’s own checksums. Only titles from your own GOG account are
            offered.
          </p>
          {!data.ready ? (
            <p>
              The folder is not there or cannot be written to. Mount it into the container first.
            </p>
          ) : !data.connected ? (
            <p>
              <a href="/ownership">Connect your GOG account</a> and sync it, then come back here.
            </p>
          ) : (
            <>
              <div className="od-admin-actions-row od-admin-actions-row--end od-field-row">
                <label className="od-admin-field od-admin-field--grow od-admin-field--flush">
                  Find a title{' '}
                  <input
                    className="od-admin-input"
                    type="search"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                  />
                </label>
                <label className="od-admin-field od-admin-field--grow od-admin-field--flush">
                  Title{' '}
                  <select
                    className="od-admin-input"
                    value={picked}
                    disabled={busy}
                    onChange={(event) => pick(event.target.value)}
                  >
                    <option value="">Pick one of {data.titles.length}</option>
                    {data.titles.map((title) => (
                      <option key={title.product_id} value={title.product_id}>
                        {title.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {offer && offer.installers.length === 0 ? (
                <p>GOG has no installers for this title.</p>
              ) : null}
              {offer && offer.installers.length > 0 ? (
                <div
                  role="group"
                  className="od-admin-actions-row od-admin-actions-row--end od-field-row"
                  aria-label={`Copy ${offer.title}`}
                >
                  <label className="od-admin-field od-admin-field--grow od-admin-field--flush">
                    System and language{' '}
                    <select
                      className="od-admin-input"
                      value={choice}
                      onChange={(event) => setChoice(Number(event.target.value))}
                    >
                      {offer.installers.map((item, index) => (
                        <option key={`${item.system}-${item.language}`} value={index}>
                          {SYSTEM[item.system] || item.system}, {item.language_name}
                          {item.version ? `, ${item.version}` : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  {offer.extras ? (
                    <label>
                      <input
                        type="checkbox"
                        checked={extras}
                        onChange={(event) => setExtras(event.target.checked)}
                      />{' '}
                      With {offer.extras === 1 ? 'the extra' : `the ${offer.extras} extras`}, such
                      as a manual or music
                    </label>
                  ) : null}
                  <Button variant="primary" disabled={busy} onClick={() => void keep()}>
                    Keep a copy ({formatBytes(size)})
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </>
      ) : null}
      {data?.copies.length ? (
        <ul className="od-admin-list" aria-label="GOG copies">
          {data.copies.map((copy) => (
            <li key={copy.id}>
              <strong>{copy.title}</strong> · {SYSTEM[copy.system] || copy.system},{' '}
              {copy.language.toUpperCase()}
              {copy.version ? `, ${copy.version}` : ''} · {describe(copy)}
              {copy.newer ? ` · GOG has ${copy.newer}` : ''}{' '}
              {data.enabled && (copy.status === 'failed' || copy.newer) ? (
                <Button
                  size="sm"
                  disabled={busy}
                  aria-label={`${copy.newer ? 'Get the new version of' : 'Try again:'} ${copy.title}`}
                  onClick={() => void act(() => postJson(`${ENDPOINT}/${copy.id}`, {}))}
                >
                  {copy.newer ? 'Get the new version' : 'Try again'}
                </Button>
              ) : null}{' '}
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                aria-label={`${copy.status === 'done' ? 'Take off the list:' : 'Stop:'} ${copy.title}`}
                onClick={() => void act(() => deleteJson(`${ENDPOINT}/${copy.id}`))}
              >
                {copy.status === 'done' ? 'Take off the list' : 'Stop'}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {data?.copies.some((copy) => copy.status === 'done') ? (
        <p className="od-admin-muted">
          Taking a copy off the list leaves its files where they are.
        </p>
      ) : null}
    </CollapsibleAdminCard>
  )
}
