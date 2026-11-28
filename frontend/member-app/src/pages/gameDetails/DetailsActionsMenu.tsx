import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { confirmAction, useShellConfig } from '@oneirodex/ui'
import { batchRefreshImages } from '../../api/batchActions'
import { getJson, sendResult } from '../../api/client'
import { showToast } from '../../utils/toast'
import { detailsRootCrumb } from '../../utils/detailsTaxonomy'
import type { DetailsGame, PathModalRequest, PathRow } from './detailsTypes'

type LibraryOption = { uuid: string; name: string }

function resultMessage(data: unknown, fallback: string) {
  if (data && typeof data === 'object') {
    const record = data as Record<string, unknown>
    for (const key of ['message', 'error']) {
      const value = record[key]
      if (typeof value === 'string' && value) return value
    }
  }
  return fallback
}

function libraryOptions(rows: unknown, currentUuid: string | null | undefined): LibraryOption[] {
  if (!Array.isArray(rows)) return []
  const options: LibraryOption[] = []
  for (const row of rows as Array<Record<string, unknown> | null>) {
    const uuid = row?.uuid
    if (!uuid || uuid === currentUuid) continue
    options.push({ uuid: String(uuid), name: String(row?.name || 'Library') })
  }
  return options
}

/**
 * The ☰ on the details cover: the same actions as the library tile's ⋮ menu.
 *
 * It used to carry only Edit Details, Edit Images and Open path, so anything
 * else — refreshing art, moving the title to another library, removing it, or
 * deleting it from the server — meant going back to the grid to find its tile.
 * The tile menu drives those through legacy delegated handlers in
 * popup_menu.js, which look for a library card to fade out and do nothing
 * useful on this page, so here each action is wired directly and the page
 * leaves for the library once the title it shows is gone.
 *
 * Every member gets the menu (Report an issue is for anyone); the library
 * management actions stay admin-only, as on the tile.
 */
