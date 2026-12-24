import { apiFetch } from './apiFetch.js'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Button } from './Button.js'
import { Modal } from './Modal.js'
import { PageStatus } from './pageStatus.js'
import { errorFromResponse } from './envelopeError.js'
import './ServerFolderBrowser.css'

/** Reads a same-origin JSON endpoint; the admin app passes its own `getJson`. */
export type FolderBrowserLoader = (url: string) => Promise<unknown>

async function defaultLoadJson(url: string): Promise<unknown> {
  const response = await apiFetch(url, {
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) throw await errorFromResponse(response, 'Browse server folders')
  return response.json()
}

function errorText(err: unknown): string {
  if (err instanceof Error) return err.message
  if (typeof err === 'string') return err
  return ''
}

export interface ServerFolderRoot {
  id: string
  label: string
  path: string
  default?: boolean
  exists?: boolean
  read?: boolean
}

interface BrowseItem {
  name: string
  isDir: boolean
}

export interface ServerFolderSelection {
  root: ServerFolderRoot
  /** Path below the root, `''` for the root itself. */
  relativePath: string
  /** Root path joined with `relativePath`. */
  absolutePath: string
}

const usable = (root: ServerFolderRoot) => root.exists !== false && root.read !== false

/**
 * The server folder picker popup, shared by "Add one library", the Scan
 * drawer and the setup wizard's first library so all open the same dialog: a location switcher, breadcrumbs, a folder
 * list and "Use this folder". It loads `/api/library_roots` itself and opens on
 * `initialRootId` / `initialPath` when given.
 */
export function ServerFolderBrowser({
  open,
  onClose,
  onSelect,
  title = 'Choose a server folder',
  initialRootId,
  initialPath = '',
  absoluteStart,
  matchReason,
  loadJson = defaultLoadJson,
}: {
  open: boolean
  onClose: () => void
  onSelect?: (selection: ServerFolderSelection) => void
  title?: string
  initialRootId?: string
  initialPath?: string
  absoluteStart?: string
  matchReason?: string
  loadJson?: FolderBrowserLoader
}) {
  const [roots, setRoots] = useState<ServerFolderRoot[]>([])
  const [rootId, setRootId] = useState('')
  const [path, setPath] = useState('')
  const [items, setItems] = useState<BrowseItem[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const titleId = useId()
  const closeRef = useRef<HTMLButtonElement | null>(null)
  const requestRef = useRef(0)

  const openFolder = useCallback(
    async (nextRoot: string, relativePath: string) => {
      const request = ++requestRef.current
      setBusy(true)
      setError('')
      try {
        const query = new URLSearchParams({ root: nextRoot, path: relativePath })
        const payload = await loadJson(`/api/browse_folders_ss?${query}`)
        if (request !== requestRef.current) return false
        if (!Array.isArray(payload)) throw new Error('Folder browser returned an invalid response.')
        setRootId(nextRoot)
        setPath(relativePath)
        setItems((payload as BrowseItem[]).filter((item) => item.isDir))
        return true
      } catch (err) {
        if (request === requestRef.current) {
          setError(errorText(err) || 'Unable to read this server folder.')
        }
        return false
      } finally {
        if (request === requestRef.current) setBusy(false)
      }
    },
    [loadJson],
  )

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setBusy(true)
    setError('')
    setItems([])
    loadJson('/api/library_roots')
      .then(async (data) => {
        if (cancelled) return
        const roots = (data as { roots?: unknown } | null)?.roots
        const list: ServerFolderRoot[] = Array.isArray(roots) ? roots : []
        setRoots(list)
        const normalize = (value: string) => value.replaceAll('\\', '/').replace(/\/+$/, '')
        const target = normalize(absoluteStart || '')
        const matchingRoot = absoluteStart
          ? list
              .filter((root) => {
                const base = normalize(root.path)
                return usable(root) && (target === base || target.startsWith(base + '/'))
              })
              .sort((a, b) => b.path.length - a.path.length)[0]
          : undefined
        const start =
          matchingRoot ||
          list.find((root) => root.id === initialRootId && usable(root)) ||
          list.find((root) => root.default && usable(root)) ||
          list.find(usable)
        if (!start) {
          setBusy(false)
          setError('No server scan locations are configured.')
          return
        }
        const wanted = (
          matchingRoot ? target.slice(normalize(matchingRoot.path).length) : initialPath
        )
          .split('/')
          .filter(Boolean)
          .join('/')
        // Open where the form already points; fall back to the location root
        // when that folder is gone or was typed by hand.
        if (wanted && (await openFolder(start.id, wanted))) return
        if (cancelled) return
        await openFolder(start.id, '')
        // Say why the picker did not open where the form points, but still show
        // the configured locations so there is something to choose.
        if (absoluteStart && !matchingRoot && !cancelled)
          setError('This folder is outside the configured server locations. Choose one below.')
      })
      .catch((err) => {
        if (cancelled) return
        setBusy(false)
        setError(errorText(err) || 'Unable to browse server folders.')
      })
    return () => {
      cancelled = true
    }
    // Open once per showing; the initial values are read at that moment only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  if (!open) return null
  const root = roots.find((item) => item.id === rootId)
  const parts = path.split('/').filter(Boolean)
  const absolutePath = root
    ? [root.path.replace(/[\\/]+$/, ''), path].filter(Boolean).join('/')
    : ''

  return (
    <Modal
      open
      onClose={onClose}
      labelledBy={titleId}
      className="od-library-browser__backdrop"
      panelClassName="od-library-browser"
      initialFocusRef={closeRef}
      lockScroll
    >
      <header className="od-library-browser__header">
        <div>
          <h2 id={titleId}>{title}</h2>
          <p className="od-admin-lede od-library-browser__lede">
            Browse folders mounted inside Oneirodex.
          </p>
          {matchReason && <p className="od-admin-lede od-library-browser__lede">{matchReason}</p>}
        </div>
        <Button ref={closeRef} type="button" className="od-btn--ghost" onClick={onClose}>
          Close
        </Button>
      </header>
      {roots.length > 1 ? (
        <label className="od-admin-field od-library-browser__field">
          Scan location
          <select
            className="od-admin-input od-library-browser__select"
            value={rootId}
            onChange={(event) => void openFolder(event.target.value, '')}
            disabled={busy}
          >
            {roots.map((item) => (
              <option key={item.id} value={item.id} disabled={!usable(item)}>
                {item.label} · {item.path}
                {usable(item) ? '' : ' · unavailable'}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {root ? (
        <nav className="od-library-browser__crumbs" aria-label="Folder path">
          <Button
            type="button"
            className="od-btn--ghost"
            onClick={() => void openFolder(root.id, '')}
          >
            {root.path}
          </Button>
          {parts.map((part, index) => (
            <Button
              key={`${part}-${index}`}
              type="button"
              className="od-btn--ghost"
              onClick={() => void openFolder(root.id, parts.slice(0, index + 1).join('/'))}
            >
              {part}
            </Button>
          ))}
        </nav>
      ) : null}
      {error ? <PageStatus error={error} className="od-library-browser__message" /> : null}
      <div className="od-library-browser__list" aria-busy={busy}>
        {busy ? (
          <p className="od-admin-lede od-library-browser__lede">Loading folders…</p>
        ) : items.length ? (
          items.map((item) => (
            <Button
              key={item.name}
              type="button"
              className="od-library-browser__folder"
              onClick={() => void openFolder(rootId, [...parts, item.name].join('/'))}
            >
              <span aria-hidden="true">📁</span>
              {item.name}
            </Button>
          ))
        ) : !error ? (
          <p className="od-admin-lede od-library-browser__lede">No folders here.</p>
        ) : null}
      </div>
      <footer className="od-library-browser__footer">
        <span className="od-admin-lede od-library-browser__lede">{absolutePath}</span>
        {onSelect && (
          <Button
            type="button"
            className="od-btn--accent"
            disabled={!root || busy}
            onClick={() => {
              if (!root) return
              onSelect({ root, relativePath: path, absolutePath })
              onClose()
            }}
          >
            Use this folder
          </Button>
        )}
      </footer>
    </Modal>
  )
}