export function DetailsActionsMenu({
  game,
  pathRows,
  setPathModal,
  onOpenChange,
  onGameChanged,
}: {
  game: DetailsGame
  pathRows: PathRow[]
  setPathModal: (request: PathModalRequest | null) => void
  onOpenChange?: (open: boolean) => void
  onGameChanged?: () => void
}) {
  const shellConfig = useShellConfig()
  const navigate = useNavigate()
  const [open, setOpenState] = useState(false)
  const [busy, setBusy] = useState(false)
  const [libraries, setLibraries] = useState<LibraryOption[] | null>(null)
  const [librariesOpen, setLibrariesOpen] = useState(false)
  const [librariesError, setLibrariesError] = useState('')
  const rootRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const isAdmin = Boolean(game.is_admin)
  const enableDeleteOnDisk = Boolean(shellConfig.enableDeleteOnDisk)

  function setOpen(next: boolean) {
    setOpenState(next)
    if (!next) setLibrariesOpen(false)
    onOpenChange?.(next)
  }

  useLayoutEffect(() => {
    if (!open) return
    rootRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
  }, [open])

  useEffect(() => {
    if (!open) return undefined
    function onDocClick(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
    // setOpen only closes over stable setters and the optional callback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  function closeAndRefocus() {
    setOpen(false)
    triggerRef.current?.focus()
  }

  async function onRefreshImages() {
    setOpen(false)
    try {
      const outcome = await batchRefreshImages([game.uuid])
      if (outcome.queued?.length) {
        showToast(`Image refresh queued for ${game.name}`, 'success')
      } else {
        showToast(`Images for ${game.name} were not queued`, 'warn')
      }
    } catch (err: unknown) {
      showToast(
        err instanceof Error && err.message ? err.message : 'Could not queue the image refresh',
        'error',
      )
    }
  }

  async function toggleLibraries() {
    const next = !librariesOpen
    setLibrariesOpen(next)
    if (!next || libraries) return
    setLibrariesError('')
    try {
      const rows = await getJson('/api/get_libraries', { label: 'libraries' })
      setLibraries(libraryOptions(rows, game.library_uuid))
    } catch {
      setLibrariesError('Could not load libraries')
    }
  }

  async function onMoveTo(library: LibraryOption) {
    setOpen(false)
    const ok = await confirmAction({
      title: `Move ${game.name}?`,
      body: `It will be listed under the "${library.name}" library. Files are not moved on disk.`,
      confirmLabel: 'Move',
      tone: 'neutral',
    })
    if (!ok) return
    setBusy(true)
    try {
      const { ok: moved, data } = await sendResult('/api/move_game_to_library', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ game_uuid: game.uuid, target_library_uuid: library.uuid }),
      })
      if (moved && data?.success !== false) {
        showToast(`Moved to ${library.name}`, 'success')
        setLibraries(null)
        onGameChanged?.()
      } else {
        showToast(resultMessage(data, 'Could not move the game'), 'error')
      }
    } catch {
      showToast('Could not move the game', 'error')
    } finally {
      setBusy(false)
    }
  }

  async function onRemove({ fromDisk }: { fromDisk: boolean }) {
    setOpen(false)
    const ok = await confirmAction(
      fromDisk
        ? {
            title: `Delete ${game.name} from the server?`,
            body: [
              'This deletes its files from disk and removes it from the library.',
              'This cannot be undone.',
            ],
            confirmLabel: 'Delete from server',
          }
        : {
            title: `Remove ${game.name} from the library?`,
            body: 'Its files stay on disk, so the next scan may add it again.',
            confirmLabel: 'Remove from library',
          },
    )
    if (!ok) return
    setBusy(true)
    try {
      const { ok: done, data } = fromDisk
        ? await sendResult('/delete_full_game', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ game_uuid: game.uuid }),
          })
        : await sendResult(`/delete_game/${game.uuid}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
          })
      if (done && data?.success !== false) {
        showToast(
          resultMessage(data, fromDisk ? 'Game deleted from the server' : 'Game removed'),
          'success',
        )
        // The page's subject is gone; land where the breadcrumb points.
        navigate(detailsRootCrumb(game).to, { replace: true })
      } else {
        showToast(
          resultMessage(data, fromDisk ? 'Could not delete the game' : 'Could not remove the game'),
          'error',
        )
      }
    } catch {
      showToast(fromDisk ? 'Could not delete the game' : 'Could not remove the game', 'error')
    } finally {
      setBusy(false)
    }
  }

  const reportHref = `/report?${new URLSearchParams({
    area: 'library',
    title: `Issue with ${game.name}`,
    url: `/game_details/${game.uuid}`,
  })}`

  return (
    // `data-od-menu-root` tells the shared outside-click closer in
    // od_dom_actions.js that this trigger and its panel belong together.
    // Without it, the click that opened the menu bubbled up to that closer,
    // which saw an open trigger outside any known menu root and clicked it
    // shut again in the same event — the menu never appeared.
    <div
      className="od-details-page__admin-menu"
      data-od-menu-root=""
      ref={rootRef}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.preventDefault()
          closeAndRefocus()
          return
        }
        if (!open || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
          return
        }
        const items = Array.from(
          rootRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [],
        )
        if (!items.length) return
        event.preventDefault()
        const current = items.indexOf(document.activeElement as HTMLElement)
        const next =
          event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? items.length - 1
              : event.key === 'ArrowDown'
                ? (current + 1) % items.length
                : (current - 1 + items.length) % items.length
        items[next].focus()
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="od-details-page__admin-menu-btn"
        data-chrome-anchor="top-right"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls={open ? 'od-details-admin-menu' : undefined}
        aria-label="More actions"
        disabled={busy}
        onClick={() => setOpen(!open)}
      >
        <span aria-hidden="true">☰</span>
      </button>
      {open ? (
        <div
          id="od-details-admin-menu"
          className="od-details-page__admin-menu-panel"
          role="menu"
          aria-label="More actions"
        >
          {isAdmin ? (
            <>
              <a
                className="od-details-page__admin-menu-item"
                role="menuitem"
                tabIndex={-1}
                href={`/game_edit/${game.uuid}`}
              >
                Edit Details
              </a>
              <a
                className="od-details-page__admin-menu-item"
                role="menuitem"
                tabIndex={-1}
                href={`/edit_game_images/${game.uuid}`}
              >
                Edit Images
              </a>
              <button
                type="button"
                className="od-details-page__admin-menu-item"
                role="menuitem"
                tabIndex={-1}
                onClick={() => {
                  void onRefreshImages()
                }}
              >
                Refresh Images
              </button>
              {pathRows[0] ? (
                <button
                  type="button"
                  className="od-details-page__admin-menu-item"
                  role="menuitem"
                  tabIndex={-1}
                  onClick={() => {
                    setOpen(false)
                    setPathModal(pathRows[0])
                  }}
                >
                  Open path
                </button>
              ) : null}
              <button
                type="button"
                className="od-details-page__admin-menu-item od-details-page__admin-menu-item--sub"
                role="menuitem"
                tabIndex={-1}
                aria-expanded={librariesOpen}
                onClick={() => {
                  void toggleLibraries()
                }}
              >
                Move Library
                <span aria-hidden="true">{librariesOpen ? '▾' : '▸'}</span>
              </button>
              {librariesOpen ? (
                <div className="od-details-page__admin-submenu" role="group" aria-label="Libraries">
                  {librariesError ? (
                    <span className="od-details-page__admin-menu-note">{librariesError}</span>
                  ) : !libraries ? (
                    <span className="od-details-page__admin-menu-note">Loading libraries…</span>
                  ) : libraries.length === 0 ? (
                    <span className="od-details-page__admin-menu-note">No other libraries</span>
                  ) : (
                    libraries.map((library) => (
                      <button
                        key={library.uuid}
                        type="button"
                        className="od-details-page__admin-menu-item"
                        role="menuitem"
                        tabIndex={-1}
                        onClick={() => {
                          void onMoveTo(library)
                        }}
                      >
                        {library.name}
                      </button>
                    ))
                  )}
                </div>
              ) : null}
              <div className="od-details-page__admin-menu-sep" role="separator" />
              <button
                type="button"
                className="od-details-page__admin-menu-item od-details-page__admin-menu-item--danger"
                role="menuitem"
                tabIndex={-1}
                onClick={() => {
                  void onRemove({ fromDisk: false })
                }}
              >
                Remove from library
              </button>
              {enableDeleteOnDisk ? (
                <button
                  type="button"
                  className="od-details-page__admin-menu-item od-details-page__admin-menu-item--danger"
                  role="menuitem"
                  tabIndex={-1}
                  onClick={() => {
                    void onRemove({ fromDisk: true })
                  }}
                >
                  Delete from server
                </button>
              ) : null}
              <div className="od-details-page__admin-menu-sep" role="separator" />
            </>
          ) : null}
          <Link
            className="od-details-page__admin-menu-item"
            role="menuitem"
            tabIndex={-1}
            to={reportHref}
          >
            Report an issue
          </Link>
        </div>
      ) : null}
    </div>
  )
}
